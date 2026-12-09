#!/usr/bin/env node
/**
 * Post-build step for the dual ESM/CommonJS package.
 *
 * TypeScript emits `.js` files into `dist/esm` and `dist/cjs`. The package root
 * declares `"type": "module"`, so CommonJS output needs its own nested
 * `package.json` marker (`"type": "commonjs"`). ESM gets an explicit marker too,
 * so the folders remain valid if the root `type` ever changes.
 *
 * The script also verifies that every artefact the published `exports` map
 * promises actually exists, and fails the build if not. A build that silently
 * omits a promised file is exactly the failure OSL exists to prevent.
 *
 * @packageDocumentation
 */

import { access, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function exists(relativePath) {
  try {
    await access(path.join(root, relativePath));
    return true;
  } catch {
    return false;
  }
}

/** Collect every string value under `exports` that starts with "./". */
function collectTargets(value, into) {
  if (typeof value === 'string') {
    if (value.startsWith('./')) {
      into.push(value);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      collectTargets(entry, into);
    }
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const entry of Object.values(value)) {
      collectTargets(entry, into);
    }
  }
}

async function main() {
  const manifestText = await readFile(path.join(root, 'package.json'), 'utf8');
  const manifest = JSON.parse(manifestText);

  await writeFile(path.join(root, 'dist/esm/package.json'), '{"type":"module"}\n', 'utf8');
  await writeFile(path.join(root, 'dist/cjs/package.json'), '{"type":"commonjs"}\n', 'utf8');

  const targets = [];
  collectTargets(manifest.exports, targets);
  if (typeof manifest.bin === 'string') {
    targets.push(manifest.bin);
  } else if (manifest.bin !== null && typeof manifest.bin === 'object') {
    for (const value of Object.values(manifest.bin)) {
      if (typeof value === 'string') {
        targets.push(value);
      }
    }
  }
  if (typeof manifest.main === 'string') {
    targets.push(manifest.main);
  }
  if (typeof manifest.module === 'string') {
    targets.push(manifest.module);
  }
  if (typeof manifest.types === 'string') {
    targets.push(manifest.types);
  }

  const missing = [];
  for (const target of new Set(targets)) {
    if (!(await exists(target))) {
      missing.push(target);
    }
  }

  if (missing.length > 0) {
    console.error('postbuild: the following declared artefacts are missing:');
    for (const target of missing) {
      console.error(`  - ${target}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log(`postbuild: wrote dist type markers and verified ${new Set(targets).size} declared artefacts.`);
}

await main();
