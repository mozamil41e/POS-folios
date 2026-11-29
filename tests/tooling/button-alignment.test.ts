import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Older Chrome's own stylesheet gives every <button> `align-items: flex-start`.
// On the SUNMI till that shrank the product card's colour tile to a narrow strip
// (owner's photo, 2026-11-29). jsdom applies no stylesheet, so this guards the
// rule that undoes it instead of the layout itself.
describe('button alignment for the SUNMI till', () => {
  it('resets buttons to the alignment newer Chrome uses', () => {
    const css = readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8');
    const buttonRule = css.match(/\n\s*button\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(buttonRule).toMatch(/align-items:\s*normal;/);
  });
});
