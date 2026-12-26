const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function freshArchive() {
  return { version: 1, folders: [{ id: 'appunti', name: 'Appunti', createdAt: Date.now() }], notes: [] };
}

function validateArchive(value) {
  if (!value || value.version !== 1 || !Array.isArray(value.folders) || !Array.isArray(value.notes)) throw new Error('Archivio non valido');
  const ids = new Set(value.folders.map(folder => folder.id));
  if (!ids.has('appunti')) throw new Error('Cartella principale mancante');
  for (const note of value.notes) {
    if (!note || typeof note.id !== 'string' || typeof note.title !== 'string' || typeof note.body !== 'string' ||
        typeof note.folderId !== 'string' || !Number.isFinite(note.updatedAt)) throw new Error('Appunto non valido');
  }
  return value;
}

function atomicWrite(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temp = filePath + '.' + process.pid + '.tmp';
  const fd = fs.openSync(temp, 'w', 0o600);
  try { fs.writeFileSync(fd, content); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  if (fs.existsSync(filePath)) {
    let oldValid = false;
    try { oldValid = !!validateArchive(JSON.parse(fs.readFileSync(filePath, 'utf8'))); } catch { oldValid = false; }
    if (oldValid) {
      const backupTemp = filePath + '.bak.tmp';
      fs.copyFileSync(filePath, backupTemp);
      fs.renameSync(backupTemp, filePath + '.bak');
    } else {
      fs.renameSync(filePath, filePath + '.corrupt-' + Date.now() + '.json');
    }
  }
  fs.renameSync(temp, filePath);
}

function createStore(filePath) {
  return {
    load() {
      for (const candidate of [filePath, filePath + '.bak']) {
        let raw;
        try { raw = fs.readFileSync(candidate, 'utf8'); } catch (error) { if (error.code === 'ENOENT') continue; else continue; }
        try { return validateArchive(JSON.parse(raw)); } catch { fs.renameSync(candidate, candidate + '.corrupt-' + Date.now() + '.json'); continue; }
      }
      return freshArchive();
    },
    save(archive) {
      validateArchive(archive);
      atomicWrite(filePath, JSON.stringify(archive));
    }
  };
}

function id() { return crypto.randomUUID(); }

module.exports = { createStore, freshArchive, validateArchive, atomicWrite, id };
