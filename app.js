/* ============================================================
   ORVION FORGE — Cerebro v4.3 (app.js) - PARTE 1
   Autenticación, Base de datos y Criptografía
   ============================================================ */

const state = {
  db: null, cryptoKey: null, pinSalt: null, pinBuffer: '',
  setupStep: 0, tempPin: '', editingNoteId: null,
  currentRoomId: 'general', menuOpen: false,
  currentNoteType: 'note',
};

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
  // 🛡️ Ocultar header en pantallas de bloqueo/setup
  const header = document.querySelector('.topbar');
  if (id === 'screen-lock' || id === 'screen-setup') {
    header.style.display = 'none';
  } else {
    header.style.display = 'flex';
  }
}
function renderKeypad(containerId, onKey) {
  const c = document.getElementById(containerId); c.innerHTML = '';
  ['1','2','3','4','5','6','7','8','9','','0','⌫'].forEach(k => {
    const b = document.createElement('button');
    b.className = 'key' + (k === '' || k === '⌫' ? ' fn' : '');
    b.textContent = k;
    if (k === '') b.style.visibility = 'hidden';
    b.addEventListener('click', () => onKey(k));
    c.appendChild(b);
  });
}
function updateDots(containerId, count) {
  const c = document.getElementById(containerId); c.innerHTML = '';
  for (let i = 0; i < 6; i++) {
    const d = document.createElement('div');
    d.className = 'dot' + (i < count ? ' filled' : '');
    c.appendChild(d);
  }
}
function handlePinInput(key, dotsId, maxLen = 6) {
  if (key === '⌫') state.pinBuffer = state.pinBuffer.slice(0, -1);
  else if (state.pinBuffer.length < maxLen) state.pinBuffer += key;
  updateDots(dotsId, state.pinBuffer.length);
}
function showFeedback(msg, isError = false) {
  const a = document.querySelector('.screen.active'); if (!a) return;
  const el = a.querySelector('.error');
  if (el) { el.textContent = msg; el.style.color = isError ? 'var(--rojo)' : 'var(--verde)'; }
}
function toggleMenu() {
  const m = document.getElementById('dropdown-menu');
  state.menuOpen = !state.menuOpen; m.classList.toggle('show', state.menuOpen);
}
function closeMenu() {
  const m = document.getElementById('dropdown-menu');
  state.menuOpen = false; m.classList.remove('show');
}
document.addEventListener('click', e => {
  const m = document.getElementById('dropdown-menu');
  const b = document.getElementById('btn-menu');
  if (state.menuOpen && !m.contains(e.target) && !b.contains(e.target)) closeMenu();
});

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('OrvionForgeDB', 3);
    req.onupgradeneeded = e => {
      const db = e.target.result; const v = e.oldVersion;
      if (v < 2) {
        if (db.objectStoreNames.contains('meta')) db.deleteObjectStore('meta');
        if (db.objectStoreNames.contains('notes')) db.deleteObjectStore('notes');
        db.createObjectStore('meta', { keyPath: 'id' });
        const ns = db.createObjectStore('notes', { keyPath: 'id' });
        ns.createIndex('updatedAt', 'updatedAt');
      }
      if (v < 3 && !db.objectStoreNames.contains('rooms')) {
        const rs = db.createObjectStore('rooms', { keyPath: 'id' });
        rs.put({ id: 'general', name: 'General' });
      }
    };
    req.onsuccess = e => resolve(e.target.result);
    req.onerror = e => reject(e);
  });
}
function dbGet(store, key) {
  return new Promise((resolve, reject) => {
    const r = state.db.transaction(store, 'readonly').objectStore(store).get(key);
    r.onsuccess = () => resolve(r.result); r.onerror = reject;
  });
}
function dbPut(store, value) {
  return new Promise((resolve, reject) => {
    const r = state.db.transaction(store, 'readwrite').objectStore(store).put(value);
    r.onsuccess = () => resolve(); r.onerror = e => reject(e.target.error);
  });
}
function dbDelete(store, key) {
  return new Promise((resolve, reject) => {
    const r = state.db.transaction(store, 'readwrite').objectStore(store).delete(key);
    r.onsuccess = () => resolve(); r.onerror = reject;
  });
}
function dbGetAll(store) {
  return new Promise((resolve, reject) => {
    const r = state.db.transaction(store, 'readonly').objectStore(store).getAll();
    r.onsuccess = () => resolve(r.result); r.onerror = reject;
  });
}

const enc = new TextEncoder(); const dec = new TextDecoder();
async function deriveKey(pin, salt) {
  const bk = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    bk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function encryptText(text, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text));
  return { iv: Array.from(iv), data: Array.from(new Uint8Array(ct)) };
}
async function decryptText(obj, key) {
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(obj.iv) }, key, new Uint8Array(obj.data));
    return dec.decode(pt);
  } catch { return null; }
}

