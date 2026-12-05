import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, isAppRoute } from './app.js';

let app: FastifyInstance;
let dir: string;
afterEach(async () => {
  await app?.close();
  rmSync(dir, { recursive: true, force: true });
});

async function start() {
  dir = mkdtempSync(join(tmpdir(), 'sosok-static-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
  writeFileSync(join(dir, 'assets', 'index-old.js'), 'export {}');
  app = await buildApp({ staticDir: dir });
}

const get = (url: string) => app.inject({ method: 'GET', url });

describe('static PWA hosting', () => {
  it('serves files, including ones built after the server started', async () => {
    await start();
    expect((await get('/assets/index-old.js')).headers['content-type']).toMatch(/javascript/);
    writeFileSync(join(dir, 'assets', 'index-new.js'), 'export {}');
    const fresh = await get('/assets/index-new.js');
    expect(fresh.statusCode).toBe(200);
    expect(fresh.headers['content-type']).toMatch(/javascript/);
  });

  it('answers client routes with index.html and missing files with 404', async () => {
    await start();
    for (const route of ['/', '/sztab', '/wolontariusz/mapa', '/kanaly/sms/01JABC?x=1']) {
      const res = await get(route);
      expect(res.statusCode, route).toBe(200);
      expect(res.headers['content-type'], route).toMatch(/text\/html/);
    }
    expect((await get('/assets/index-gone.js')).statusCode).toBe(404);
    expect((await get('/api/nope')).json()).toEqual({ error: 'not found' });
  });
});

describe('isAppRoute', () => {
  it('tells routes from files and the api', () => {
    expect(isAppRoute('/zglos/no_water')).toBe(true);
    expect(isAppRoute('/moje?nowe=01J')).toBe(true);
    expect(isAppRoute('/assets/a.js')).toBe(false);
    expect(isAppRoute('/api/sync')).toBe(false);
  });
});
