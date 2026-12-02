import { DEFAULT_HANDOFF_PATH } from './handoff.js';

export const SCRIPT_URL = 'https://play.predoza.com/embed/v1.js';

export interface EmbedSnippetOptions {
  handoffUrl?: string | null;
  loginUrl?: string | null;
  registerUrl?: string | null;
  scriptUrl?: string;
}

export interface GameOptions {
  lang?: string | null;
  title?: string | null;
  theme?: 'light' | 'dark' | 'auto' | null;
  className?: string | null;
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '"': '&quot;', "'": '&#039;', '<': '&lt;', '>': '&gt;' };

function attributes(values: Record<string, string | null | undefined>): string {
  let html = '';
  for (const [name, value] of Object.entries(values)) {
    if (value !== null && value !== undefined && value !== '') {
      html += ` ${name}="${value.replace(/[&"'<>]/g, (char) => ESCAPES[char]!)}"`;
    }
  }
  return html;
}

export class EmbedSnippet {
  private readonly handoffUrl: string | null;
  private readonly loginUrl: string | null;
  private readonly registerUrl: string | null;
  private readonly scriptUrl: string;
  private scriptPrinted = false;

  constructor(options: EmbedSnippetOptions = {}) {
    this.handoffUrl = options.handoffUrl === undefined ? DEFAULT_HANDOFF_PATH : options.handoffUrl;
    this.loginUrl = options.loginUrl ?? null;
    this.registerUrl = options.registerUrl ?? null;
    this.scriptUrl = options.scriptUrl ?? SCRIPT_URL;
  }

  render(game: string, options: GameOptions = {}): string {
    let html = this.element(game, options);
    if (!this.scriptPrinted) {
      this.scriptPrinted = true;
      html += `\n${this.script()}`;
    }
    return html;
  }

  element(game: string, options: GameOptions = {}): string {
    return `<div${attributes({
      class: options.className,
      'data-predoza-game': game,
      'data-lang': options.lang,
      'data-title': options.title,
      'data-theme': options.theme,
    })}></div>`;
  }

  script(): string {
    return `<script async${attributes({
      src: this.scriptUrl,
      'data-auth-url': this.handoffUrl,
      'data-login-url': this.loginUrl,
      'data-register-url': this.registerUrl,
    })}></script>`;
  }

  scriptAttributes(): Record<string, string> {
    const values: Record<string, string | null> = {
      src: this.scriptUrl,
      'data-auth-url': this.handoffUrl,
      'data-login-url': this.loginUrl,
      'data-register-url': this.registerUrl,
    };
    return Object.fromEntries(Object.entries(values).filter((entry): entry is [string, string] => entry[1] !== null && entry[1] !== ''));
  }
}
