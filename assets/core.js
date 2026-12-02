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
  const hasList = Array.isArray(pub.trips);
  const legacy = isPlainObject(pub.trip) ? pub.trip : null;
  const legacyUseful = legacy && (legacy.title || legacy.dest || legacy.start || (Array.isArray(legacy.itinerary) && legacy.itinerary.length));
  if (hasList && pub.trips.length) {
    pub.trips = pub.trips.map((t, i) => normalizeTrip(t, 'trip-' + (i + 1)));
  } else if (legacyUseful) {
    pub.trips = [normalizeTrip(legacy, 'trip-1')];
  } else if (!hasList) {
    pub.trips = [];
  }
  delete pub.trip;
  const idx = parseInt(pub.tripIndex, 10);
  pub.tripIndex = pub.trips.length && idx >= 0 && idx < pub.trips.length ? idx : 0;
}
/** 把旧备份补成现在的结构。不会写入浏览器存储。 */
function migrateState(s) {
  if (!isPlainObject(s)) return s;
  if (!isPlainObject(s.profiles)) s.profiles = {};
  USER_ORDER.forEach((id) => {
    const base = USERS[id];
    if (!base) return;
    if (!isPlainObject(s.profiles[id])) {
      s.profiles[id] = { name: base.name, tagline: base.tagline, avatar: base.avatar, nick: '', photo: '' };
    }
    const p = s.profiles[id];
    if (!p.name) p.name = base.name;
    if (!p.tagline) p.tagline = base.tagline;
    if (!p.avatar) p.avatar = base.avatar;
    if (p.nick == null) p.nick = '';
    delete p.pin;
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

let state = clone(DEFAULT_STATE);
let stateRevision = 0;
let stateReady = false;
let publicProfiles = {};
let saveTimer = null;
let saveDirty = false;
let saveGate = Promise.resolve();
let saveErrorShown = false;
const SAVE_LIMIT = 8 * 1024 * 1024;

function indexProfiles(list) {
  const map = {};
  (list || []).forEach((p) => { if (p && p.id) map[p.id] = p; });
  return map;
}
function profileRecord(p) {
  return {
    name: p.name || '',
    tagline: p.tagline || '',
    avatar: p.avatar || '',
    nick: p.nick || '',
    photo: p.photoId ? ('api/file.php?id=' + p.photoId) : (p.photo || ''),
  };
}
function applyServerState(doc, profiles, revision) {
  const base = isPlainObject(doc) ? doc : {};
  const next = mergeDefaults(migrateState(base), DEFAULT_STATE);
  const map = indexProfiles(profiles);
  publicProfiles = map;
  next.profiles = {};
  USER_ORDER.forEach((id) => {
    const row = map[id];
    if (row) next.profiles[id] = profileRecord(row);
    else {
      const u = USERS[id];
      next.profiles[id] = { name: u.name, tagline: u.tagline, avatar: u.avatar, nick: '', photo: '' };
    }
  });
  state = next;
  stateRevision = revision || 0;
}

function stateForServer() {
  const copy = clone(state);
  if (copy.profiles) delete copy.profiles;
  if (!isParent() && copy.parents) delete copy.parents.vault;
  return copy;
}

async function api(path, opts = {}) {
  const headers = { Accept: 'application/json' };
  if (opts.body && typeof opts.body === 'string') headers['Content-Type'] = 'application/json';
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...opts,
    headers: { ...headers, ...(opts.headers || {}) },
  });
  let data = {};
  const text = await res.text();
  if (text) {
    try { data = JSON.parse(text); } catch (_) { data = {}; }
  }
  if (!res.ok || data.ok === false) {
    const err = new Error(data.error || (res.status === 401 ? '请先登录' : '请求失败'));
    err.status = res.status;
    err.retryAfter = data.retryAfter || 0;
    if (res.status === 403 && /PIN/.test(data.error || '') && session.userId) {
      session.mustChangePin = true;
      stateReady = false;
      render();
    }
    if (res.status === 401 && session.userId && !String(path).includes('login.php')) {
      session.userId = null;
      session.mustChangePin = false;
      stateReady = false;
      toast('登录已过期，请重新输入 PIN', 'err');
      render();
    }
    throw err;
  }
  return data;
}

async function loadStateFromServer() {
  const data = await api('api/state.php');
  applyServerState(data.state, data.profiles, data.revision);
  stateReady = true;
  saveDirty = false;
  saveErrorShown = false;
}

function save() {
  if (!stateReady || !session.userId || session.mustChangePin) return false;
  let payload;
  try { payload = JSON.stringify(stateForServer()); } catch (e) {
    toast('保存失败', 'err');
    return false;
  }
  if (payload.length > SAVE_LIMIT) {
    toast('内容太大，请少放一些照片后再试', 'err');
    return false;
  }
  saveDirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { flushSave(); }, 400);
  return true;
}

