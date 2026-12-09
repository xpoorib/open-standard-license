import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { UNLICENSE_TEXT } from '../src/unlicense.js';

export interface TempProject {
  root: string;
  write(relativePath: string, content: string): Promise<void>;
  writeJson(relativePath: string, value: unknown): Promise<void>;
  cleanup(): Promise<void>;
}

/** Create a throwaway project directory that is removed after the test. */
export async function createTempProject(): Promise<TempProject> {
  const root = await mkdtemp(path.join(tmpdir(), 'osl-test-'));
  const write = async (relativePath: string, content: string): Promise<void> => {
    const absolute = path.join(root, relativePath);
    await mkdir(path.dirname(absolute), { recursive: true });
    await writeFile(absolute, content, 'utf8');
  };
  return {
    root,
    write,
    async writeJson(relativePath, value) {
      await write(relativePath, `${JSON.stringify(value, null, 2)}\n`);
    },
    async cleanup() {
      await rm(root, { recursive: true, force: true });
    },
  };
}

export const VALID_MANIFEST = {
  name: 'fixture-package',
  version: '1.2.3',
  description: 'A fixture package used by the OSL test suite.',
  license: 'Unlicense',
  type: 'module',
  main: './dist/index.cjs',
  module: './dist/index.js',
  types: './dist/index.d.ts',
  exports: {
    '.': {
      types: './dist/index.d.ts',
      import: './dist/index.js',
      require: './dist/index.cjs',
    },
  },
  engines: { node: '>=22.12.0' },
};

export const TSCONFIG = {
  compilerOptions: {
    target: 'ES2022',
    module: 'NodeNext',
    moduleResolution: 'NodeNext',
    strict: true,
    outDir: './dist',
  },
  include: ['src/**/*.ts'],
};

/** Files a fully compliant fixture needs, relative path → content. */
export async function writeCompliantProject(
  project: TempProject,
  overrides: Record<string, string> = {},
): Promise<void> {
  const files: Record<string, string | object> = {
    'package.json': VALID_MANIFEST,
    'tsconfig.json': TSCONFIG,
    LICENSE: UNLICENSE_TEXT,
    'README.md':
      '# Fixture package\n\n## Installation\n\n```sh\nnpm install fixture-package\n```\n\n## License\n\nReleased under the Unlicense (public domain).\n',
    '.gitignore': 'node_modules/\ndist/\ncoverage/\n.env\n',
    'dist/index.js': "export function add(left, right) {\n  return left + right;\n}\n",
    'dist/index.cjs': '"use strict";\nfunction add(l, r) { return l + r; }\nmodule.exports = { add };\n',
    'dist/index.d.ts': 'export declare function add(left: number, right: number): number;\n',
    'src/index.ts': `/**
 * Add two numbers.
 */
export function add(left: number, right: number): number {
  return left + right;
}
`,
    '.github/workflows/compliance.yml': `name: Compliance
on:
  push:
    branches: [main]
  pull_request:
permissions:
  contents: read
jobs:
  compliance:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 24
      - run: npm ci
      - run: npx -y open-standard-license@^1 check --strict --format json --output osl-report.json
`,
  };
  for (const [relative, content] of Object.entries(files)) {
    if (typeof content === 'string') {
      await project.write(relative, overrides[relative] ?? content);
    } else {
      await project.write(relative, overrides[relative] ?? `${JSON.stringify(content, null, 2)}\n`);
    }
  }
  for (const [relative, content] of Object.entries(overrides)) {
    if (!(relative in files)) {
      await project.write(relative, content);
    }
  }
}
