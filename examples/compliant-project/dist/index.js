/**
 * A genuinely small, complete library used as the OSL positive fixture.
 *
 * It parses and formats a semver-like version string. Every exported function
 * has a real implementation and real error paths — there are no placeholders,
 * no mocks and no directive-gated returns.
 *
 * SPDX-License-Identifier: Unlicense
 */
export class InvalidVersionError extends Error {
    input;
    code = 'INVALID_VERSION';
    constructor(input) {
        super(`Invalid version "${input}": expected <major>.<minor>.<patch>[-prerelease]`);
        this.input = input;
        this.name = 'InvalidVersionError';
    }
}
const VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/;
/**
 * Parse a version string.
 * @throws {InvalidVersionError} when the input is not a valid version.
 */
export function parse(input) {
    if (typeof input !== 'string' || input.length === 0) {
        throw new InvalidVersionError(String(input));
    }
    const match = VERSION_PATTERN.exec(input.trim());
    if (match === null) {
        throw new InvalidVersionError(input);
    }
    const [, major, minor, patch, prerelease] = match;
    return {
        major: Number(major),
        minor: Number(minor),
        patch: Number(patch),
        prerelease: prerelease === undefined ? [] : prerelease.split('.'),
    };
}
/** Format a version back to its canonical string form. */
export function format(version) {
    const base = `${version.major}.${version.minor}.${version.patch}`;
    return version.prerelease.length === 0 ? base : `${base}-${version.prerelease.join('.')}`;
}
/**
 * Compare two versions using semver precedence rules.
 * @returns negative if `left < right`, zero if equal, positive if `left > right`.
 */
export function compare(left, right) {
    for (const part of ['major', 'minor', 'patch']) {
        const difference = left[part] - right[part];
        if (difference !== 0) {
            return difference;
        }
    }
    if (left.prerelease.length === 0 && right.prerelease.length === 0) {
        return 0;
    }
    if (left.prerelease.length === 0) {
        return 1;
    }
    if (right.prerelease.length === 0) {
        return -1;
    }
    const length = Math.max(left.prerelease.length, right.prerelease.length);
    for (let index = 0; index < length; index += 1) {
        const leftPart = left.prerelease[index];
        const rightPart = right.prerelease[index];
        if (leftPart === undefined) {
            return -1;
        }
        if (rightPart === undefined) {
            return 1;
        }
        if (leftPart === rightPart) {
            continue;
        }
        const leftNumeric = /^\d+$/.test(leftPart);
        const rightNumeric = /^\d+$/.test(rightPart);
        if (leftNumeric && rightNumeric) {
            return Number(leftPart) - Number(rightPart);
        }
        if (leftNumeric) {
            return -1;
        }
        if (rightNumeric) {
            return 1;
        }
        return leftPart < rightPart ? -1 : 1;
    }
    return 0;
}
/** The highest version in a non-empty list. */
export function max(versions) {
    if (versions.length === 0) {
        throw new RangeError('max(): at least one version is required');
    }
    return versions.reduce((best, candidate) => compare(parse(candidate), parse(best)) > 0 ? candidate : best);
}
