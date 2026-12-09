# osl-example-compliant

A minimal, genuine JavaScript/TypeScript library that satisfies **every** rule of the
[Open Standard License](../../docs/STANDARD.md). It is used as the positive fixture by the OSL test
suite, and doubles as a template for adopters.

Unlike most "example" packages, this one is not a placeholder written to make a checker pass: it is a
small, complete semver parser with real behaviour and real, documented error paths.

## Installation

```sh
npm install osl-example-compliant
```

## Usage

```ts
import { parse, format, compare, max, InvalidVersionError } from 'osl-example-compliant';

const version = parse('1.4.2-beta.1');
format(version);                       // '1.4.2-beta.1'
compare(parse('1.0.0'), parse('2.0.0')); // negative
max(['1.0.0', '2.1.0', '2.0.9']);      // '2.1.0'

try {
  parse('not-a-version');
} catch (error) {
  if (error instanceof InvalidVersionError) {
    console.error(error.code, error.input);
  }
}
```

## API

| Export | Description |
| --- | --- |
| `parse(input: string): Version` | parse a version string; throws `InvalidVersionError` |
| `format(version: Version): string` | render a version canonically |
| `compare(left, right): number` | semver precedence comparison (prerelease-aware) |
| `max(versions: string[]): string` | highest version; throws `RangeError` on empty input |
| `InvalidVersionError` | error thrown for malformed input, with `code` and `input` |

## Verifying compliance

```sh
# From the repository root, after building:
node dist/esm/cli.js check --root examples/compliant-project --strict
```

The test suite asserts this project passes (`tests/integration.test.ts`).

## License

Released into the public domain under the [Unlicense](../../LICENSE). Reproduce the license text in
your own copy; it is what makes the project OSL-compliant.
