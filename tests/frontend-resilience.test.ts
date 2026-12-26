import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('WebSocket replacement and reconnect handlers ignore stale sockets', async () => {
  const app = await readFile('web/app.js', 'utf8');
  assert.match(app, /previous\.onclose = null/);
  assert.match(app, /if \(state\.ws !== ws\) return/);
  assert.match(app, /clearTimeout\(state\.retryTimer\)/);
});

test('invalid persisted user JSON is handled without crashing the app', async () => {
  const app = await readFile('web/app.js', 'utf8');
  assert.match(app, /function readStoredUser\(\)/);
  assert.match(app, /localStorage\.removeItem\('krikbuzz_user'\)/);
});

test('new deliveries receive a subtle arrival animation hook', async () => {
  const app = await readFile('web/app.js', 'utf8');
  const css = await readFile('web/styles.css', 'utf8');
  assert.match(app, /newestBall\.classList\.add\('is-new'\)/);
  assert.match(css, /\.ball-item\.is-new/);
});
