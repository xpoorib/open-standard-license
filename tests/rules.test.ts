import { describe, expect, it } from 'vitest';

import { RULES, classifySpecifier, findRule, ruleDescriptors } from '../src/rules.js';
import { RULE_IDS } from '../src/validator.js';
import { UNLICENSE_TEXT } from '../src/unlicense.js';
import { createTempProject, writeCompliantProject } from './helpers.js';

describe('rule catalogue invariants', () => {
  it('has unique, stable identifiers', () => {
    const ids = RULES.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([...RULE_IDS]);
  });

  it('documents every rule in docs/RULES.md under its anchor', async () => {
    const fs = await import('node:fs/promises');
    const rulesDoc = await fs.readFile(new URL('../docs/RULES.md', import.meta.url), 'utf8');
    for (const rule of RULES) {
      expect(rulesDoc, `missing documentation for ${rule.id}`).toContain(`### ${rule.id}`);
      expect(rulesDoc).toContain(rule.docsAnchor);
    }
  });

  it('assigns every rule to a documented OBS requirement', () => {
    for (const rule of RULES) {
      expect(['OBS-001', 'OBS-002', 'OBS-003', 'OBS-004']).toContain(rule.obs);
      expect(rule.summary.length).toBeGreaterThan(20);
      expect(rule.title.length).toBeGreaterThan(5);
    }
  });

  it('keeps exactly the four OBS requirements represented', () => {
    const represented = new Set(RULES.map((rule) => rule.obs));
    expect([...represented].sort()).toEqual(['OBS-001', 'OBS-002', 'OBS-003', 'OBS-004']);
  });

  it('exposes immutable descriptors without evaluation functions', () => {
    const descriptors = ruleDescriptors();
    expect(descriptors).toHaveLength(RULES.length);
    for (const descriptor of descriptors) {
      expect('evaluate' in descriptor).toBe(false);
    }
  });

  it('looks up rules by id', () => {
    expect(findRule('license/file-present')?.obs).toBe('OBS-003');
    expect(findRule('nope/nope')).toBeUndefined();
  });

  it('marks packaging and repository-advisory rules overridable, and core rules not', () => {
    const overridable = RULES.filter((rule) => rule.overridable).map((rule) => rule.id).sort();
    expect(overridable).toEqual(['repository/ignore-and-secrets', 'repository/readme']);
  });
});

describe('license/disclaimer honesty', () => {
  it('does not claim OSL replaces legal advice', async () => {
    const fs = await import('node:fs/promises');
    const docs = await Promise.all(
      ['README.md', 'docs/STANDARD.md', 'docs/FAQ.md'].map(async (file) =>
        fs.readFile(new URL(`../${file}`, import.meta.url), 'utf8'),
      ),
    );
    const combined = docs.join('\n').toLowerCase();
    expect(combined).toContain('not legal advice');
    expect(combined).not.toContain('guarantees enforceability');
  });
});

describe('classifySpecifier', () => {
  it.each([
    ['^1.2.3', 'registry'],
    ['~2.0.0', 'registry'],
    ['latest', 'registry'],
    ['npm:other-package@^1.0.0', 'registry'],
    ['file:../local', 'local'],
    ['./relative', 'local'],
    ['../sibling', 'local'],
    ['/absolute/path', 'local'],
    ['C:\\absolute', 'local'],
    ['~/home', 'local'],
    ['workspace:*', 'remote'],
    ['github:user/repo', 'remote'],
    ['git+ssh://git@github.com/u/r.git', 'remote'],
    ['https://registry.example.com/pkg.tgz', 'remote'],
    ['http://insecure.example.com/pkg.tgz', 'insecure-url'],
    ['www.example.com/pkg.tgz', 'insecure-url'],
    ['ftp://example.com/pkg.tgz', 'insecure-url'],
  ])('classifies %j as %s', (spec, expected) => {
    expect(classifySpecifier(spec)).toBe(expected);
  });
});

