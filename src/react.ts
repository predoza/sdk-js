import { createContext, createElement, useContext, useEffect, useMemo, useRef, type ReactElement, type ReactNode } from 'react';
import { EmbedSnippet, embedAttributes, type EmbedOptions, type EmbedSnippetOptions } from './embed.js';

declare global {
  interface Window {
    Predoza?: { mount(element: HTMLElement): void; unmount?(element: HTMLElement): void };
  }
}

export interface PredozaProviderProps extends EmbedSnippetOptions {
  children?: ReactNode;
}

export interface PredozaGameProps extends EmbedOptions {
  game: string;
}

export interface PredozaHubProps extends EmbedOptions {
  hub: string;
}

const PLAIN: EmbedSnippetOptions = { handoffUrl: null };

const ScriptOptions = createContext<EmbedSnippetOptions>(PLAIN);

export function loadEmbedScript(options: EmbedSnippetOptions = {}): void {
  if (typeof document === 'undefined' || window.Predoza !== undefined) {
    return;
  }
  const attributes = new EmbedSnippet(options).scriptAttributes();
  const loaded = [...document.querySelectorAll('script[src]')].some((script) => script.getAttribute('src') === attributes.src);
  if (loaded) {
    return;
  }
  const script = document.createElement('script');
  script.async = true;
  for (const [name, value] of Object.entries(attributes)) {
    script.setAttribute(name, value);
  }
  document.head.appendChild(script);
}

export function PredozaProvider({ children, handoffUrl, loginUrl, registerUrl, scriptUrl }: PredozaProviderProps): ReactElement {
  const options = useMemo<EmbedSnippetOptions>(() => ({ handoffUrl, loginUrl, registerUrl, scriptUrl }), [handoffUrl, loginUrl, registerUrl, scriptUrl]);
  useEffect(() => {
    loadEmbedScript(options);
  }, [options]);
  return createElement(ScriptOptions.Provider, { value: options }, children);
}

function Frame({ kind, id, options }: { kind: 'game' | 'hub'; id: string; options: EmbedOptions }): ReactElement {
  const element = useRef<HTMLDivElement>(null);
  const scriptOptions = useContext(ScriptOptions);
  useEffect(() => {
    loadEmbedScript(scriptOptions);
    const mounted = element.current;
    if (mounted !== null) {
      window.Predoza?.mount(mounted);
    }
    return () => {
      if (mounted !== null) {
        window.Predoza?.unmount?.(mounted);
      }
    };
  }, []);
  const { class: className, ...data } = embedAttributes(kind, id, options);
  return createElement('div', { ref: element, className, ...data });
}

function frame(kind: 'game' | 'hub', id: string, { lang, title, theme, className }: EmbedOptions): ReactElement {
  const options = { lang, title, theme, className };
  return createElement(Frame, { key: JSON.stringify([kind, id, lang, title, theme]), kind, id, options });
}

export function PredozaGame({ game, ...options }: PredozaGameProps): ReactElement {
  return frame('game', game, options);
}

export function PredozaHub({ hub, ...options }: PredozaHubProps): ReactElement {
  return frame('hub', hub, options);
}
