/* ====== ISI DENGAN DATA PROYEK SUPABASE KAMU ====== */
const SUPABASE_URL = 'https://ptehoxephbznnrybdrkv.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB0ZWhveGVwaGJ6bm5yeWJkcmt2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ1MzM1MTMsImV4cCI6MjExMDEwOTUxM30.nFkRzUV59kcy-jvgVG8nqvXHytqIzQIoFrLfUQT92DM';
/* ================================================== */

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const au = $('au');

let token = null, user = null, songs = [], playlists = [], plMap = {}, view = 'all';
let queueView = 'all', queue = [], idx = -1, curId = null, shuffle = false, hist = [], seeking = false;
let mode = 'login', recovering = location.hash.includes('type=recovery');

function toast(t) { const e = $('toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('show'), 2500); }
const fmt = t => isFinite(t) ? Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0') : '0:00';

/* ---------- Auth ---------- */
function setMode(m) {
  mode = m; $('msg').textContent = '';
  const T = { login: ['Masuk ke akunmu', 'Masuk'], signup: ['Buat akun baru', 'Buat akun'], forgot: ['Kami kirim tautan reset ke email-mu', 'Kirim tautan reset'], reset: ['Buat password baru', 'Simpan password baru'] }[m];
  $('atitle').textContent = T[0]; $('abtn').textContent = T[1];
  $('un').hidden = m !== 'signup'; $('un').required = m === 'signup';
  $('em').hidden = m === 'reset'; $('em').required = m !== 'reset';
  $('pw').hidden = m === 'forgot'; $('pw').required = m !== 'forgot';
  $('pw').placeholder = m === 'reset' ? 'Password baru (min. 6 karakter)' : 'Password (min. 6 karakter)';
  $('alinks').innerHTML = m === 'login'
    ? '<a class="lnk" onclick="setMode(\'signup\')">Buat akun</a> &nbsp; <a class="lnk" onclick="setMode(\'forgot\')">Lupa password?</a>'
    : m === 'reset' ? '' : '<a class="lnk" onclick="setMode(\'login\')">Kembali ke halaman masuk</a>';
}
$('af').onsubmit = async e => {
  e.preventDefault();
  const email = $('em').value.trim(), password = $('pw').value;
  const redirectTo = location.origin + location.pathname;
  $('msg').textContent = 'Memproses…';
  let r;
  if (mode === 'login') r = await sb.auth.signInWithPassword({ email, password });
  else if (mode === 'signup') {
    r = await sb.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo, data: { username: $('un').value.trim() } } });
    if (!r.error && !r.data.session) { $('msg').textContent = 'Akun dibuat. Cek email untuk konfirmasi, lalu masuk.'; return; }
  } else if (mode === 'forgot') {
    r = await sb.auth.resetPasswordForEmail(email, { redirectTo });
    if (!r.error) { $('msg').textContent = 'Tautan reset sudah dikirim. Cek email-mu.'; return; }
  } else {
    r = await sb.auth.updateUser({ password });
    if (!r.error) { recovering = false; touch(); history.replaceState(null, '', location.pathname); toast('Password diperbarui'); start(); return; }
  }
  if (r.error) $('msg').textContent = r.error.message; else touch();
};

sb.auth.onAuthStateChange((ev, session) => {
  user = session?.user ?? null; token = session?.access_token ?? null;
  if (ev === 'PASSWORD_RECOVERY' || (recovering && session)) { showAuth('reset'); return; }
  if (session) setTimeout(start, 0); else showAuth('login');
});
function showAuth(m) { $('app').hidden = true; $('auth').hidden = false; setMode(m); stopAll(true); }

