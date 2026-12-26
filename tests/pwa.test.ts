import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path: string) => readFile(path, 'utf8');

test('PWA manifest is valid and installable', async () => {
  const manifest = JSON.parse(await read('web/manifest.webmanifest'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.ok(manifest.icons.some((icon: { src: string }) => icon.src === '/icons/icon.svg'));
  assert.match(await read('web/icons/icon.svg'), /<svg/);
});

test('service worker caches the application shell but never caches API traffic', async () => {
  const worker = await read('web/sw.js');
  for (const asset of ['./index.html', './styles.css', './app.js', './config.js', './manifest.webmanifest']) {
    assert.ok(worker.includes(asset), `Missing app-shell asset: ${asset}`);
  }
  assert.match(worker, /url\.pathname\.includes\('\/api\/'\)/);
  assert.match(worker, /request\.mode === 'navigate'/);
});

test('frontend persists the last scorecard and deliveries for offline viewing', async () => {
  const app = await read('web/app.js');
  assert.match(app, /krikbuzz_scorecard_/);
  assert.match(app, /krikbuzz_balls_/);
  assert.match(app, /navigator\.serviceWorker\.register/);
  assert.match(app, /Offline · saved scorecard/);
  assert.match(app, /Offline · saved deliveries/);
});

test('frontend exposes Open Graph and install metadata', async () => {
  const html = await read('web/index.html');
  assert.match(html, /property="og:title"/);
  assert.match(html, /property="og:description"/);
  assert.match(html, /rel="manifest"/);
  assert.match(html, /name="theme-color"/);
});
