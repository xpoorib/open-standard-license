import { symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  FileLimitError,
  UnsafePathError,
  checkSymlinks,
  expandBraces,
  globToRegExp,
  parseJsonSafe,
  readTextFileSafe,
  resolveInsideRoot,
  walkProject,
} from '../src/fsutil.js';
import { createTempProject } from './helpers.js';

describe('resolveInsideRoot', () => {
  it('resolves normal relative paths', () => {
    const root = path.resolve('/tmp/project');
    expect(resolveInsideRoot(root, 'src/index.ts')).toBe(path.join(root, 'src/index.ts'));
    expect(resolveInsideRoot(root, './docs/../README.md')).toBe(path.join(root, 'README.md'));
  });

  it.each([
    '../etc/passwd',
    'src/../../outside.txt',
    '/etc/passwd',
    '/tmp/project-evil/file',
    '',
    'src/\0/index.ts',
  ])('rejects traversal or absolute path %j', (candidate) => {
    expect(() => resolveInsideRoot('/tmp/project', candidate)).toThrow(UnsafePathError);
  });

  it('rejects the root itself', () => {
    expect(() => resolveInsideRoot('/tmp/project', '.')).toThrow(UnsafePathError);
  });
});

describe('readTextFileSafe', () => {
  it('reads a file inside the root', async () => {
    const project = await createTempProject();
    try {
      await project.write('hello.txt', 'world');
      const result = await readTextFileSafe(project.root, 'hello.txt');
      expect(result).toMatchObject({ ok: true, content: 'world', size: 5 });
    } finally {
      await project.cleanup();
    }
  });

  it('refuses to read through a symlink that escapes the root', async () => {
    const project = await createTempProject();
    const outside = await createTempProject();
    try {
      await outside.write('secret.txt', 'do not read me');
      await symlink(path.join(outside.root, 'secret.txt'), path.join(project.root, 'link.txt'));
      const result = await readTextFileSafe(project.root, 'link.txt');
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe('unsafe');
      }
    } finally {
      await project.cleanup();
      await outside.cleanup();
    }
  });

  it('refuses oversized files without reading them into memory', async () => {
    const project = await createTempProject();
    try {
      await project.write('big.txt', 'x'.repeat(2048));
      const result = await readTextFileSafe(project.root, 'big.txt', { maxBytes: 1024 });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe('too_large');
        expect(result.size).toBe(2048);
      }
    } finally {
      await project.cleanup();
    }
  });

  it('reports missing files instead of throwing', async () => {
    const project = await createTempProject();
    try {
      const result = await readTextFileSafe(project.root, 'nope.txt');
      expect(result).toMatchObject({ ok: false, reason: 'missing' });
    } finally {
      await project.cleanup();
    }
  });

  it('reports a directory as not_a_file', async () => {
    const project = await createTempProject();
    try {
      await project.write('dir/file.txt', 'x');
      const result = await readTextFileSafe(project.root, 'dir');
      expect(result).toMatchObject({ ok: false, reason: 'not_a_file' });
    } finally {
      await project.cleanup();
    }
  });
});

describe('checkSymlinks', () => {
  it('flags escaping symlinks but reports root paths as safe', async () => {
    const project = await createTempProject();
    try {
      await project.write('inside.txt', 'x');
      const safe = await checkSymlinks(project.root, 'inside.txt');
      expect(safe.hasSymlink).toBe(false);
      expect(safe.escapesRoot).toBe(false);

      await symlink('/etc', path.join(project.root, 'etc-link'));
      const escaping = await checkSymlinks(project.root, 'etc-link/hosts');
      expect(escaping.hasSymlink).toBe(true);
      expect(escaping.escapesRoot).toBe(true);
    } finally {
      await project.cleanup();
    }
  });
});

