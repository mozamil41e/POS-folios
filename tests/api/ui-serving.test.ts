import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serveBuiltUi } from '../../server/src/ui.ts';

// 2026-11-30: a page left open across a deploy asked for the previous build's
// screen file; the server answered with index.html, the browser got HTML for
// JavaScript, and the sales screen failed until a reload. A missing build file
// is now a 404 (the page then reloads itself into the new build).
describe('serving the built UI (production)', () => {
  let distDir: string;
  const app = express();

  beforeAll(() => {
    distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mizan-dist-'));
    fs.mkdirSync(path.join(distDir, 'assets'));
    fs.writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><title>Mizan</title>');
    fs.writeFileSync(path.join(distDir, 'favicon.ico'), 'icon');
    fs.writeFileSync(path.join(distDir, 'assets', 'SalesView-NEW.js'), 'export const SalesView = 1;');
    serveBuiltUi(app, distDir);
  });
  afterAll(() => fs.rmSync(distDir, { recursive: true, force: true }));

  it("serves this build's files", async () => {
    const res = await request(app).get('/assets/SalesView-NEW.js');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/javascript/);
  });

  it("answers a previous build's file with 404, never with the page, and lets nothing keep that answer", async () => {
    const res = await request(app).get('/assets/SalesView-OLD.js');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).not.toMatch(/html/);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  // R6.3a (owner, 2026-12-15): a build file is named after its content, so the device keeps it.
  it("lets the device keep this build's files for a year", async () => {
    const res = await request(app).get('/assets/SalesView-NEW.js');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('checks the page and the other root files at every opening, so a deploy arrives at once', async () => {
    for (const link of ['/', '/index.html', '/pos', '/reports', '/i/00000000-0000-4000-8000-000000000000', '/favicon.ico']) {
      const res = await request(app).get(link);
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('public, max-age=0');
    }
  });

  it('opens every screen link on the page', async () => {
    for (const link of ['/', '/sales', '/inventory', '/i/00000000-0000-4000-8000-000000000000']) {
      const res = await request(app).get(link);
      expect(res.status).toBe(200);
      expect(res.text).toContain('<title>Mizan</title>');
    }
  });

  it('keeps an unknown API path a JSON 404', async () => {
    const res = await request(app).get('/api/nothing-here');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'NOT_FOUND' });
  });
});
