import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import { contentSecurityPolicy, noIndex } from '../../src/server/security.ts';

/**
 * Serves the built UI in production: the files of dist/, then index.html for
 * every screen link (/pos, /sales, ...).
 *
 * A missing build file under /assets is a 404, never the page (2026-11-30).
 * Each deploy replaces dist/, so a page opened before it asks for the
 * previous build's screen files (the screens load on demand since R4.2).
 * Answered with index.html, the browser got HTML for JavaScript and the
 * screen failed; a 404 tells it the file is gone, and the page reloads into
 * the new build (src/stale-build.ts).
 *
 * The build files are kept on the device for a year (R6.3a, owner
 * 2026-12-15): Vite names each one after a hash of its content, so a deploy
 * gives every changed file a new name and a kept file is never out of date.
 * Asked again at every opening (max-age=0), each cost the till a round trip
 * through Hostinger's CDN. The page itself (index.html, also every screen
 * link) is still checked each time, so a deploy reaches the device at its
 * next opening.
 */
export function serveBuiltUi(app: Express, distDir: string): void {
  // R1.9 (SEC-11): CSP for the built UI only; Vite's dev server needs inline scripts.
  app.use(contentSecurityPolicy);
  app.use('/i', noIndex); // public invoice pages opened from the receipt QR
  app.use('/assets', express.static(path.join(distDir, 'assets'), { immutable: true, maxAge: '1y', index: false }));
  app.use(express.static(distDir));
  app.use('/assets', (_req, res) => {
    // Never kept, by the device or the CDN: the file may still be on its way in a deploy.
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).type('text/plain').send('Not found.');
  });
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.', code: 'NOT_FOUND' });
  });
  // Express 5 path syntax: a named wildcard instead of '*'.
  app.get('/{*path}', (_req, res) => {
    const indexFile = path.join(distDir, 'index.html');
    if (fs.existsSync(indexFile)) res.sendFile(indexFile);
    else res.status(404).send('Build output not found.');
  });
}
