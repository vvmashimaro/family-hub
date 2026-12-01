'use strict';

/* ================= 持久化 ================= */
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

function mergeDefaults(saved, defaults) {
  if (!isPlainObject(saved) || !isPlainObject(defaults)) return saved === undefined ? clone(defaults) : saved;
  const out = { ...saved };
  for (const k of Object.keys(defaults)) {
    if (!(k in out) || out[k] === undefined) out[k] = clone(defaults[k]);
    else if (isPlainObject(defaults[k]) && isPlainObject(out[k])) out[k] = mergeDefaults(out[k], defaults[k]);
  }
  return out;
}

function emptyStartupBook() {
  return { notes: [], ledger: [], bookmarks: [] };
}
function addDaysStr(dateStr, days) {
  const d = parseLocal(dateStr) || new Date();
  d.setDate(d.getDate() + days);
  return todayStr(d);
}
function xyToLatLng(region, x, y) {
  const px = Number(x);
  const py = Number(y);
  if (region === 'china') {
    return {
      lng: Math.round((72 + (px / 100) * 64) * 1000) / 1000,
      lat: Math.round((55 - (py / 100) * 39) * 1000) / 1000,
    };
  }
  return {
    lng: Math.round((-180 + (px / 100) * 360) * 1000) / 1000,
    lat: Math.round((84 - (py / 100) * 142) * 1000) / 1000,
  };
}
function itineraryLines(list, start) {
  if (!Array.isArray(list)) return [];
  return list.map((item) => {
    if (typeof item === 'string') return item.trim();
    if (!item || typeof item !== 'object') return '';
    let prefix = '';
    if (item.date && start) {
      const a = parseLocal(String(start).slice(0, 10));
      const b = parseLocal(item.date);
      if (a && b) {
        a.setHours(0, 0, 0, 0);
        b.setHours(0, 0, 0, 0);
        const n = Math.round((b - a) / 86400000) + 1;
        if (n > 0 && n < 80) prefix = `第 ${n} 天：`;
      }
    }
    const time = item.time ? `${item.time} ` : '';
    const title = item.title || '';
    const note = item.note ? (title ? `，${item.note}` : String(item.note)) : '';
    return (prefix + time + title + note).trim();
  }).filter(Boolean);
}
function normalizeTrip(trip, fallbackId) {
  const t = isPlainObject(trip) ? trip : {};
  if (!t.id) t.id = fallbackId || ('trip-' + Date.now().toString(36));
  if (!t.title) t.title = '新的旅行';
  if (t.dest == null) t.dest = '';
  if (!t.start) t.start = todayStr() + 'T08:00';
  t.days = Math.max(1, parseInt(t.days, 10) || 1);
  if (t.flight == null) t.flight = '';
  if (!Array.isArray(t.files)) t.files = [];
  t.itinerary = itineraryLines(t.itinerary, t.start);
  return t;
}
function migrateTrips(pub) {
  const hasList = Array.isArray(pub.trips) && pub.trips.length > 0;
  if (!hasList) {
    const src = isPlainObject(pub.trip) ? pub.trip : {};
    pub.trips = [normalizeTrip(src, 'trip-srilanka')];
  } else {
    pub.trips = pub.trips.map((t, i) => normalizeTrip(t, 'trip-' + (i + 1)));
  }
  delete pub.trip;
  const idx = parseInt(pub.tripIndex, 10);
  pub.tripIndex = idx >= 0 && idx < pub.trips.length ? idx : 0;
}
/** 把旧存档补成现在的结构。只在读取时跑一次，结果会写回 localStorage。 */
function migrateState(s) {
  if (!isPlainObject(s)) return s;
  if (!isPlainObject(s.profiles)) s.profiles = {};
  USER_ORDER.forEach((id) => {
    const base = USERS[id];
    if (!base) return;
    if (!isPlainObject(s.profiles[id])) {
      s.profiles[id] = { name: base.name, tagline: base.tagline, avatar: base.avatar, nick: '', pin: INITIAL_PIN };
    }
    const p = s.profiles[id];
    if (!p.name) p.name = base.name;
    if (!p.tagline) p.tagline = base.tagline;
    if (!p.avatar) p.avatar = base.avatar;
    if (p.nick == null) p.nick = '';
    const pin = String(p.pin || '');
    if (!/^\d{6}$/.test(pin) || RETIRED_DEMO_PINS.includes(pin)) p.pin = INITIAL_PIN;
  });

  if (!isPlainObject(s.public)) s.public = {};
  migrateTrips(s.public);
  if (!Array.isArray(s.public.footprints)) s.public.footprints = [];
  s.public.footprints.forEach((f) => {
    if (!f || typeof f !== 'object') return;
    if ((f.lat == null || f.lng == null) && f.x != null && f.y != null) {
      const ll = xyToLatLng(f.region === 'china' ? 'china' : 'world', f.x, f.y);
      f.lat = ll.lat;
      f.lng = ll.lng;
    }
  });
  if (!isPlainObject(s.public.home) || s.public.home.lat == null || s.public.home.lng == null) {
    s.public.home = { name: '成都（出发地）', lat: 30.67, lng: 104.066 };
  }

  if (isPlainObject(s.kids)) {
    Object.keys(s.kids).forEach((id) => {
      const k = s.kids[id];
      if (isPlainObject(k) && isPlainObject(k.thinking) && k.thinking.gradeRange !== 6) {
        const t = k.thinking;
        const own = USERS[id] && USERS[id].grade;
        const g3 = isPlainObject(t.cleared) ? t.cleared.g3 || 0 : 0;
        // 旧版只能从三年级起步。孩子本人不到三年级、也没闯过三年级的，改回自己的年级。
        if (own && own < 3 && Number(t.wordGrade) === 3 && !g3) {
          t.wordGrade = own;
          if (isPlainObject(t.words)) t.words.date = '';
        }
        t.gradeRange = 6;
      }
      if (!isPlainObject(k) || !isPlainObject(k.cheer)) return;
      const c = k.cheer;
      if (!Array.isArray(c.events)) {
        c.events = [];
        if (c.eventName) {
          c.events.push({
            id: 'ev-legacy',
            kind: /比赛|锦标赛|联赛/.test(String(c.eventName)) ? 'competition' : 'performance',
            name: c.eventName,
            date: c.eventDate || '',
            note: '',
          });
        }
      }
      if (!Array.isArray(c.drills)) {
        c.drills = [
          { id: 'dr-jump', name: '跳跃', count: 0 },
          { id: 'dr-turn', name: '转体', count: 0 },
          { id: 'dr-dance', name: '舞蹈动作', count: 0 },
        ];
      }
    });
  }

  if (!isPlainObject(s.parents)) s.parents = {};
  if (!isPlainObject(s.parents.startupByUser)) {
    const shared = isPlainObject(s.parents.startup) ? s.parents.startup : {};
    const dad = emptyStartupBook();
    const mom = emptyStartupBook();
    (Array.isArray(shared.notes) ? shared.notes : []).forEach((n) => {
      if (n && n.by === 'dad') dad.notes.push(n);
      else if (n) mom.notes.push(n);
    });
    // 旧版账本和收藏没有归属字段，页面标题是「妈妈的创业小本本」，因此整本交给妈妈，不复制给爸爸。
    mom.ledger = Array.isArray(shared.ledger) ? shared.ledger.slice() : [];
    mom.bookmarks = Array.isArray(shared.bookmarks) ? shared.bookmarks.slice() : [];
    s.parents.startupByUser = { dad, mom };
  }
  delete s.parents.startup;
  ['dad', 'mom'].forEach((id) => {
    if (!isPlainObject(s.parents.startupByUser[id])) s.parents.startupByUser[id] = emptyStartupBook();
    const book = s.parents.startupByUser[id];
    if (!Array.isArray(book.notes)) book.notes = [];
    if (!Array.isArray(book.ledger)) book.ledger = [];
    if (!Array.isArray(book.bookmarks)) book.bookmarks = [];
  });

  if (!isPlainObject(s.playtime)) s.playtime = {};
  if (!isPlainObject(s.puzzleBest)) s.puzzleBest = {};
  s.version = 3;
  return s;
}

