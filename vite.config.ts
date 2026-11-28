import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Builds the UI into dist/, which server.ts serves in production.
// AI Studio leftovers (asset-copy plugin, DISABLE_HMR, the unused '@' alias)
// were removed in R1.11.
//
// The restaurant's till is a SUNMI T2 on Android 7.1.1, whose Chrome is older
// than the Chrome 111 that Tailwind 4 writes its CSS for: the oklch() theme
// colours came out transparent (black borders, colourless buttons) and the
// `(width>=64rem)` breakpoints never matched (one column). With this target,
// Vite's Lightning CSS minifier gives every colour an sRGB fallback (modern
// browsers keep the wide-gamut value) and rewrites the breakpoints as
// min-width. What it cannot lower is listed by `npm run check:css`
// (scripts/check-css-compat.ts), which CI runs on the built CSS.
// Cascade layers (@layer) cannot be lowered: Chrome 99 is the real minimum.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    cssTarget: 'chrome87',
  },
});