/* ---------- Data ---------- */
async function start() {
  if (!user || recovering) return;
  if (idleExpired()) { sb.auth.signOut(); toast('Sesi berakhir karena tidak aktif 5 jam'); return; }
  $('auth').hidden = true; $('app').hidden = false;
  $('hello').textContent = 'Halo, ' + (user.user_metadata?.username || user.email);
  const [s, p, ps] = await Promise.all([
    sb.from('songs').select('*').order('created_at', { ascending: false }),
    sb.from('playlists').select('*').order('created_at'),
    sb.from('playlist_songs').select('*')
  ]);
  if (s.error) return toast(s.error.message);
  songs = s.data; playlists = p.data || []; plMap = {};
  (ps.data || []).forEach(r => (plMap[r.playlist_id] ??= new Set()).add(r.song_id));
  render();
  restore();
}
async function restore() {
  if (curId) return;
  const { data } = await sb.from('player_state').select('*').maybeSingle();
  if (!data?.song_id) return;
  let v = data.view || 'all', list = listFor(v), i = list.findIndex(s => s.id === data.song_id);
  if (i < 0) { v = 'all'; list = songs; i = list.findIndex(s => s.id === data.song_id); }  // tab asal sudah tidak memuat lagu ini
  if (i >= 0) {
    queueView = v;
    const ids = new Set(list.map(s => s.id)), saved = Array.isArray(data.queue_ids) ? data.queue_ids.filter(id => ids.has(id) && id !== data.song_id) : [];
    pool = saved.length ? saved : list.map(s => s.id).filter(id => id !== data.song_id);   // sisa antrean tersimpan; kosong = bangun ulang dari tab
    play(list, i, data.position, false);
  }
}
const norm = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const keyOf = (title, artist) => norm(title) + '|' + norm(artist);
const findDup = (title, artist, exceptId) => songs.find(s => s.id !== exceptId && keyOf(s.title, s.artist) === keyOf(title, artist));
const listFor = v => v === 'all' ? songs : v === 'fav' ? songs.filter(s => s.favorite) : songs.filter(s => plMap[v]?.has(s.id));
const visible = () => listFor(view);