describe('walkProject', () => {
  it('ignores default directories and does not follow symlinks', async () => {
    const project = await createTempProject();
    try {
      await project.write('src/a.ts', 'export const a = 1;');
      await project.write('node_modules/dep/index.js', 'module.exports = 1;');
      await project.write('dist/out.js', 'console.log(1);');
      await project.write('.git/config', 'nope');
      const outside = await createTempProject();
      try {
        await outside.write('x.js', 'nope');
        await symlink(path.join(outside.root, 'x.js'), path.join(project.root, 'linked.js'));
      } finally {
        await outside.cleanup();
      }
      const result = await walkProject(project.root);
      const paths = result.files.map((file) => file.path).sort();
      expect(paths).toContain('src/a.ts');
      expect(paths.some((file) => file.startsWith('node_modules/'))).toBe(false);
      expect(paths.some((file) => file.startsWith('dist/'))).toBe(false);
      expect(paths).not.toContain('linked.js');
      expect(result.skippedSymlinks).toContain('linked.js');
    } finally {
      await project.cleanup();
    }
  });

  it('applies include and exclude globs', async () => {
    const project = await createTempProject();
    try {
      await project.write('src/a.ts', 'x');
      await project.write('src/a.test.ts', 'x');
      await project.write('src/b.js', 'x');
      await project.write('docs/readme.md', 'x');
      const result = await walkProject(project.root, {
        include: ['**/*.{ts,js}'],
        exclude: ['**/*.test.ts'],
      });
      expect(result.files.map((file) => file.path).sort()).toEqual(['src/a.ts', 'src/b.js']);
    } finally {
      await project.cleanup();
    }
  });

  it('stops at the file limit instead of scanning without bound', async () => {
    const project = await createTempProject();
    try {
      for (let index = 0; index < 5; index += 1) {
        await project.write(`file-${index}.txt`, 'x');
      }
      const result = await walkProject(project.root, { maxFiles: 3 });
      expect(result.files).toHaveLength(3);
      expect(result.truncated).toBe(true);
    } finally {
      await project.cleanup();
    }
  });

  it('exports FileLimitError for callers that prefer exceptions', () => {
    expect(new FileLimitError(10).message).toContain('10');
  });
});

describe('parseJsonSafe', () => {
  it('parses valid JSON', () => {
    expect(parseJsonSafe('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
  });

  it('reports line and column for malformed JSON', () => {
    const result = parseJsonSafe('{\n  "a": ,\n}');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.line).toBe(2);
      expect(result.column).toBeGreaterThan(0);
      expect(result.message.length).toBeGreaterThan(0);
    }
  });

  it('does not throw on pathological input', () => {
    expect(() => parseJsonSafe('{'.repeat(1000))).not.toThrow();
  });
});

describe('glob support', () => {
  it('expands brace alternations including nested braces', () => {
    expect(expandBraces('**/*.{ts,tsx}')).toEqual(['**/*.ts', '**/*.tsx']);
    expect(expandBraces('*.{js,{m,c}js}')).toEqual(['*.js', '*.mjs', '*.cjs']);
    expect(expandBraces('no-braces')).toEqual(['no-braces']);
    expect(expandBraces('unbalanced{')).toEqual(['unbalanced{']);
  });

  it('escapes regex metacharacters in literals', () => {
    const matcher = globToRegExp('a+b(1).ts');
    expect(matcher.test('a+b(1).ts')).toBe(true);
    expect(matcher.test('aab1.ts')).toBe(false);
  });

  it('matches nested paths with ** and single segments with *', () => {
    expect(globToRegExp('**/*.ts').test('a/b/c.ts')).toBe(true);
    expect(globToRegExp('**/*.ts').test('c.ts')).toBe(true);
    expect(globToRegExp('*.ts').test('a/c.ts')).toBe(false);
    expect(globToRegExp('src/?a.ts').test('src/ba.ts')).toBe(true);
  });
});

describe('no arbitrary execution', () => {
  it('never calls child_process or eval in the library surface', async () => {
    const fs = await import('node:fs/promises');
    const source = await fs.readFile(new URL('../src/fsutil.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/child_process|execSync|spawnSync|\beval\(|new Function\(/);
    void vi;
  });
});

describe('directory entries are ordered deterministically', () => {
  it('returns sorted output for identical trees', async () => {
    const project = await createTempProject();
    try {
      await project.write('b.txt', 'b');
      await project.write('a.txt', 'a');
      await project.write('c/d.txt', 'd');
      const first = await walkProject(project.root);
      const second = await walkProject(project.root);
      expect(first.files.map((file) => file.path)).toEqual(second.files.map((file) => file.path));
      expect(first.files[0]?.path).toBe('a.txt');
    } finally {
      await project.cleanup();
    }
  });
});

it('writeFile from fs/promises is available for fixtures', async () => {
  const project = await createTempProject();
  try {
    await writeFile(path.join(project.root, 'direct.txt'), 'ok');
    expect((await readTextFileSafe(project.root, 'direct.txt')).ok).toBe(true);
  } finally {
    await project.cleanup();
  }
});