function loadState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return clone(DEFAULT_STATE);
  try {
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed)) throw new Error('bad');
    const next = mergeDefaults(migrateState(parsed), DEFAULT_STATE);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch (_) { /* 空间不足时先用内存里的新结构 */ }
    return next;
  } catch (e) {
    console.warn('本地数据损坏，已备份并恢复演示数据', e);
    try { localStorage.setItem(STORAGE_KEY + '_BROKEN', raw); } catch (_) { /* ignore */ }
    return clone(DEFAULT_STATE);
  }
}

let state = loadState();

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch (e) {
    console.error(e);
    toast('保存失败：浏览器存储空间不足，请删除一些照片后再试', 'err');
    return false;
  }
}

function resetDemoData() {
  if (!confirm('确定要重置所有演示数据吗？\n所有本机记录（积分、照片、待办、旅行附件等）都会被清空。')) return;
  stopAllTimers();
  localStorage.removeItem(STORAGE_KEY);
  state = clone(buildDefaultState());
  save();
  idbClear().catch(() => { /* 没有附件时忽略 */ });
  closeModal();
  toast('已恢复演示数据', 'ok');
  render();
}

/* ================= 旅行附件（只存在本机 IndexedDB） ================= */
const FILE_DB = 'FAMILY_HUB_PRO_FILES';
const FILE_STORE = 'files';