function flushSave() {
  if (!stateReady || !session.userId) return saveGate;
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!saveDirty) return saveGate;
  saveDirty = false;
  const revision = stateRevision;
  const payload = JSON.stringify({ state: stateForServer(), revision });
  const run = () => sendState(payload, revision);
  saveGate = saveGate.then(run, run);
  return saveGate;
}

async function reloadAfterConflict() {
  saveDirty = false;
  try {
    await loadStateFromServer();
    render();
  } catch (_) { /* 下次再同步 */ }
}

async function sendState(payload, revision) {
  try {
    const res = await fetch('api/state.php', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'If-Match': '"' + revision + '"',
      },
      body: payload,
    });
    let data = {};
    try { data = await res.json(); } catch (_) { data = {}; }
    if (res.status === 401) {
      session.userId = null;
      stateReady = false;
      toast('登录已过期，请重新输入 PIN', 'err');
      render();
      return;
    }
    if (res.status === 409) {
      toast(data.error || '家里有人刚保存过，已换成最新内容', 'err');
      await reloadAfterConflict();
      return;
    }
    if (res.status === 403 && /PIN/.test(data.error || '')) {
      saveDirty = false;
      session.mustChangePin = true;
      render();
      return;
    }
    if (!res.ok || data.ok === false) throw new Error(data.error || '保存失败');
    stateRevision = data.revision;
    saveErrorShown = false;
    if (saveDirty) flushSave();
  } catch (e) {
    saveDirty = true;
    if (!saveErrorShown) {
      saveErrorShown = true;
      toast(e.message || '保存失败，请检查网络', 'err');
    }
    setTimeout(() => { if (saveDirty && stateReady) flushSave(); }, 4000);
  }
}

