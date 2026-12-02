import { DEFAULT_HANDOFF_PATH } from './handoff.js';

export const SCRIPT_URL = 'https://play.predoza.com/embed/v1.js';

export interface EmbedSnippetOptions {
  handoffUrl?: string | null;
  loginUrl?: string | null;
  registerUrl?: string | null;
  scriptUrl?: string;
}

export interface EmbedOptions {
  lang?: string | null;
  title?: string | null;
  theme?: 'light' | 'dark' | 'auto' | null;
  className?: string | null;
}

export type GameOptions = EmbedOptions;

export type HubOptions = EmbedOptions;

export function embedAttributes(kind: 'game' | 'hub', id: string, options: EmbedOptions = {}): Record<string, string> {
  const values: Record<string, string | null | undefined> = {
    class: options.className,
    [`data-predoza-${kind}`]: id,
    'data-lang': options.lang,
    'data-title': options.title,
    'data-theme': options.theme,
  };
  return Object.fromEntries(
    Object.entries(values).filter((entry): entry is [string, string] => entry[1] !== null && entry[1] !== undefined && entry[1] !== ''),
  );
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
    return this.withScript(this.element(game, options));
  }

  renderHub(hub: string, options: HubOptions = {}): string {
    return this.withScript(this.hubElement(hub, options));
  }

  element(game: string, options: GameOptions = {}): string {
    return `<div${attributes(embedAttributes('game', game, options))}></div>`;
  }

  hubElement(hub: string, options: HubOptions = {}): string {
    return `<div${attributes(embedAttributes('hub', hub, options))}></div>`;
  }

  script(): string {
    return `<script async${attributes({
      src: this.scriptUrl,
      'data-auth-url': this.handoffUrl,
      'data-login-url': this.loginUrl,
      'data-register-url': this.registerUrl,
    })}></script>`;
  }

  private withScript(html: string): string {
    if (this.scriptPrinted) {
      return html;
    }
    this.scriptPrinted = true;
    return `${html}\n${this.script()}`;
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
