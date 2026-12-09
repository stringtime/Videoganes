/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** Runtime export names of a facade module (type-only exports excluded). */
function valueExports(file: string): string[] {
  const src = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
  const names = new Set<string>();
  for (const m of src.matchAll(/^export \{([^}]+)\} from/gm)) {
    for (const part of m[1]!.split(',')) names.add(part.trim().split(/\s+as\s+/).pop()!);
  }
  for (const m of src.matchAll(/^export const (\w+)/gm)) names.add(m[1]!);
  return [...names].filter(Boolean).sort();
}

describe('Babylon facades', () => {
  it('bundled and global variants export the same runtime symbols', () => {
    const bundled = valueExports('babylon.ts');
    expect(bundled.length).toBeGreaterThan(20);
    expect(valueExports('babylon.global.ts')).toEqual(bundled);
  });
});
