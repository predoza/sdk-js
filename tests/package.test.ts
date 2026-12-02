import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SDK, VERSION } from '../src/index.js';

describe('package', () => {
  it('reports the version it is published as', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };

    expect(VERSION).toBe(pkg.version);
    expect(SDK).toBe(`js/${pkg.version}`);
  });
});