async function checkFirstRun() {
  try {
    const meta = await dbGet('meta', 'pinSalt');
    if (!meta) { showScreen('screen-setup'); setupKeypad(); }
    else { state.pinSalt = new Uint8Array(meta.salt); showScreen('screen-lock'); lockKeypad(); }
  } catch (err) { alert('Error al iniciar: ' + err.message); }
}
function setupKeypad() {
  state.pinBuffer = ''; state.setupStep = 0; updateDots('setup-dots', 0); showFeedback('');
  document.querySelector('#screen-setup h1').textContent = 'Forja tu clave';
  document.getElementById('btn-confirm-pin').onclick = async () => {
    if (state.pinBuffer.length < 4) { showFeedback('Mínimo 4 dígitos', true); return; }
    if (state.setupStep === 0) {
      state.tempPin = state.pinBuffer; state.setupStep = 1;
      state.pinBuffer = ''; updateDots('setup-dots', 0); showFeedback('');
      document.querySelector('#screen-setup h1').textContent = 'Confirma tu clave';
    } else {
      if (state.pinBuffer !== state.tempPin) {
        showFeedback('No coinciden. Intenta de nuevo.', true);
        state.setupStep = 0; state.pinBuffer = ''; updateDots('setup-dots', 0); return;
      }
      try {
        showFeedback('Forjando clave...');
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const key = await deriveKey(state.pinBuffer, salt);
        const verifier = await encryptText('ORVION', key);
        await dbPut('meta', { id: 'pinSalt', salt: Array.from(salt) });
        await dbPut('meta', { id: 'verifier', iv: verifier.iv, data: verifier.data });
        state.cryptoKey = key; state.pinSalt = salt;
        showFeedback('¡Forja activada!'); setTimeout(() => enterForge(), 600);
      } catch (err) { showFeedback('Error: ' + err.message, true); }
    }
  };
  renderKeypad('setup-keypad', k => handlePinInput(k, 'setup-dots'));
}
function lockKeypad() {
  state.pinBuffer = ''; updateDots('lock-dots', 0); showFeedback('');
  renderKeypad('lock-keypad', k => {
    if (k === '⌫') state.pinBuffer = state.pinBuffer.slice(0, -1);
    else if (state.pinBuffer.length < 6) state.pinBuffer += k;
    updateDots('lock-dots', state.pinBuffer.length);
    if (state.pinBuffer.length >= 4) {
      clearTimeout(window._verifyTimeout);
      window._verifyTimeout = setTimeout(tryUnlock, 400);
    }
  });
}
async function tryUnlock() {
  if (state.pinBuffer.length < 4) return;
  try {
    const verifier = await dbGet('meta', 'verifier');
    const key = await deriveKey(state.pinBuffer, state.pinSalt);
    const test = await decryptText(verifier, key);
    if (test === 'ORVION') { state.cryptoKey = key; showFeedback('Acceso concedido'); setTimeout(() => enterForge(), 300); }
    else { showFeedback('Clave incorrecta', true); state.pinBuffer = ''; updateDots('lock-dots', 0); }
  } catch (err) { showFeedback('Error: ' + err.message, true); }
}
function enterForge() { state.pinBuffer = ''; showScreen('screen-list'); renderRooms(); loadNotes(); }
/* ============================================================
   ORVION FORGE — Cerebro v4.3 (app.js) - PARTE 2
   Lógica de la App, Notas, Contraseñas y Backup
   ============================================================ */

async function renderRooms() {
  const rooms = await dbGetAll('rooms');
  const c = document.getElementById('rooms-list'); c.innerHTML = '';
  rooms.forEach(room => {
    const chip = document.createElement('div');
    chip.className = 'room-chip' + (room.id === state.currentRoomId ? ' active' : '');
    chip.textContent = room.name;
    chip.onclick = () => { state.currentRoomId = room.id; renderRooms(); loadNotes(); };
    c.appendChild(chip);
  });
}

function setNoteType(type) {
  state.currentNoteType = type;
  document.getElementById('btn-type-note').classList.toggle('active', type === 'note');
  document.getElementById('btn-type-pass').classList.toggle('active', type === 'pass');
  document.getElementById('password-fields').classList.toggle('show', type === 'pass');
  document.getElementById('note-body').style.display = type === 'pass' ? 'none' : 'block';
}
function togglePasswordVisibility() {
  const input = document.getElementById('pass-value');
  const btn = document.getElementById('btn-eye');
  if (input.type === 'password') { input.type = 'text'; btn.textContent = '🙈'; }
  else { input.type = 'password'; btn.textContent = '👁️'; }
}
async function copyPassword() {
  const val = document.getElementById('pass-value').value;
  if (!val) return;
  try {
    await navigator.clipboard.writeText(val);
    const btn = document.getElementById('btn-copy');
    const original = btn.textContent;
    btn.textContent = '✅ Copiada (30s)';
    setTimeout(() => {
      navigator.clipboard.writeText('').catch(() => {});
      btn.textContent = original;
    }, 30000);
  } catch (err) { alert('No se pudo copiar: ' + err.message); }
}

