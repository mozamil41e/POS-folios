// What the built CSS may not contain if the restaurant's till (a SUNMI T2 on
// Android 7.1.1, Chrome 99-110) is to show it as designed. Vite lowers most of
// Tailwind 4's modern CSS for us (build.cssTarget in vite.config.ts); this
// lists what is left, so a new utility cannot quietly break the till again.
// Cascade layers (@layer, Chrome 99) cannot be lowered and are not reported.

/** A colour function older Chrome cannot read (wide gamut, mixing). */
const MODERN_COLOUR = /(?<![\w-])(?:oklch|oklab|lab|lch|hwb|color-mix|color)\(/i;
/** Viewport units from Chrome 108. */
const NEW_VIEWPORT_UNIT = /\d(?:dvh|svh|lvh|dvw|svw|lvw|dvb|svb|lvb|dvi|svi|lvi)\b/i;
/** Translate, rotate and scale as properties of their own: Chrome 104. */
const INDIVIDUAL_TRANSFORM = /^(?:translate|rotate|scale)$/i;
/** The block src/index.css gives older browsers their `transform` fallbacks in. */
const TRANSFORM_FALLBACK_BLOCK = /^@supports\s+not\s*\(\s*translate\s*:/i;

const compact = (text: string) => text.replace(/\s+/g, ' ').trim();

export function findCssCompatProblems(css: string): string[] {
  const problems: string[] = [];
  const open: string[] = []; // the preludes of the blocks we are inside, outermost first
  const transformed = new Map<string, string>(); // selector -> the declaration
  const withFallback = new Set<string>();
  let buffer = '';
  let parens = 0;

  const isStyleRule = (prelude: string) => !prelude.startsWith('@');
  const inside = (test: (prelude: string) => boolean) => open.some(test);

  const openBlock = () => {
    const prelude = compact(buffer);
    buffer = '';
    if (/^@(?:media|container)\b/i.test(prelude) && /[<>]/.test(prelude)) {
      problems.push(`range media query (Chrome 104): ${prelude}`);
    }
    if (isStyleRule(prelude)) {
      if (open.some(isStyleRule)) problems.push(`nested style rule (Chrome 112): ${prelude}`);
      if (/:has\(/i.test(prelude) && !inside((p) => /^@supports\s+selector\(/i.test(p))) {
        problems.push(`:has() selector (Chrome 105): ${prelude}`);
      }
    }
    open.push(prelude);
  };

  const endDeclaration = () => {
    const text = compact(buffer);
    buffer = '';
    const colon = text.indexOf(':');
    if (!text || colon < 0 || open.length === 0) return;
    const property = text.slice(0, colon).trim();
    // Quoted text (content: "…") is not CSS to read.
    const value = text.slice(colon + 1).replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
    const where = open.at(-1) ?? '';

    if (MODERN_COLOUR.test(value) && !inside((p) => p.startsWith('@supports') && MODERN_COLOUR.test(p))) {
      problems.push(`colour without an sRGB fallback (Chrome 111): ${where} { ${text} }`);
    }
    if (NEW_VIEWPORT_UNIT.test(value)) problems.push(`dynamic viewport unit (Chrome 108): ${where} { ${text} }`);
    if (isStyleRule(where)) {
      if (INDIVIDUAL_TRANSFORM.test(property)) transformed.set(where, text);
      if (property.toLowerCase() === 'transform' && inside((p) => TRANSFORM_FALLBACK_BLOCK.test(p))) withFallback.add(where);
    }
  };

  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end < 0 ? css.length : end + 1;
      continue;
    }
    if (ch === '\\') {
      buffer += ch + (css[i + 1] ?? '');
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== ch) j += css[j] === '\\' ? 2 : 1;
      buffer += css.slice(i, j + 1);
      i = j;
      continue;
    }
    if (ch === '(') parens++;
    if (ch === ')') parens = Math.max(0, parens - 1);
    if (parens === 0 && ch === '{') {
      openBlock();
    } else if (parens === 0 && ch === ';') {
      endDeclaration();
    } else if (parens === 0 && ch === '}') {
      endDeclaration();
      open.pop();
    } else {
      buffer += ch;
    }
  }

  for (const [selector, declaration] of transformed) {
    if (!withFallback.has(selector)) {
      problems.push(`${declaration} (Chrome 104) without a transform fallback in src/index.css: ${selector}`);
    }
  }
  return problems;
}