describe('individual rule behaviour', () => {
  it('license/file-present accepts every documented filename', async () => {
    for (const name of ['LICENSE', 'LICENSE.md', 'UNLICENSE', 'COPYING']) {
      const project = await createTempProject();
      try {
        await writeCompliantProject(project);
        const { rm } = await import('node:fs/promises');
        await rm(`${project.root}/LICENSE`);
        await project.write(name, UNLICENSE_TEXT);
        const result = await findRule('license/file-present')?.evaluate(
          new (await import('../src/context.js')).ProjectContext(project.root),
        );
        expect(result?.status, name).toBe('PASS');
      } finally {
        await project.cleanup();
      }
    }
  });

  it('package/manifest-valid rejects an invalid npm name', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.writeJson('package.json', {
        name: 'Bad Name!',
        version: '1.0.0',
        description: 'x',
        license: 'Unlicense',
      });
      const result = await findRule('package/manifest-valid')?.evaluate(
        new (await import('../src/context.js')).ProjectContext(project.root),
      );
      expect(result?.status).toBe('FAIL');
      expect((result?.findings ?? []).some((finding) => finding.code === 'PACKAGE_NAME_INVALID')).toBe(true);
    } finally {
      await project.cleanup();
    }
  });

  it('ci/workflow-safety flags unpinned actions and missing permissions', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.write(
        '.github/workflows/bad.yml',
        `name: Bad\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: echo hi\n`,
      );
      const result = await findRule('ci/workflow-safety')?.evaluate(
        new (await import('../src/context.js')).ProjectContext(project.root),
      );
      expect(result?.status).toBe('FAIL');
      const codes = (result?.findings ?? []).map((finding) => finding.code);
      expect(codes).toContain('CI_UNPINNED_ACTION');
      expect(codes).toContain('CI_PERMISSIONS_MISSING');
    } finally {
      await project.cleanup();
    }
  });

  it('ci/workflow-safety flags pull_request_target + checkout', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.write(
        '.github/workflows/unsafe.yml',
        `name: Unsafe\non: pull_request_target\npermissions:\n  contents: read\njobs:\n  x:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n`,
      );
      const result = await findRule('ci/workflow-safety')?.evaluate(
        new (await import('../src/context.js')).ProjectContext(project.root),
      );
      expect(result?.status).toBe('FAIL');
      expect((result?.findings ?? []).some((finding) => finding.code === 'CI_PULL_REQUEST_TARGET_CHECKOUT')).toBe(true);
    } finally {
      await project.cleanup();
    }
  });

  it('ci/workflow-safety catches injection inside multi-line run blocks', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.write(
        '.github/workflows/inject.yml',
        [
          'name: Inject',
          'on: [issues]',
          'permissions:',
          '  contents: read',
          'jobs:',
          '  x:',
          '    runs-on: ubuntu-latest',
          '    steps:',
          '      - run: |',
          '          echo "processing"',
          '          echo "${{ github.event.issue.title }}"',
          '',
        ].join('\n'),
      );
      const result = await findRule('ci/workflow-safety')?.evaluate(
        new (await import('../src/context.js')).ProjectContext(project.root),
      );
      expect(result?.status).toBe('FAIL');
      const injection = (result?.findings ?? []).find((finding) => finding.code === 'CI_SCRIPT_INJECTION');
      expect(injection?.line).toBe(11);
    } finally {
      await project.cleanup();
    }
  });

  it('ci/workflow-safety accepts event data passed through env', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.write(
        '.github/workflows/safe.yml',
        [
          'name: Safe',
          'on: [issues]',
          'permissions:',
          '  contents: read',
          'jobs:',
          '  x:',
          '    runs-on: ubuntu-latest',
          '    env:',
          '      TITLE: ${{ github.event.issue.title }}',
          '    steps:',
          '      - run: |',
          '          printf "%s\\n" "$TITLE"',
          '',
        ].join('\n'),
      );
      const result = await findRule('ci/workflow-safety')?.evaluate(
        new (await import('../src/context.js')).ProjectContext(project.root),
      );
      expect(result?.status).toBe('PASS');
    } finally {
      await project.cleanup();
    }
  });

  it('ci/workflow-safety flags a string workflow input used in run:', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.write(
        '.github/workflows/reusable.yml',
        [
          'name: Reusable',
          'on:',
          '  workflow_call:',
          '    inputs:',
          '      build-command:',
          '        type: string',
          'permissions:',
          '  contents: read',
          'jobs:',
          '  x:',
          '    runs-on: ubuntu-latest',
          '    steps:',
          '      - run: ${{ inputs.build-command }}',
          '',
        ].join('\n'),
      );
      const result = await findRule('ci/workflow-safety')?.evaluate(
        new (await import('../src/context.js')).ProjectContext(project.root),
      );
      expect(result?.status).toBe('FAIL');
      expect((result?.findings ?? []).some((finding) => finding.code === 'CI_SCRIPT_INJECTION')).toBe(true);
    } finally {
      await project.cleanup();
    }
  });

  it('license/source-headers warns on a conflicting SPDX header', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.write('src/extra.ts', '// SPDX-License-Identifier: MIT\nexport const extra = 1;\n');
      const result = await findRule('license/source-headers')?.evaluate(
        new (await import('../src/context.js')).ProjectContext(project.root),
      );
      expect(result?.status).toBe('WARNING');
    } finally {
      await project.cleanup();
    }
  });

  it('repository/ignore-and-secrets warns when .env is committed', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.write('.env', 'API_KEY=supersecret\n');
      const result = await findRule('repository/ignore-and-secrets')?.evaluate(
        new (await import('../src/context.js')).ProjectContext(project.root),
      );
      expect(result?.status).toBe('WARNING');
      expect((result?.findings ?? []).some((finding) => finding.code === 'SECRET_FILE_COMMITTED')).toBe(true);
    } finally {
      await project.cleanup();
    }
  });
});
