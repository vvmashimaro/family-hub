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
let kidDock = 'study';
function kidGroups(u) {
  const mine = mineTabs(u);
  const take = (keys) => mine.filter((t) => keys.includes(t.key));
  return [
    { key: 'study', label: '学习', items: take(['practice', 'cheer', 'thinking', 'oral', 'language']) },
    { key: 'play', label: '玩', items: take(['points', 'shop', 'games']) },
    { key: 'home', label: '家庭', items: PUBLIC_TABS },
  ];
}
function setKidDock(key) {
  if (!me() || !kidGroups(me()).some((g) => g.key === key)) return;
  kidDock = key;
  render();
}
function go(key) {
  const inMine = mineTabs(me()).some((t) => t.key === key);
  const inPublic = PUBLIC_TABS.some((t) => t.key === key);
  if (!inMine && !inPublic) return;
  if (me() && me().role === 'kid') {
    const hit = kidGroups(me()).find((g) => g.items.some((t) => t.key === key));
    if (hit) kidDock = hit.key;
  }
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
      ${avatarChoices(u.id).map((e) => `<button type="button" role="radio" aria-checked="${!avatarDraft.photo && avatarDraft.emoji === e}" class="${!avatarDraft.photo && avatarDraft.emoji === e ? 'on' : ''}" style="background:${u.color}" ${act('avatarPick', e)}>${e}</button>`).join('')}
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
  let legacy = false;
  try { legacy = !!localStorage.getItem(LEGACY_STORAGE_KEY); } catch (_) { legacy = false; }
  openModal(`${modalHead('⚙️ 设置')}
  <div class="stack">
    <p class="small row">当前登录：${avatarHtml(u, 'xs')} <b>${esc(u.name)}</b></p>
    <p class="tiny">名字、介绍和头像会保存到家里的服务器，其他设备登录后也能看到。</p>
    <div id="av-box" class="stack">${avatarPickerHtml(u)}</div>
    <label class="field">显示名称<input id="set-name" class="input" maxlength="12" value="${esc(u.name)}"></label>
    <label class="field">个人介绍<input id="set-tagline" class="input" maxlength="40" value="${esc(u.tagline)}"></label>
    <p class="tiny">介绍只在登录之后显示。登录前大家只看到「爸爸」「妈妈」或「孩子」。</p>
    <label class="field">昵称（可选）<input id="set-nick" class="input" maxlength="12" value="${esc(u.nick || '')}"></label>
    <button class="btn primary block" onclick="saveProfileCard()">保存登录卡片</button>
    <h4>修改 PIN</h4>
    <p class="tiny">先填现在的 PIN，再设一个新的 6 位数字。不要用重复或顺着数的数字。新 PIN 只会以加密形式存在服务器上，其他设备上的登录会退出。</p>
    <input id="set-pin-old" class="input" type="password" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="当前 PIN">
    <input id="set-pin-new" class="input mt" type="password" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="新的 6 位 PIN">
    <input id="set-pin-2" class="input mt" type="password" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="再输入一次新 PIN">
    <button class="btn block mt" onclick="saveProfilePin()">更新 PIN</button>
    <p class="tiny">备份保存在服务器上的家庭数据。旅行附件的文件本体不放进 JSON，它们留在服务器上。请不要把备份文件发给别人。</p>
    <button class="btn block" onclick="exportData()">⬇️ 导出备份（JSON）</button>
    ${isParent() ? '<label class="btn block">⬆️ 导入备份<input type="file" accept="application/json,.json" class="sr-only" onchange="importData(this)"></label>' : '<p class="tiny">导入备份要爸爸或妈妈来操作。</p>'}
    ${legacy && isParent() ? '<button class="btn block" onclick="uploadLegacyBrowserData()">把这台浏览器里以前的数据上传到服务器</button>' : ''}
    <button class="btn block" onclick="closeModal();logout()">🚪 退出登录</button>
  </div>`);
}
async function saveProfileCard() {
  const name = val('set-name');
  if (!name) { toast('名字不能空着'); return; }
  const fd = new FormData();
  fd.set('name', name.slice(0, 12));
  fd.set('tagline', val('set-tagline').slice(0, 40));
  fd.set('nick', val('set-nick').slice(0, 12));
  fd.set('avatar', avatarDraft.emoji || me().avatar);
  try {
    if (avatarDraft.photo && avatarDraft.photo.startsWith('data:')) {
      fd.set('photo', dataUrlToBlob(avatarDraft.photo), 'avatar.jpg');
    } else if (!avatarDraft.photo) {
      fd.set('removePhoto', '1');
    }
    const data = await api('api/profile.php', { method: 'POST', body: fd });
    const map = indexProfiles(data.profiles);
    publicProfiles = map;
    if (state.profiles && map[session.userId]) state.profiles[session.userId] = profileRecord(map[session.userId]);
    USER_ORDER.forEach((id) => { if (map[id] && state.profiles) state.profiles[id] = profileRecord(map[id]); });
    closeModal();
    render();
    toast('登录卡片已更新', 'ok');
  } catch (e) {
    toast(e.message || '保存失败', 'err');
  }
}
async function saveProfilePin() {
  const cur = val('set-pin-old');
  const next = val('set-pin-new');
  const again = val('set-pin-2');
  if (!/^\d{6}$/.test(cur)) { toast('请输入当前 PIN'); return; }
  if (!/^\d{6}$/.test(next)) { toast('新 PIN 需要是 6 位数字'); return; }
  if (next !== again) { toast('两次输入的新 PIN 不一致'); return; }
  if (next === cur || pinTooSimple(next)) { toast('这个 PIN 太简单了，请换一组不容易猜到的'); return; }
  try {
    await api('api/pin.php', { method: 'POST', body: JSON.stringify({ current: cur, next }) });
    closeModal();
    toast('PIN 已更新。其他设备需要重新登录。', 'ok');
  } catch (e) {
    toast(e.message || '没有改成', 'err');
  }
}
async function exportData() {
  try {
    const res = await fetch('api/export.php', { credentials: 'same-origin' });
    if (!res.ok) {
      let msg = '导出失败';
      try { msg = (await res.json()).error || msg; } catch (_) { /* 用默认提示 */ }
      toast(msg, 'err');
      return;
    }
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `family-hub-backup-${todayStr()}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  } catch (e) {
    toast('导出失败', 'err');
  }
}
function importData(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const data = JSON.parse(reader.result);
      const stateObj = data && data.kind === 'family-hub-backup' ? data.state : data;
      if (!isPlainObject(data) || !isPlainObject(stateObj) || !stateObj.kids || !stateObj.public) throw new Error('bad');
      if (!confirm('导入会覆盖服务器上的家庭数据，确定吗？')) return;
      stopAllTimers();
      await api('api/import.php', { method: 'POST', body: JSON.stringify({ ...data, baseRevision: stateRevision }) });
      await loadStateFromServer();
      closeModal();
      render();
      toast('导入成功', 'ok');
    } catch (e) {
      toast(e.message || '文件格式不对，导入失败', 'err');
    }
  };
  reader.readAsText(file);
}
async function uploadLegacyBrowserData() {
  let raw = null;
  try { raw = localStorage.getItem(LEGACY_STORAGE_KEY); } catch (_) { raw = null; }
  if (!raw) { toast('这台浏览器里没有以前的数据'); return; }
  if (!confirm('把这台浏览器里以前保存的数据上传，并覆盖服务器上现在的家庭数据？\n以前存在浏览器里的旅行附件不会一起上传。上传成功后，浏览器里的旧副本会被删掉。')) return;
  try {
    const data = JSON.parse(raw);
    if (!isPlainObject(data) || !data.kids || !data.public) throw new Error('bad');
    stopAllTimers();
    await api('api/import.php', { method: 'POST', body: JSON.stringify({ ...data, baseRevision: stateRevision }) });
    try { localStorage.removeItem(LEGACY_STORAGE_KEY); } catch (_) { /* 删不掉也不再使用它 */ }
    await loadStateFromServer();
    closeModal();
    render();
    toast('已上传到服务器', 'ok');
  } catch (e) {
    toast(e.message || '上传失败', 'err');
  }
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
  return `<button class="nav-item ${t.key === active ? 'on' : ''}" ${act('go', t.key)} aria-current="${t.key === active ? 'page' : 'false'}">
    <span class="ni-icon">${p.icon}</span><span class="ni-text">${esc(p.text)}</span>${badge ? `<span class="ni-badge">${badge}</span>` : ''}
  </button>`;
}

function renderKidShell(u, tab, active) {
  const k = kid();
  const timerOn = practiceTimer.running && practiceTimer.kidId === u.id;
  const lv = levelInfo(k.xp);
  const p = tabParts(tab);
  const mine = mineTabs(u);
  const groups = kidGroups(u);
  if (!groups.some((g) => g.key === kidDock)) kidDock = 'study';
  const dock = groups.find((g) => g.key === kidDock) || groups[0];
  return `
  <div class="kid-shell">
    <aside class="side" aria-label="导航">
      <img class="brand-mark side-brand" src="assets/logo.png?v=9" alt="seven11" width="720" height="507">
      <div class="side-me">
        ${avatarHtml(u, 'xl bob')}
        <div class="side-name">${esc(u.name)}${u.nick ? `<small>${esc(u.nick)}</small>` : ''}</div>
        ${u.tagline ? `<div class="side-bio">${esc(u.tagline)}</div>` : ''}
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
    <nav class="kid-dock" aria-label="快捷导航">
      <div class="kid-dock-items">${dock.items.map((t) => navItem(t, active)).join('')}</div>
      <div class="kid-dock-switch">
        ${groups.map((g) => `<button type="button" class="${dock.key === g.key ? 'on' : ''}" ${act('setKidDock', g.key)}>${g.label}</button>`).join('')}
        <button type="button" onclick="openSettings()">设置</button>
        <button type="button" onclick="logout()">退出</button>
      </div>
    </nav>
    <main class="kid-main">
      <img class="brand-mark page-brand" src="assets/logo.png?v=9" alt="seven11" width="720" height="507">
      <div class="home-id">${avatarHtml(u, 'sm')}<div class="grow"><b>${esc(u.name)}</b>${u.tagline ? `<div class="tiny">${esc(u.tagline)}</div>` : ''}</div></div>
      <header class="page-head">
        <span class="ph-icon">${p.icon}</span>
        <div class="grow">
          <div class="ph-hi">${greeting()}，${esc(u.name)} · ${todayLabel()}</div>
          ${u.tagline ? `<div class="ph-bio">${esc(u.tagline)}</div>` : ''}
          <h1>${esc(p.text)}</h1>
        </div>
        ${timerOn ? `<button class="chip green ph-timer" onclick="go('practice')">⏱ <b id="tb-timer" class="mono">${formatTime(k.practice.todaySec)}</b></button>` : ''}
        <span class="points-badge big">⭐ <span id="tb-points">${k.points}</span></span>
        <button class="icon-btn ph-only-narrow" aria-label="设置" onclick="openSettings()">⚙️</button>
      </header>
      <section id="view">${tab.render()}</section>
      <p class="footer-note">数据保存在家庭服务器上 · 请保管好 PIN</p>
    </main>
  </div>`;
}

function renderParentShell(u, tabs, tab, active) {
  const pending = state.vouchers.filter((v) => v.status === 'pending').length;
  const p = tabParts(tab);
  return `
  <div class="parent-shell">
    <header class="p-top">
      <img class="brand-mark p-brand" src="assets/logo.png?v=9" alt="seven11" width="720" height="507">
      <div class="p-row">
        ${avatarHtml(u, 'sm')}
        <div class="grow p-hi">${greeting()}，${esc(u.name)}<small>${todayLabel()}</small>${u.tagline ? `<small class="home-bio">${esc(u.tagline)}</small>` : ''}</div>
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
      <p class="footer-note">数据保存在家庭服务器上 · 请保管好 PIN</p>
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
  if (meta) meta.setAttribute('content', !u ? '#fff7ec' : u.role === 'parent' ? '#fff7ec' : u.id === 'older' ? '#fff0f6' : '#ecfbf4');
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

function renderBooting() {
  return `<div class="login">${LOGO_TAG}<p class="muted">正在连接家庭服务器…</p></div>`;
}
function renderBootError() {
  return `<div class="login">${LOGO_TAG}<h1>暂时打不开</h1><p class="sub">${esc(bootError || '连不上服务器')}</p><button class="btn primary" onclick="boot()">再试一次</button></div>`;
}
function render() {
  const root = document.getElementById('app');
  if (!root) return;
  const y = window.scrollY;
  const prevUser = root.getAttribute('data-user');
  if (typeof destroyFootprintMap === 'function') destroyFootprintMap();
  applyTheme();
  try {
    const screen = booting ? renderBooting()
      : (bootError && !session.userId ? renderBootError()
        : (session.userId && session.mustChangePin ? renderForcePin()
          : (session.userId && stateReady ? renderShell() : renderLogin())));
    root.innerHTML = screen;
  } catch (e) {
    console.error(e);
    root.innerHTML = `<div class="wrap"><div class="card mt center"><h3>😵 页面出错了</h3><p class="small muted">${esc(e.message)}</p><button class="btn primary" onclick="location.reload()">重新加载</button> <button class="btn" onclick="logout()">返回登录</button></div></div>`;
  }
  root.setAttribute('data-user', session.userId || '');
  if (prevUser === (session.userId || '')) window.scrollTo(0, y);
  afterRender();
  if (document.getElementById('fp-map') && typeof initFootprintMap === 'function') initFootprintMap();
}

let booting = true;
let bootError = '';

async function boot() {
  booting = true;
  bootError = '';
  render();
  try {
    const meData = await api('api/me.php');
    publicProfiles = indexProfiles(meData.profiles);
    if (meData.user && USERS[meData.user.id]) {
      session.userId = meData.user.id;
      session.mustChangePin = !!(meData.user.mustChangePin);
      if (!session.mustChangePin) {
        await loadStateFromServer();
        view.tab.mine = person(meData.user.id).defaultTab;
      }
    } else {
      session.userId = null;
      stateReady = false;
    }
  } catch (e) {
    if (!(session.userId && session.mustChangePin)) {
      session.userId = null;
      session.mustChangePin = false;
      stateReady = false;
      bootError = e.status === 401 ? '' : (e.message || '连不上服务器');
    }
  }
  booting = false;
  render();
}

function init() {
  boot();
  window.addEventListener('pagehide', () => {
    if (practiceTimer.running) practiceTick();
    beaconState();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (practiceTimer.running) practiceTick();
      flushSave();
      return;
    }
    refreshIfNewer();
  });
  const updateOnline = () => {
    let flag = document.getElementById('offline-flag');
    if (navigator.onLine) { if (flag) flag.remove(); return; }
    if (!flag) { flag = document.createElement('div'); flag.id = 'offline-flag'; flag.className = 'offline-flag'; flag.textContent = '网络断开了，暂时不能读取或保存家庭数据'; document.body.appendChild(flag); }
  };
  window.addEventListener('online', updateOnline);
  window.addEventListener('offline', updateOnline);
  updateOnline();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service Worker 注册失败', e));
  }
}

async function refreshIfNewer() {
  if (!session.userId || !stateReady || document.getElementById('modal')) return;
  try {
    await flushSave();
    if (saveDirty) return;
    const meta = await api('api/state.php?meta=1');
    if (meta.revision === stateRevision || saveDirty) return;
    const data = await api('api/state.php');
    if (saveDirty) return;
    applyServerState(data.state, data.profiles, data.revision);
    stateReady = true;
    render();
  } catch (_) { /* 下次再同步 */ }
}

init();
