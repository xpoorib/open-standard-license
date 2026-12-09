import { execFile } from 'node:child_process';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Vitest global setup.
 *
 * The repository checks itself, and that check verifies that the package's
 * declared `exports` point at files that exist. On a fresh clone `dist/` is
 * absent, so `npm test` builds the package once before the suite runs. Tests
 * must be meaningful without a prior manual build; silently skipping the
 * self-check would be the kind of misleading result OSL forbids.
 */
export async function setup(): Promise<void> {
  const marker = path.join(repositoryRoot, 'dist/types/index.d.ts');
  const present = await access(marker).then(
    () => true,
    () => false,
  );
  if (present) {
    return;
  }
  await execFileAsync(
    process.execPath,
    [path.join(repositoryRoot, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.build.types.json'],
    { cwd: repositoryRoot },
  );
  await execFileAsync(
    process.execPath,
    [path.join(repositoryRoot, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.build.esm.json'],
    { cwd: repositoryRoot },
  );
  await execFileAsync(
    process.execPath,
    [path.join(repositoryRoot, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.build.cjs.json'],
    { cwd: repositoryRoot },
  );
  await execFileAsync(process.execPath, [path.join(repositoryRoot, 'scripts/postbuild.mjs')], {
    cwd: repositoryRoot,
  });
}