function idbOpen() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) { reject(new Error('这台浏览器不能在本地保存文件')); return; }
    const req = indexedDB.open(FILE_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(FILE_STORE)) {
        const os = db.createObjectStore(FILE_STORE, { keyPath: 'id' });
        os.createIndex('tripId', 'tripId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('打不开本地文件库'));
  });
}
function idbStore(mode, fn) {
  return idbOpen().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(FILE_STORE, mode);
    const req = fn(tx.objectStore(FILE_STORE));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error || new Error('保存文件失败'));
    tx.onabort = () => reject(tx.error || new Error('保存文件失败'));
  }));
}
function idbPut(rec) { return idbStore('readwrite', (store) => store.put(rec)); }
function idbGet(id) { return idbStore('readonly', (store) => store.get(id)); }
function idbDel(id) { return idbStore('readwrite', (store) => store.delete(id)); }
function idbClear() { return idbStore('readwrite', (store) => store.clear()); }
function fileSizeLabel(n) {
  const v = Number(n) || 0;
  if (v < 1024) return v + ' B';
  if (v < 1048576) return (v / 1024).toFixed(1) + ' KB';
  return (v / 1048576).toFixed(1) + ' MB';
}

/* ================= 小工具 ================= */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function safeUrl(u) {
  const s = String(u || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}
function safeImg(src) {
  const s = String(src || '');
  return /^data:image\/(jpeg|png|webp|gif);base64,/i.test(s) ? s : '';
}
function uid(prefix = 'id') { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function todayStr(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
/** 家庭作息按北京时间换日：益智时间、每日单词、每日应用题都用这一天。 */
function shanghaiToday(d = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  } catch (e) {
    return todayStr(d);
  }
}
function hashStr(s) {
  let h = 2166136261;
  const text = String(s);
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function seededShuffle(arr, seed) {
  const a = arr.slice();
  let h = hashStr(seed);
  for (let i = a.length - 1; i > 0; i--) {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    const j = h % (i + 1);
    const tmp = a[i];
    a[i] = a[j];
    a[j] = tmp;
  }
  return a;
}
function parseLocal(s) {
  if (!s) return null;
  const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
}
function daysUntil(dateStr) {
  const d = parseLocal(dateStr);
  if (!d) return null;
  const a = new Date(); a.setHours(0, 0, 0, 0);
  const b = new Date(d); b.setHours(0, 0, 0, 0);
  return Math.round((b - a) / 86400000);
}
function fmtDate(ts) {
  if (!ts) return '';
  const d = typeof ts === 'number' ? new Date(ts) : parseLocal(ts);
  if (!d || isNaN(d)) return '';
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}
function fmtDateTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}月${d.getDate()}日 ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function fmtFullDate(s) {
  const d = parseLocal(s);
  if (d) return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  const m = String(s || '').match(/^(\d{4})-(\d{2})$/);
  return m ? `${+m[1]}年${+m[2]}月` : '';
}
/** datetime-local 输入框需要 YYYY-MM-DDTHH:MM，只有日期时补 00:00。 */
function dtInputValue(s) {
  const v = String(s || '');
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v + 'T00:00' : v;
}
function person(id) {
  const base = USERS[id];
  if (!base) return null;
  const p = (state && state.profiles && state.profiles[id]) || {};
  const pin = String(p.pin || '');
  return {
    ...base,
    name: p.name || base.name,
    tagline: p.tagline || base.tagline,
    avatar: p.avatar || base.avatar,
    photo: safeImg(p.photo),
    nick: p.nick || '',
    pin: /^\d{6}$/.test(pin) ? pin : INITIAL_PIN,
  };
}
/** 头像：上传过照片就显示照片，否则显示表情。 */
function avatarHtml(u, cls = '') {
  if (!u) return '';
  const inner = u.photo ? `<img src="${u.photo}" alt="${esc(u.name)}的头像">` : esc(u.avatar);
  return `<span class="avatar ${cls}${u.photo ? ' photo' : ''}" style="background:${u.color}">${inner}</span>`;
}
function userName(id) {
  const p = person(id);
  return p ? p.name : (id || '某人');
}
function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
function val(id) { const el = document.getElementById(id); return el ? el.value.trim() : ''; }
function money(n) { return '¥' + (Math.round(n * 100) / 100).toLocaleString('zh-CN'); }

/** 秒 → mm:ss；超过 60 分钟时分钟数继续累加（如 75:00）。 */
function formatTime(sec) {
  const total = Math.max(0, Math.floor(Number(sec) || 0));
  const m = String(Math.floor(total / 60)).padStart(2, '0');
  const s = String(total % 60).padStart(2, '0');
  return `${m}:${s}`;
}

/* ================= 声音 ================= */
let audioCtx = null;
function getAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    audioCtx = new AC();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}
function beep(freq = 880, dur = 0.08, type = 'sine', vol = 0.25, when = 0) {
  const ctx = getAudio();
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}
function playClick(accent) { beep(accent ? 1568 : 1046, 0.05, 'square', accent ? 0.22 : 0.14); }
function playSuccess() {
  [523, 659, 784, 1046].forEach((f, i) => beep(f, 0.18, 'triangle', 0.22, i * 0.11));
  celebrate();
}
function playError() { beep(220, 0.18, 'sawtooth', 0.12); }
function playTap() { beep(660, 0.04, 'sine', 0.12); }

/* ================= 动效 ================= */
function reducedMotion() {
  return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}
const CONFETTI_COLORS = ['#ff6b8b', '#ffc93c', '#5ad19a', '#5aa9ff', '#b07cff', '#ff9248'];
/** 彩带：孩子账号满屏撒，家长账号只在中间轻轻一下。 */
function celebrate() {
  if (reducedMotion() || !document.body) return;
  const kidMode = document.body.classList.contains('role-kid') || document.body.classList.contains('role-none');
  const n = kidMode ? 70 : 24;
  const layer = document.createElement('div');
  layer.className = 'confetti';
  layer.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    const x = (Math.random() - 0.5) * (kidMode ? 120 : 60);
    const delay = Math.random() * 0.25;
    p.style.left = (kidMode ? 10 + Math.random() * 80 : 35 + Math.random() * 30) + 'vw';
    p.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    p.style.setProperty('--dx', x + 'vw');
    p.style.setProperty('--rot', (Math.random() * 900 - 450) + 'deg');
    p.style.animationDelay = delay + 's';
    p.style.animationDuration = (1.4 + Math.random() * 1.1) + 's';
    if (i % 3 === 0) p.style.borderRadius = '50%';
    layer.appendChild(p);
  }
  document.body.appendChild(layer);
  setTimeout(() => layer.remove(), 3000);
}
function bumpPoints(delta) {
  const badge = document.querySelector('.points-badge');
  if (!badge || reducedMotion()) return;
  badge.classList.remove('bump');
  void badge.offsetWidth;
  badge.classList.add('bump');
  const r = badge.getBoundingClientRect();
  const fly = document.createElement('div');
  fly.className = 'points-fly';
  fly.textContent = `+${delta}`;
  fly.style.left = r.left + r.width / 2 + 'px';
  fly.style.top = r.top + r.height + 'px';
  document.body.appendChild(fly);
  setTimeout(() => fly.remove(), 1300);
}
const RIPPLE_SEL = '.btn, .kid-btn, .nav-item, .diff-btn, .avatar-btn, .pin-pad button, .icon-btn, .pill-tabs button, .segmented button';
document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest && e.target.closest(RIPPLE_SEL);
  if (!el || el.disabled) return;
  if (document.body.classList.contains('role-parent') && navigator.vibrate) {
    try { navigator.vibrate(6); } catch (_) { /* 有的浏览器不允许 */ }
  }
  if (reducedMotion()) return;
  const r = el.getBoundingClientRect();
  const size = Math.max(r.width, r.height) * 1.6;
  const dot = document.createElement('span');
  dot.className = 'ripple';
  dot.style.width = dot.style.height = size + 'px';
  dot.style.left = (e.clientX - r.left - size / 2) + 'px';
  dot.style.top = (e.clientY - r.top - size / 2) + 'px';
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  el.style.overflow = 'hidden';
  el.appendChild(dot);
  setTimeout(() => dot.remove(), 600);
}, { passive: true });

