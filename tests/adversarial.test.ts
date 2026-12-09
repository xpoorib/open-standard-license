import { symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { ProjectContext } from '../src/context.js';
import { checkProject } from '../src/validator.js';
import { createTempProject, writeCompliantProject } from './helpers.js';

/**
 * Adversarial inputs. Each case represents a hostile or degenerate repository
 * that must not crash the engine, hang it, read outside the root, or turn a
 * failure into a pass. These are security tests, not feature tests.
 */
describe('hostile repositories', () => {
  it('survives a deeply nested directory tree', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      const deep = Array.from({ length: 60 }, (_value, index) => `d${index}`).join('/');
      await project.write(`${deep}/file.ts`, 'export const deep = 1;\n');
      const report = await checkProject({ root: project.root });
      expect(report.rules.length).toBeGreaterThan(0);
      expect(report.summary.status).not.toBeUndefined();
    } finally {
      await project.cleanup();
    }
  }, 30_000);

  it('handles a file whose name contains HTML and shell metacharacters', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.write('src/<script>alert(1)</script>.ts', 'export const safe = true;\n');
      await project.write("src/'; rm -rf / #.ts", 'export const alsoSafe = true;\n');
      const report = await checkProject({ root: project.root });
      expect(report.summary.status).toBe('PASS');
    } finally {
      await project.cleanup();
    }
  }, 30_000);

  it('does not follow a symlinked source file outside the root', async () => {
    const project = await createTempProject();
    const outside = await createTempProject();
    try {
      await writeCompliantProject(project);
      await outside.write('evil.ts', "export function evil() {\n  throw new Error('not implemented');\n}\n");
      await symlink(path.join(outside.root, 'evil.ts'), path.join(project.root, 'src/evil.ts'));
      const report = await checkProject({ root: project.root });
      // The link is skipped, so the evil placeholder is never read...
      const placeholder = report.rules.find((rule) => rule.id === 'placeholder/production-code');
      expect(placeholder?.findings.some((finding) => finding.file === 'src/evil.ts')).toBe(false);
      // ...and the project is judged on its real files.
      expect(report.summary.status).toBe('PASS');
    } finally {
      await project.cleanup();
      await outside.cleanup();
    }
  }, 30_000);

  it('cannot be made to read /etc/passwd through a malicious exports path', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.writeJson('package.json', {
        name: 'fixture-package',
        version: '1.2.3',
        description: 'x',
        license: 'Unlicense',
        types: '../../../../etc/passwd',
        exports: { '.': '../../../etc/passwd' },
        main: '/etc/passwd',
      });
      const report = await checkProject({ root: project.root });
      const result = report.rules.find((rule) => rule.id === 'package/exports-and-types');
      expect(result?.status).toBe('FAIL');
      const serialised = JSON.stringify(report);
      expect(serialised).not.toContain('root:x:0:0');
    } finally {
      await project.cleanup();
    }
  }, 30_000);

  it('rejects a config that attempts path traversal in include globs without crashing', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      const report = await checkProject({
        root: project.root,
        config: { include: ['../../**/*.ts', '/etc/**'], exclude: [] },
      });
      expect(report.rules.length).toBeGreaterThan(0);
      expect(JSON.stringify(report)).not.toContain('root:x:0:0');
    } finally {
      await project.cleanup();
    }
  }, 30_000);

  it('treats binary content in a .ts file as unreadable source, not a crash', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await writeFile(path.join(project.root, 'src/binary.ts'), Buffer.from([0, 1, 2, 3, 0xff, 0xfe, 0x00]));
      const report = await checkProject({ root: project.root });
      expect(['PASS', 'WARNING']).toContain(report.summary.status);
    } finally {
      await project.cleanup();
    }
  }, 30_000);

  it('does not hang on catastrophic-backtracking bait in source code', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      const bait = `export const bait = "${'a'.repeat(50_000)}";\n`;
      await project.write('src/bait.ts', bait);
      const started = Date.now();
      const report = await checkProject({ root: project.root });
      const elapsed = Date.now() - started;
      expect(elapsed).toBeLessThan(15_000);
      expect(report.rules.length).toBeGreaterThan(0);
    } finally {
      await project.cleanup();
    }
  }, 30_000);

  it('handles a package.json that is a JSON array instead of an object', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.write('package.json', '[]');
      const report = await checkProject({ root: project.root });
      expect(report.rules.find((rule) => rule.id === 'package/manifest-valid')?.status).toBe('FAIL');
    } finally {
      await project.cleanup();
    }
  }, 30_000);

  it('handles invalid UTF-8 bytes without throwing', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await writeFile(path.join(project.root, 'README.md'), Buffer.from([0xc3, 0x28, 0xa0, 0xa1]));
      const report = await checkProject({ root: project.root });
      expect(report.rules.find((rule) => rule.id === 'repository/readme')).toBeDefined();
    } finally {
      await project.cleanup();
    }
  }, 30_000);

  it('handles a workflow file that is not valid YAML without throwing', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.write('.github/workflows/broken.yml', 'on: [push\njobs: {{{{');
      const report = await checkProject({ root: project.root });
      expect(report.rules.find((rule) => rule.id === 'ci/workflow-safety')).toBeDefined();
    } finally {
      await project.cleanup();
    }
  }, 30_000);

  it('treats a config file that disables a locked rule as an error, not a bypass', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      const { rm } = await import('node:fs/promises');
      await rm(path.join(project.root, 'LICENSE'));
      const report = await checkProject({
        root: project.root,
        config: { rules: { 'license/file-present': 'off', 'package/manifest-valid': 'warn' } },
      });
      expect(report.rules.find((rule) => rule.id === 'license/file-present')?.status).toBe('FAIL');
      expect(report.errors.length).toBeGreaterThanOrEqual(2);
    } finally {
      await project.cleanup();
    }
  }, 30_000);

  it('never reports secrets from a committed .env file', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.write('.env', 'AWS_SECRET_ACCESS_KEY=super-secret-value-12345\n');
      const report = await checkProject({ root: project.root });
      expect(JSON.stringify(report)).not.toContain('super-secret-value-12345');
      expect(report.rules.find((rule) => rule.id === 'repository/ignore-and-secrets')?.status).toBe('WARNING');
    } finally {
      await project.cleanup();
    }
  }, 30_000);

  it('is deterministic across repeated runs on the same tree', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      const first = await checkProject({ root: project.root, now: () => new Date(0) });
      const second = await checkProject({ root: project.root, now: () => new Date(0) });
      const strip = (value: { rules: Array<{ durationMs: number }> }) =>
        JSON.stringify({ ...value, rules: value.rules.map((rule) => ({ ...rule, durationMs: 0 })) });
      expect(strip(first)).toBe(strip(second));
    } finally {
      await project.cleanup();
    }
  }, 30_000);
});

describe('context reuse', () => {
  it('shares one file scan between rules instead of re-walking the tree', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      const context = new ProjectContext(project.root);
      const first = await context.scan(['**/*.ts'], []);
      const second = await context.scan(['**/*.ts'], []);
      expect(first).toBe(second);
    } finally {
      await project.cleanup();
    }
  });
});
