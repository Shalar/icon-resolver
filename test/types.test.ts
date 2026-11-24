import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ResolvedIcon } from '../src/types.js';

function assertNever(value: never): never {
  throw new Error(`Unhandled icon kind: ${JSON.stringify(value)}`);
}

/** Exhaustive handling compiles; this function is checked by `npm run typecheck`. */
function describeIcon(icon: ResolvedIcon): string {
  switch (icon.kind) {
    case 'font': return icon.className;
    case 'svg': return icon.viewBox;
    case 'image': return icon.src;
    case 'text': return icon.text;
    case 'none': return '';
    default: return assertNever(icon);
  }
}

/** A switch that forgets a kind must not compile. */
function incomplete(icon: ResolvedIcon): string {
  switch (icon.kind) {
    case 'font': return icon.className;
    case 'svg': return icon.viewBox;
    case 'image': return icon.src;
    case 'text': return icon.text;
    // @ts-expect-error -- 'none' is not handled, so icon is not narrowed to never
    default: return assertNever(icon);
  }
}

function declarationFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    return statSync(path).isDirectory() ? declarationFiles(path) : path.endsWith('.d.ts') ? [path] : [];
  });
}

describe('types', () => {
  it('exhaustive switch handles every kind', () => {
    expect(describeIcon({ kind: 'none' })).toBe('');
    expect(() => incomplete({ kind: 'none' })).toThrow();
  });

  it('published declarations contain no any', () => {
    const files = declarationFiles(join(import.meta.dirname, '..', 'dist'));
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(code, file).not.toMatch(/\bany\b/);
    }
  });
});
