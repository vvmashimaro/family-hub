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

function openSettings() {
  const u = me();
  openModal(`${modalHead('⚙️ 设置')}
  <div class="stack">
    <p class="small">当前登录：${u.avatar} <b>${esc(u.name)}</b></p>
    <p class="tiny">登录卡片上的名字、介绍和头像，改完之后登录页会一起变。PIN 存在这台浏览器里。</p>
    <label class="field">显示名称<input id="set-name" class="input" maxlength="12" value="${esc(u.name)}"></label>
    <label class="field">登录页介绍<input id="set-tagline" class="input" maxlength="40" value="${esc(u.tagline)}"></label>
    <div class="grid-2">
      <label class="field">头像表情<input id="set-avatar" class="input" maxlength="4" value="${esc(u.avatar)}"></label>
      <label class="field">昵称（可选）<input id="set-nick" class="input" maxlength="12" value="${esc(u.nick || '')}"></label>
    </div>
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
  p.avatar = val('set-avatar').slice(0, 4) || p.avatar;
  p.nick = val('set-nick').slice(0, 12);
  save();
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

function renderShell() {
  const u = me();
  const tabs = currentTabs();
  let active = view.tab[view.space];
  if (!tabs.some((t) => t.key === active)) active = view.tab[view.space] = tabs[0].key;
  const tab = tabs.find((t) => t.key === active);
  const k = u.role === 'kid' ? kid() : null;
  const pending = u.role === 'parent' ? state.vouchers.filter((v) => v.status === 'pending').length : 0;
  const timerOn = practiceTimer.running && practiceTimer.kidId === u.id;
  return `
  <header class="topbar">
    <div class="wrap">
      <span class="avatar sm" style="background:${u.color}">${u.avatar}</span>
      <div class="brand grow">${esc(u.name)}${u.nick ? ` · ${esc(u.nick)}` : ''}<small>家庭数字小屋 · Family Hub Pro</small></div>
      ${timerOn ? `<button class="chip green" style="border:none" onclick="go('practice')">⏱ <b id="tb-timer" class="mono">${formatTime(k.practice.todaySec)}</b></button>` : ''}
      ${k ? `<span class="points-badge">⭐ <span id="tb-points">${k.points}</span></span>` : ''}
      ${pending ? `<button class="chip red" style="border:none" onclick="go('kids')">🎟️ ${pending}</button>` : ''}
      <button class="icon-btn" aria-label="设置" onclick="openSettings()">⚙️</button>
      <button class="btn sm" onclick="logout()">退出</button>
    </div>
  </header>
  <main class="wrap">
    <div class="space-switch" role="tablist">
      <button role="tab" class="${view.space === 'mine' ? 'on' : ''}" onclick="setSpace('mine')">🙋 我的空间</button>
      <button role="tab" class="${view.space === 'public' ? 'on' : ''}" onclick="setSpace('public')">🏡 家庭公共</button>
    </div>
    <nav class="pill-tabs no-scrollbar" aria-label="分区">
      ${tabs.map((t) => `<button class="${t.key === active ? 'on' : ''}" onclick="go('${t.key}')">${t.label}${t.key === 'kids' && pending ? ` <span class="chip red" style="padding:0 6px">${pending}</span>` : ''}</button>`).join('')}
    </nav>
    <section id="view">${tab.render()}</section>
    <p class="footer-note">数据只保存在本机浏览器 · 演示版本，请勿存放真实隐私信息</p>
  </main>`;
}

function render() {
  const root = document.getElementById('app');
  if (!root) return;
  const y = window.scrollY;
  const prevUser = root.getAttribute('data-user');
  if (typeof destroyFootprintMap === 'function') destroyFootprintMap();
  try {
    root.innerHTML = session.userId ? renderShell() : renderLogin();
  } catch (e) {
    console.error(e);
    root.innerHTML = `<div class="wrap"><div class="card mt center"><h3>😵 页面出错了</h3><p class="small muted">${esc(e.message)}</p><button class="btn primary" onclick="resetDemoData()">重置演示数据</button> <button class="btn" onclick="logout()">返回登录</button></div></div>`;
  }
  root.setAttribute('data-user', session.userId || '');
  if (prevUser === (session.userId || '')) window.scrollTo(0, y);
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
