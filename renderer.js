const allowedTags = ['p', 'br', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'blockquote', 'ul', 'ol', 'li', 'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'img', 'input'];
const clean = html => DOMPurify.sanitize(html || '', {
  ALLOWED_TAGS: allowedTags,
  ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'type', 'checked', 'value', 'colspan', 'rowspan'],
  ADD_DATA_URI_TAGS: ['img'],
  ALLOWED_URI_REGEXP: /^(data|file|http|https|mailto):|^[a-z-]+$/i,
  ALLOW_DATA_ATTR: false,
  FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'form', 'video', 'audio']
});
const $ = selector => document.querySelector(selector);
let data;
let view = 'all';
let activeId = null;
let saveTimer;

const now = () => Date.now();
const noteById = id => data.notes.find(note => note.id === id);
const makeId = () => crypto.randomUUID();

let saving = false;
let pendingSave = false;
function persist() {
  if (saving) { pendingSave = true; return; }
  saving = true; pendingSave = false;
  Promise.resolve(window.noteLeora.saveAsync?.(data)).then(result => {
    saving = false;
    if (pendingSave) { pendingSave = false; persist(); return; }
    if (result?.ok === false) {
      $('#save-status').textContent = 'Errore nel salvataggio';
      $('#save-status').style.color = '#c64b40';
    } else {
      $('#save-status').textContent = 'Tutto salvato';
      $('#save-status').style.color = '';
    }
  }).catch(error => { saving = false; if (pendingSave) { pendingSave = false; persist(); return; } $('#save-status').textContent = 'Errore nel salvataggio'; $('#save-status').style.color = '#c64b40'; console.error(error); });
}
function flushPersist() { clearTimeout(saveTimer); saveTimer = null; persist(); }
function markChanged() {
  $('#save-status').textContent = 'Salvataggio…';
  if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; persist(); }, 1000);
}

const BLOCK_TAGS = new Set(['P', 'DIV', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'TR']);
function plain(html, limit = Infinity) {
  const box = document.createElement('div');
  box.innerHTML = html;
  const walk = node => {
    let out = '';
    for (const child of node.childNodes) {
      if (child.nodeType === 3) { out += child.textContent; if (out.length >= limit) return out.slice(0, limit); }
      else if (child.nodeType === 1) {
        if (child.tagName === 'BR') out += '\n';
        else {
          if (BLOCK_TAGS.has(child.tagName) && out && !out.endsWith('\n')) out += '\n';
          out += walk(child);
          if (BLOCK_TAGS.has(child.tagName)) out += '\n';
        }
      }
      if (out.length >= limit) return out.slice(0, limit);
    }
    return out;
  };
  return walk(box).split('\n').map(line => line.replace(/[ \t]+/g, ' ').trim()).join('\n').trim();
}

function askText(label, initial = '') {
  const dialog = $('#ask-dialog'); const input = $('#ask-input');
  $('#ask-label').textContent = label; input.value = initial; dialog.hidden = false; input.focus();
  return new Promise(resolve => {
    const done = value => { dialog.hidden = true; $('#ask-ok').onclick = null; $('#ask-cancel').onclick = null; resolve(value); };
    $('#ask-ok').onclick = () => done(input.value);
    $('#ask-cancel').onclick = () => done(null);
    input.onkeydown = event => { if (event.key === 'Enter') done(input.value); if (event.key === 'Escape') done(null); };
  });
}

function dateLabel(timestamp) {
  const date = new Date(timestamp);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return date.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  return date.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
}

function selectedFolderName() {
  if (view === 'recent') return 'Eliminati di recente';
  if (view === 'all') return 'Tutti gli appunti';
  return data.folders.find(folder => folder.id === view)?.name || 'Tutti gli appunti';
}

function visibleNotes() {
  const query = $('#search').value.trim().toLocaleLowerCase('it');
  let notes = data.notes.filter(note => view === 'recent' ? note.deletedAt : !note.deletedAt);
  if (query) notes = notes.filter(note => (note.title + ' ' + plain(note.body)).toLocaleLowerCase('it').includes(query));
  else if (view !== 'all' && view !== 'recent') notes = notes.filter(note => note.folderId === view);
  return notes.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt);
}

