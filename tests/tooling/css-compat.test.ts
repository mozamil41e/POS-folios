import { describe, expect, it } from 'vitest';
import { findCssCompatProblems } from '../../scripts/css-compat.ts';

// The SUNMI till (Android 7.1.1, Chrome 99-110) showed Tailwind 4's CSS without
// colours and in one column. `npm run check:css` runs this check on the built
// CSS in CI; these cases pin down what it must catch and what it must let pass.
describe('findCssCompatProblems', () => {
  it('passes the fallbacks Vite and Tailwind write for older browsers', () => {
    const css = [
      ':root{--color-emerald-600:#009767}',
      '@supports (color:lab(0% 0 0)){:root{--color-emerald-600:lab(55% -49.9 15.9)}}',
      '.bg-slate-950\\/60{background-color:#02061899}',
      '@supports (color:color-mix(in lab, red, red)){.bg-slate-950\\/60{background-color:color-mix(in oklab,var(--color-slate-950) 60%,transparent)}}',
      '@media (min-width:64rem){.lg\\:grid-cols-12{grid-template-columns:repeat(12,minmax(0,1fr))}}',
      '@layer utilities{.border{border-width:1px}}',
      '.-translate-y-1\\/2{--tw-translate-y:-50%;translate:var(--tw-translate-x) var(--tw-translate-y)}',
      '@supports not (translate:0){.-translate-y-1\\/2{transform:translateY(-50%)}}',
      '.icon{background:url(data:image/svg+xml;base64,PHN2Zz4=)}',
      '.quote:before{content:"{ color: oklch(0 0 0); }"}',
    ].join('');
    expect(findCssCompatProblems(css)).toEqual([]);
  });

  it('reports a colour that only Chrome 111 can read', () => {
    expect(findCssCompatProblems(':root{--color-emerald-600:oklch(59.6% .145 163.225)}')).toEqual([
      'colour without an sRGB fallback (Chrome 111): :root { --color-emerald-600:oklch(59.6% .145 163.225) }',
    ]);
    expect(findCssCompatProblems('.a{color:color-mix(in oklab,red 50%,transparent)}')).toHaveLength(1);
    // A fallback guarded by something else than a colour test does not count.
    expect(findCssCompatProblems('@supports (display:grid){.a{color:lab(50% 0 0)}}')).toHaveLength(1);
  });

  it('reports range media queries, the reason for the one-column layout', () => {
    expect(findCssCompatProblems('@media (width>=64rem){.lg\\:flex{display:flex}}')).toEqual([
      'range media query (Chrome 104): @media (width>=64rem)',
    ]);
    expect(findCssCompatProblems('@media (40rem <= width < 64rem){.a{display:flex}}')).toHaveLength(1);
  });

  it('reports translate, rotate and scale without a transform fallback', () => {
    expect(findCssCompatProblems('.rotate-180{rotate:180deg}')).toEqual([
      'rotate:180deg (Chrome 104) without a transform fallback in src/index.css: .rotate-180',
    ]);
    // A fallback for another class does not cover this one.
    expect(findCssCompatProblems('.scale-95{scale:.95}@supports not (translate:0){.scale-90{transform:scale(.9)}}')).toHaveLength(1);
    // Tailwind's own variables are not the properties.
    expect(findCssCompatProblems('.a{--tw-rotate-x:0;--tw-scale-x:1}')).toEqual([]);
  });

  it('reports nesting, :has() and the new viewport units', () => {
    expect(findCssCompatProblems('.card{.title{color:red}}')).toEqual(['nested style rule (Chrome 112): .title']);
    expect(findCssCompatProblems('.row:has(input:checked){color:red}')).toEqual([':has() selector (Chrome 105): .row:has(input:checked)']);
    expect(findCssCompatProblems('@supports selector(:has(a)){.row:has(a){color:red}}')).toEqual([]);
    expect(findCssCompatProblems('.h-dvh{height:100dvh}')).toEqual(['dynamic viewport unit (Chrome 108): .h-dvh { height:100dvh }']);
  });
});
