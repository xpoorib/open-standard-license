'use strict';
/**
 * CommonJS entry point for osl-example-compliant.
 *
 * The library is authored in TypeScript and shipped as ESM plus this CJS build.
 * Keeping a hand-written CJS mirror is not ideal; a real project would emit it
 * from the compiler (the OSL repository itself does exactly that with a second
 * tsconfig). This fixture keeps the build dependency-free so the example can be
 * verified with nothing but `tsc`.
 */
Object.defineProperty(exports, '__esModule', { value: true });

class InvalidVersionError extends Error {
  constructor(input) {
    super(`Invalid version "${input}": expected <major>.<minor>.<patch>[-prerelease]`);
    this.code = 'INVALID_VERSION';
    this.input = input;
    this.name = 'InvalidVersionError';
  }
}

const VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/;

function parse(input) {
  if (typeof input !== 'string' || input.length === 0) throw new InvalidVersionError(String(input));
  const match = VERSION_PATTERN.exec(input.trim());
  if (match === null) throw new InvalidVersionError(input);
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] === undefined ? [] : match[4].split('.'),
  };
}

function format(version) {
  const base = `${version.major}.${version.minor}.${version.patch}`;
  return version.prerelease.length === 0 ? base : `${base}-${version.prerelease.join('.')}`;
}

function compare(left, right) {
  for (const part of ['major', 'minor', 'patch']) {
    const difference = left[part] - right[part];
    if (difference !== 0) return difference;
  }
  if (left.prerelease.length === 0 && right.prerelease.length === 0) return 0;
  if (left.prerelease.length === 0) return 1;
  if (right.prerelease.length === 0) return -1;
  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const leftPart = left.prerelease[index];
    const rightPart = right.prerelease[index];
    if (leftPart === undefined) return -1;
    if (rightPart === undefined) return 1;
    if (leftPart === rightPart) continue;
    const leftNumeric = /^\d+$/.test(leftPart);
    const rightNumeric = /^\d+$/.test(rightPart);
    if (leftNumeric && rightNumeric) return Number(leftPart) - Number(rightPart);
    if (leftNumeric) return -1;
    if (rightNumeric) return 1;
    return leftPart < rightPart ? -1 : 1;
  }
  return 0;
}

function max(versions) {
  if (versions.length === 0) throw new RangeError('max(): at least one version is required');
  return versions.reduce((best, candidate) => (compare(parse(candidate), parse(best)) > 0 ? candidate : best));
}

exports.InvalidVersionError = InvalidVersionError;
exports.compare = compare;
exports.format = format;
exports.max = max;
exports.parse = parse;
