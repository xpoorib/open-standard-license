import { describe, expect, it } from 'vitest';

import { RULE_IDS, checkProject, checkRule } from '../src/validator.js';
import { UNLICENSE_TEXT } from '../src/unlicense.js';
import type { ComplianceReport, RuleResult } from '../src/types.js';
import {
  VALID_MANIFEST,
  createTempProject,
  writeCompliantProject,
} from './helpers.js';

function rule(report: ComplianceReport, id: string): RuleResult {
  const found = report.rules.find((candidate) => candidate.id === id);
  if (found === undefined) {
    throw new Error(`Rule ${id} not found in report`);
  }
  return found;
}

describe('checkProject — compliant fixture', () => {
  it('passes every mandatory rule on a fully compliant project', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      const report = await checkProject({ root: project.root, strict: true });
      expect(report.summary.status).toBe('PASS');
      expect(report.summary.fail).toBe(0);
      expect(report.summary.warning).toBe(0);
      expect(report.summary.exitCode).toBe(0);
      expect(report.rules).toHaveLength(RULE_IDS.length);
      expect(report.errors).toEqual([]);
    } finally {
      await project.cleanup();
    }
  });

  it('produces a deterministic, schema-conformant report', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      const now = () => new Date('2026-01-02T03:04:05.000Z');
      const report = await checkProject({ root: project.root, now });
      expect(report.schemaVersion).toBe('1.0');
      expect(report.generatedAt).toBe('2026-01-02T03:04:05.000Z');
      expect(report.root).toBe(project.root);
      expect(report.tool.name).toBe('open-standard-license');
      expect(report.summary.total).toBe(report.rules.length);
      for (const result of report.rules) {
        expect(['PASS', 'FAIL', 'WARNING', 'NOT_APPLICABLE']).toContain(result.status);
        expect(result.findings).toBeInstanceOf(Array);
        expect(result.docsAnchor.length).toBeGreaterThan(0);
      }
    } finally {
      await project.cleanup();
    }
  });
});

describe('checkProject — non-compliant fixtures', () => {
  it('fails when LICENSE is missing', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      const { rm } = await import('node:fs/promises');
      await rm(`${project.root}/LICENSE`);
      const report = await checkProject({ root: project.root });
      expect(report.summary.status).toBe('FAIL');
      expect(rule(report, 'license/file-present').status).toBe('FAIL');
      expect(rule(report, 'license/unlicense-text').status).toBe('NOT_APPLICABLE');
      expect(report.summary.exitCode).toBe(1);
    } finally {
      await project.cleanup();
    }
  });

  it('fails when the license is MIT instead of Unlicense', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project, {
        LICENSE: 'MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy...\n',
      });
      const report = await checkProject({ root: project.root });
      const result = rule(report, 'license/unlicense-text');
      expect(result.status).toBe('FAIL');
      expect(result.message).toContain('does not contain the complete Unlicense');
    } finally {
      await project.cleanup();
    }
  });

  it('fails when a placeholder throw is shipped as production code', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.write('src/billing.ts', `export function charge(amount: number): never {\n  throw new Error('not implemented');\n}\n`);
      const report = await checkProject({ root: project.root });
      const result = rule(report, 'placeholder/production-code');
      expect(result.status).toBe('FAIL');
      expect(result.findings.some((finding) => finding.file === 'src/billing.ts')).toBe(true);
      expect(report.summary.status).toBe('FAIL');
    } finally {
      await project.cleanup();
    }
  });

  it('fails when package.json is malformed', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project, { 'package.json': '{ "name": "x", ' });
      const report = await checkProject({ root: project.root });
      expect(rule(report, 'package/manifest-valid').status).toBe('FAIL');
      expect(rule(report, 'package/manifest-valid').message).toContain('cannot be parsed');
    } finally {
      await project.cleanup();
    }
  });

  it('fails when there is no CI workflow', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      const { rm } = await import('node:fs/promises');
      await rm(`${project.root}/.github`, { recursive: true, force: true });
      const report = await checkProject({ root: project.root });
      expect(rule(report, 'ci/workflow-present').status).toBe('FAIL');
    } finally {
      await project.cleanup();
    }
  });

  it('fails when no JavaScript or TypeScript sources exist', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      const { rm } = await import('node:fs/promises');
      await rm(`${project.root}/src`, { recursive: true, force: true });
      await rm(`${project.root}/dist`, { recursive: true, force: true });
      await project.write('notes.md', '# not code\n');
      const report = await checkProject({ root: project.root });
      expect(rule(report, 'source/javascript-or-typescript').status).toBe('FAIL');
    } finally {
      await project.cleanup();
    }
  });

  it('fails when exports point at files that do not exist', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      const { rm } = await import('node:fs/promises');
      await rm(`${project.root}/dist`, { recursive: true, force: true });
      const report = await checkProject({ root: project.root });
      const result = rule(report, 'package/exports-and-types');
      expect(result.status).toBe('FAIL');
      expect(result.findings.some((finding) => finding.code === 'PACKAGE_EXPORT_TARGET_MISSING')).toBe(true);
    } finally {
      await project.cleanup();
    }
  });

  it('fails on a local file: dependency in a publishable package', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.writeJson('package.json', {
        ...VALID_MANIFEST,
        dependencies: { helper: 'file:../helper' },
      });
      const report = await checkProject({ root: project.root });
      const result = rule(report, 'package/dependency-hygiene');
      expect(result.status).toBe('FAIL');
      expect(result.findings[0]?.code).toBe('DEPENDENCY_LOCAL_PATH');
    } finally {
      await project.cleanup();
    }
  });

  it('does not run an install script from the inspected project', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.writeJson('package.json', {
        ...VALID_MANIFEST,
        scripts: { postinstall: 'touch /tmp/osl-should-not-exist' },
      });
      const report = await checkProject({ root: project.root });
      expect(rule(report, 'package/dependency-hygiene').status).toBe('FAIL');
      const { access } = await import('node:fs/promises');
      await expect(access('/tmp/osl-should-not-exist')).rejects.toThrow();
    } finally {
      await project.cleanup();
    }
  });
});