async function loadNotes(filter = '') {
  try {
    const notes = await dbGetAll('notes');
    notes.sort((a, b) => b.updatedAt - a.updatedAt);
    const grid = document.getElementById('notes-list');
    const empty = document.getElementById('empty-msg'); grid.innerHTML = '';
    const filtered = notes.filter(n =>
      (n.roomId || 'general') === state.currentRoomId &&
      ((n.titleDec || '').toLowerCase().includes(filter.toLowerCase()) ||
       (n.bodyDec || '').toLowerCase().includes(filter.toLowerCase()) ||
       (n.siteDec || '').toLowerCase().includes(filter.toLowerCase())));
    if (filtered.length === 0) empty.style.display = 'block';
    else {
      empty.style.display = 'none';
      filtered.forEach(n => {
        const card = document.createElement('div'); card.className = 'note-card';
        const icon = n.type === 'pass' ? '🔑 ' : '';
        const subtitle = n.type === 'pass'
          ? (n.siteDec || 'Sin sitio') + ' • ' + (n.userDec || 'Sin usuario')
          : (n.bodyDec || '');
        card.innerHTML = `<h3>${icon}${escapeHtml(n.titleDec || 'Sin título')}</h3><p>${escapeHtml(subtitle)}</p>`;
        card.onclick = () => openEditor(n); grid.appendChild(card);
      });
    }
  } catch (err) { console.error(err); }
}
function escapeHtml(s) { return s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

function openEditor(note = null) {
  state.editingNoteId = note ? note.id : null;
  const type = note ? (note.type || 'note') : 'note';
  setNoteType(type);
  document.getElementById('note-title').value = note ? note.titleDec : '';
  document.getElementById('pass-site').value = note ? (note.siteDec || '') : '';
  document.getElementById('pass-user').value = note ? (note.userDec || '') : '';
  document.getElementById('pass-value').value = note ? (note.passDec || '') : '';
  document.getElementById('pass-value').type = 'password';
  document.getElementById('btn-eye').textContent = '👁️';
  document.getElementById('note-body').value = note ? note.bodyDec : '';
  // 🆕 Mostrar botón borrar solo si es una nota existente
  document.getElementById('btn-delete').style.display = note ? 'block' : 'none';
  showScreen('screen-editor');
}

async function saveCurrentNote() {
  // 🆕 Título por defecto "Sin título"
  const title = document.getElementById('note-title').value.trim() || 'Sin título';
  const body = document.getElementById('note-body').value;
  const isPass = state.currentNoteType === 'pass';
  const site = document.getElementById('pass-site').value.trim();
  const user = document.getElementById('pass-user').value.trim();
  const pass = document.getElementById('pass-value').value;
  if (!body && (!isPass || (!site && !user && !pass))) { showScreen('screen-list'); return; }
  try {
    const encTitle = await encryptText(title, state.cryptoKey);
    const encBody = await encryptText(body, state.cryptoKey);
    const note = {
      id: state.editingNoteId || 'n_' + Date.now(),
      type: isPass ? 'pass' : 'note',
      title: encTitle, body: encBody,
      titleDec: title, bodyDec: body,
      roomId: state.currentRoomId,
      updatedAt: Date.now()
    };
    if (isPass) {
      note.site = await encryptText(site, state.cryptoKey);
      note.user = await encryptText(user, state.cryptoKey);
      note.pass = await encryptText(pass, state.cryptoKey);
      note.siteDec = site; note.userDec = user; note.passDec = pass;
    }
    await dbPut('notes', note); state.editingNoteId = null;
    showScreen('screen-list'); loadNotes();
  } catch (err) { alert('Error al guardar: ' + err.message); }
}

// 🆕 Función para borrar notas
async function deleteCurrentNote() {
  if (!state.editingNoteId) return;
  if (!confirm('¿Seguro que quieres eliminar esta nota? Esta acción no se puede deshacer.')) return;
  try {
    await dbDelete('notes', state.editingNoteId);
    state.editingNoteId = null;
    showScreen('screen-list');
    loadNotes();
  } catch (err) { alert('Error al eliminar: ' + err.message); }
}

async function exportVault() {
  try {
    closeMenu();
    const rooms = await dbGetAll('rooms'); const notes = await dbGetAll('notes');
    const backup = { version: 1, exportedAt: Date.now(), rooms, notes };
    const encrypted = await encryptText(JSON.stringify(backup), state.cryptoKey);
    const blob = new Blob([JSON.stringify(encrypted)], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url;
    a.download = `orvion-forge-backup-${Date.now()}.orvion`; a.click();
    URL.revokeObjectURL(url);
    alert('✅ Bóveda exportada con éxito. Guárdala en un lugar seguro.');
  } catch (err) { alert('❌ Error al exportar: ' + err.message); }
}
function openImportModal() {
  closeMenu();
  document.getElementById('modal-import').classList.add('show');
  document.getElementById('import-error').textContent = '';
  document.getElementById('btn-confirm-import').disabled = true;
  document.getElementById('file-import').value = '';
}
function closeImportModal() { document.getElementById('modal-import').classList.remove('show'); }
document.getElementById('file-import').addEventListener('change', e => {
  const file = e.target.files[0]; const err = document.getElementById('import-error');
  const btn = document.getElementById('btn-confirm-import');
  if (!file) { btn.disabled = true; err.textContent = ''; return; }
  const name = file.name.toLowerCase();
  const ok = name.endsWith('.orvion') || name.endsWith('.orvion.json') || name.endsWith('.json') || name.endsWith('.txt');
  if (!ok) {
    btn.disabled = true; err.textContent = 'Ese no parece un archivo de bóveda. Elige el que exportaste (termina en .orvion o .json).'; err.style.color = 'var(--rojo)'; return;
  }
  btn.disabled = false; err.textContent = '';
});
async function confirmImport() {
  const file = document.getElementById('file-import').files[0]; if (!file) return;
  const err = document.getElementById('import-error');
  err.textContent = 'Leyendo archivo...'; err.style.color = 'var(--azul)';
  try {
    const text = await file.text(); let encrypted;
    try { encrypted = JSON.parse(text); } catch { err.textContent = 'No pude leer el archivo. ¿Seguro que es el .orvion que exportaste?'; err.style.color = 'var(--rojo)'; return; }
    const decrypted = await decryptText(encrypted, state.cryptoKey);
    if (!decrypted) { err.textContent = '❌ PIN incorrecto o archivo dañado.'; err.style.color = 'var(--rojo)'; return; }
    const backup = JSON.parse(decrypted);
    if (!backup.rooms || !backup.notes) { err.textContent = '❌ El archivo no tiene la estructura correcta.'; err.style.color = 'var(--rojo)'; return; }
    for (const room of backup.rooms) await dbPut('rooms', room);
    for (const note of backup.notes) await dbPut('notes', note);
    closeImportModal(); alert('✅ Bóveda restaurada con éxito.');
    state.currentRoomId = 'general'; renderRooms(); loadNotes();
  } catch (err2) { err.textContent = '❌ Error: ' + err2.message; err.style.color = 'var(--rojo)'; }
}
function lockApp() { closeMenu(); state.cryptoKey = null; state.pinBuffer = ''; showScreen('screen-lock'); lockKeypad(); }

document.addEventListener('DOMContentLoaded', async () => {
  try {
    state.db = await openDB();
    document.getElementById('btn-menu').onclick = toggleMenu;
    document.getElementById('btn-export').onclick = exportVault;
    document.getElementById('btn-import').onclick = openImportModal;
    document.getElementById('btn-logout').onclick = lockApp;
    document.getElementById('btn-cancel-import').onclick = closeImportModal;
    document.getElementById('btn-confirm-import').onclick = confirmImport;
    document.getElementById('btn-new-note').onclick = () => openEditor();
    document.getElementById('btn-save').onclick = saveCurrentNote;
    document.getElementById('btn-cancel').onclick = () => { state.editingNoteId = null; showScreen('screen-list'); };
    document.getElementById('btn-delete').onclick = deleteCurrentNote; // 🆕 Listener del botón borrar
    document.getElementById('search').oninput = e => loadNotes(e.target.value);
    document.getElementById('btn-new-room').onclick = async () => {
      const name = prompt('Nombre del nuevo cuarto:');
      if (name && name.trim()) {
        const id = 'r_' + Date.now();
        await dbPut('rooms', { id, name: name.trim() });
        state.currentRoomId = id; renderRooms(); loadNotes();
      }
    };
    document.getElementById('btn-type-note').onclick = () => setNoteType('note');
    document.getElementById('btn-type-pass').onclick = () => setNoteType('pass');
    document.getElementById('btn-eye').onclick = togglePasswordVisibility;
    document.getElementById('btn-copy').onclick = copyPassword;
    await checkFirstRun();
  } catch (err) { alert('Error fatal: ' + err.message); }
});