function render() {
  $('nav').innerHTML =
    `<button class="${view === 'all' ? 'on' : ''}" onclick="setView('all')"><span>Semua lagu</span><span class="cnt">${songs.length}</span></button>` +
    `<button class="${view === 'fav' ? 'on' : ''}" onclick="setView('fav')"><span>♥ Favorit</span><span class="cnt">${songs.filter(s => s.favorite).length}</span></button>` +
    playlists.map(p => `<button class="${view === p.id ? 'on' : ''}" onclick="setView('${p.id}')"><span>${esc(p.name)}</span><span class="cnt">${plMap[p.id]?.size || 0}</span></button>`).join('') +
    `<button onclick="newPlaylist()">＋ Playlist baru</button>`;
  const pl = playlists.find(p => p.id === view);
  $('vt').textContent = view === 'all' ? 'Semua lagu' : view === 'fav' ? 'Favorit' : pl?.name || '';
  $('delpl').hidden = !pl;
  const list = visible();
  $('addsong').hidden = !pl; $('upbtn').hidden = view !== 'all';
  const optsFor = s => '<option value="">＋</option>' + playlists.map(p => plMap[p.id]?.has(s.id)
    ? `<option value="${p.id}" disabled>✓ ${esc(p.name)}</option>` : `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  $('list').innerHTML = list.length ? list.map((s, i) => `
    <div class="row ${s.id === curId ? 'on' : ''}">
      <div class="t" onclick="playFrom(${i})"><b>${esc(s.title)}</b><small>${esc(s.artist || 'Artis tidak diketahui')}</small></div>
      <button class="fav" onclick="toggleFav('${s.id}')" aria-label="Favorit">${s.favorite ? '♥' : '♡'}</button>
      ${playlists.length ? `<select onchange="addToPl('${s.id}',this)" aria-label="Tambah ke playlist">${optsFor(s)}</select>` : ''}
      ${pl ? `<button onclick="rmFromPl('${s.id}')" title="Keluarkan dari playlist" aria-label="Keluarkan dari playlist">−</button>` : ''}
      <button onclick="openEdit('${s.id}')" title="Ubah judul dan artis" aria-label="Ubah judul dan artis">✎</button>
      ${view === 'all' ? `<button onclick="delSong('${s.id}')" title="Hapus lagu" aria-label="Hapus lagu">🗑</button>` : ''}
    </div>`).join('')
    : '<p style="color:var(--mute)">Belum ada lagu di sini. Unggah lagu atau tambahkan dari "Semua lagu".</p>';
}
function setView(v) { view = v; render(); }

/* ---------- Playback ---------- */
/* ---------- Penyimpanan file: R2 (baru) atau Supabase Storage (lagu lama) ---------- */
const R2_ON = typeof USE_R2 !== 'undefined' && USE_R2;   // saklar di config.js, default mati: unggahan baru ke Supabase
const isR2 = p => p.startsWith('r2:');
async function authHdr() { const { data } = await sb.auth.getSession(); return { Authorization: 'Bearer ' + (data.session?.access_token || '') }; }
async function getAudioUrl(path) {
  if (isR2(path)) {
    try {
      const r = await fetch(WORKER_URL + '/sign?path=' + encodeURIComponent(path.slice(3)), { headers: await authHdr() });
      if (!r.ok) throw new Error((await r.text()) || r.status);
      return (await r.json()).url;
    } catch (e) { toast('Gagal memuat lagu: ' + e.message); return null; }
  }
  const { data, error } = await sb.storage.from('songs').createSignedUrl(path, 7200);
  if (error) { toast('Gagal memuat lagu: ' + error.message); return null; }
  return data.signedUrl;
}
async function removeFile(path) {
  if (isR2(path)) {
    try {
      const r = await fetch(WORKER_URL + '/file?path=' + encodeURIComponent(path.slice(3)), { method: 'DELETE', headers: await authHdr() });
      return r.ok ? null : new Error((await r.text()) || r.status);
    } catch (e) { return e; }
  }
  const { error } = await sb.storage.from('songs').remove([path]);
  return error;
}
let pool = [];  // id lagu yang belum diputar di antrian
let lastSave = 0, pendingSeek = 0, urlAt = 0;
async function play(list, i, startAt = 0, auto = true) {
  queue = list; idx = i;
  const s = queue[i]; if (!s) return;
  const url = await getAudioUrl(s.file_path);
  if (!url) return;
  curId = s.id; urlAt = Date.now(); pendingSeek = startAt; au.src = url;
  pool = pool.filter(id => id !== s.id);  // lagu yang diputar keluar dari antrian
  if ($('qd').open) renderQueue();
  $('pbar').hidden = false;
  if (auto) au.play().catch(() => {});
  saveState(startAt);
  $('np').textContent = s.title + (s.artist ? ' — ' + s.artist : '');
  setMedia(s);
  render();
}
function playFrom(i) {
  if (curId) hist.push(curId);
  const list = visible();
  if (!(queueOn && curId && queueView === view)) { queueView = view; pool = list.map(s => s.id); }  // antrian baru dari tab ini
  play(list, i);   // pilihan manual: langsung diputar, sisa antrian tetap
}
function toggle() { if (!au.src) { const l = visible(); queueView = view; pool = l.map(s => s.id); if (l.length) play(l, shuffle ? Math.floor(Math.random() * l.length) : 0); return; } if (au.paused && Date.now() - urlAt > 5400000) return play(queue, idx, au.currentTime, true); au.paused ? au.play() : au.pause(); }
function next() {
  if (!queue.length) return;
  if (curId) hist.push(curId);
  if (queueOn) return nextFromQueue();
  let n;
  if (shuffle && queue.length > 1) { do { n = Math.floor(Math.random() * queue.length); } while (n === idx); }
  else n = (idx + 1) % queue.length;
  play(queue, n);
}
function nextFromQueue() {
  const ids = queue.map(s => s.id), alive = new Set(ids);
  pool = pool.filter(id => alive.has(id) && id !== curId);
  if (!pool.length) {   // antrian habis: isi ulang dengan semua lagu di tab ini
    pool = ids.filter(id => id !== curId);
    if (!pool.length) pool = ids;
    toast('Antrian habis, diisi ulang');
  }
  let id;
  if (shuffle) id = pool[Math.floor(Math.random() * pool.length)];
  else {   // sesuai urutan daftar, lanjut dari lagu sekarang, lewati yang sudah diputar
    for (let k = 1; k <= ids.length; k++) { const c = ids[(idx + k) % ids.length]; if (pool.includes(c)) { id = c; break; } }
  }
  play(queue, queue.findIndex(s => s.id === id));
}
function prev() {
  if (!queue.length) return;
  if (au.currentTime > 3) { au.currentTime = 0; return; }
  if ((shuffle || queueOn) && hist.length) {
    const id = hist.pop(), n = queue.findIndex(s => s.id === id);
    if (n >= 0) return play(queue, n);
  }
  play(queue, (idx - 1 + queue.length) % queue.length);
}
function stopAll(silent) { $('pbar').hidden = true; pendingSeek = 0; au.pause(); au.removeAttribute('src'); au.load(); curId = null; $('np').textContent = 'Belum ada lagu diputar'; $('seek').value = 0; $('cur').textContent = $('dur').textContent = '0:00'; pool = []; if (!silent) render(); }
async function stopBtn() { stopAll(); await clearState(); }
async function saveState(pos = au.currentTime) {
  if (!user || !curId) return;
  lastSave = Date.now();
  await sb.from('player_state').upsert({ user_id: user.id, song_id: curId, position: Math.floor(pos || 0), view: queueView, queue_ids: pool, updated_at: new Date().toISOString() });
}
function saveBeacon() {
  try {
    fetch(SUPABASE_URL + '/rest/v1/player_state?on_conflict=user_id', {
      method: 'POST', keepalive: true,
      headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ user_id: user.id, song_id: curId, position: Math.floor(au.currentTime || 0), view: queueView, queue_ids: pool, updated_at: new Date().toISOString() })
    });
  } catch {}
}
async function clearState() { if (user) await sb.from('player_state').delete().eq('user_id', user.id); }
const queueOn = true;   // antrian selalu aktif (tanpa tombol)
try { shuffle = localStorage.getItem('enjoymuse_shuffle') === '1'; } catch {}   // ingat pilihan acak
$('shuf').classList.toggle('on', shuffle);
function toggleShuffle() {
  shuffle = !shuffle; hist = [];
  try { localStorage.setItem('enjoymuse_shuffle', shuffle ? '1' : '0'); } catch {}
  $('shuf').classList.toggle('on', shuffle);
  toast(shuffle ? 'Acak aktif' : 'Acak mati');
  if ($('qd').open) renderQueue();
}

/* ---------- Lihat antrian ---------- */
function renderQueue() {
  $('qtab').textContent = queueView === 'all' ? 'Semua lagu' : queueView === 'fav' ? 'Favorit' : (playlists.find(p => p.id === queueView)?.name || 'Playlist');
  const cur = queue.find(s => s.id === curId);
  if (!cur) {
    $('qnow').innerHTML = '<p class="mute" style="margin:0">Belum ada lagu diputar. Putar sebuah lagu untuk membuat antrian dari tab itu.</p>';
    $('qcnt').textContent = ''; $('qlist').innerHTML = ''; return;
  }
  const left = new Set(pool);
  let order = [];
  if (shuffle) order = queue.filter(s => left.has(s.id));
  else for (let k = 1; k <= queue.length; k++) { const s = queue[(idx + k) % queue.length]; if (left.has(s.id)) order.push(s); }
  $('qnow').innerHTML = `<small>Sedang diputar</small><b>${esc(cur.title)}</b><small>${esc(cur.artist || '')}</small>`;
  $('qcnt').textContent = `${order.length} lagu tersisa` + (shuffle ? ' · acak aktif, berikutnya dipilih acak dari daftar ini' : '');
  $('qlist').innerHTML = order.length
    ? order.map((s, i) => `<div class="arow qrow"><span class="qn">${i + 1}</span><span><b>${esc(s.title)}</b><small>${esc(s.artist || '')}</small></span></div>`).join('')
    : '<p class="mute">Antrian kosong. Akan diisi ulang saat lagu ini selesai.</p>';
}
function openQueue() { renderQueue(); $('qd').showModal(); }

au.onended = next;
au.onplay = () => $('pp').textContent = '⏸';
au.onpause = () => { $('pp').textContent = '▶'; if (!au.ended) saveState(); };
au.onloadedmetadata = () => { $('seek').max = Math.floor(au.duration) || 0; $('dur').textContent = fmt(au.duration); if (pendingSeek) { au.currentTime = Math.min(pendingSeek, au.duration || pendingSeek); $('seek').value = pendingSeek; $('cur').textContent = fmt(pendingSeek); pendingSeek = 0; } };
au.ontimeupdate = () => { if (!seeking) { $('seek').value = au.currentTime; $('cur').textContent = fmt(au.currentTime); } if (!au.paused && Date.now() - lastSave > 10000) saveState(); };
au.onerror = () => { if (au.src) toast('Lagu tidak bisa diputar'); };
$('seek').oninput = e => { seeking = true; $('cur').textContent = fmt(+e.target.value); };
$('seek').onchange = e => { au.currentTime = +e.target.value; seeking = false; saveState(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) saveState(); });
addEventListener('pagehide', e => { if (curId && user && token) saveBeacon(); if (!e.persisted) au.pause(); });

/* ---------- Favorit & playlist ---------- */
async function toggleFav(id) {
  const s = songs.find(x => x.id === id), v = !s.favorite;
  const { error } = await sb.from('songs').update({ favorite: v }).eq('id', id);
  if (error) return toast(error.message);
  s.favorite = v; render();
}
async function newPlaylist() {
  const name = prompt('Nama playlist baru:'); if (!name?.trim()) return;
  const { data, error } = await sb.from('playlists').insert({ name: name.trim() }).select().single();
  if (error) return toast(error.message);
  playlists.push(data); view = data.id; render();
}
async function delPlaylist() {
  const p = playlists.find(x => x.id === view);
  if (!p || !confirm(`Hapus playlist "${p.name}"? Lagunya tidak ikut terhapus.`)) return;
  const { error } = await sb.from('playlists').delete().eq('id', p.id);
  if (error) return toast(error.message);
  playlists = playlists.filter(x => x.id !== p.id); delete plMap[p.id]; view = 'all'; render();
}
async function addToPl(songId, sel) {
  const pid = sel.value; sel.value = ''; if (!pid) return;
  const pname = playlists.find(p => p.id === pid)?.name;
  if (plMap[pid]?.has(songId)) return toast('Lagu ini sudah ada di playlist ' + pname);
  const { error } = await sb.from('playlist_songs').insert({ playlist_id: pid, song_id: songId });
  if (error && error.code !== '23505') return toast(error.message);
  (plMap[pid] ??= new Set()).add(songId);
  toast(error ? 'Lagu ini sudah ada di playlist ' + pname : 'Ditambahkan ke ' + pname);
  render();
}
async function rmFromPl(songId) {
  const { error } = await sb.from('playlist_songs').delete().eq('playlist_id', view).eq('song_id', songId);
  if (error) return toast(error.message);
  plMap[view].delete(songId); render();
}

/* ---------- Upload & hapus ---------- */
let staged = [];
function openUpload() { renderStaged(); $('upd').showModal(); }
function closeUpload(clear) { if (clear) staged = []; $('upd').close(); }
$('pick').onchange = e => { [...e.target.files].forEach(f => staged.push({ f, artist: '' })); e.target.value = ''; renderStaged(); };
function dupStatus() {
  const seen = new Set();
  return staged.map(x => {
    if (!x.artist.trim()) return null;
    const title = x.f.name.replace(/\.[^.]+$/, ''), k = keyOf(title, x.artist);
    if (findDup(title, x.artist)) return 'Sudah ada di perpustakaan';
    if (seen.has(k)) return 'Duplikat di daftar ini';
    seen.add(k); return null;
  });
}
function renderStaged() {
  const dups = dupStatus();
  $('stg').innerHTML = staged.length ? staged.map((x, i) => `
    <div class="sitem"><div class="srow"><div class="sn" title="${esc(x.f.name)}">${esc(x.f.name)}</div>
      <input type="text" placeholder="Nama artis (wajib)" value="${esc(x.artist)}" oninput="staged[${i}].artist=this.value;this.classList.remove('bad')">
      <button onclick="staged.splice(${i},1);renderStaged()" aria-label="Hapus dari daftar">✕</button></div>
      ${dups[i] ? `<div class="dup">${dups[i]} — akan dilewati</div>` : ''}</div>`).join('')
    : '<p class="mute">Belum ada file dipilih.</p>';
}
async function doUpload() {
  if (!staged.length) return toast('Pilih file dulu');
  const inputs = [...document.querySelectorAll('#stg input')];
  const bad = inputs.filter((el, i) => !staged[i].artist.trim());
  if (bad.length) { bad.forEach(el => el.classList.add('bad')); bad[0].focus(); return toast('Nama artis wajib diisi untuk semua file'); }
  const dups = dupStatus(), items = staged.filter((_, i) => !dups[i]), skipped = staged.filter((_, i) => dups[i]);
  if (!items.length) { renderStaged(); return toast('Semua file sudah ada di perpustakaan'); }
  $('go').disabled = true;
  const failed = [];
  for (const [n, x] of items.entries()) {
    $('go').textContent = `Mengunggah ${n + 1}/${items.length}…`;
    const f = x.f, safe = f.name.replace(/[^\w.\-]+/g, '_');
    let path;
    try {
      if (R2_ON) {
        const r = await fetch(WORKER_URL + '/upload', { method: 'POST', headers: { ...(await authHdr()), 'Content-Type': f.type || 'audio/mpeg', 'X-Filename': encodeURIComponent(safe) }, body: f });
        if (!r.ok) throw new Error((await r.text()) || r.status);
        path = 'r2:' + (await r.json()).path;
      } else {
        path = `${user.id}/${Date.now()}-${safe}`;
        const up = await sb.storage.from('songs').upload(path, f, { contentType: f.type || 'audio/mpeg' });
        if (up.error) throw up.error;
      }
    } catch (e) { toast('Gagal unggah: ' + e.message); failed.push(x); continue; }
    const { data, error } = await sb.from('songs').insert({ title: f.name.replace(/\.[^.]+$/, ''), artist: x.artist.trim(), file_path: path }).select().single();
    if (error) { await removeFile(path); toast(error.message); failed.push(x); continue; }
    songs.unshift(data); render();
  }
  staged = [...skipped, ...failed]; $('go').disabled = false; $('go').textContent = 'Unggah';
  if (staged.length) { renderStaged(); toast(`${items.length - failed.length} diunggah, ${skipped.length} dilewati (sudah ada), ${failed.length} gagal`); }
  else { $('upd').close(); toast('Selesai'); }
}
async function delSong(id) {
  if (view !== 'all') return;
  const s = songs.find(x => x.id === id);
  if (!confirm(`Hapus "${s.title}" secara permanen?`)) return;
  const err = await removeFile(s.file_path);
  if (err) return toast(err.message);
  const { error } = await sb.from('songs').delete().eq('id', id);
  if (error) return toast(error.message);
  songs = songs.filter(x => x.id !== id);
  Object.values(plMap).forEach(set => set.delete(id));
  if (curId === id) stopAll(true);
  render();
}

/* ---------- Tambah lagu ke playlist (dari dalam tab playlist) ---------- */
let addSel = new Set();
function openAddSongs() {
  const pl = playlists.find(p => p.id === view); if (!pl) return;
  addSel = new Set();
  const avail = songs.filter(s => !plMap[pl.id]?.has(s.id));
  $('asn').textContent = pl.name;
  $('asl').innerHTML = avail.length
    ? avail.map(s => `<label class="arow"><input type="checkbox" onchange="toggleAdd('${s.id}',this.checked)"><span><b>${esc(s.title)}</b><small>${esc(s.artist || '')}</small></span></label>`).join('')
    : '<p class="mute">Semua lagu sudah ada di playlist ini.</p>';
  updAddBtn(); $('asd').showModal();
}
function toggleAdd(id, on) { on ? addSel.add(id) : addSel.delete(id); updAddBtn(); }
function updAddBtn() { $('asgo').textContent = addSel.size ? `Tambahkan (${addSel.size})` : 'Tambahkan'; $('asgo').disabled = !addSel.size; }
async function doAddSongs() {
  const pid = view, ids = [...addSel]; if (!ids.length) return;
  $('asgo').disabled = true;
  const { error } = await sb.from('playlist_songs').insert(ids.map(song_id => ({ playlist_id: pid, song_id })));
  if (error) { $('asgo').disabled = false; return toast(error.message); }
  const set = (plMap[pid] ??= new Set()); ids.forEach(i => set.add(i));
  $('asd').close(); render(); toast(ids.length + ' lagu ditambahkan');
}

/* ---------- Ubah judul & artis ---------- */
let editId = null;
function openEdit(id) {
  const s = songs.find(x => x.id === id); if (!s) return;
  editId = id; $('etitle').value = s.title; $('eartist').value = s.artist || '';
  $('etitle').classList.remove('bad'); $('eartist').classList.remove('bad');
  $('edd').showModal(); $('etitle').focus();
}
async function saveEdit() {
  const title = $('etitle').value.trim(), artist = $('eartist').value.trim();
  $('etitle').classList.toggle('bad', !title); $('eartist').classList.toggle('bad', !artist);
  if (!title || !artist) return toast('Judul Lagu dan Penyanyi wajib diisi');
  if (findDup(title, artist, editId)) return toast('Lagu dengan judul dan penyanyi yang sama sudah ada');
  const { error } = await sb.from('songs').update({ title, artist }).eq('id', editId);
  if (error) return toast(error.message);
  const s = songs.find(x => x.id === editId); s.title = title; s.artist = artist;
  if (curId === editId) { $('np').textContent = title + ' — ' + artist; setMedia(s); }
  $('edd').close(); render();
}
['etitle', 'eartist'].forEach(id => $(id).onkeydown = e => { if (e.key === 'Enter') saveEdit(); });

/* ---------- Batas tidak aktif 5 jam ---------- */
const IDLE_MS = 5 * 3600 * 1000, IDLE_KEY = 'musikku_last_active';
let lastTouch = 0;
function touch() { try { localStorage.setItem(IDLE_KEY, Date.now()); } catch {} }
function idleExpired() { try { const t = +localStorage.getItem(IDLE_KEY); return t > 0 && Date.now() - t > IDLE_MS; } catch { return false; } }
function onActivity() { const n = Date.now(); if (n - lastTouch > 30000) { lastTouch = n; touch(); } }
['pointerdown', 'keydown', 'touchstart', 'scroll', 'mousemove'].forEach(ev => addEventListener(ev, onActivity, { passive: true }));
function checkIdle() {
  if (!user) return;
  if (au.src && !au.paused && !au.ended) { touch(); return; }  // sedang memutar lagu = aktif
  if (idleExpired()) { sb.auth.signOut(); toast('Sesi berakhir karena tidak aktif 5 jam'); }
}
setInterval(checkIdle, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkIdle(); });

/* ---------- Kontrol layar kunci / notifikasi media & aplikasi (PWA) ---------- */
function setMedia(s) {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: s.title, artist: s.artist || '', album: 'Enjoy Muse', artwork: [{ src: 'icon-512.png', sizes: '512x512', type: 'image/png' }] });
}
if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  ms.setActionHandler('play', () => au.play());
  ms.setActionHandler('pause', () => au.pause());
  ms.setActionHandler('previoustrack', prev);
  ms.setActionHandler('nexttrack', next);
  try { ms.setActionHandler('seekto', d => { au.currentTime = d.seekTime; saveState(); }); } catch {}
}
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));

setMode('login');
sb.auth.getSession().then(({ data }) => { if (!data.session) showAuth(recovering ? 'login' : 'login'); });