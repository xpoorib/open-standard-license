#!/usr/bin/env node
/**
 * `osl` command-line interface.
 *
 * Exit codes (stable across minor releases):
 *   0  every mandatory rule passed (warnings allowed unless --strict)
 *   1  at least one mandatory rule failed
 *   2  invalid usage, unreadable project root, or invalid configuration
 *   3  --strict was set and at least one warning was reported
 *
 * The CLI never executes project code. It only reads files.
 */

import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { EXIT_CODES, PACKAGE_NAME, STANDARD_NAME, VERSION } from './constants.js';
import { ProjectRootError } from './context.js';
import { exitCodeFor, renderReport } from './reporter.js';
import { checkProject, RULE_IDS } from './validator.js';
import type { CheckOptions, ComplianceReport, OslConfig, ReportFormat } from './types.js';

export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  env: Record<string, string | undefined>;
}

const DEFAULT_IO: CliIo = {
  stdout: (text) => {
    process.stdout.write(text);
  },
  stderr: (text) => {
    process.stderr.write(text);
  },
  env: process.env,
};

interface ParsedArguments {
  command: 'check' | 'help' | 'version';
  format: ReportFormat;
  strict: boolean;
  root: string;
  output?: string;
  configPath?: string;
  color: boolean;
  errors: string[];
}

const HELP = `Usage: osl <command> [options]

Commands:
  check                 Verify that a repository complies with OSL (default)
  help                  Show this help text
  version               Print the tool and standard versions

Options for "check":
  --root <dir>          Project root to inspect (default: current directory)
  --format <format>     Output format: text (default) | json | markdown
  --output <file>       Write the report to a file (use "-" for stdout)
  --strict              Treat warnings as failures (exit code 3)
  --config <file>       Use an explicit configuration file
  --no-color            Disable ANSI colours in text output
  --help, -h            Show this help text
  --version, -V         Print the tool version

Exit codes:
  0  all mandatory rules passed
  1  one or more mandatory rules failed
  2  invalid usage, missing root, or invalid configuration
  3  warnings found while --strict was set

Examples:
  npx -y ${PACKAGE_NAME}@^1 check --strict
  npx -y ${PACKAGE_NAME}@^1 check --format json --output osl-report.json
  npx -y ${PACKAGE_NAME}@^1 check --root ./packages/lib --format markdown

${STANDARD_NAME} ${VERSION}. This tool verifies technical compliance; it is not legal advice.
`;

function parseArguments(argv: readonly string[]): ParsedArguments {
  const parsed: ParsedArguments = {
    command: 'check',
    format: 'text',
    strict: false,
    root: '.',
    color: true,
    errors: [],
  };

  const args = [...argv];
  const first = args[0];
  if (first === 'help' || first === '--help' || first === '-h') {
    return { ...parsed, command: 'help' };
  }
  if (first === 'version' || first === '--version' || first === '-V') {
    return { ...parsed, command: 'version' };
  }
  if (first !== undefined && !first.startsWith('-')) {
    if (first === 'check') {
      args.shift();
    } else if (first !== 'check') {
      parsed.errors.push(`Unknown command: "${first}". Run "osl help" for usage.`);
      return { ...parsed, command: 'help' };
    }
  }

  while (args.length > 0) {
    const argument = args.shift();
    if (argument === undefined) {
      break;
    }
    const [flag, inlineValue] = argument.startsWith('--') && argument.includes('=')
      ? [argument.slice(0, argument.indexOf('=')), argument.slice(argument.indexOf('=') + 1)]
      : [argument, undefined];

    const takeValue = (name: string): string | undefined => {
      if (inlineValue !== undefined) {
        return inlineValue;
      }
      const next = args.shift();
      if (next === undefined || next.startsWith('--')) {
        parsed.errors.push(`Option ${name} requires a value.`);
        return undefined;
      }
      return next;
    };

    switch (flag) {
      case '--strict':
        parsed.strict = true;
        break;
      case '--no-color':
        parsed.color = false;
        break;
      case '--root': {
        const value = takeValue('--root');
        if (value !== undefined) {
          parsed.root = value;
        }
        break;
      }
      case '--output': {
        const value = takeValue('--output');
        if (value !== undefined) {
          parsed.output = value;
        }
        break;
      }
      case '--config': {
        const value = takeValue('--config');
        if (value !== undefined) {
          parsed.configPath = value;
        }
        break;
      }
      case '--format': {
        const value = takeValue('--format');
        if (value !== undefined) {
          if (value === 'text' || value === 'json' || value === 'markdown') {
            parsed.format = value;
          } else {
            parsed.errors.push(`Unsupported format "${value}". Use text, json or markdown.`);
          }
        }
        break;
      }
      case '--help':
      case '-h':
        return { ...parsed, command: 'help' };
      case '--version':
      case '-V':
        return { ...parsed, command: 'version' };
      default:
        parsed.errors.push(`Unknown option: "${argument}"`);
        break;
    }
  }

  return parsed;
}

