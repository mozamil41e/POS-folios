// @vitest-environment jsdom
// The name RahmaPoint (رحمة Point) and its pictures (owner, 2026-12-15): the
// name on the screens, the favicon, the logo on the sign-in screen and the
// loader that replaced the words "جاري التحميل...".
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthView } from '../../src/components/AuthView.tsx';
import { BrandLoader } from '../../src/ui/BrandLoader.tsx';
import { translations } from '../../src/i18n.ts';
import { callback } from './fixtures.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderAuth(lang: 'ar' | 'en', darkMode: boolean) {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ hasUsers: true, setupTokenRequired: false }), { status: 200 })),
  );
  render(
    <AuthView lang={lang} darkMode={darkMode} onToggleLang={callback()} onToggleDarkMode={callback()} onAuthSuccess={callback()} />,
  );
}

describe('the name', () => {
  it('is رحمة Point in Arabic and RahmaPoint in English', () => {
    expect(translations.ar.brand).toBe('رحمة Point');
    expect(translations.en.brand).toBe('RahmaPoint');
  });

  it('heads the sign-in card in both languages', async () => {
    renderAuth('ar', false);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'تسجيل الدخول إلى رحمة Point' })).toBeTruthy());
    cleanup();
    renderAuth('en', false);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Sign in to RahmaPoint' })).toBeTruthy());
  });
});

describe('the logo on the sign-in screen', () => {
  it('shows the logo named for screen readers', async () => {
    renderAuth('ar', false);
    const logo = await screen.findByRole('img', { name: 'رحمة Point' });
    expect(logo.getAttribute('src')).toMatch(/logo\.webp/);
  });

  it('shows the logo with light words in dark mode', async () => {
    renderAuth('en', true);
    const logo = await screen.findByRole('img', { name: 'RahmaPoint' });
    expect(logo.getAttribute('src')).toMatch(/logo-dark\.webp/);
  });
});

describe('the loader', () => {
  it('shows the mark and the bar, and says the words to screen readers only', () => {
    render(<BrandLoader label="جاري التحميل..." />);
    const status = screen.getByRole('status');
    expect(status.className).toContain('brand-loader--page');
    expect(status.textContent).toBe('جاري التحميل...');
    expect(screen.getByText('جاري التحميل...').className).toBe('sr-only');
    const mark = status.querySelector('img');
    expect(mark?.getAttribute('src')).toMatch(/mark\.webp/);
    expect(mark?.getAttribute('alt')).toBe('');
    expect(status.querySelector('.brand-loader__bar span')).toBeTruthy();
  });

  it('has a smaller form inside a screen', () => {
    render(<BrandLoader size="inline" label="Loading..." />);
    expect(screen.getByRole('status').className).toContain('brand-loader--inline');
  });
});

describe('index.html', () => {
  const html = fs.readFileSync(path.join(import.meta.dirname, '../../index.html'), 'utf8');

  it('names RahmaPoint in the tab and when the link is shared', () => {
    const title = 'RahmaPoint — نظام رحمة Point للكاشير والفوترة الإلكترونية';
    expect(html).toContain(`<title>${title}</title>`);
    expect(html).toContain(`<meta property="og:title" content="${title}" />`);
    expect(html).not.toMatch(/Mizan|ميزان/);
  });

  it('links the favicon and the home-screen icons', () => {
    expect(html).toContain('<link rel="icon" href="/src/assets/brand/favicon.ico" sizes="any" />');
    expect(html).toContain('<link rel="icon" type="image/png" sizes="192x192" href="/src/assets/brand/icon-192.png" />');
    expect(html).toContain('<link rel="apple-touch-icon" href="/src/assets/brand/apple-touch-icon.png" />');
  });

  it('draws the loader before the code has loaded, as BrandLoader does', () => {
    document.body.innerHTML = html.slice(html.indexOf('<div id="root">'), html.indexOf('<script'));
    const status = document.querySelector('#root > [role="status"]');
    expect(status?.className).toBe('brand-loader brand-loader--page');
    expect(status?.querySelector('.brand-loader__mark img')?.getAttribute('src')).toBe('/src/assets/brand/mark.webp');
    expect(status?.querySelector('.brand-loader__bar span')).toBeTruthy();
    expect(status?.querySelector('.sr-only')?.textContent).toBe('جاري التحميل...');
    document.body.innerHTML = '';
  });
});
