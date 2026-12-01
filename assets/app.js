'use strict';

const view = { space: 'mine', tab: { mine: null, public: 'todos' } };

const PUBLIC_TABS = [
  { key: 'todos', label: '✅ 待办', render: () => viewTodos() },
  { key: 'wheel', label: '🎡 转盘', render: () => viewWheel() },
  { key: 'recipes', label: '🍳 菜谱', render: () => viewRecipes() },
  { key: 'trip', label: '✈️ 旅行', render: () => viewTrip() },
  { key: 'map', label: '🗺️ 足迹', render: () => viewMap() },
];

function mineTabs(u) {
  if (u.role === 'parent') {
    return [
      { key: 'news', label: '📰 资讯', render: viewNews },
      { key: 'startup', label: '🚀 创业', render: viewStartup },
      { key: 'kids', label: '👧 孩子', render: viewKidsAdmin },
      { key: 'puzzles', label: '🎮 益智', render: viewParentPuzzles },
      { key: 'vault', label: '🔐 保险箱', render: viewVault },
    ];
  }
  const tabs = [{ key: 'practice', label: `${u.instrumentIcon} 练${u.instrument === '钢琴' ? '琴' : '鼓'}`, render: viewPractice }];
  if (u.cheer) tabs.push({ key: 'cheer', label: '📣 啦啦操', render: viewCheer });
  tabs.push(
    { key: 'thinking', label: '🧠 思维', render: viewThinking },
    { key: 'oral', label: '⏱️ 口算', render: viewOral },
    { key: 'language', label: '📖 语言', render: viewLanguage },
    { key: 'points', label: '⭐ 积分', render: viewPoints },
    { key: 'shop', label: '🛍️ 商店', render: viewShop },
    { key: 'games', label: '🎮 游戏', render: viewGames },
  );
  return tabs;
}
function currentTabs() { return view.space === 'public' ? PUBLIC_TABS : mineTabs(me()); }

function setSpace(s) {
  view.space = s === 'public' ? 'public' : 'mine';
  if (metro.running) metroStop();
  render();
  window.scrollTo(0, 0);
}
function go(key) {
  const inMine = mineTabs(me()).some((t) => t.key === key);
  const inPublic = PUBLIC_TABS.some((t) => t.key === key);
  if (!inMine && !inPublic) return;
  view.space = inMine ? 'mine' : 'public';
  if (view.tab[view.space] === 'practice' && key !== 'practice' && metro.running) metroStop();
  view.tab[view.space] = key;
  render();
  window.scrollTo(0, 0);
}

function stopAllTimers() {
  if (practiceTimer.running) {
    practiceTick();
    clearInterval(practiceTimer.handle);
    practiceTimer.running = false;
    save();
  }
  if (metro.running) metroStop();
  clearInterval(lb.handle);
  lb.running = false;
  clearInterval(kl.handle);
}

const avatarDraft = { emoji: '', photo: '' };
function avatarChoices(id) {
  const list = (AVATAR_CHOICES[id] || []).slice();
  const cur = person(id).avatar;
  if (cur && !list.includes(cur)) list.unshift(cur);
  return list;
}
function avatarPickerHtml(u) {
  const preview = { ...u, avatar: avatarDraft.emoji, photo: avatarDraft.photo };
  return `
    <div class="av-head">
      <span id="av-preview">${avatarHtml(preview, 'lg')}</span>
      <div class="grow">
        <b>头像</b>
        <div class="tiny">${avatarDraft.photo ? '正在用照片。点下面的表情可以换回表情头像。' : '点一个表情，或者上传一张照片。'}</div>
        <div class="row wrap-row mt">
          <label class="btn sm primary">📷 上传照片<input type="file" accept="image/*" class="sr-only" onchange="avatarUpload(this)"></label>
          ${avatarDraft.photo ? '<button class="btn sm" onclick="avatarClearPhoto()">不用照片</button>' : ''}
        </div>
      </div>
    </div>
    <div class="av-pick" role="radiogroup" aria-label="选择头像">
      ${avatarChoices(u.id).map((e) => `<button type="button" role="radio" aria-checked="${!avatarDraft.photo && avatarDraft.emoji === e}" class="${!avatarDraft.photo && avatarDraft.emoji === e ? 'on' : ''}" style="background:${u.color}" onclick="avatarPick('${e}')">${e}</button>`).join('')}
    </div>
    <label class="field">也可以自己输入一个表情<input id="set-avatar" class="input" maxlength="12" value="${esc(avatarDraft.emoji)}" oninput="avatarType(this.value)"></label>`;
}
function refreshAvatarPicker() {
  const box = document.getElementById('av-box');
  if (box) box.innerHTML = avatarPickerHtml(me());
}
function avatarPick(e) {
  avatarDraft.emoji = e;
  avatarDraft.photo = '';
  playTap();
  refreshAvatarPicker();
}
function avatarType(v) {
  const e = Array.from(String(v).trim()).slice(0, 8).join('');
  if (!e) return;
  const hadPhoto = !!avatarDraft.photo;
  avatarDraft.emoji = e;
  avatarDraft.photo = '';
  if (hadPhoto) {
    refreshAvatarPicker();
    const input = document.getElementById('set-avatar');
    if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
    return;
  }
  const box = document.getElementById('av-box');
  if (!box) return;
  document.getElementById('av-preview').innerHTML = avatarHtml({ ...me(), avatar: e, photo: '' }, 'lg');
  box.querySelectorAll('.av-pick button').forEach((b) => {
    const on = b.textContent === e;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });
}
async function avatarUpload(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  try {
    avatarDraft.photo = await squareImage(file);
    refreshAvatarPicker();
    toast('照片已裁成方形，记得点「保存登录卡片」', 'ok');
  } catch (e) {
    toast(e.message || '照片处理失败', 'err');
  }
}
function avatarClearPhoto() {
  avatarDraft.photo = '';
  refreshAvatarPicker();
}

