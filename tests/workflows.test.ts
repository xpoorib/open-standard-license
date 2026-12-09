import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';

import { RULES } from '../src/rules.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflowsDirectory = path.join(repositoryRoot, '.github/workflows');

interface WorkflowJob {
  steps?: Array<{ uses?: string; run?: string; name?: string }>;
  permissions?: unknown;
  uses?: string;
}
interface Workflow {
  name?: string;
  on?: unknown;
  permissions?: unknown;
  jobs?: Record<string, WorkflowJob>;
}

async function loadWorkflows(): Promise<Array<{ file: string; content: string; parsed: Workflow }>> {
  const files = (await readdir(workflowsDirectory)).filter((file) => /\.ya?ml$/.test(file)).sort();
  return Promise.all(
    files.map(async (file) => {
      const content = await readFile(path.join(workflowsDirectory, file), 'utf8');
      return { file, content, parsed: parseYaml(content) as Workflow };
    }),
  );
}

describe('GitHub Actions workflows', () => {
  it('has the four documented workflows', async () => {
    const files = (await readdir(workflowsDirectory)).filter((file) => /\.ya?ml$/.test(file)).sort();
    expect(files).toEqual([
      'compliance.yml',
      'publish.yml',
      'reusable-compliance.yml',
      'tests.yml',
    ]);
  });

  it('all parse as YAML with jobs and a trigger', async () => {
    for (const { file, parsed } of await loadWorkflows()) {
      expect(parsed, file).toBeTruthy();
      expect(parsed.jobs, `${file} has no jobs`).toBeTruthy();
      expect(Object.keys(parsed.jobs ?? {}).length, `${file} has no jobs`).toBeGreaterThan(0);
      // `on:` is parsed as boolean true by some YAML 1.1 parsers; `yaml`
      // follows YAML 1.2 and keeps the key. Accept either representation.
      const triggers = (parsed as unknown as { on?: unknown; true?: unknown }).on ?? (parsed as unknown as { true?: unknown }).true;
      expect(triggers, `${file} has no trigger`).toBeTruthy();
    }
  });

  it('declares least-privilege permissions on every workflow', async () => {
    for (const { file, parsed } of await loadWorkflows()) {
      expect(parsed.permissions, `${file} is missing top-level permissions`).toBeTruthy();
      const serialised = JSON.stringify(parsed.permissions);
      expect(serialised, `${file} requests write-all`).not.toContain('write-all');
    }
  });

  it('pins every third-party action to a commit SHA', async () => {
    for (const { file, parsed } of await loadWorkflows()) {
      for (const [jobName, job] of Object.entries(parsed.jobs ?? {})) {
        for (const step of job.steps ?? []) {
          if (step.uses === undefined) {
            continue;
          }
          if (step.uses.startsWith('./')) {
            continue;
          }
          const reference = step.uses.slice(step.uses.lastIndexOf('@') + 1);
          expect(reference, `${file}:${jobName} uses unpinned ${step.uses}`).toMatch(/^[0-9a-f]{40}$/);
        }
      }
    }
  });

  it('never interpolates untrusted event data into shell commands', async () => {
    for (const { file, content } of await loadWorkflows()) {
      expect(content, file).not.toMatch(/\$\{\{\s*github\.event\.(?:issue|pull_request|comment|review)\./);
    }
  });

  it('includes the compliance, test and publish triggers documented in the standard', async () => {
    const workflows = await loadWorkflows();
    const byFile = new Map(workflows.map((workflow) => [workflow.file, workflow]));

    const compliance = byFile.get('compliance.yml');
    expect(JSON.stringify(compliance?.parsed.on)).toContain('pull_request');
    expect(JSON.stringify(compliance?.parsed.on)).toContain('push');

    const tests = byFile.get('tests.yml');
    const matrixText = JSON.stringify(tests?.parsed);
    expect(matrixText).toContain('22.12.0');
    expect(matrixText).toContain('"24"');
    expect(matrixText).toContain('"26"');

    const publish = byFile.get('publish.yml');
    expect(JSON.stringify(publish?.parsed.on)).toContain('release');
    // Publication must not happen on ordinary pushes.
    expect(JSON.stringify(publish?.parsed.on)).not.toContain('push');
  });

  it('passes the checker’s own ci/workflow-safety rule', async () => {
    const rule = RULES.find((candidate) => candidate.id === 'ci/workflow-safety');
    expect(rule).toBeDefined();
    const { ProjectContext } = await import('../src/context.js');
    const result = await rule?.evaluate(new ProjectContext(repositoryRoot));
    expect(result?.status, JSON.stringify(result?.findings)).toBe('PASS');
  });

  it('passes the checker’s own ci/workflow-present rule', async () => {
    const rule = RULES.find((candidate) => candidate.id === 'ci/workflow-present');
    const { ProjectContext } = await import('../src/context.js');
    const result = await rule?.evaluate(new ProjectContext(repositoryRoot));
    expect(result?.status, JSON.stringify(result?.findings)).toBe('PASS');
  });
});

describe('repository automation files', () => {
  it('has a valid Dependabot configuration covering npm and actions', async () => {
    const content = await readFile(path.join(repositoryRoot, '.github/dependabot.yml'), 'utf8');
    const parsed = parseYaml(content) as { version: number; updates: Array<{ 'package-ecosystem': string }> };
    expect(parsed.version).toBe(2);
    expect(parsed.updates.map((update) => update['package-ecosystem'])).toEqual(
      expect.arrayContaining(['npm', 'github-actions']),
    );
  });

  it('has issue and pull request templates', async () => {
    const { access } = await import('node:fs/promises');
    for (const file of [
      '.github/PULL_REQUEST_TEMPLATE.md',
      '.github/ISSUE_TEMPLATE/bug_report.yml',
      '.github/ISSUE_TEMPLATE/config.yml',
    ]) {
      await expect(access(path.join(repositoryRoot, file)), file).resolves.toBeUndefined();
    }
  });
});
