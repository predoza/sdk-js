export type CheckStatus = 'ok' | 'warning' | 'failed';

const SYMBOLS: Record<CheckStatus, string> = { ok: '✓', warning: '!', failed: '✗' };

export interface CheckResult {
  readonly name: string;
  readonly status: CheckStatus;
  readonly detail: string;
}

export class DoctorReport {
  constructor(readonly results: readonly CheckResult[]) {}

  passed(): boolean {
    return this.results.every((result) => result.status !== 'failed');
  }

  lines(): string[] {
    const width = Math.max(0, ...this.results.map((result) => result.name.length));
    return this.results.map((result) => ` ${SYMBOLS[result.status]} ${result.name.padEnd(width)}  ${result.detail}`);
  }

  summary(): string {
    const count = (status: CheckStatus): number => this.results.filter((result) => result.status === status).length;
    return `${this.results.length} checks · ${count('ok')} passed · ${count('failed')} failed · ${count('warning')} warnings`;
  }
}