/** Parse configuration supplied through `--config <file>`. */
async function loadExplicitConfig(
  configPath: string,
): Promise<{ config?: OslConfig; error?: string }> {
  let text: string;
  try {
    text = await readFile(configPath, 'utf8');
  } catch (error) {
    return { error: `Cannot read configuration file "${configPath}": ${error instanceof Error ? error.message : String(error)}` };
  }
  let value: unknown;
  try {
    value = JSON.parse(text) as unknown;
  } catch (error) {
    return { error: `Configuration file "${configPath}" is not valid JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { error: `Configuration file "${configPath}" must contain a JSON object.` };
  }
  return { config: value as OslConfig };
}

function wantsColor(io: CliIo, flag: boolean): boolean {
  if (!flag) {
    return false;
  }
  if (io.env['NO_COLOR'] !== undefined && io.env['NO_COLOR'] !== '') {
    return false;
  }
  if (io.env['FORCE_COLOR'] !== undefined) {
    return io.env['FORCE_COLOR'] !== '0';
  }
  return process.stdout.isTTY === true;
}

/**
 * Run the CLI. Returns the process exit code; the caller decides whether to
 * call `process.exit` (tests call this directly).
 */
export async function runCli(argv: readonly string[], io: CliIo = DEFAULT_IO): Promise<number> {
  const parsed = parseArguments(argv);

  if (parsed.command === 'help') {
    io.stdout(HELP);
    if (parsed.errors.length > 0) {
      for (const error of parsed.errors) {
        io.stderr(`error: ${error}\n`);
      }
      return EXIT_CODES.USAGE;
    }
    return EXIT_CODES.PASS;
  }
  if (parsed.command === 'version') {
    io.stdout(`${PACKAGE_NAME} ${VERSION} (OSL standard ${VERSION}, rules: ${RULE_IDS.length})\n`);
    return EXIT_CODES.PASS;
  }
  if (parsed.errors.length > 0) {
    for (const error of parsed.errors) {
      io.stderr(`error: ${error}\n`);
    }
    io.stderr('Run "osl help" for usage.\n');
    return EXIT_CODES.USAGE;
  }

  let config: OslConfig | undefined;
  if (parsed.configPath !== undefined) {
    const loaded = await loadExplicitConfig(parsed.configPath);
    if (loaded.error !== undefined) {
      io.stderr(`error: ${loaded.error}\n`);
      return EXIT_CODES.USAGE;
    }
    config = loaded.config;
  }

  const options: CheckOptions = {
    root: parsed.root,
    strict: parsed.strict,
    ...(config === undefined ? {} : { config }),
  };

  let report: ComplianceReport;
  try {
    report = await checkProject(options);
  } catch (error) {
    if (error instanceof ProjectRootError) {
      io.stderr(`error: ${error.message}\n`);
      return EXIT_CODES.USAGE;
    }
    io.stderr(`error: compliance engine failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    return EXIT_CODES.USAGE;
  }

  const rendered = renderReport(report, parsed.format, {
    color: parsed.format === 'text' ? wantsColor(io, parsed.color) : false,
  });

  if (parsed.output !== undefined && parsed.output !== '-') {
    try {
      const { writeFile } = await import('node:fs/promises');
      await writeFile(parsed.output, rendered, 'utf8');
      if (parsed.format !== 'json') {
        io.stdout(`Report written to ${parsed.output}\n`);
      }
    } catch (error) {
      io.stderr(
        `error: could not write report to "${parsed.output}": ${error instanceof Error ? error.message : String(error)}\n`,
      );
      return EXIT_CODES.USAGE;
    }
  } else {
    io.stdout(rendered.endsWith('\n') ? rendered : `${rendered}\n`);
  }

  if (report.errors.length > 0) {
    for (const error of report.errors) {
      io.stderr(`warning: ${error}\n`);
    }
  }

  // Engine errors (invalid configuration, ignored overrides) are surfaced as
  // warnings. A definite rule failure always wins (exit 1); otherwise an error
  // in the configuration means the run is not trustworthy (exit 2).
  if (report.summary.status === 'FAIL') {
    return EXIT_CODES.FAIL;
  }
  if (report.errors.length > 0) {
    return EXIT_CODES.USAGE;
  }
  return exitCodeFor(report);
}

/**
 * Decide whether this module is the process entry point.
 *
 * `process.argv[1]` cannot be compared verbatim with `import.meta.url`:
 * package managers install the binary as a symlink (or a `.cmd` shim on
 * Windows), so the two strings differ even though the same file runs. We
 * therefore compare the real paths of the resolved entry and this module.
 * When resolution fails (bundlers, embedders), the CLI only runs if the module
 * name looks like an entry point, which keeps `import` side effects absent.
 */
const invokedDirectly = (() => {
  const entry = process.argv[1];
  if (entry === undefined) {
    return false;
  }
  try {
    const entryPath = realpathSync(entry).replace(/\\/g, '/').toLowerCase();
    const modulePath = realpathSync(fileURLToPath(import.meta.url)).replace(/\\/g, '/').toLowerCase();
    return entryPath === modulePath;
  } catch {
    try {
      return import.meta.url === pathToFileURL(entry).href;
    } catch {
      return false;
    }
  }
})();

if (invokedDirectly) {
  runCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      process.stderr.write(`fatal: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
      process.exitCode = EXIT_CODES.USAGE;
    });
}