function beaconState() {
  if (!stateReady || !session.userId || session.mustChangePin) return;
  if (!saveDirty && !saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  const revision = stateRevision;
  const payload = JSON.stringify({ state: stateForServer(), revision });
  const blob = new Blob([payload], { type: 'application/json' });
  if (navigator.sendBeacon) navigator.sendBeacon('api/state.php', blob);
  else {
    fetch('api/state.php', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'If-Match': '"' + revision + '"' },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  }
  saveDirty = false;
}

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
/** Ids stored in the family document may only be these characters. */
function safeId(id) {
  const s = String(id ?? '');
  return /^[A-Za-z0-9_-]{1,64}$/.test(s) ? s : '';
}
function fieldId(prefix, id) {
  return String(prefix || '') + safeId(id);
}
/** Repeated, sequential, or patterned 6-digit PINs are too easy to guess. */
function pinTooSimple(pin) {
  const s = String(pin || '');
  if (!/^\d{6}$/.test(s)) return true;
  if (/^(\d)\1{5}$/.test(s)) return true;
  if ('0123456789'.includes(s) || '9876543210'.includes(s)) return true;
  if (s[0] === s[2] && s[2] === s[4] && s[1] === s[3] && s[3] === s[5]) return true;
  if (s.slice(0, 3) === s.slice(3)) return true;
  if (s[0] === s[1] && s[2] === s[3] && s[4] === s[5]) return true;
  return false;
}
/**
 * Click actions for stored ids. The id never goes into an inline handler;
 * a document listener reads data-act / data-args.
 */
function act(name, ...args) {
  if (!/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(name)) return '';
  const clean = [];
  for (const a of args) {
    if (typeof a === 'number') {
      if (!Number.isFinite(a)) return '';
      clean.push(a);
      continue;
    }
    if (typeof a === 'boolean') {
      clean.push(a);
      continue;
    }
    const s = String(a ?? '');
    if (s.length > 80 || /[\u0000-\u001F\u007F<>\\`]/.test(s)) return '';
    clean.push(s);
  }
  return `data-act="${name}" data-args="${esc(JSON.stringify(clean))}"`;
}
document.addEventListener('click', (e) => {
  const el = e.target.closest && e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const name = el.getAttribute('data-act') || '';
  if (!/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(name)) return;
  const fn = window[name];
  if (typeof fn !== 'function') return;
  let args = [];
  const raw = el.getAttribute('data-args');
  if (raw) {
    try { args = JSON.parse(raw); } catch (_) { return; }
    if (!Array.isArray(args) || args.length > 4) return;
    if (args.some((a) => a !== null && !['string', 'number', 'boolean'].includes(typeof a))) return;
  }
  fn(...args);
});
function safeUrl(u) {
  const s = String(u || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}
function safeImg(src) {
  const s = String(src || '');
  if (/^data:image\/(jpeg|png|webp|gif);base64,/i.test(s)) return s;
  if (/^api\/file\.php\?id=[a-f0-9]{32}$/.test(s)) return s;
  return '';
}
function dataUrlToBlob(dataUrl) {
  const m = String(dataUrl).match(/^data:([^;,]+);base64,([\s\S]*)$/);
  if (!m) throw new Error('图片格式不对');
  const bin = atob(m[2]);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: m[1] || 'image/jpeg' });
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
  // 登录前只用通用称呼，不读服务器上的名字、介绍、年级或头像。
  if (!session.userId) {
    const label = LOGIN_LABELS[id] || { name: '家人', avatar: '🙂' };
    return { ...base, name: label.name, avatar: label.avatar, tagline: '', nick: '', photo: '' };
  }
  const pub = publicProfiles[id];
  const live = state && state.profiles && state.profiles[id];
  const useLive = !!(stateReady && live);
  const p = useLive ? live : (pub || null);
  const photo = p ? (p.photo || (p.photoId ? ('api/file.php?id=' + p.photoId) : '')) : '';
  return {
    ...base,
    name: p && p.name ? p.name : base.name,
    tagline: p ? (p.tagline || '') : base.tagline,
    avatar: p && p.avatar ? p.avatar : base.avatar,
    photo: session.userId ? safeImg(photo) : '',
    nick: p && p.nick ? p.nick : '',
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
  if (reducedMotion()) return;
  if (document.body.classList.contains('role-parent') && navigator.vibrate) {
    try { navigator.vibrate(6); } catch (_) { /* 有的浏览器不允许 */ }
  }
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

/** 头像照片：从中间裁成正方形，缩到 size×size 的 JPEG，再上传到家里的服务器。 */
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
let session = { userId: null, mustChangePin: false };
const login = { selected: null, buffer: '', lockUntil: 0, busy: false };
const LOGIN_LABELS = {
  dad: { name: '爸爸', avatar: '👨🏻' },
  mom: { name: '妈妈', avatar: '👩🏻' },
  older: { name: '孩子', avatar: '👧🏻' },
  younger: { name: '孩子', avatar: '🧒' },
};
const LOGO_TAG = '<img class="login-logo" src="assets/logo.png?v=9" alt="seven11" width="720" height="507">';

function renderLogin() {
  const u = login.selected ? person(login.selected) : null;
  const locked = login.lockUntil > Date.now();
  const wait = locked ? Math.ceil((login.lockUntil - Date.now()) / 1000) : 0;
  return `
  <div class="login${u ? ' pin-open' : ''}">
    <div class="login-sky" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
    ${LOGO_TAG}
    <p class="sub">选一个人，输入 6 位 PIN</p>
    <div class="avatar-grid">
      ${USER_ORDER.map((id, i) => {
        const x = person(id);
        return `<button class="avatar-btn ${login.selected === id ? 'on' : ''} ${x.role}" style="--i:${i}" ${act('selectLoginUser', id)}>
          ${avatarHtml(x)}
          <span class="name">${esc(x.name)}</span>
        </button>`;
      }).join('')}
    </div>
    ${u ? `
    <div class="pin-box">
      <div class="muted pin-who">${avatarHtml(u, 'xs')} ${esc(u.name)}，请输入 PIN</div>
      <div class="pin-dots" id="pin-dots">${pinDotsHtml()}</div>
      ${locked ? `<p class="chip red" id="lock-msg">尝试次数太多，请 ${wait} 秒后再试</p>` : ''}
      <div class="pin-pad">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button ${act('pinPress', n)} ${locked || login.busy ? 'disabled' : ''}>${n}</button>`).join('')}
        <button onclick="pinClear()" style="font-size:16px" ${login.busy ? 'disabled' : ''}>清空</button>
        <button onclick="pinPress('0')" ${locked || login.busy ? 'disabled' : ''}>0</button>
        <button onclick="pinBack()" aria-label="删除" ${login.busy ? 'disabled' : ''}>⌫</button>
      </div>
    </div>` : ''}
    <p class="login-note">家庭数据保存在自己的服务器上，登录之后才能查看和修改。请保管好 PIN。</p>
  </div>`;
}

function selectLoginUser(id) {
  login.selected = id;
  login.buffer = '';
  getAudio();
  render();
}
function pinPress(d) {
  if (login.busy || login.lockUntil > Date.now()) return;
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
async function checkPin() {
  const id = login.selected;
  const pin = login.buffer;
  if (!id || login.busy) return;
  login.busy = true;
  login.buffer = '';
  try {
    const res = await api('api/login.php', { method: 'POST', body: JSON.stringify({ id, pin }) });
    login.lockUntil = 0;
    const must = !!(res.mustChangePin || (res.user && res.user.mustChangePin));
    if (must) {
      session.userId = id;
      session.mustChangePin = true;
      stateReady = false;
      login.selected = null;
      login.buffer = '';
      try {
        const meData = await api('api/me.php');
        publicProfiles = indexProfiles(meData.profiles);
      } catch (_) { /* 改 PIN 的页面仍可用通用称呼 */ }
      render();
      return;
    }
    await doLogin(id);
  } catch (e) {
    playError();
    const dots = document.getElementById('pin-dots');
    if (dots) { dots.classList.remove('shake'); void dots.offsetWidth; dots.classList.add('shake'); }
    if (e.retryAfter) {
      login.lockUntil = Date.now() + e.retryAfter * 1000;
      setTimeout(() => { if (!session.userId) render(); }, e.retryAfter * 1000 + 50);
      render();
      toast(e.message || '尝试次数太多，请稍后再试', 'err');
    } else {
      renderPinDots();
      toast(e.message || 'PIN 不对，再试一次');
    }
  } finally {
    login.busy = false;
  }
}
function renderForcePin() {
  const u = person(session.userId);
  return `
  <div class="login pin-open">
    <div class="login-sky" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
    ${LOGO_TAG}
    <h1>先换一个 PIN</h1>
    <p class="sub">${esc(u ? u.name : '')}，请设一个只有自己知道的 6 位数字。不要用重复的数字，也不要用顺着数下去的数字。</p>
    <div class="pin-box stack">
      <label class="field">现在的 PIN<input id="force-pin-old" class="input" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password"></label>
      <label class="field">新的 PIN<input id="force-pin-new" class="input" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password"></label>
      <label class="field">再输入一次<input id="force-pin-2" class="input" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password"></label>
      <button class="btn primary block" type="button" onclick="submitForcePin()">保存新 PIN</button>
      <button class="btn block" type="button" onclick="logout()">换一个人登录</button>
    </div>
  </div>`;
}
async function submitForcePin() {
  const cur = val('force-pin-old');
  const next = val('force-pin-new');
  const again = val('force-pin-2');
  if (!/^\d{6}$/.test(cur) || !/^\d{6}$/.test(next)) { toast('PIN 需要是 6 位数字'); return; }
  if (next !== again) { toast('两次输入的新 PIN 不一致'); return; }
  if (next === cur || pinTooSimple(next)) { toast('这个 PIN 太简单了，请换一组不容易猜到的'); return; }
  try {
    await api('api/pin.php', { method: 'POST', body: JSON.stringify({ current: cur, next }) });
    session.mustChangePin = false;
    await loadStateFromServer();
    view.space = 'mine';
    view.tab = { mine: person(session.userId).defaultTab, public: 'todos' };
    render();
    window.scrollTo(0, 0);
    toast('PIN 已更新。其他设备需要重新登录。', 'ok');
  } catch (e) {
    toast(e.message || '没有改成', 'err');
  }
}
async function doLogin(id) {
  login.selected = null;
  login.buffer = '';
  session.mustChangePin = false;
  await loadStateFromServer();
  session.userId = id;
  view.space = 'mine';
  view.tab = { mine: person(id).defaultTab, public: 'todos' };
  if (state.ui) state.ui.gameMode = null;
  render();
  window.scrollTo(0, 0);
  playSuccess();
  toast(`欢迎回来，${person(id).name}！`, 'ok');
}
async function logout() {
  stopAllTimers();
  try { await flushSave(); } catch (_) { /* 退出前尽量把改动送上去 */ }
  try { await api('api/logout.php', { method: 'POST', body: '{}' }); } catch (_) { /* 本地仍然退出 */ }
  session.userId = null;
  session.mustChangePin = false;
  stateReady = false;
  state = clone(DEFAULT_STATE);
  saveDirty = false;
  try {
    const me = await api('api/me.php');
    publicProfiles = indexProfiles(me.profiles);
  } catch (_) { /* 登录页仍可用默认名字 */ }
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