function renderFolders() {
  const folders = $('#folder-list');
  folders.replaceChildren();
  for (const folder of data.folders) {
    const row = document.createElement('button');
    row.className = 'folder-row' + (view === folder.id ? ' selected' : '');
    row.dataset.view = folder.id;
    row.innerHTML = '<span class="folder-icon">▱</span><span class="folder-name"></span><span class="count"></span>';
    row.querySelector('.folder-name').textContent = folder.name;
    row.querySelector('.count').textContent = data.notes.filter(note => !note.deletedAt && note.folderId === folder.id).length;
    row.addEventListener('click', () => { flushPersist(); view = folder.id; activeId = null; render(); });
    if (folder.id !== 'appunti') {
      const rename = document.createElement('span'); rename.className = 'folder-action'; rename.textContent = '✎'; rename.title = 'Rinomina cartella';
      const del = document.createElement('span'); del.className = 'folder-action'; del.textContent = '🗑'; del.title = 'Elimina cartella';
      row.append(rename, del);
      rename.addEventListener('click', async event => { event.stopPropagation(); const name = await askText('Rinomina cartella', folder.name); if (name?.trim()) { folder.name = name.trim(); flushPersist(); render(); } });
      del.addEventListener('click', event => { event.stopPropagation(); if (confirm('Eliminare la cartella “' + folder.name + '”? Gli appunti resteranno in Appunti.')) { data.notes.filter(note => note.folderId === folder.id).forEach(note => { note.folderId = 'appunti'; note.updatedAt = now(); }); data.folders = data.folders.filter(item => item.id !== folder.id); if (activeId && noteById(activeId)?.folderId === 'appunti') activeId = null; view = 'all'; flushPersist(); render(); } });
    }
    folders.append(row);
  }
  document.querySelectorAll('.folder-row[data-view="all"],.folder-row[data-view="recent"]').forEach(row => row.classList.toggle('selected', row.dataset.view === view));
  $('#all-count').textContent = data.notes.filter(note => !note.deletedAt).length;
  $('#trash-count').textContent = data.notes.filter(note => note.deletedAt).length;
}

function renderList() {
  const list = $('#notes-list');
  list.replaceChildren();
  const notes = visibleNotes();
  $('#list-title').textContent = selectedFolderName();
  $('#list-eyebrow').textContent = $('#search').value.trim() ? 'RISULTATI DELLA RICERCA' : (view === 'recent' ? 'PUOI ANCORA RECUPERARLI' : 'I TUOI APPUNTI');
  for (const note of notes) {
    const card = document.createElement('article');
    card.className = 'note-card' + (note.id === activeId ? ' selected' : '');
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    const heading = document.createElement('h2');
    if (note.pinned && !note.deletedAt) {
      const pin = document.createElement('span'); pin.className = 'pin'; pin.textContent = '●'; heading.append(pin);
    }
    const title = document.createElement('span'); title.textContent = note.title || 'Nuovo appunto'; heading.append(title);
    const meta = document.createElement('div'); meta.className = 'note-meta'; meta.textContent = dateLabel(note.updatedAt);
    const preview = document.createElement('div'); preview.className = 'note-preview'; preview.textContent = plain(note.body, 300) || 'Nessun testo';
    card.append(heading, meta, preview);
    const select = () => { flushPersist(); activeId = note.id; render(); };
    card.addEventListener('click', select);
    card.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(); } });
    list.append(card);
  }
  $('#empty-list').hidden = notes.length !== 0;
}

function renderEditor() {
  const note = noteById(activeId);
  $('#editor').hidden = !note;
  $('#editor-empty').hidden = !!note;
  if (!note) return;
  $('#note-title').value = note.title;
  $('#note-body').innerHTML = clean(note.body);
  $('#note-date').textContent = 'Modificato ' + dateLabel(note.updatedAt);
  $('#pin-note').textContent = note.pinned ? '★' : '☆';
  $('#pin-note').classList.toggle('is-pinned', !!note.pinned);
  $('#pin-note').title = note.pinned ? 'Togli dai fissati' : 'Fissa in alto';
  const move = $('#move-folder');
  move.replaceChildren();
  for (const folder of data.folders) {
    const option = document.createElement('option');
    option.value = folder.id; option.textContent = folder.name; option.selected = folder.id === note.folderId;
    move.append(option);
  }
  const deleted = !!note.deletedAt;
  $('#delete-note').hidden = deleted;
  $('#pin-note').hidden = deleted;
  $('#export-text').hidden = deleted;
  $('#export-pdf').hidden = deleted;
  $('#move-folder').disabled = deleted;
  const oldRecovery = $('#recover-note'); if (oldRecovery) oldRecovery.remove();
  const oldPurge = $('#purge-note'); if (oldPurge) oldPurge.remove();
  if (deleted) {
    const recovery = document.createElement('button'); recovery.id = 'recover-note'; recovery.className = 'icon-button'; recovery.textContent = '↶ Recupera';
    const purge = document.createElement('button'); purge.id = 'purge-note'; purge.className = 'icon-button danger'; purge.textContent = 'Elimina per sempre';
    $('#delete-note').parentElement.insertBefore(recovery, $('#delete-note'));
    $('#delete-note').parentElement.insertBefore(purge, $('#delete-note'));
    recovery.addEventListener('click', () => { note.deletedAt = null; note.updatedAt = now(); view = note.folderId; flushPersist(); render(); });
    purge.addEventListener('click', () => {
      if (confirm('Eliminare per sempre questo appunto?')) { data.notes = data.notes.filter(item => item.id !== note.id); activeId = null; flushPersist(); render(); }
    });
  }
  const words = plain(note.body).split(/\s+/).filter(Boolean).length;
  $('#word-count').textContent = words + (words === 1 ? ' parola' : ' parole');
}