describe('checkProject — warning and N/A semantics', () => {
  it('reports non-mandatory gaps as warnings without failing', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project, { 'README.md': '' });
      const report = await checkProject({ root: project.root });
      expect(rule(report, 'repository/readme').status).toBe('WARNING');
      expect(report.summary.status).toBe('WARNING');
      expect(report.summary.exitCode).toBe(0);
    } finally {
      await project.cleanup();
    }
  });

  it('--strict turns warnings into exit code 3 without changing status', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project, { 'README.md': '' });
      const report = await checkProject({ root: project.root, strict: true });
      expect(report.strict).toBe(true);
      expect(report.summary.status).toBe('WARNING');
      expect(report.summary.exitCode).toBe(3);
    } finally {
      await project.cleanup();
    }
  });

  it('marks packaging rules NOT_APPLICABLE for private projects', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.writeJson('package.json', { ...VALID_MANIFEST, private: true });
      const report = await checkProject({ root: project.root });
      expect(rule(report, 'package/exports-and-types').status).toBe('NOT_APPLICABLE');
      expect(rule(report, 'package/dependency-hygiene').status).toBe('NOT_APPLICABLE');
    } finally {
      await project.cleanup();
    }
  });

  it('does not fail a project for an explanatory marker mention in documentation', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project, {
        'README.md': '# Fixture\n\n## Installation\n\nnpm install fixture-package\n\n## License\n\nUnlicense.\n\n## Roadmap\n\nTODO: publish v2 with more examples.\n',
      });
      const report = await checkProject({ root: project.root });
      expect(rule(report, 'placeholder/production-code').status).toBe('PASS');
      expect(rule(report, 'placeholder/advisory-comments').status).toBe('WARNING');
      expect(report.summary.status).toBe('WARNING');
    } finally {
      await project.cleanup();
    }
  });
});