function openSettings() {
  const u = me();
  avatarDraft.emoji = u.avatar;
  avatarDraft.photo = u.photo || '';
  openModal(`${modalHead('⚙️ 设置')}
  <div class="stack">
    <p class="small row">当前登录：${avatarHtml(u, 'xs')} <b>${esc(u.name)}</b></p>
    <p class="tiny">登录卡片上的名字、介绍和头像，改完之后登录页会一起变。头像照片和 PIN 都只存在这台浏览器里。</p>
    <div id="av-box" class="stack">${avatarPickerHtml(u)}</div>
    <label class="field">显示名称<input id="set-name" class="input" maxlength="12" value="${esc(u.name)}"></label>
    <label class="field">登录页介绍<input id="set-tagline" class="input" maxlength="40" value="${esc(u.tagline)}"></label>
    <label class="field">昵称（可选）<input id="set-nick" class="input" maxlength="12" value="${esc(u.nick || '')}"></label>
    <button class="btn primary block" onclick="saveProfileCard()">保存登录卡片</button>
    <h4>修改 PIN</h4>
    <p class="tiny">先填现在的 PIN，再设一个新的 6 位数字。不会显示出来，也不会发到任何服务器。</p>
    <input id="set-pin-old" class="input" type="password" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="当前 PIN">
    <input id="set-pin-new" class="input mt" type="password" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="新的 6 位 PIN">
    <input id="set-pin-2" class="input mt" type="password" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="再输入一次新 PIN">
    <button class="btn block mt" onclick="saveProfilePin()">更新 PIN</button>
    <p class="tiny">其他数据也在这台设备上（localStorage 键名 <code>${STORAGE_KEY}</code>）。旅行附件在浏览器的 IndexedDB 里，换设备或清理数据会丢失，备份 JSON 不含这些文件。</p>
    <button class="btn block" onclick="exportData()">⬇️ 导出备份（JSON）</button>
    <label class="btn block">⬆️ 导入备份<input type="file" accept="application/json,.json" class="sr-only" onchange="importData(this)"></label>
    <button class="btn red block" onclick="resetDemoData()">↺ 重置演示数据</button>
    <button class="btn block" onclick="closeModal();logout()">🚪 退出登录</button>
  </div>`);
}
function saveProfileCard() {
  const p = state.profiles && state.profiles[session.userId];
  if (!p) return;
  const name = val('set-name');
  if (!name) { toast('名字不能空着'); return; }
  p.name = name.slice(0, 12);
  p.tagline = val('set-tagline').slice(0, 40);
  const prev = { avatar: p.avatar, photo: p.photo };
  p.avatar = avatarDraft.emoji || p.avatar;
  if (avatarDraft.photo) p.photo = avatarDraft.photo;
  else delete p.photo;
  p.nick = val('set-nick').slice(0, 12);
  if (!save()) {
    p.avatar = prev.avatar;
    if (prev.photo) p.photo = prev.photo; else delete p.photo;
    return;
  }
  closeModal();
  render();
  toast('登录卡片已更新', 'ok');
}
function saveProfilePin() {
  const p = state.profiles && state.profiles[session.userId];
  if (!p) return;
  const cur = val('set-pin-old');
  const next = val('set-pin-new');
  const again = val('set-pin-2');
  if (cur !== p.pin) { toast('当前 PIN 不对'); return; }
  if (!/^\d{6}$/.test(next)) { toast('新 PIN 需要是 6 位数字'); return; }
  if (next !== again) { toast('两次输入的新 PIN 不一致'); return; }
  p.pin = next;
  save();
  closeModal();
  toast('PIN 已更新，下次用新的进入', 'ok');
}
function exportData() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `family-hub-backup-${todayStr()}.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
function importData(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!isPlainObject(data) || !data.kids || !data.public) throw new Error('bad');
      if (!confirm('导入会覆盖这台设备上的当前数据，确定吗？')) return;
      stopAllTimers();
      state = mergeDefaults(migrateState(data), DEFAULT_STATE);
      save(); closeModal(); render();
      toast('导入成功', 'ok');
    } catch (e) {
      toast('文件格式不对，导入失败', 'err');
    }
  };
  reader.readAsText(file);
}

function tabParts(t) {
  const i = t.label.indexOf(' ');
  return i > 0 ? { icon: t.label.slice(0, i), text: t.label.slice(i + 1) } : { icon: '•', text: t.label };
}
function greeting() {
  const h = new Date().getHours();
  if (h < 6) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 13) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}
function todayLabel() {
  const d = new Date();
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 · 星期${'日一二三四五六'[d.getDay()]}`;
}
function navItem(t, active, badge) {
  const p = tabParts(t);
  return `<button class="nav-item ${t.key === active ? 'on' : ''}" onclick="go('${t.key}')" aria-current="${t.key === active ? 'page' : 'false'}">
    <span class="ni-icon">${p.icon}</span><span class="ni-text">${esc(p.text)}</span>${badge ? `<span class="ni-badge">${badge}</span>` : ''}
  </button>`;
}

