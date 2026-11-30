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

function loadState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return clone(DEFAULT_STATE);
  try {
    return mergeDefaults(JSON.parse(raw), DEFAULT_STATE);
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
  if (!confirm('确定要重置所有演示数据吗？\n所有本机记录（积分、照片、待办等）都会被清空。')) return;
  stopAllTimers();
  localStorage.removeItem(STORAGE_KEY);
  state = clone(buildDefaultState());
  save();
  closeModal();
  toast('已恢复演示数据', 'ok');
  render();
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
function userName(id) { return USERS[id] ? USERS[id].name : (id || '某人'); }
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
function playSuccess() { [523, 659, 784, 1046].forEach((f, i) => beep(f, 0.18, 'triangle', 0.22, i * 0.11)); }
function playError() { beep(220, 0.18, 'sawtooth', 0.12); }
function playTap() { beep(660, 0.04, 'sine', 0.12); }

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
function closeModal() { const el = document.getElementById('modal'); if (el) el.remove(); }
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
  const u = login.selected ? USERS[login.selected] : null;
  const lock = getLock();
  const locked = lock.until > Date.now();
  return `
  <div class="login">
    <div style="font-size:54px">🏡</div>
    <h1>家庭数字小屋 · Family Hub Pro</h1>
    <p class="sub">选一个头像，输入 6 位 PIN 进入你的空间</p>
    <div class="avatar-grid">
      ${USER_ORDER.map((id) => {
        const x = USERS[id];
        return `<button class="avatar-btn ${login.selected === id ? 'on' : ''}" onclick="selectLoginUser('${id}')">
          <span class="avatar" style="background:${x.color}">${x.avatar}</span>
          <span class="name">${esc(x.name)}</span>
          <span class="tiny">${esc(x.tagline)}</span>
          <span class="demo-pin">测试码 ${x.pin}</span>
        </button>`;
      }).join('')}
    </div>
    ${u ? `
    <div class="pin-box">
      <div class="muted">${u.avatar} ${esc(u.name)}，请输入 PIN</div>
      <div class="pin-dots" id="pin-dots">${[0, 1, 2, 3, 4, 5].map((i) => `<i class="${i < login.buffer.length ? 'on' : ''}"></i>`).join('')}</div>
      ${locked ? `<p class="chip red" id="lock-msg">输错次数太多，请 ${Math.ceil((lock.until - Date.now()) / 1000)} 秒后再试</p>` : ''}
      <div class="pin-pad">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button onclick="pinPress('${n}')" ${locked ? 'disabled' : ''}>${n}</button>`).join('')}
        <button onclick="pinClear()" style="font-size:16px">清空</button>
        <button onclick="pinPress('0')" ${locked ? 'disabled' : ''}>0</button>
        <button onclick="pinBack()" aria-label="删除">⌫</button>
      </div>
    </div>` : ''}
    <div class="demo-banner">
      🔓 这是公开演示版：上面的 PIN 都是<strong>测试码</strong>，所有数据只保存在本机浏览器（localStorage），不会上传。请勿填写真实密码或隐私信息。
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
function renderPinDots() {
  const el = document.getElementById('pin-dots');
  if (!el) return;
  el.innerHTML = [0, 1, 2, 3, 4, 5].map((i) => `<i class="${i < login.buffer.length ? 'on' : ''}"></i>`).join('');
}
function checkPin() {
  const u = USERS[login.selected];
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
  view.tab = { mine: USERS[id].defaultTab, public: 'trip' };
  state.ui.gameMode = null;
  save();
  playSuccess();
  toast(`欢迎回来，${USERS[id].name}！`, 'ok');
  render();
  window.scrollTo(0, 0);
}
function logout() {
  stopAllTimers();
  session.userId = null;
  sessionStorage.removeItem(SESSION_KEY);
  mathSession = null;
  closeModal();
  render();
}
function me() { return USERS[session.userId] || null; }
function isParent() { const u = me(); return !!u && u.role === 'parent'; }
function isKid() { const u = me(); return !!u && u.role === 'kid'; }

document.addEventListener('keydown', (e) => {
  if (session.userId || !login.selected) return;
  if (/^\d$/.test(e.key)) pinPress(e.key);
  else if (e.key === 'Backspace') pinBack();
});
