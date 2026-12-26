const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright-core');
const root = path.join(__dirname, '..');
const port = 9600 + Math.floor(Math.random() * 400);
const electron = require('electron');
let app, browser, page, output = ''; let completed = false;
async function launch(profile) {
  app = spawn(electron, [...(process.platform === 'linux' ? ['--no-sandbox', '--disable-gpu'] : []), '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '.'], { cwd: root, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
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
async function closeApp(sig) {
  if (browser) { await browser.close().catch(() => {}); browser = null; }
  if (app && app.exitCode === null) { app.kill(sig || 'SIGTERM'); await new Promise(resolve => { if (app.exitCode !== null) return resolve(); app.once('exit', resolve); setTimeout(() => { if (app.exitCode === null) app.kill('SIGKILL'); }, 2500); }); }
}
async function run() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'note-leora-kill-'));
  try {
    // Prova 1: scrittura continua, SIGKILL dopo 7 secondi
    await launch(profile);
    await page.getByRole('button', { name: /Nuovo appunto/ }).first().click();
    await page.locator('#note-title').fill('Kill test');
    await page.locator('#note-body').click();
    for (let i = 0; i < 35; i++) { await page.keyboard.type('parola' + i + ' '); await page.waitForTimeout(200); }
    await page.waitForTimeout(1500);
    await closeApp('SIGKILL');
    // Prova 2: titolo A poi B, SIGKILL
    await launch(profile);
    await page.getByRole('heading', { name: 'Kill test' }).click();
    await page.locator('#note-title').fill('A');
    await page.waitForTimeout(200);
    await page.locator('#note-title').fill('B');
    await page.waitForTimeout(1500);
    await closeApp('SIGKILL');
    await launch(profile);
    await page.getByRole('heading', { name: 'B' }).click();
    const html = await page.evaluate(() => document.querySelector('#note-body').innerHTML);
    assert.match(html, /parola34/, 'Ultima parola deve sopravvivere al SIGKILL');
    const title = await page.locator('#note-title').inputValue();
    assert.equal(title, 'B', 'Titolo B deve sopravvivere, era ' + title);
    completed = true; console.log('KILL OK: scrittura continua e titolo B sopravvissuti a SIGKILL');
  } finally { await closeApp(); fs.rmSync(profile, { recursive: true, force: true }); }
}
process.on('exit', () => { if (!completed) process.exitCode = 1; });
run().catch(error => { console.error(error); process.exitCode = 1; });
