import { describe, expect, it } from 'vitest';
import { EmbedSnippet } from '../src/index.js';

describe('EmbedSnippet', () => {
  it('loads the script once per page with the sign-in URLs', () => {
    const snippet = new EmbedSnippet({ handoffUrl: '/predoza/handoff', loginUrl: '/login', registerUrl: '/register' });

    const first = snippet.render('sf_CDSofyqv', { lang: 'pl' });
    const second = snippet.render('sf_another1');

    expect(first).toBe(
      '<div data-predoza-game="sf_CDSofyqv" data-lang="pl"></div>\n<script async src="https://play.predoza.com/embed/v1.js" data-auth-url="/predoza/handoff" data-login-url="/login" data-register-url="/register"></script>',
    );
    expect(second).toBe('<div data-predoza-game="sf_another1"></div>');
    expect(first).not.toContain('integrity');
  });

  it('defaults the handoff URL and leaves it out when null', () => {
    expect(new EmbedSnippet().script()).toBe('<script async src="https://play.predoza.com/embed/v1.js" data-auth-url="/predoza/handoff"></script>');
    expect(new EmbedSnippet({ handoffUrl: null }).script()).toBe('<script async src="https://play.predoza.com/embed/v1.js"></script>');
  });

  it('gives the element classes', () => {
    expect(new EmbedSnippet().element('x', { className: 'predoza-game mt-4' })).toBe('<div class="predoza-game mt-4" data-predoza-game="x"></div>');
  });

  it('escapes values', () => {
    expect(new EmbedSnippet().element('x', { title: `"><script>'&` })).toBe(
      '<div data-predoza-game="x" data-title="&quot;&gt;&lt;script&gt;&#039;&amp;"></div>',
    );
  });

  it('gives the script attributes for JSX', () => {
    expect(new EmbedSnippet({ loginUrl: '/login' }).scriptAttributes()).toStrictEqual({
      src: 'https://play.predoza.com/embed/v1.js',
      'data-auth-url': '/predoza/handoff',
      'data-login-url': '/login',
    });
  });
});
