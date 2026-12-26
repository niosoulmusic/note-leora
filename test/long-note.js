const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright-core');

const root = path.join(__dirname, '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'note-leora-long-'));
const port = 9500 + Math.floor(Math.random() * 400);
const electron = require('electron');
let app, browser, page, output = ''; let completed = false;

async function launch() {
  app = spawn(electron, [...(process.platform === 'linux' ? ['--no-sandbox', '--disable-gpu', '--single-process'] : []), '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '.'], { cwd: root, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  app.stdout.on('data', chunk => { output += chunk; });
  app.stderr.on('data', chunk => { output += chunk; });
  let endpoint;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (app.exitCode !== null) throw new Error('Electron si è chiuso all’avvio:\n' + output);
    try { endpoint = await fetch('http://127.0.0.1:' + port + '/json/version'); if (endpoint.ok) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.ok(endpoint?.ok, 'Electron non ha aperto la finestra CDP. Output:\n' + output);
  browser = await chromium.connectOverCDP('http://127.0.0.1:' + port);
  page = browser.contexts()[0].pages()[0];
  await page.waitForSelector('#editor-empty');
  await page.setViewportSize({ width: 1440, height: 900 });
}
async function closeApp() {
  if (browser) { await browser.close().catch(() => {}); browser = null; }
  if (app && app.exitCode === null) {
    app.kill('SIGTERM');
    await new Promise(resolve => { if (app.exitCode !== null) return resolve(); app.once('exit', resolve); setTimeout(() => { if (app.exitCode === null) app.kill('SIGKILL'); }, 2500); });
  }
}
async function run() {
  try {
    await launch();
    await page.getByRole('button', { name: /Nuovo appunto/ }).first().click();
    await page.locator('#note-title').fill('Appunto lungo 100k');
    const body = page.locator('#note-body');
    await body.evaluate(el => { el.textContent = 'parola “x” 🪿 '.repeat(7692); });
    await page.waitForTimeout(400);
    const len = await body.evaluate(el => el.textContent.length);
    assert.ok(len >= 100000 && len < 110000, 'Corpo deve essere circa 100.000 caratteri, era ' + len);
    const before = Date.now();
    await page.locator('#note-body').click();
    await page.keyboard.press('y');
    const perf = Date.now() - before;
    assert.ok(perf < 500, 'Tasto con 100k impiegato ' + perf + ' ms');
    await page.waitForTimeout(1200);
    completed = true; console.log('LONG OK: 100k, tasto ' + perf + ' ms');
  } finally { await closeApp(); fs.rmSync(profile, { recursive: true, force: true }); }
}
process.on('exit', () => { if (!completed) process.exitCode = 1; });
run().catch(error => { console.error(error); process.exitCode = 1; });
