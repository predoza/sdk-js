import { existsSync, readFileSync } from 'node:fs';
import * as util from 'node:util';
import { Doctor } from './doctor/doctor.js';
import { HostSignIn } from './host-sign-in.js';
import { InvalidSiteKey } from './site-key.js';
import { VERSION } from './version.js';

const USAGE = `Usage: predoza doctor [--origin=https://www.example.com] [--handoff-url=https://www.example.com/predoza/handoff] [--env-file=.env]

Checks your Predoza auto sign-in setup with the PREDOZA_SITE_KEY from the environment.

  --origin        your pages' origin, as the browser sees it
  --handoff-url   the full URL of your handoff route, to call it as a browser would
  --env-file      read PREDOZA_SITE_KEY from this file when it isn't set
`;

export interface CliIo {
  env: Record<string, string | undefined>;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  doctor?: (hostSignIn: HostSignIn) => Doctor;
}

function readEnvFile(path: string, env: Record<string, string | undefined>): void {
  const parseEnv = (util as { parseEnv?: (content: string) => Record<string, string> }).parseEnv;
  if (parseEnv === undefined) {
    throw new Error('--env-file needs Node.js 20.12 or later');
  }
  for (const [name, value] of Object.entries(parseEnv(readFileSync(path, 'utf8')))) {
    env[name] ??= value;
  }
}

export async function main(argv: string[], io: CliIo): Promise<number> {
  let parsed;
  try {
    parsed = util.parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        origin: { type: 'string' },
        'handoff-url': { type: 'string' },
        'env-file': { type: 'string' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    });
  } catch (error) {
    io.stderr(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.version) {
    io.stdout(`${VERSION}\n`);
    return 0;
  }
  if (values.help || positionals.length === 0) {
    io.stdout(USAGE);
    return 0;
  }
  if (positionals[0] !== 'doctor' || positionals.length > 1) {
    io.stderr(`Unknown command: ${positionals.join(' ')}\n\n${USAGE}`);
    return 2;
  }
  const envFile = values['env-file'];
  if (envFile !== undefined && !io.env.PREDOZA_SITE_KEY) {
    if (!existsSync(envFile)) {
      io.stderr(`${envFile} does not exist\n`);
      return 1;
    }
    try {
      readEnvFile(envFile, io.env);
    } catch (error) {
      io.stderr(`${error instanceof Error ? error.message : String(error)}\n`);
      return 1;
    }
  }
  if (!io.env.PREDOZA_SITE_KEY) {
    io.stderr('PREDOZA_SITE_KEY is not set\n');
    return 1;
  }
  let hostSignIn: HostSignIn;
  try {
    hostSignIn = HostSignIn.create(io.env.PREDOZA_SITE_KEY, () => null);
  } catch (error) {
    if (error instanceof InvalidSiteKey) {
      io.stderr(`${error.message}\n`);
      return 1;
    }
    throw error;
  }
  const doctor = io.doctor?.(hostSignIn) ?? new Doctor(hostSignIn);
  const report = await doctor.run({ pageOrigin: values.origin ?? null, handoffUrl: values['handoff-url'] ?? null });
  io.stdout(`Predoza auto sign-in · predoza (npm) ${VERSION}\n\n${report.lines().join('\n')}\n\n${report.summary()}\n`);
  return report.passed() ? 0 : 1;
}