/* ================= Toast / Lightbox / Modal ================= */
function toast(msg, type = '') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

function openLightbox(src, caption = '') {
  const s = safeImg(src);
  if (!s) return;
  closeLightbox();
  const el = document.createElement('div');
  el.className = 'lightbox';
  el.id = 'lightbox';
  el.innerHTML = `<img alt="${esc(caption || '图片')}" src="${s}"><button class="close" aria-label="关闭" onclick="closeLightbox()">✕</button>${caption ? `<div class="cap">${esc(caption)}</div>` : ''}`;
  el.addEventListener('click', (e) => { if (e.target === el) closeLightbox(); });
  document.body.appendChild(el);
}
function closeLightbox() { const el = document.getElementById('lightbox'); if (el) el.remove(); }

function openModal(html) {
  closeModal();
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.id = 'modal';
  back.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  back.addEventListener('click', (e) => { if (e.target === back) closeModal(); });
  document.body.appendChild(back);
  const first = back.querySelector('input, textarea, select');
  if (first && window.matchMedia('(min-width: 760px)').matches) first.focus();
}
function closeModal() {
  const el = document.getElementById('modal');
  if (!el) return;
  el.removeAttribute('id');
  if (reducedMotion()) { el.remove(); return; }
  el.classList.add('closing');
  setTimeout(() => el.remove(), 200);
}
function modalHead(title) {
  return `<div class="row between mb"><h3>${title}</h3><button class="icon-btn" aria-label="关闭" onclick="closeModal()">✕</button></div>`;
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closeLightbox(); closeModal(); }
});

