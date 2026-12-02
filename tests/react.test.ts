// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PredozaGame, PredozaHub, PredozaProvider } from '../src/react.js';

function scripts(): HTMLScriptElement[] {
  return [...document.head.querySelectorAll<HTMLScriptElement>('script[src="https://play.predoza.com/embed/v1.js"]')];
}

describe('predoza/react', () => {
  beforeEach(() => {
    delete window.Predoza;
    document.head.innerHTML = '';
  });

  afterEach(() => {
    cleanup();
    delete window.Predoza;
  });

  it('renders the elements and loads embed.js once with the sign-in attributes', () => {
    const { container } = render(
      createElement(
        PredozaProvider,
        { loginUrl: '/login', registerUrl: '/register' },
        createElement(PredozaGame, { game: 'sf_CDSofyqv', lang: 'pl', className: 'mt-4' }),
        createElement(PredozaHub, { hub: 'hb_K3v9QwLm', theme: 'dark', title: 'Games' }),
      ),
    );

    expect(container.innerHTML).toBe(
      '<div class="mt-4" data-predoza-game="sf_CDSofyqv" data-lang="pl"></div><div data-predoza-hub="hb_K3v9QwLm" data-title="Games" data-theme="dark"></div>',
    );
    expect(scripts()).toHaveLength(1);
    expect(scripts()[0]!.async).toBe(true);
    expect(scripts()[0]!.dataset).toMatchObject({ authUrl: '/predoza/handoff', loginUrl: '/login', registerUrl: '/register' });
  });

  it('loads embed.js without sign-in outside a provider', () => {
    render(createElement(PredozaGame, { game: 'sf_x' }));

    expect(scripts()).toHaveLength(1);
    expect(scripts()[0]!.dataset.authUrl).toBeUndefined();
  });

  it('mounts elements added after embed.js loaded, and a new element when the game changes', () => {
    const mount = vi.fn();
    window.Predoza = { mount };

    const view = render(createElement(PredozaProvider, {}, createElement(PredozaGame, { game: 'sf_one' })));
    const first = view.container.firstElementChild;
    view.rerender(createElement(PredozaProvider, {}, createElement(PredozaGame, { game: 'sf_two' })));
    const second = view.container.firstElementChild;

    expect(scripts()).toHaveLength(0);
    expect(mount).toHaveBeenCalledTimes(2);
    expect(mount.mock.calls[0]![0]).toBe(first);
    expect(mount.mock.calls[1]![0]).toBe(second);
    expect(second).not.toBe(first);
    expect(second!.getAttribute('data-predoza-game')).toBe('sf_two');
  });

  it('tells embed.js to forget an element React removes', () => {
    const unmount = vi.fn();
    window.Predoza = { mount: vi.fn(), unmount };

    const view = render(createElement(PredozaGame, { game: 'sf_one' }));
    const element = view.container.firstElementChild;
    view.unmount();

    expect(unmount).toHaveBeenCalledTimes(1);
    expect(unmount.mock.calls[0]![0]).toBe(element);
  });

  it('keeps the frame embed.js put into the element across re-renders', () => {
    const mount = vi.fn((element: HTMLElement) => element.replaceChildren(document.createElement('iframe')));
    window.Predoza = { mount };

    const view = render(createElement(PredozaGame, { game: 'sf_one', className: 'a' }));
    act(() => view.rerender(createElement(PredozaGame, { game: 'sf_one', className: 'b' })));

    expect(mount).toHaveBeenCalledTimes(1);
    expect(view.container.innerHTML).toBe('<div class="b" data-predoza-game="sf_one"><iframe></iframe></div>');
  });

  it('renders on the server without touching the document', () => {
    const html = renderToString(createElement(PredozaProvider, {}, createElement(PredozaHub, { hub: 'hb_x', lang: 'pl' })));

    expect(html).toBe('<div data-predoza-hub="hb_x" data-lang="pl"></div>');
  });
});
