import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { runCli, type CliIo } from '../src/cli.js';
import { createTempProject, writeCompliantProject, type TempProject } from './helpers.js';

function capture(): { io: CliIo; out: () => string; err: () => string } {
  let stdout = '';
  let stderr = '';
  return {
    io: {
      stdout: (text) => {
        stdout += text;
      },
      stderr: (text) => {
        stderr += text;
      },
      env: { NO_COLOR: '1' },
    },
    out: () => stdout,
    err: () => stderr,
  };
}

const projects: TempProject[] = [];

async function compliantProject(): Promise<TempProject> {
  const project = await createTempProject();
  projects.push(project);
  await writeCompliantProject(project);
  return project;
}

afterEach(async () => {
  while (projects.length > 0) {
    await projects.pop()?.cleanup();
  }
});

describe('osl help and version', () => {
  it('prints help and exits 0', async () => {
    const harness = capture();
    const code = await runCli(['help'], harness.io);
    expect(code).toBe(0);
    expect(harness.out()).toContain('Usage: osl');
    expect(harness.out()).toContain('Exit codes:');
  });

  it('prints the version and rule count', async () => {
    const harness = capture();
    const code = await runCli(['--version'], harness.io);
    expect(code).toBe(0);
    expect(harness.out()).toMatch(/open-standard-license 1\.\d+\.\d+/);
  });

  it('rejects an unknown command with exit code 2', async () => {
    const harness = capture();
    const code = await runCli(['frobnicate'], harness.io);
    expect(code).toBe(2);
    expect(harness.err()).toContain('Unknown command');
  });
});

describe('osl check', () => {
  it('passes a compliant project and exits 0', async () => {
    const project = await compliantProject();
    const harness = capture();
    const code = await runCli(['check', '--root', project.root], harness.io);
    expect(code).toBe(0);
    expect(harness.out()).toContain('Result: PASS');
  });

  it('defaults to the check command', async () => {
    const project = await compliantProject();
    const harness = capture();
    const code = await runCli(['--root', project.root, '--format', 'json'], harness.io);
    expect(code).toBe(0);
    const report = JSON.parse(harness.out()) as { summary: { status: string } };
    expect(report.summary.status).toBe('PASS');
  });

  it('fails a non-compliant project with exit code 1', async () => {
    const project = await compliantProject();
    const fs = await import('node:fs/promises');
    await fs.rm(path.join(project.root, 'LICENSE'));
    const harness = capture();
    const code = await runCli(['check', '--root', project.root], harness.io);
    expect(code).toBe(1);
    expect(harness.out()).toContain('Result: FAIL');
  });

  it('exits 3 for warnings under --strict', async () => {
    const project = await compliantProject();
    await project.write('README.md', '');
    const harness = capture();
    const code = await runCli(['check', '--root', project.root, '--strict', '--format', 'json'], harness.io);
    expect(code).toBe(3);
    const report = JSON.parse(harness.out()) as { summary: { exitCode: number } };
    expect(report.summary.exitCode).toBe(3);
  });

  it('writes JSON to a file with --output', async () => {
    const project = await compliantProject();
    const outputDir = await mkdtemp(path.join(tmpdir(), 'osl-out-'));
    try {
      const outputPath = path.join(outputDir, 'report.json');
      const harness = capture();
      const code = await runCli(
        ['check', '--root', project.root, '--format', 'json', '--output', outputPath],
        harness.io,
      );
      expect(code).toBe(0);
      const written = JSON.parse(await readFile(outputPath, 'utf8')) as {
        tool: { name: string };
        rules: unknown[];
      };
      expect(written.tool.name).toBe('open-standard-license');
      expect(written.rules.length).toBeGreaterThan(0);
    } finally {
      await rm(outputDir, { recursive: true, force: true });
    }
  });

  it('renders markdown', async () => {
    const project = await compliantProject();
    const harness = capture();
    const code = await runCli(['check', '--root', project.root, '--format', 'markdown'], harness.io);
    expect(code).toBe(0);
    expect(harness.out()).toContain('| Rule | OBS | Status | Result |');
  });

  it('rejects an invalid format with exit code 2', async () => {
    const project = await compliantProject();
    const harness = capture();
    const code = await runCli(['check', '--root', project.root, '--format', 'yaml'], harness.io);
    expect(code).toBe(2);
    expect(harness.err()).toContain('Unsupported format');
  });

  it('rejects unknown options', async () => {
    const harness = capture();
    const code = await runCli(['check', '--nope'], harness.io);
    expect(code).toBe(2);
    expect(harness.err()).toContain('Unknown option');
  });

  it('rejects a missing --root value', async () => {
    const harness = capture();
    const code = await runCli(['check', '--root'], harness.io);
    expect(code).toBe(2);
    expect(harness.err()).toContain('requires a value');
  });

  it('exits 2 for a nonexistent root', async () => {
    const harness = capture();
    const code = await runCli(['check', '--root', '/no/such/dir/anywhere'], harness.io);
    expect(code).toBe(2);
    expect(harness.err()).toContain('does not exist');
  });

  it('loads an explicit config file', async () => {
    const project = await compliantProject();
    const configDir = await mkdtemp(path.join(tmpdir(), 'osl-cfg-'));
    try {
      const configPath = path.join(configDir, 'custom.json');
      await project.write('osl.config.json', '{}');
      const fs = await import('node:fs/promises');
      await fs.writeFile(configPath, JSON.stringify({ rules: { 'repository/readme': 'off' } }), 'utf8');
      const harness = capture();
      const code = await runCli(
        ['check', '--root', project.root, '--config', configPath, '--format', 'json'],
        harness.io,
      );
      expect(code).toBe(0);
      const report = JSON.parse(harness.out()) as { appliedConfig: { source: string } };
      expect(report.appliedConfig.source).toBe('explicit');
    } finally {
      await rm(configDir, { recursive: true, force: true });
    }
  });

  it('exits 2 for an unreadable config file', async () => {
    const project = await compliantProject();
    const harness = capture();
    const code = await runCli(['check', '--root', project.root, '--config', '/no/config.json'], harness.io);
    expect(code).toBe(2);
    expect(harness.err()).toContain('Cannot read configuration file');
  });

  it('supports --flag=value syntax', async () => {
    const project = await compliantProject();
    const harness = capture();
    const code = await runCli([`--root=${project.root}`, '--format=json'], harness.io);
    expect(code).toBe(0);
    expect(harness.out().startsWith('{')).toBe(true);
  });

  it('never executes inspected project scripts', async () => {
    const project = await compliantProject();
    const fs = await import('node:fs/promises');
    const marker = path.join(await mkdtemp(path.join(tmpdir(), 'osl-marker-')), 'executed');
    await project.write(
      'package.json',
      `${JSON.stringify(
        {
          name: 'fixture-package',
          version: '1.2.3',
          description: 'x',
          license: 'Unlicense',
          scripts: { test: `node -e "require('fs').writeFileSync('${marker}','x')"` },
        },
        null,
        2,
      )}\n`,
    );
    const harness = capture();
    await runCli(['check', '--root', project.root, '--format', 'json'], harness.io);
    await expect(fs.access(marker)).rejects.toThrow();
  });
});
