import { describe, expect, it } from 'vitest';

import { ProjectContext } from '../src/context.js';
import { parseConfigText, validateConfig } from '../src/config.js';
import { stripJsonComments } from '../src/jsonc.js';
import { createTempProject, writeCompliantProject } from './helpers.js';

describe('ProjectContext', () => {
  it('detects the npm package manager', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.write('package-lock.json', '{}');
      const context = new ProjectContext(project.root);
      const info = await context.packageManager();
      expect(info.name).toBe('npm');
      expect(info.lockfiles).toContain('package-lock.json');
      expect(info.isWorkspaceRoot).toBe(false);
    } finally {
      await project.cleanup();
    }
  });

  it('detects workspace roots', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      await project.writeJson('package.json', {
        name: 'root',
        version: '1.0.0',
        private: true,
        workspaces: ['packages/*'],
      });
      const context = new ProjectContext(project.root);
      const info = await context.packageManager();
      expect(info.isWorkspaceRoot).toBe(true);
      expect(await context.isPublishablePackage()).toBe(false);
    } finally {
      await project.cleanup();
    }
  });

  it('reads tsconfig through the JSONC parser', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project, {
        'tsconfig.json': `{
  // a comment
  "compilerOptions": {
    /* block */
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
  },
  "include": ["src/**/*.ts",],
}
`,
      });
      const context = new ProjectContext(project.root);
      const state = await context.tsconfig();
      expect(state.status).toBe('valid');
    } finally {
      await project.cleanup();
    }
  });

  it('caches reads within a context instance', async () => {
    const project = await createTempProject();
    try {
      await writeCompliantProject(project);
      const context = new ProjectContext(project.root);
      const first = await context.packageJson();
      const second = await context.packageJson();
      expect(first).toBe(second);
    } finally {
      await project.cleanup();
    }
  });

  it('finds a lowercase readme', async () => {
    const project = await createTempProject();
    try {
      await project.write('readme.md', '# hi\n');
      const context = new ProjectContext(project.root);
      expect(await context.readmeFile()).toBe('readme.md');
    } finally {
      await project.cleanup();
    }
  });
});

describe('stripJsonComments', () => {
  it('removes comments and trailing commas without touching strings', () => {
    const input = `{
  // comment
  "a": "http://example.com//x",
  "b": [1, 2, 3,],
  /* block */
  "c": true,
}`;
    const output = stripJsonComments(input);
    expect(JSON.parse(output)).toEqual({ a: 'http://example.com//x', b: [1, 2, 3], c: true });
  });

  it('handles escaped quotes inside strings', () => {
    const output = stripJsonComments('{"a": "he said \\"hi\\" // not a comment"}');
    expect(JSON.parse(output)).toEqual({ a: 'he said "hi" // not a comment' });
  });

  it('handles a BOM', () => {
    expect(JSON.parse(stripJsonComments('\uFEFF{"a":1}'))).toEqual({ a: 1 });
  });
});

describe('configuration validation', () => {
  const known = ['rule/a', 'rule/b'];

  it('accepts a valid configuration', () => {
    const result = validateConfig(
      { include: ['src/**'], exclude: ['**/*.test.ts'], rules: { 'rule/a': 'warn' } },
      'explicit',
      known,
    );
    expect(result.errors).toEqual([]);
    expect(result.config.rules).toEqual({ 'rule/a': 'warn' });
  });

  it('rejects non-object configuration', () => {
    for (const value of [null, [], 'text', 42]) {
      expect(validateConfig(value, 'explicit', known).errors.length).toBeGreaterThan(0);
    }
  });

  it('rejects invalid override values', () => {
    expect(validateConfig({ rules: { 'rule/a': 'nope' } }, 'explicit', known).errors).toHaveLength(1);
  });

  it('warns about unknown keys and rule ids without failing', () => {
    const result = validateConfig({ extra: true, rules: { 'unknown/rule': 'off' } }, 'explicit', known);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toHaveLength(2);
  });

  it('rejects glob arrays with non-string entries', () => {
    expect(validateConfig({ include: ['a', 1] }, 'explicit', known).errors.length).toBeGreaterThan(0);
  });

  it('parses configuration text and reports JSON errors', () => {
    expect(parseConfigText('{ nope', 'explicit', known).errors[0]).toContain('Invalid JSON');
    expect(parseConfigText('{"rules":{"rule/a":"off"}}', 'explicit', known).config.rules).toEqual({ 'rule/a': 'off' });
  });
});