describe('checkProject — configuration', () => {
  it('applies an override that downgrades an advisory warning', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project, { 'README.md': '' });
      const report = await checkProject({
        root: project.root,
        config: { rules: { 'repository/readme': 'off' } },
      });
      expect(rule(report, 'repository/readme').status).toBe('NOT_APPLICABLE');
      expect(report.appliedConfig.overrides).toEqual({ 'repository/readme': 'off' });
      expect(report.appliedConfig.source).toBe('explicit');
    } finally {
      await project.cleanup();
    }
  });

  it('refuses to disable a mandatory rule and surfaces a configuration error', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      const report = await checkProject({
        root: project.root,
        config: { rules: { 'license/file-present': 'off' } },
      });
      expect(rule(report, 'license/file-present').status).toBe('PASS');
      expect(report.errors.join('\n')).toContain('cannot be set to "off"');
    } finally {
      await project.cleanup();
    }
  });

  it('applies exclude globs to every scan', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      // A placeholder in a generated file that the project excludes on purpose.
      await project.write('src/generated/client.ts', "export function generated() {\n  throw new Error('not implemented');\n}\n");
      const withoutExclude = await checkProject({ root: project.root });
      expect(rule(withoutExclude, 'placeholder/production-code').status).toBe('FAIL');

      const withExclude = await checkProject({
        root: project.root,
        config: { exclude: ['src/generated/**'] },
      });
      expect(rule(withExclude, 'placeholder/production-code').status).toBe('PASS');
      expect(withExclude.appliedConfig.exclude).toEqual(['src/generated/**']);
    } finally {
      await project.cleanup();
    }
  });

  it('applies include globs as a narrowing filter, never a widening one', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.write('lib/shipped.ts', "export function shipped() {\n  throw new Error('not implemented');\n}\n");
      const narrowed = await checkProject({
        root: project.root,
        config: { include: ['lib/**'] },
      });
      const result = rule(narrowed, 'placeholder/production-code');
      expect(result.status).toBe('FAIL');
      expect(result.findings.map((finding) => finding.file)).toEqual(['lib/shipped.ts']);

      // An include glob must not make a rule read files outside its remit:
      // the workflow rule still only looks at .github/workflows.
      const workflows = rule(narrowed, 'ci/workflow-present');
      expect(workflows.status).toBe('PASS');
    } finally {
      await project.cleanup();
    }
  });

  it('loads configuration from osl.config.json', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.writeJson('osl.config.json', { rules: { 'repository/readme': 'fail' } });
      const report = await checkProject({ root: project.root });
      expect(report.appliedConfig.source).toBe('osl.config.json');
    } finally {
      await project.cleanup();
    }
  });

  it('reports malformed configuration instead of throwing', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.write('osl.config.json', '{ nope');
      const report = await checkProject({ root: project.root });
      expect(report.errors.length).toBeGreaterThan(0);
      expect(report.errors.join(' ')).toContain('Invalid JSON');
    } finally {
      await project.cleanup();
    }
  });

  it('rejects unknown rule ids with a warning', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      const report = await checkProject({
        root: project.root,
        config: { rules: { 'made-up/rule': 'off' } },
      });
      expect(report.errors.join(' ')).toContain('Unknown rule id');
    } finally {
      await project.cleanup();
    }
  });
});

describe('checkProject — input validation', () => {
  it('rejects a missing root with a typed error', async () => {
    await expect(checkProject({ root: '/definitely/not/a/real/directory' })).rejects.toMatchObject({
      name: 'ProjectRootError',
      code: 'missing',
    });
  });

  it('rejects a file used as root', async () => {
    const project = await createTempProject();
    try {
      await project.write('file.txt', 'x');
      await expect(checkProject({ root: `${project.root}/file.txt` })).rejects.toMatchObject({
        name: 'ProjectRootError',
        code: 'not_a_directory',
      });
    } finally {
      await project.cleanup();
    }
  });

  it('rejects non-object options', async () => {
    await expect(checkProject('nope' as unknown as never)).rejects.toThrow(TypeError);
  });

  it('checks a single rule by id', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      const result = await checkRule('license/file-present', { root: project.root });
      expect(result.status).toBe('PASS');
      await expect(checkRule('does/not-exist', { root: project.root })).rejects.toThrow('Unknown rule');
    } finally {
      await project.cleanup();
    }
  });
});

describe('checkProject — edge cases', () => {
  it('handles an empty directory without crashing', async () => {
    const project = await createTempProject();
    try {
      const report = await checkProject({ root: project.root });
      expect(report.summary.status).toBe('FAIL');
      expect(report.rules.every((result) => result.message.length > 0)).toBe(true);
    } finally {
      await project.cleanup();
    }
  });

  it('handles a repository with only a license', async () => {
    const project = await createTempProject();
    try {
      await project.write('LICENSE', UNLICENSE_TEXT);
      const report = await checkProject({ root: project.root });
      expect(rule(report, 'license/unlicense-text').status).toBe('PASS');
      expect(rule(report, 'package/manifest-valid').status).toBe('FAIL');
    } finally {
      await project.cleanup();
    }
  });

  it('does not read source files above the size limit', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.write('src/huge.ts', `export const data = ${'1'.repeat(3 * 1024 * 1024)};\n`);
      const report = await checkProject({ root: project.root });
      const result = rule(report, 'placeholder/production-code');
      expect(result.findings.some((finding) => finding.code === 'SOURCE_TOO_LARGE')).toBe(true);
    } finally {
      await project.cleanup();
    }
  });
});