function renderKidShell(u, tab, active) {
  const k = kid();
  const timerOn = practiceTimer.running && practiceTimer.kidId === u.id;
  const lv = levelInfo(k.xp);
  const p = tabParts(tab);
  const mine = mineTabs(u);
  return `
  <div class="kid-shell">
    <aside class="side" aria-label="导航">
      <div class="side-me">
        ${avatarHtml(u, 'xl bob')}
        <div class="side-name">${esc(u.name)}${u.nick ? `<small>${esc(u.nick)}</small>` : ''}</div>
        <div class="side-level"><span>Lv.${lv.level} ${esc(lv.title)}</span><div class="progress"><i style="width:${lv.into}%"></i></div></div>
      </div>
      <nav class="side-nav no-scrollbar">
        <div class="side-label">🙋 我的空间</div>
        ${mine.map((t) => navItem(t, active)).join('')}
        <div class="side-label">🏡 家庭公共</div>
        ${PUBLIC_TABS.map((t) => navItem(t, active)).join('')}
      </nav>
      <div class="side-foot">
        <button class="nav-item small" onclick="openSettings()"><span class="ni-icon">⚙️</span><span class="ni-text">设置</span></button>
        <button class="nav-item small" onclick="logout()"><span class="ni-icon">👋</span><span class="ni-text">退出</span></button>
      </div>
    </aside>
    <main class="kid-main">
      <header class="page-head">
        <span class="ph-icon">${p.icon}</span>
        <div class="grow">
          <div class="ph-hi">${greeting()}，${esc(u.name)} · ${todayLabel()}</div>
          <h1>${esc(p.text)}</h1>
        </div>
        ${timerOn ? `<button class="chip green ph-timer" onclick="go('practice')">⏱ <b id="tb-timer" class="mono">${formatTime(k.practice.todaySec)}</b></button>` : ''}
        <span class="points-badge big">⭐ <span id="tb-points">${k.points}</span></span>
        <button class="icon-btn ph-only-narrow" aria-label="设置" onclick="openSettings()">⚙️</button>
      </header>
      <section id="view">${tab.render()}</section>
      <p class="footer-note">数据只保存在本机浏览器 · 演示版本，请勿存放真实隐私信息</p>
    </main>
  </div>`;
}