/* ================= 图片压缩 ================= */
function compressImage(file, maxSize = 1000, quality = 0.7) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) { reject(new Error('请选择图片文件')); return; }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('无法识别这张图片'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/** 头像照片：从中间裁成正方形，缩到 size×size 的 JPEG，存进 localStorage 也不会太占地方。 */
function squareImage(file, size = AVATAR_PHOTO_SIZE, quality = 0.82) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) { reject(new Error('请选择一张照片')); return; }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取照片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('无法识别这张照片'));
      img.onload = () => {
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        const out = Math.min(size, side);
        const canvas = document.createElement('canvas');
        canvas.width = out; canvas.height = out;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, out, out);
        ctx.drawImage(img, sx, sy, side, side, 0, 0, out, out);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/** <input type=file onchange="handleImageInput(this, 'xxx')">，回调名必须是全局函数。 */
async function handleImageInput(input, callbackName, arg) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  try {
    toast('正在压缩图片…');
    const dataUrl = await compressImage(file);
    const fn = window[callbackName];
    if (typeof fn === 'function') fn(dataUrl, arg);
  } catch (e) {
    toast(e.message || '图片处理失败', 'err');
  }
}

/* ================= 登录 ================= */
let session = { userId: sessionStorage.getItem(SESSION_KEY) };
if (session.userId && !USERS[session.userId]) session.userId = null;

const login = { selected: null, buffer: '' };
const MAX_PIN_TRIES = 5;
const LOCK_MS = 30000;

function getLock() {
  try { return JSON.parse(sessionStorage.getItem(LOCK_KEY)) || { tries: 0, until: 0 }; } catch (_) { return { tries: 0, until: 0 }; }
}
function setLock(l) { sessionStorage.setItem(LOCK_KEY, JSON.stringify(l)); }