function render() { renderFolders(); renderList(); renderEditor(); }

function createNote() {
  const folderId = data.folders.some(folder => folder.id === view) ? view : 'appunti';
  const note = { id: makeId(), title: '', body: '', folderId, pinned: false, deletedAt: null, createdAt: now(), updatedAt: now() };
  data.notes.push(note); activeId = note.id; view = folderId; flushPersist(); render();
  $('#note-title').focus();
}

let renderListTimer;
function scheduleRenderList() {
  if (renderListTimer) return;
  renderListTimer = setTimeout(() => { renderListTimer = null; renderList(); }, 1000);
}
function updateActive(changedTitle = false) {
  const note = noteById(activeId);
  if (!note || note.deletedAt) return;
  note.title = $('#note-title').value;
  document.querySelectorAll('#note-body input[type="checkbox"]').forEach(input => {
    if (input.checked) input.setAttribute('checked', ''); else input.removeAttribute('checked');
  });
  note.body = $('#note-body').innerHTML;
  note.updatedAt = now();
  markChanged();
  scheduleRenderList();
  if (changedTitle) $('#note-date').textContent = 'Modificato ' + dateLabel(note.updatedAt);
  const bodySnapshot = note.body;
  setTimeout(() => { const words = plain(bodySnapshot).split(/\s+/).filter(Boolean).length; $('#word-count').textContent = words + (words === 1 ? ' parola' : ' parole'); }, 1000);
}

function insertHtml(html) {
  $('#note-body').focus();
  document.execCommand('insertHTML', false, clean(html));
  updateActive();
}

function imageDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) return reject(new Error('Formato immagine non supportato'));
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function insertImage(file) {
  try {
    const url = await imageDataUrl(file);
    const fileUrl = await window.noteLeora.saveImage(url);
    const escaped = String(fileUrl || url).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    $('#note-body').focus(); document.execCommand('insertHTML', false, '<p><img src="' + escaped + '" alt="Immagine"></p>'); updateActive();
  } catch (error) { alert('Non riesco ad aggiungere questa immagine. Scegli un PNG, JPEG, GIF o WebP.'); }
}

async function exportNote(kind) {
  const note = noteById(activeId);
  if (!note) return;
  const body = note.body;
  const text = (note.title ? note.title + '\n\n' : '') + plain(body);
  const result = await window.noteLeora.exportNote({ kind, title: note.title, html: body, text });
  if (!result.canceled) $('#save-status').textContent = 'Esportazione completata';
}

