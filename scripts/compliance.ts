#!/usr/bin/env node
/**
 * This repository's own compliance run.
 *
 * It executes the same engine consumers use, against this repository, and
 * writes:
 *   - a human-readable summary to stdout;
 *   - `osl-report.json` (machine-readable, schema-validated in tests);
 *   - `osl-report.md` (for $GITHUB_STEP_SUMMARY or a PR comment).
 *
 * Usage:
 *   npm run compliance                 # all formats, default paths
 *   npm run compliance -- --strict     # warnings are failures
 *   npm run compliance -- --out dir    # write reports to a directory
 *   npm run compliance -- --format json --output - # single format to stdout
 *
 * Exit code is the report's exit code (0 pass, 1 fail, 2 usage/config, 3 strict
 * warnings), so CI fails exactly when the checker fails.
 *
 * Why CI runs this without --strict: the repository ships a deliberately
 * non-compliant example (`examples/non-compliant-project`) as a negative
 * fixture, and one supported rule reports its markers as advisory warnings.
 * Warnings therefore exist by design here and cannot be eliminated without
 * deleting the fixture that proves the checker detects them. Mandatory rules
 * still fail the build: a FAIL exits 1 with or without --strict. Repositories
 * that do not ship a broken fixture should run the checker with --strict, which
 * is what the documented integration recipes do.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { exitCodeFor, renderMarkdown, renderText } from '../src/reporter.js';
import { checkProject } from '../src/validator.js';
import type { ReportFormat } from '../src/types.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

interface ScriptOptions {
  strict: boolean;
  outputDirectory: string;
  format?: ReportFormat;
  output?: string;
}

function parseArguments(argv: readonly string[]): ScriptOptions {
  const options: ScriptOptions = { strict: false, outputDirectory: repositoryRoot };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? '';
    switch (argument) {
      case '--strict':
        options.strict = true;
        break;
      case '--out': {
        const value = argv[index + 1];
        if (value === undefined) {
          throw new Error('--out requires a directory');
        }
        options.outputDirectory = path.resolve(value);
        index += 1;
        break;
      }
      case '--format': {
        const value = argv[index + 1];
        if (value !== 'text' && value !== 'json' && value !== 'markdown') {
          throw new Error('--format must be text, json or markdown');
        }
        options.format = value;
        index += 1;
        break;
      }
      case '--output': {
        const value = argv[index + 1];
        if (value === undefined) {
          throw new Error('--output requires a path or "-"');
        }
        options.output = value;
        index += 1;
        break;
      }
      case '--help':
        process.stdout.write(
          'Usage: npm run compliance -- [--strict] [--out <dir>] [--format <text|json|markdown>] [--output <path|->]\n',
        );
        process.exit(0);
        break;
      default:
        throw new Error(`Unknown option: ${argument}`);
    }
  }
  return options;
}

async function main(): Promise<number> {
  const options = parseArguments(process.argv.slice(2));

  const report = await checkProject({ root: repositoryRoot, strict: options.strict });

  if (options.format !== undefined) {
    const { renderReport } = await import('../src/reporter.js');
    const rendered = renderReport(report, options.format, { color: false });
    if (options.output !== undefined && options.output !== '-') {
      await writeFile(path.resolve(options.output), rendered, 'utf8');
      process.stdout.write(`Wrote ${options.format} report to ${options.output}\n`);
    } else {
      process.stdout.write(rendered.endsWith('\n') ? rendered : `${rendered}\n`);
    }
    return exitCodeFor(report);
  }

  process.stdout.write(`${renderText(report, { color: false })}\n`);

  await mkdir(options.outputDirectory, { recursive: true });
  const jsonPath = path.join(options.outputDirectory, 'osl-report.json');
  const markdownPath = path.join(options.outputDirectory, 'osl-report.md');
  await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  await writeFile(markdownPath, renderMarkdown(report), 'utf8');
  process.stdout.write(`\nWrote ${path.relative(repositoryRoot, jsonPath) || jsonPath} and ${path.relative(repositoryRoot, markdownPath) || markdownPath}\n`);

  return exitCodeFor(report);
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    process.stderr.write(`compliance: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  });
