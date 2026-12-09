/**
 * A genuinely small, complete library used as the OSL positive fixture.
 *
 * It parses and formats a semver-like version string. Every exported function
 * has a real implementation and real error paths — there are no placeholders,
 * no mocks and no directive-gated returns.
 *
 * SPDX-License-Identifier: Unlicense
 */
export interface Version {
    major: number;
    minor: number;
    patch: number;
    prerelease: string[];
}
export declare class InvalidVersionError extends Error {
    readonly input: string;
    readonly code = "INVALID_VERSION";
    constructor(input: string);
}
/**
 * Parse a version string.
 * @throws {InvalidVersionError} when the input is not a valid version.
 */
export declare function parse(input: string): Version;
/** Format a version back to its canonical string form. */
export declare function format(version: Version): string;
/**
 * Compare two versions using semver precedence rules.
 * @returns negative if `left < right`, zero if equal, positive if `left > right`.
 */
export declare function compare(left: Version, right: Version): number;
/** The highest version in a non-empty list. */
export declare function max(versions: readonly string[]): string;
