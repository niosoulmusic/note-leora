const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createStore, freshArchive } = require('../store');

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'note-leora-'));
  return { dir, file: path.join(dir, 'notes.json') };
}

test('salva e ricarica appunti lunghi con Unicode e HTML intatti', () => {
  const { dir, file } = fixture();
  try {
    const store = createStore(file);
    const archive = freshArchive();
    const body = ('Virgolette “ ” « » ' + String.fromCharCode(39, 34) + ', emoji 🪿✨, accenti perché città. <b>HTML</b>\n').repeat(3000);
    archive.notes.push({ id: 'one', title: 'Caffè “Leora” 🪿', body, folderId: 'appunti', updatedAt: 123, pinned: false, deletedAt: null });
    store.save(archive);
    assert.deepEqual(store.load(), archive);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('rifiuta dati incompleti senza sostituire l’archivio valido', () => {
  const { dir, file } = fixture();
  try {
    const store = createStore(file);
    const archive = freshArchive();
    store.save(archive);
    assert.throws(() => store.save({ version: 1, folders: [], notes: [] }), /Cartella principale/);
    assert.deepEqual(store.load(), archive);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('recupera l’ultima copia valida se il file principale è corrotto', () => {
  const { dir, file } = fixture();
  try {
    const store = createStore(file);
    const first = freshArchive();
    first.notes.push({ id: 'first', title: 'Versione valida', body: 'test', folderId: 'appunti', updatedAt: 1 });
    store.save(first);
    const second = structuredClone(first);
    second.notes[0].title = 'Versione nuova';
    store.save(second);
    fs.writeFileSync(file, '{"version":1,"notes":');
    assert.deepEqual(store.load(), first);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('se principale e .bak sono entrambi illeggibili conserva entrambi i file rotti', () => {
  const { dir, file } = fixture();
  try {
    const store = createStore(file);
    store.save(freshArchive());
    fs.writeFileSync(file, 'principale-rotta');
    fs.writeFileSync(file + '.bak', 'bak-rotta');
    const loaded = store.load();
    assert.equal(loaded.version, 1);
    assert.ok(fs.readdirSync(dir).some(name => name.startsWith('notes.json.corrupt-')));
    assert.ok(fs.readdirSync(dir).some(name => name.startsWith('notes.json.bak.corrupt-')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('salvando su file principale illeggibile conserva il vecchio file', () => {
  const { dir, file } = fixture();
  try {
    const store = createStore(file);
    fs.writeFileSync(file, 'rotta');
    store.save(freshArchive());
    assert.ok(fs.readdirSync(dir).some(name => name.startsWith('notes.json.corrupt-')));
    assert.equal(store.load().version, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('terminare il processo durante scritture ripetute non lascia un archivio parziale', async () => {
  const { dir, file } = fixture();
  try {
    createStore(file).save(freshArchive());
    const script = [
      "const {createStore,freshArchive}=require('./store');",
      "const s=createStore(process.argv[1]);let n=0;process.stdout.write('ready\\n');",
      "setInterval(()=>{const a=freshArchive();a.notes.push({id:'n',title:'versione '+n,body:'🙂'.repeat(50000),folderId:'appunti',updatedAt:Date.now()});s.save(a);n++},1);"
    ].join('');
    const child = spawn(process.execPath, ['-e', script, file], { cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'] });
    await new Promise((resolve, reject) => {
      child.once('error', reject);
      let out = '';
      child.stdout.on('data', chunk => { out += chunk; if (out.includes('ready')) resolve(); });
    });
    await new Promise(resolve => setTimeout(resolve, 30));
    child.kill('SIGKILL');
    await new Promise(resolve => child.once('close', resolve));
    const recovered = createStore(file).load();
    assert.equal(recovered.version, 1);
    assert.ok(Array.isArray(recovered.notes));
    if (recovered.notes.length) assert.equal(Array.from(recovered.notes[0].body).length, 50000);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