document.addEventListener('DOMContentLoaded', async () => {
  data = await window.noteLeora.load();
  $('#search').addEventListener('input', renderList);
  $('#search').addEventListener('keydown', event => { if (event.key === 'Escape') { $('#search').value = ''; renderList(); } });
  document.querySelectorAll('.folder-row[data-view]').forEach(row => row.addEventListener('click', () => { flushPersist(); view = row.dataset.view; activeId = null; render(); }));
  $('#new-note').addEventListener('click', createNote);
  $('#list-new').addEventListener('click', createNote);
  $('#welcome-new').addEventListener('click', createNote);
  window.noteLeora.onNewNote(createNote);
  window.noteLeora.onFocusSearch(() => $('#search').focus());
  window.noteLeora.onExportNote(exportNote);
  $('#add-folder').addEventListener('click', async () => {
    const name = await askText('Nome della nuova cartella');
    if (!name || !name.trim()) return;
    const folder = { id: makeId(), name: name.trim(), createdAt: now() };
    data.folders.push(folder); view = folder.id; activeId = null; flushPersist(); render();
  });
  document.querySelector('.folder-heading').addEventListener('contextmenu', event => event.preventDefault());
  $('#folder-list').addEventListener('contextmenu', event => {
    const row = event.target.closest('.folder-row');
    if (!row) return;
    event.preventDefault();
    const folder = data.folders.find(item => item.id === row.dataset.view);
    if (!folder || folder.id === 'appunti') return;
    if (confirm('Eliminare la cartella “' + folder.name + '”? Gli appunti resteranno in Appunti.')) {
      data.notes.filter(note => note.folderId === folder.id).forEach(note => { note.folderId = 'appunti'; note.updatedAt = now(); });
      data.folders = data.folders.filter(item => item.id !== folder.id);
      if (activeId && noteById(activeId)?.folderId === 'appunti') activeId = null;
      view = 'all'; flushPersist(); render();
    }
  });
  $('#note-title').addEventListener('input', () => updateActive(true));
  $('#note-body').addEventListener('input', () => updateActive());
  $('#note-body').addEventListener('change', () => updateActive());
  $('#note-body').addEventListener('paste', async event => {
    const file = [...(event.clipboardData?.files || [])].find(item => item.type.startsWith('image/'));
    if (file) { event.preventDefault(); await insertImage(file); return; }
    const html = event.clipboardData?.getData('text/html');
    if (html) { event.preventDefault(); insertHtml(html); return; }
    const text = event.clipboardData?.getData('text/plain');
    if (text !== undefined) { event.preventDefault(); document.execCommand('insertText', false, text); updateActive(); }
  });
  $('#note-body').addEventListener('dragover', event => { if ([...(event.dataTransfer?.types || [])].includes('Files')) event.preventDefault(); });
  $('#note-body').addEventListener('drop', async event => {
    const file = [...(event.dataTransfer?.files || [])].find(item => item.type.startsWith('image/'));
    if (file) { event.preventDefault(); await insertImage(file); }
  });
  document.querySelectorAll('.formatbar [data-command]').forEach(button => {
    button.addEventListener('mousedown', event => event.preventDefault());
    button.addEventListener('click', () => { $('#note-body').focus(); document.execCommand(button.dataset.command, false); updateActive(); });
  });
  $('#block-style').addEventListener('change', event => {
    $('#note-body').focus(); document.execCommand('formatBlock', false, event.target.value); updateActive();
  });
  $('#checklist').addEventListener('mousedown', event => event.preventDefault());
  $('#checklist').addEventListener('click', () => { $('#note-body').focus(); document.execCommand('insertHTML', false, '<ul><li><input type="checkbox"> Da fare</li></ul>'); updateActive(); });
  $('#insert-link').addEventListener('mousedown', event => event.preventDefault());
  $('#insert-link').addEventListener('click', async () => {
    const selection = window.getSelection();
    const range = selection?.getRangeAt?.(0)?.cloneRange?.();
    const href = await askText('Indirizzo del link (https://, http:// o mailto:)');
    if (!href || !/^(https?:\/\/|mailto:)/i.test(href)) return;
    $('#note-body').focus();
    if (range) { const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range); }
    document.execCommand('createLink', false, href); updateActive();
  });
  $('#note-body').addEventListener('click', event => {
    const link = event.target.closest?.('a');
    if (link?.href) { event.preventDefault(); window.noteLeora.openExternal(link.href); }
  });
  $('#insert-table').addEventListener('mousedown', event => event.preventDefault());
  $('#insert-table').addEventListener('click', () => insertHtml('<table><tbody><tr><td>Riga 1</td><td>Colonna 2</td></tr><tr><td>Riga 2</td><td></td></tr></tbody></table><p><br></p>'));
  $('#insert-image').addEventListener('click', () => $('#image-file').click());
  $('#image-file').addEventListener('change', event => { if (event.target.files?.[0]) insertImage(event.target.files[0]); event.target.value = ''; });
  $('#pin-note').addEventListener('click', () => { const note = noteById(activeId); if (note) { note.pinned = !note.pinned; note.updatedAt = now(); flushPersist(); render(); } });
  $('#delete-note').addEventListener('click', () => { const note = noteById(activeId); if (note) { note.deletedAt = now(); note.updatedAt = now(); view = 'recent'; flushPersist(); render(); } });
  $('#move-folder').addEventListener('change', event => { const note = noteById(activeId); if (note) { note.folderId = event.target.value; note.updatedAt = now(); view = note.folderId; flushPersist(); render(); } });
  $('#export-text').addEventListener('click', () => exportNote('txt'));
  $('#export-pdf').addEventListener('click', () => exportNote('pdf'));
  document.addEventListener('keydown', event => {
    const modifier = event.metaKey || event.ctrlKey;
    if (modifier && event.key.toLowerCase() === 'n') { event.preventDefault(); createNote(); }
    if (modifier && event.key.toLowerCase() === 'f') { event.preventDefault(); $('#search').focus(); }
  });
  window.addEventListener('beforeunload', () => { try { window.noteLeora.save(data); } catch {} });
  render();
  if (data.notes.filter(note => !note.deletedAt).length === 0) $('#editor-empty').hidden = false;
});
