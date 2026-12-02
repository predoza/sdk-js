import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { main, type CliIo } from '../src/cli.js';
import { Doctor, HttpResponse } from '../src/index.js';
import { TestKeys } from '../src/testing/index.js';

function io(env: Record<string, string | undefined>, keys?: TestKeys): CliIo & { out: string; err: string; calls: string[] } {
  const state = {
    out: '',
    err: '',
    calls: [] as string[],
    env,
    stdout: (text: string) => {
      state.out += text;
    },
    stderr: (text: string) => {
      state.err += text;
    },
    doctor: (hostSignIn: ConstructorParameters<typeof Doctor>[0]) =>
      new Doctor(hostSignIn, {
        send: async (method, url, _headers, body = '') => {
          state.calls.push(`${method} ${url}`);
          if (url.startsWith('https://play.predoza.com') && keys !== undefined) {
            await keys.opener().check((JSON.parse(body) as { ticket: string }).ticket, Math.floor(Date.now() / 1000));
            return new HttpResponse(200, { Date: new Date().toUTCString() }, '{"ok":true,"client":"example"}');
          }
          return new HttpResponse(method === 'OPTIONS' ? 204 : 403);
        },
      }),
  };
  return state;
}

describe('predoza doctor', () => {
  it('prints the report and exits 0 when every check passes', async () => {
    const keys = await TestKeys.create();
    const cli = io({ PREDOZA_SITE_KEY: keys.envValue }, keys);

    const code = await main(['doctor', '--origin=https://www.example.com'], cli);

    expect(code).toBe(0);
    expect(cli.out).toContain('Predoza auto sign-in');
    expect(cli.out).toMatch(/✓ Predoza check\s+ticket opened · client example/);
    expect(cli.out).toContain('4 checks · 4 passed · 0 failed · 0 warnings');
  });

  it('exits 1 when a check fails and calls the handoff route given', async () => {
    const keys = await TestKeys.create();
    const cli = io({ PREDOZA_SITE_KEY: keys.envValue }, keys);

    const code = await main(['doctor', '--handoff-url', 'https://www.example.com/predoza/handoff'], cli);

    expect(code).toBe(1);
    expect(cli.out).toMatch(/✗ Handoff route/);
    expect(cli.calls).toContain('OPTIONS https://www.example.com/predoza/handoff');
  });

  it('explains a missing or damaged key', async () => {
    const missing = io({});
    expect(await main(['doctor'], missing)).toBe(1);
    expect(missing.err).toBe('PREDOZA_SITE_KEY is not set\n');

    const damaged = io({ PREDOZA_SITE_KEY: 'pzsk.nope' });
    expect(await main(['doctor'], damaged)).toBe(1);
    expect(damaged.err).toContain('not a Predoza site key');
  });

  it('reads the key from an env file when the environment has none', async () => {
    const keys = await TestKeys.create();
    const file = join(mkdtempSync(join(tmpdir(), 'predoza-')), '.env');
    writeFileSync(file, `APP_NAME=x\nPREDOZA_SITE_KEY="${keys.envValue}"\n`);
    const cli = io({}, keys);

    expect(await main(['doctor', `--env-file=${file}`], cli)).toBe(0);
  });

  it('prints usage and the version', async () => {
    const help = io({});
    expect(await main(['--help'], help)).toBe(0);
    expect(help.out).toContain('Usage: predoza doctor');

    const version = io({});
    expect(await main(['--version'], version)).toBe(0);
    expect(version.out).toMatch(/^\d+\.\d+\.\d+\n$/);

    const unknown = io({});
    expect(await main(['deploy'], unknown)).toBe(2);
  });
});