function renderParentShell(u, tabs, tab, active) {
  const pending = state.vouchers.filter((v) => v.status === 'pending').length;
  const p = tabParts(tab);
  return `
  <div class="parent-shell">
    <header class="p-top">
      <div class="p-row">
        ${avatarHtml(u, 'sm')}
        <div class="grow p-hi">${greeting()}，${esc(u.name)}<small>${todayLabel()}</small></div>
        ${pending ? `<button class="chip red" style="border:none" onclick="go('kids')">🎟️ ${pending} 待审批</button>` : ''}
        <button class="icon-btn" aria-label="设置" onclick="openSettings()">⚙️</button>
      </div>
      <div class="segmented" role="tablist">
        <span class="seg-thumb ${view.space === 'public' ? 'right' : ''}"></span>
        <button role="tab" class="${view.space === 'mine' ? 'on' : ''}" onclick="setSpace('mine')">我的</button>
        <button role="tab" class="${view.space === 'public' ? 'on' : ''}" onclick="setSpace('public')">家庭</button>
      </div>
    </header>
    <main class="p-main">
      <h1 class="p-title">${esc(p.text)}</h1>
      <section id="view">${tab.render()}</section>
      <p class="footer-note">数据只保存在本机浏览器 · 演示版本，请勿存放真实隐私信息</p>
    </main>
    <nav class="tabbar" aria-label="分区">
      ${tabs.map((t) => navItem(t, active, t.key === 'kids' && pending ? pending : 0)).join('')}
    </nav>
  </div>`;
}

function renderShell() {
  const u = me();
  const tabs = currentTabs();
  let active = view.tab[view.space];
  if (!tabs.some((t) => t.key === active)) active = view.tab[view.space] = tabs[0].key;
  const tab = tabs.find((t) => t.key === active);
  return u.role === 'kid' ? renderKidShell(u, tab, active) : renderParentShell(u, tabs, tab, active);
}

let lastViewKey = '';
let lastSpace = '';
const lastPoints = {};
function applyTheme() {
  const u = session.userId ? me() : null;
  const cls = u ? ['role-' + u.role, 'u-' + u.id] : ['role-none'];
  document.body.className = cls.join(' ');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', !u ? '#fff4e6' : u.role === 'parent' ? '#f4f5fb' : u.id === 'older' ? '#fff0f6' : '#ecfbf4');
}
function afterRender() {
  const u = session.userId ? me() : null;
  const key = u ? `${u.id}|${view.space}|${view.tab[view.space]}` : 'login';
  const v = document.getElementById('view');
  if (key !== lastViewKey) {
    if (v) v.classList.add('enter');
    const h = document.querySelector('.page-head, .p-title');
    if (h) h.classList.add('enter');
    const lg = document.querySelector('.login');
    if (lg) lg.classList.add('intro');
  }
  const thumb = document.querySelector('.seg-thumb');
  if (thumb && lastSpace && lastSpace !== view.space && lastViewKey.split('|')[0] === (u && u.id)) thumb.classList.add('moved');
  lastSpace = view.space;
  lastViewKey = key;
  if (u && u.role === 'kid') {
    const pts = kid().points;
    const prev = lastPoints[u.id];
    if (prev != null && pts > prev) bumpPoints(pts - prev);
    lastPoints[u.id] = pts;
  }
}

function render() {
  const root = document.getElementById('app');
  if (!root) return;
  const y = window.scrollY;
  const prevUser = root.getAttribute('data-user');
  if (typeof destroyFootprintMap === 'function') destroyFootprintMap();
  applyTheme();
  try {
    root.innerHTML = session.userId ? renderShell() : renderLogin();
  } catch (e) {
    console.error(e);
    root.innerHTML = `<div class="wrap"><div class="card mt center"><h3>😵 页面出错了</h3><p class="small muted">${esc(e.message)}</p><button class="btn primary" onclick="resetDemoData()">重置演示数据</button> <button class="btn" onclick="logout()">返回登录</button></div></div>`;
  }
  root.setAttribute('data-user', session.userId || '');
  if (prevUser === (session.userId || '')) window.scrollTo(0, y);
  afterRender();
  if (document.getElementById('fp-map') && typeof initFootprintMap === 'function') initFootprintMap();
}

function init() {
  if (session.userId) {
    const u = me();
    view.tab.mine = u.defaultTab;
  }
  render();
  window.addEventListener('pagehide', () => { if (practiceTimer.running) practiceTick(); save(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (practiceTimer.running) practiceTick(); save(); } });
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY && e.newValue && !practiceTimer.running) {
      try { state = mergeDefaults(JSON.parse(e.newValue), DEFAULT_STATE); render(); } catch (_) { /* ignore */ }
    }
  });
  const updateOnline = () => {
    let flag = document.getElementById('offline-flag');
    if (navigator.onLine) { if (flag) flag.remove(); return; }
    if (!flag) { flag = document.createElement('div'); flag.id = 'offline-flag'; flag.className = 'offline-flag'; flag.textContent = '离线模式：数据照常保存在本机'; document.body.appendChild(flag); }
  };
  window.addEventListener('online', updateOnline);
  window.addEventListener('offline', updateOnline);
  updateOnline();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service Worker 注册失败', e));
  }
}

init();
