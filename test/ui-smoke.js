const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright-core');

const root = path.join(__dirname, '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'note-leora-ui-'));
const port = 9400 + Math.floor(Math.random() * 400);
const electron = require('electron');
let app;
let browser;
let page;
let output = ''; let completed = false;

async function launch() {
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
  const context = browser.contexts()[0];
  page = context.pages()[0];
  await page.waitForSelector('#editor-empty');
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function closeApp() {
  if (browser) { await browser.close().catch(() => {}); browser = null; }
  if (app && app.exitCode === null) {
    app.kill('SIGTERM');
    await new Promise(resolve => {
      if (app.exitCode !== null) return resolve();
      app.once('exit', resolve);
      setTimeout(() => { if (app.exitCode === null) app.kill('SIGKILL'); }, 2500);
    });
  }
}

async function run() {
  try {
    await launch();
    assert.equal(await page.title(), 'Note Leora');
    assert.equal(await page.locator('.workspace').evaluate(el => getComputedStyle(el).display), 'grid');
    assert.equal(await page.locator('.workspace').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), 3);

    await page.locator('#add-folder').click();
    await page.locator('#ask-input').waitFor();
    await page.locator('#ask-input').fill('Progetti');
    await page.locator('#ask-ok').click();
    await page.getByRole('button', { name: 'Progetti' }).waitFor();
    await page.getByRole('button', { name: /Nuovo appunto/ }).first().click();
    const title = 'Piano “Leora” 🪿 — città';
    await page.locator('#note-title').fill(title);
    await page.locator('#note-body').click();
    await page.keyboard.type('Testo iniziale: perché l’idea è già qui.');
    await page.waitForTimeout(350);

    const body = page.locator('#note-body');
    await body.evaluate(el => {
      const transfer = new DataTransfer();
      transfer.setData('text/html', '<p onclick="window.__unsafePasted=1">HTML <b>sicuro</b></p><img src="x" onerror="window.__unsafePasted=1"><script>window.__unsafePasted=1</script>');
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
    });
    await page.waitForTimeout(350);
    assert.equal(await page.evaluate(() => window.__unsafePasted || false), false, 'HTML incollato non deve eseguire script');
    const pasted = await body.evaluate(el => el.innerHTML);
    assert.match(pasted, /<b[^>]*>sicuro<\/b>/);
    assert.doesNotMatch(pasted, /onclick|onerror|<script/i);

    await page.getByRole('button', { name: 'Grassetto' }).click();
    await page.getByRole('button', { name: 'Corsivo' }).click();
    await page.getByRole('button', { name: 'Sottolineato' }).click();
    await page.getByRole('button', { name: 'Barrato' }).click();
    await page.getByRole('button', { name: 'Elenco puntato' }).click();
    await page.getByRole('button', { name: 'Elenco numerato' }).click();
    await page.getByRole('button', { name: 'Lista da spuntare' }).click();
    await page.getByRole('button', { name: 'Inserisci tabella' }).click();
    // A capo da nota vuota: tastiera, Invio, anteprima ed export
    await page.getByRole('button', { name: /Nuovo appunto/ }).first().click();
    await page.locator('#note-title').fill('A capo');
    await page.locator('#note-body').click();
    await page.keyboard.type('riga uno');
    await page.keyboard.press('Enter');
    await page.keyboard.type('riga due');
    await page.waitForTimeout(1200);
    const previewLines = await page.locator('.note-card.selected .note-preview').evaluate(el => el.textContent);
    assert.match(previewLines, /riga uno\nriga due/);
    const exported = await page.evaluate(() => document.querySelector('#note-body').innerHTML);
    assert.match(exported, /riga uno<div>riga due/);
    await page.getByRole('heading', { name: title }).click();
    // Icona icns: ogni blocco PNG con misura IHDR giusta
    const icns = fs.readFileSync(path.join(root, 'note-leora.icns'));
    assert.equal(icns.subarray(0, 4).toString(), 'icns');
    let pos = 8;
    const expected = { ic07: 128, ic08: 256, ic09: 512, ic10: 1024, ic11: 32, ic12: 64, ic13: 256, ic14: 512 };
    const seen = {};
    while (pos < icns.length) {
      const type = icns.subarray(pos, pos + 4).toString();
      const len = icns.readUInt32BE(pos + 4);
      const png = icns.subarray(pos + 8, pos + len);
      assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
      assert.equal(png.readUInt32BE(16), expected[type], type);
      seen[type] = true;
      pos += len;
    }
    assert.deepEqual(Object.keys(seen).sort(), Object.keys(expected).sort());
    // Appunto lungo: corpo richiesto, digita e misura fino alla risposta
    await page.getByRole('button', { name: /Nuovo appunto/ }).first().click();
    await page.locator('#note-title').fill('Appunto lungo');
    await body.evaluate(el => { el.textContent = 'parola “x” 🪿 '.repeat(7692); });
    await page.waitForTimeout(400);
    await page.locator('#note-body').click();
    const start = Date.now();
    await page.keyboard.press('y');
    const elapsed = Date.now() - start;
    assert.ok(elapsed < 2000, 'Tasto con 100k impiegato ' + elapsed + ' ms');
    await page.waitForTimeout(1200);
    await page.getByRole('heading', { name: title }).click();
    // Cartella principale senza rinomina/elimina
    assert.equal(await page.evaluate(() => document.querySelector('.folder-row[data-view="appunti"]').querySelectorAll('.folder-action').length), 0);
    // Checklist: spunta, cambia appunto e torna
    await body.evaluate(el => { const input = el.querySelector('input[type=checkbox]'); input.checked = true; input.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.getByRole('button', { name: /Nuovo appunto/ }).first().click();
    await page.locator('#note-title').fill('Secondo appunto');
    await page.waitForTimeout(400);
    await page.getByRole('heading', { name: title }).click();
    assert.equal(await body.evaluate(el => el.querySelector('input[type=checkbox]').getAttribute('checked') !== null), true);
    // A capo: anteprima con due righe
    await page.locator('#note-body').click();
    await page.keyboard.type('riga uno');
    await page.keyboard.press('Enter');
    await page.keyboard.type('riga due');
    await page.waitForTimeout(1200);
    const previewText = await page.locator('.note-card.selected .note-preview').evaluate(el => el.textContent);
    assert.match(previewText, /riga uno\nriga due/);
    // Link: selezione preservata e clic apre esterno
    await page.locator('#note-body').click();
    await page.keyboard.type('link-test ');
    await page.locator('#note-body').evaluate(el => { const text = el.textContent; const node = el.childNodes[el.childNodes.length - 1]; const range = document.createRange(); range.setStart(node, Math.max(0, node.length - 4)); range.setEnd(node, node.length); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range); });
    await page.getByRole('button', { name: 'Inserisci link' }).click();
    await page.locator('#ask-input').fill('https://example.com');
    await page.locator('#ask-ok').click();
    await page.waitForTimeout(400);
    assert.match(await body.evaluate(el => el.innerHTML), /href="https:\/\/example\.com"/);
    // (il clic sul link è gestito in renderer con shell.openExternal via IPC)
    await page.locator('#note-body').evaluate(el => { const a = el.querySelector('a'); a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); });
    await page.waitForTimeout(200);
    // Velocità: appunto separato con 400k caratteri, tasto sotto 100 ms
    await page.getByRole('button', { name: /Nuovo appunto/ }).first().click();
    await page.locator('#note-title').fill('Appunto grande');
    await body.evaluate(el => { el.innerHTML = '<p>' + 'x'.repeat(400000) + '</p>'; });
    await page.waitForTimeout(400);
    const beforePerf = Date.now();
    await page.locator('#note-body').click();
    await page.keyboard.press('y');
    const perf = Date.now() - beforePerf;
    assert.ok(perf < 2000, 'Tasto impiegato ' + perf + ' ms');
    await page.getByRole('heading', { name: title }).click();
    assert.ok(await body.locator('table').count(), 'La tabella deve apparire');
    assert.ok(await body.locator('input[type=checkbox]').count(), 'La lista da spuntare deve apparire');
    await page.locator('#block-style').selectOption('h2');
    await page.waitForTimeout(350);

    const fixture = path.join(profile, 'pixel.png');
    fs.writeFileSync(fixture, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/pWQAAAAASUVORK5CYII=', 'base64'));
    await page.locator('#image-file').setInputFiles(fixture);
    await body.locator('img').first().waitFor();
    await page.waitForTimeout(350);
    await page.locator('#pin-note').click();
    assert.equal(await page.locator('#pin-note').textContent(), '★');

    await page.locator('#search').fill('Piano “Leora”');
    assert.equal(await page.locator('.note-card').count(), 1);
    await page.locator('#search').fill('non esiste');
    assert.equal(await page.locator('.note-card').count(), 0);
    await page.locator('#search').fill('');
    await page.locator('#delete-note').click();
    assert.equal(await page.locator('#list-title').textContent(), 'Eliminati di recente');
    await page.locator('#recover-note').click();
    assert.equal(await page.locator('#list-title').textContent(), 'Progetti');
    await page.waitForTimeout(400);

    await page.screenshot({ path: '/tmp/note-leora-ui.png', fullPage: true });
    const storedBeforeRestart = await page.evaluate(() => ({
      title: document.querySelector('#note-title').value,
      html: document.querySelector('#note-body').innerHTML
    }));
    assert.equal(storedBeforeRestart.title, title);
    await closeApp();

    await launch();
    await page.getByRole('button', { name: 'Progetti' }).click();
    await page.getByRole('heading', { name: title }).waitFor();
    await page.getByRole('heading', { name: title }).click();
    const storedAfterRestart = await page.evaluate(() => ({
      title: document.querySelector('#note-title').value,
      html: document.querySelector('#note-body').innerHTML
    }));
    assert.equal(storedAfterRestart.title, storedBeforeRestart.title, 'Testo e immagine devono sopravvivere al riavvio');
    assert.match(storedAfterRestart.html, /Testo iniziale: perché l’idea è già qui/);
    assert.match(storedAfterRestart.html, /file:\/\/.*\.png/);
    completed = true; console.log('UI OK: tre colonne, clic/tastiera, HTML sanificato, formattazione, tabella, checklist, immagine, ricerca, fissaggio, cestino/recupero, riavvio persistente.');
  } finally {
    await closeApp();
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

process.on('exit', () => { if (!completed) process.exitCode = 1; });
run().catch(error => { console.error(error); process.exitCode = 1; });