function renderLogin() {
  const u = login.selected ? person(login.selected) : null;
  const lock = getLock();
  const locked = lock.until > Date.now();
  return `
  <div class="login">
    <div class="login-sky" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
    <div class="login-logo" aria-hidden="true">🏡</div>
    <h1>家庭数字小屋</h1>
    <p class="sub">Family Hub Pro · 选一个头像，输入 6 位 PIN</p>
    <div class="avatar-grid">
      ${USER_ORDER.map((id, i) => {
        const x = person(id);
        const hint = x.pin === INITIAL_PIN ? `初始 PIN ${INITIAL_PIN}` : '已设置个人 PIN';
        return `<button class="avatar-btn ${login.selected === id ? 'on' : ''} ${x.role}" style="--i:${i}" onclick="selectLoginUser('${id}')">
          ${avatarHtml(x)}
          <span class="name">${esc(x.name)}</span>
          <span class="tiny">${esc(x.tagline)}</span>
          <span class="demo-pin">${hint}</span>
        </button>`;
      }).join('')}
    </div>
    ${u ? `
    <div class="pin-box">
      <div class="muted pin-who">${avatarHtml(u, 'xs')} ${esc(u.name)}，请输入 PIN</div>
      <div class="pin-dots" id="pin-dots">${pinDotsHtml()}</div>
      ${locked ? `<p class="chip red" id="lock-msg">输错次数太多，请 ${Math.ceil((lock.until - Date.now()) / 1000)} 秒后再试</p>` : ''}
      <div class="pin-pad">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button onclick="pinPress('${n}')" ${locked ? 'disabled' : ''}>${n}</button>`).join('')}
        <button onclick="pinClear()" style="font-size:16px">清空</button>
        <button onclick="pinPress('0')" ${locked ? 'disabled' : ''}>0</button>
        <button onclick="pinBack()" aria-label="删除">⌫</button>
      </div>
    </div>` : ''}
    <div class="demo-banner">
      新打开时，每个人的初始 PIN 都是 <strong>${INITIAL_PIN}</strong>。改过之后以 ⚙️ 设置里的为准，登录页不再显示新 PIN。数据只留在这台浏览器里，不会上传。
      <div class="mt"><button class="btn sm" onclick="resetDemoData()">↺ 重置演示数据</button></div>
    </div>
  </div>`;
}

function selectLoginUser(id) {
  login.selected = id;
  login.buffer = '';
  getAudio();
  render();
}
function pinPress(d) {
  const lock = getLock();
  if (lock.until > Date.now()) return;
  if (login.buffer.length >= 6) return;
  login.buffer += d;
  playTap();
  if (login.buffer.length === 6) {
    renderPinDots();
    setTimeout(checkPin, 120);
  } else renderPinDots();
}
function pinBack() { login.buffer = login.buffer.slice(0, -1); renderPinDots(); }
function pinClear() { login.buffer = ''; renderPinDots(); }
function pinDotsHtml() {
  const n = login.buffer.length;
  return [0, 1, 2, 3, 4, 5].map((i) => `<i class="${i < n ? 'on' : ''}${i === n - 1 ? ' last' : ''}"></i>`).join('');
}
function renderPinDots() {
  const el = document.getElementById('pin-dots');
  if (!el) return;
  el.innerHTML = pinDotsHtml();
}
function checkPin() {
  const u = person(login.selected);
  if (!u) return;
  if (login.buffer === u.pin) {
    setLock({ tries: 0, until: 0 });
    doLogin(u.id);
    return;
  }
  const lock = getLock();
  lock.tries += 1;
  if (lock.tries >= MAX_PIN_TRIES) {
    lock.until = Date.now() + LOCK_MS;
    lock.tries = 0;
    setTimeout(() => { if (!session.userId) render(); }, LOCK_MS + 100);
  }
  setLock(lock);
  playError();
  login.buffer = '';
  const dots = document.getElementById('pin-dots');
  if (dots) { dots.classList.remove('shake'); void dots.offsetWidth; dots.classList.add('shake'); }
  setTimeout(() => {
    if (lock.until > Date.now()) { render(); toast('输错太多次，请稍等 30 秒', 'err'); }
    else { renderPinDots(); toast('PIN 不对，再试一次'); }
  }, 400);
}
function doLogin(id) {
  session.userId = id;
  sessionStorage.setItem(SESSION_KEY, id);
  login.selected = null;
  login.buffer = '';
  view.space = 'mine';
  view.tab = { mine: person(id).defaultTab, public: 'todos' };
  state.ui.gameMode = null;
  save();
  render();
  window.scrollTo(0, 0);
  playSuccess();
  toast(`欢迎回来，${person(id).name}！`, 'ok');
}
function logout() {
  stopAllTimers();
  save();
  session.userId = null;
  sessionStorage.removeItem(SESSION_KEY);
  if (typeof clearKidSessions === 'function') clearKidSessions();
  closeModal();
  render();
}
function me() { return person(session.userId); }
function isParent() { const u = me(); return !!u && u.role === 'parent'; }
function isKid() { const u = me(); return !!u && u.role === 'kid'; }

document.addEventListener('keydown', (e) => {
  if (session.userId || !login.selected) return;
  if (/^\d$/.test(e.key)) pinPress(e.key);
  else if (e.key === 'Backspace') pinBack();
});
