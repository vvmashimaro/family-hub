'use strict';

/* ================= 倒计时（全局刷新） ================= */
function countdownParts(dateStr) {
  const d = parseLocal(dateStr);
  if (!d) return null;
  const ms = Math.max(0, d - Date.now());
  return { done: d - Date.now() <= 0, d: Math.floor(ms / 86400000), h: Math.floor((ms % 86400000) / 3600000), m: Math.floor((ms % 3600000) / 60000), s: Math.floor((ms % 60000) / 1000) };
}
function countdownHtml(dateStr) {
  const p = countdownParts(dateStr);
  if (!p) return '<div>日期未设置</div>';
  const pad = (n) => String(n).padStart(2, '0');
  return `<div><b>${p.d}</b>天</div><div><b>${pad(p.h)}</b>时</div><div><b>${pad(p.m)}</b>分</div><div><b>${pad(p.s)}</b>秒</div>`;
}
setInterval(() => {
  document.querySelectorAll('[data-countdown]').forEach((el) => { el.innerHTML = countdownHtml(el.getAttribute('data-countdown')); });
}, 1000);

/* ================= 旅行 ================= */
function viewTrip() {
  const t = state.public.trip;
  const left = daysUntil(t.start);
  const end = parseLocal(t.start);
  if (end) end.setDate(end.getDate() + Math.max(1, t.days) - 1);
  const pk = state.public.packing;
  const packed = pk.filter((p) => p.done).length;
  const openTodos = state.public.todos.filter((x) => !x.done && !x.archived).length;
  let status;
  if (left === null) status = '还没有设置出发日期';
  else if (left > 0) status = `${fmtFullDate(t.start)} ${esc(t.start.slice(11, 16))} 出发`;
  else if (left > -t.days) status = `🌴 旅途中 · 第 ${1 - left} 天`;
  else status = '这次旅行已经结束，点"修改"规划下一次吧';
  return `
  <div class="hero teal">
    <div class="row between"><div><div class="small" style="opacity:.85">✈️ 下一次旅行</div><h2>${esc(t.title)}</h2><div class="small" style="opacity:.9">${esc(t.dest)}</div></div><button class="btn sm" onclick="tripEdit()">修改</button></div>
    <div class="countdown mt" data-countdown="${esc(t.start)}">${countdownHtml(t.start)}</div>
    <p class="center small" style="margin:10px 0 0;opacity:.95">${status}</p>
  </div>
  <div class="grid-3 mt">
    <div class="card center"><div class="small muted">日期</div><b>${fmtDate(t.start)} – ${end ? fmtDate(todayStr(end)) : ''}</b><div class="tiny">${t.days} 天</div></div>
    <button class="card center" style="cursor:pointer" onclick="go('packing')"><div class="small muted">行李</div><b>${packed}/${pk.length} 已装好</b><div class="progress green mt" style="margin-top:6px"><i style="width:${pk.length ? (packed / pk.length) * 100 : 0}%"></i></div></button>
    <button class="card center" style="cursor:pointer" onclick="go('todos')"><div class="small muted">待办</div><b>${openTodos} 件未完成</b><div class="tiny">点击查看</div></button>
  </div>
  <div class="card mt">
    <div class="card-title"><h3>🗺️ 行程安排</h3><span class="tiny">航班：${esc(t.flight)}</span></div>
    <ul class="list">${t.itinerary.map((line) => `<li>📍 ${esc(line)}</li>`).join('') || '<li class="muted">还没有行程</li>'}</ul>
  </div>`;
}
function tripEdit() {
  const t = state.public.trip;
  openModal(`${modalHead('✏️ 修改旅行信息')}
  <div class="stack">
    <label class="field">旅行名称<input id="tp-title" class="input" value="${esc(t.title)}"></label>
    <label class="field">路线 / 目的地<input id="tp-dest" class="input" value="${esc(t.dest)}"></label>
    <div class="grid-2">
      <label class="field">出发时间<input id="tp-start" type="datetime-local" class="input" value="${esc(dtInputValue(t.start))}"></label>
      <label class="field">天数<input id="tp-days" type="number" min="1" max="60" class="input" value="${t.days}"></label>
    </div>
    <label class="field">航班备注<input id="tp-flight" class="input" value="${esc(t.flight)}"></label>
    <label class="field">行程（每行一条）<textarea id="tp-iti" class="input" rows="6">${esc(t.itinerary.join('\n'))}</textarea></label>
    <button class="btn primary block" onclick="tripSave()">保存</button>
  </div>`);
}
function tripSave() {
  const t = state.public.trip;
  const start = val('tp-start');
  if (!val('tp-title') || !parseLocal(start)) { toast('请填写名称和出发时间'); return; }
  Object.assign(t, {
    title: val('tp-title'), dest: val('tp-dest'), start, flight: val('tp-flight'),
    days: clamp(parseInt(val('tp-days'), 10) || 1, 1, 60),
    itinerary: val('tp-iti').split('\n').map((s) => s.trim()).filter(Boolean),
  });
  save(); closeModal(); render();
}

/* ================= 待办 ================= */
function todoAdd() {
  const text = val('todo-text');
  if (!text) { toast('写点什么吧'); return; }
  state.public.todos.unshift({ id: uid('t'), text, assignee: val('todo-who') || '', createdBy: session.userId, createdAt: Date.now(), done: false, archived: false });
  save(); render();
}
function todoToggle(id) {
  const t = state.public.todos.find((x) => x.id === id);
  if (!t) return;
  t.done = !t.done;
  if (t.done) { t.doneBy = session.userId; t.doneAt = Date.now(); playTap(); } else { delete t.doneBy; delete t.doneAt; }
  save(); render();
}
function todoDelete(id) {
  const t = state.public.todos.find((x) => x.id === id);
  if (!t) return;
  if (!isParent() && t.createdBy !== session.userId) { toast('只能删除自己添加的待办'); return; }
  if (!confirm('删除这条待办？')) return;
  state.public.todos = state.public.todos.filter((x) => x.id !== id);
  save(); render();
}
function todoArchiveDone() {
  let n = 0;
  state.public.todos.forEach((t) => { if (t.done && !t.archived) { t.archived = true; n++; } });
  save();
  toast(n ? `已归档 ${n} 条` : '没有可以归档的');
  render();
}
function todoRestore(id) {
  const t = state.public.todos.find((x) => x.id === id);
  if (t) { t.archived = false; save(); render(); }
}
function toggleArchivedTodos() {
  state.ui.showArchivedTodos = !state.ui.showArchivedTodos;
  save(); render();
}
function todoRow(t) {
  return `<li>
    <button class="check ${t.done ? 'on' : ''}" aria-label="完成" onclick="todoToggle('${t.id}')">${t.done ? '✓' : ''}</button>
    <div class="grow">
      <div class="${t.done ? 'done-text' : ''}">${esc(t.text)}</div>
      <div class="tiny">${t.assignee ? `👉 ${esc(userName(t.assignee))} · ` : ''}${t.createdBy ? `${esc(userName(t.createdBy))}添加` : ''}${t.done && t.doneBy ? ` · ✓ ${esc(userName(t.doneBy))} 于 ${fmtDateTime(t.doneAt)} 完成` : ''}</div>
    </div>
    ${t.archived ? `<button class="btn sm" onclick="todoRestore('${t.id}')">恢复</button>` : ''}
    <button class="icon-btn" aria-label="删除" onclick="todoDelete('${t.id}')">🗑</button>
  </li>`;
}
function viewTodos() {
  const all = state.public.todos;
  const active = all.filter((t) => !t.archived).sort((a, b) => a.done - b.done || b.createdAt - a.createdAt);
  const archived = all.filter((t) => t.archived);
  const doneActive = active.filter((t) => t.done).length;
  return `
  <div class="card">
    <div class="row wrap-row">
      <input id="todo-text" class="input grow" style="min-width:200px" placeholder="新待办，如：周末买菜" onkeydown="if(event.key==='Enter')todoAdd()">
      <select id="todo-who" class="input" style="width:auto"><option value="">谁来做？</option>${USER_ORDER.map((id) => `<option value="${id}">${USERS[id].name}</option>`).join('')}</select>
      <button class="btn primary" onclick="todoAdd()">添加</button>
    </div>
  </div>
  <div class="card mt">
    <div class="card-title"><h3>✅ 家庭待办 <span class="tiny">${active.length - doneActive} 件未完成</span></h3>
      <button class="btn sm" onclick="todoArchiveDone()" ${doneActive ? '' : 'disabled'}>📦 归档已完成 (${doneActive})</button></div>
    ${active.length ? `<ul class="list">${active.map(todoRow).join('')}</ul>` : `<div class="empty"><span class="e-icon">🎉</span>全部搞定！</div>`}
  </div>
  <div class="center mt"><button class="btn ghost" onclick="toggleArchivedTodos()">${state.ui.showArchivedTodos ? '▲ 收起已归档' : `▼ 显示已归档 (${archived.length})`}</button></div>
  ${state.ui.showArchivedTodos ? `<div class="card mt"><div class="card-title"><h3>📦 已归档</h3></div>${archived.length ? `<ul class="list">${archived.map(todoRow).join('')}</ul>` : '<div class="empty">没有归档的待办</div>'}</div>` : ''}`;
}

/* ================= 行李清单 ================= */
function packAdd() {
  const name = val('pk-name');
  if (!name) { toast('写下要带的东西'); return; }
  state.public.packing.push({ id: uid('p'), cat: val('pk-cat') || '其他', name, done: false });
  save(); render();
}
function packToggle(id) {
  const p = state.public.packing.find((x) => x.id === id);
  if (p) { p.done = !p.done; save(); render(); }
}
function packDel(id) {
  state.public.packing = state.public.packing.filter((x) => x.id !== id);
  save(); render();
}
function packUncheckAll() {
  if (!confirm('把所有物品取消勾选（开始新一次打包）？')) return;
  state.public.packing.forEach((p) => { p.done = false; });
  save(); render();
}
function viewPacking() {
  const pk = state.public.packing;
  const done = pk.filter((p) => p.done).length;
  const cats = PACK_CATS.concat([...new Set(pk.map((p) => p.cat))].filter((c) => !PACK_CATS.includes(c)));
  return `
  <div class="card">
    <div class="row between"><h3>🧳 ${esc(state.public.trip.title)} 行李</h3><b>${done}/${pk.length}</b></div>
    <div class="progress green mt"><i style="width:${pk.length ? (done / pk.length) * 100 : 0}%"></i></div>
    <div class="row wrap-row mt">
      <input id="pk-name" class="input grow" style="min-width:180px" placeholder="要带什么？" onkeydown="if(event.key==='Enter')packAdd()">
      <select id="pk-cat" class="input" style="width:auto">${PACK_CATS.map((c) => `<option>${c}</option>`).join('')}</select>
      <button class="btn primary" onclick="packAdd()">添加</button>
    </div>
  </div>
  <div class="grid-2 mt">
    ${cats.map((c) => {
      const items = pk.filter((p) => p.cat === c);
      if (!items.length) return '';
      const d = items.filter((p) => p.done).length;
      return `<div class="card"><div class="card-title"><h3>${esc(c)}</h3><span class="chip ${d === items.length ? 'green' : ''}">${d}/${items.length}</span></div>
        <ul class="list">${items.map((p) => `<li><button class="check ${p.done ? 'on' : ''}" aria-label="装好了" onclick="packToggle('${p.id}')">${p.done ? '✓' : ''}</button><span class="grow ${p.done ? 'done-text' : ''}" onclick="packToggle('${p.id}')">${esc(p.name)}</span><button class="icon-btn" aria-label="删除" onclick="packDel('${p.id}')">✕</button></li>`).join('')}</ul></div>`;
    }).join('') || '<div class="card empty"><span class="e-icon">🧳</span>清单是空的</div>'}
  </div>
  ${pk.length ? '<div class="center mt"><button class="btn ghost" onclick="packUncheckAll()">↺ 全部取消勾选</button></div>' : ''}`;
}

/* ================= 决策转盘 ================= */
const WHEEL_COLORS = ['#f59e0b', '#e8602c', '#ec6fa0', '#8b5cf6', '#3b7dd8', '#1ea59a', '#2f9e66', '#d9443a', '#f2b33d', '#5b8def', '#c56cf0', '#26a69a'];
const wheel = { rot: 0, spinning: false, result: '' };

function wheelSvg(opts) {
  const n = opts.length;
  const r = 150;
  const seg = 360 / n;
  const pt = (deg) => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)];
  return `<svg id="wheel-svg" viewBox="-152 -152 304 304" style="transform:rotate(${wheel.rot}deg)">
    ${opts.map((o, i) => {
      const a0 = -90 + i * seg;
      const a1 = a0 + seg;
      const [x0, y0] = pt(a0);
      const [x1, y1] = pt(a1);
      const mid = a0 + seg / 2;
      const label = o.length > 6 ? o.slice(0, 6) + '…' : o;
      return `<path d="M0,0 L${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 ${seg > 180 ? 1 : 0} 1 ${x1.toFixed(2)},${y1.toFixed(2)} Z" fill="${WHEEL_COLORS[i % WHEEL_COLORS.length]}" stroke="#fff" stroke-width="2"/>
        <text transform="rotate(${mid}) translate(${r * 0.6},0)" fill="#fff" font-size="${n > 8 ? 13 : 16}" font-weight="800" text-anchor="middle" dominant-baseline="middle">${esc(label)}</text>`;
    }).join('')}
    <circle r="24" fill="#fff" stroke="#f0dfcb" stroke-width="3"/><text text-anchor="middle" dominant-baseline="middle" font-size="20">🎯</text>
  </svg>`;
}
function wheelSpin() {
  const opts = state.public.wheelOptions;
  if (wheel.spinning || opts.length < 2) return;
  const n = opts.length;
  const seg = 360 / n;
  const k = Math.floor(Math.random() * n);
  const jitter = (Math.random() - 0.5) * seg * 0.7;
  const targetMod = (((360 - (k + 0.5) * seg + jitter) % 360) + 360) % 360;
  const curMod = ((wheel.rot % 360) + 360) % 360;
  let delta = targetMod - curMod;
  if (delta < 0) delta += 360;
  wheel.rot += 360 * 5 + delta;
  wheel.spinning = true;
  wheel.result = '';
  getAudio();
  const svg = document.getElementById('wheel-svg');
  if (svg) svg.style.transform = `rotate(${wheel.rot}deg)`;
  const btn = document.getElementById('wheel-btn');
  if (btn) btn.disabled = true;
  let ticks = 0;
  const tickH = setInterval(() => { if (++ticks > 24) clearInterval(tickH); else beep(500 + ticks * 20, 0.03, 'square', 0.06); }, 120 + ticks * 8);
  setTimeout(() => {
    wheel.spinning = false;
    wheel.result = opts[k];
    state.public.wheelHistory.unshift({ opt: opts[k], at: Date.now(), by: session.userId });
    state.public.wheelHistory = state.public.wheelHistory.slice(0, 8);
    save();
    playSuccess();
    if (state.ui && document.getElementById('wheel-svg')) render();
  }, 4100);
}
function wheelAdd() {
  const v = val('wheel-new');
  const opts = state.public.wheelOptions;
  if (!v) return;
  if (opts.length >= 12) { toast('最多 12 个选项'); return; }
  if (opts.includes(v)) { toast('已经有这个选项了'); return; }
  opts.push(v);
  save(); render();
}
function wheelDel(i) {
  if (wheel.spinning) return;
  const opts = state.public.wheelOptions;
  if (opts.length <= 2) { toast('至少保留 2 个选项'); return; }
  opts.splice(i, 1);
  save(); render();
}
function wheelPreset(name) {
  const presets = {
    food: ['火锅', '寿司', '饺子', '披萨', '妈妈做饭', '爸爸做饭'],
    weekend: ['去公园', '博物馆', '看电影', '在家桌游', '骑自行车', '图书馆'],
    chores: ['洗碗', '倒垃圾', '收衣服', '擦桌子', '浇花', '整理鞋柜'],
  };
  if (wheel.spinning) return;
  state.public.wheelOptions = presets[name].slice();
  wheel.result = '';
  save(); render();
}
function viewWheel() {
  const opts = state.public.wheelOptions;
  const hist = state.public.wheelHistory;
  return `
  <div class="grid-2">
    <div class="kid-card center">
      <h3>🎡 纠结的时候，转一转！</h3>
      <div class="wheel-wrap mt"><div class="wheel-pointer"></div>${wheelSvg(opts)}</div>
      <div class="mt" style="min-height:40px">${wheel.result ? `<h2>👉 ${esc(wheel.result)}</h2>` : '<p class="muted">点下面的按钮开始</p>'}</div>
      <button id="wheel-btn" class="kid-btn" onclick="wheelSpin()" ${wheel.spinning || opts.length < 2 ? 'disabled' : ''}>🎲 转！</button>
    </div>
    <div class="card">
      <div class="card-title"><h3>选项 (${opts.length})</h3></div>
      <div class="row wrap-row">${opts.map((o, i) => `<span class="chip" style="font-size:15px;padding:6px 6px 6px 12px">${esc(o)} <button class="btn ghost sm" style="min-height:28px;padding:0 6px" aria-label="删除" onclick="wheelDel(${i})">✕</button></span>`).join('')}</div>
      <div class="row mt"><input id="wheel-new" class="input" placeholder="添加选项" maxlength="12" onkeydown="if(event.key==='Enter')wheelAdd()"><button class="btn primary" onclick="wheelAdd()">添加</button></div>
      <div class="row wrap-row mt"><span class="tiny">快速模板：</span><button class="btn sm" onclick="wheelPreset('food')">🍜 吃什么</button><button class="btn sm" onclick="wheelPreset('weekend')">🎈 周末去哪</button><button class="btn sm" onclick="wheelPreset('chores')">🧹 家务分配</button></div>
      <div class="card-title mt"><h3>最近结果</h3></div>
      ${hist.length ? `<ul class="list">${hist.map((h) => `<li><b class="grow">${esc(h.opt)}</b><span class="tiny">${esc(userName(h.by))} · ${fmtDateTime(h.at)}</span></li>`).join('')}</ul>` : '<p class="tiny">还没有转过</p>'}
    </div>
  </div>`;
}

/* ================= 家庭菜谱 ================= */
let recipeDraftImg = '';
function viewRecipes() {
  const list = state.public.recipes.slice().sort((a, b) => b.createdAt - a.createdAt);
  return `
  <div class="section-head"><span class="muted">${list.length} 道家常菜</span><button class="btn primary" onclick="recipeNew()">＋ 添加菜谱</button></div>
  ${list.length ? `<div class="grid-3">${list.map((r) => `
    <button class="card recipe-card" onclick="recipeOpen('${r.id}')">
      <div class="cover">${safeImg(r.img) ? `<img src="${safeImg(r.img)}" alt="${esc(r.name)}">` : esc(r.icon || '🍲')}</div>
      <div class="body"><b>${esc(r.name)}</b><div class="tiny">${esc(userName(r.by))} · ${esc(r.time || '')}</div>${r.tags ? `<span class="chip mt" style="margin-top:6px">${esc(r.tags)}</span>` : ''}</div>
    </button>`).join('')}</div>` : `<div class="card empty"><span class="e-icon">🍳</span>还没有菜谱，记下家里的拿手菜吧</div>`}`;
}
function recipeOpen(id) {
  const r = state.public.recipes.find((x) => x.id === id);
  if (!r) return;
  const canDel = isParent() || r.by === session.userId;
  openModal(`${modalHead(`${esc(r.icon || '🍲')} ${esc(r.name)}`)}
    ${safeImg(r.img) ? `<img src="${safeImg(r.img)}" alt="${esc(r.name)}" style="width:100%;border-radius:16px;cursor:zoom-in" onclick="recipeImgView('${r.id}')">` : ''}
    <p class="small muted">👩‍🍳 ${esc(userName(r.by))} · ⏱ ${esc(r.time || '—')} ${r.tags ? '· ' + esc(r.tags) : ''}</p>
    <h4>食材</h4>
    <ul>${r.ingredients.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <h4>步骤</h4>
    <ol>${r.steps.map((x) => `<li style="margin-bottom:6px">${esc(x)}</li>`).join('')}</ol>
    ${canDel ? `<button class="btn red block mt" onclick="recipeDelete('${r.id}')">删除这道菜谱</button>` : ''}`);
}
function recipeImgView(id) {
  const r = state.public.recipes.find((x) => x.id === id);
  if (r) openLightbox(r.img, r.name);
}
function recipeNew() {
  recipeDraftImg = '';
  openModal(`${modalHead('📝 添加菜谱')}
  <div class="stack">
    <div class="grid-2">
      <label class="field">菜名<input id="rp-name" class="input" placeholder="如：糖醋排骨"></label>
      <label class="field">图标<input id="rp-icon" class="input" value="🍲" maxlength="4"></label>
    </div>
    <div class="grid-2">
      <label class="field">用时<input id="rp-time" class="input" placeholder="如：30 分钟"></label>
      <label class="field">标签<input id="rp-tags" class="input" placeholder="如：家常 · 下饭"></label>
    </div>
    <label class="field">食材（每行一样）<textarea id="rp-ing" class="input" placeholder="排骨 500g&#10;冰糖 20g"></textarea></label>
    <label class="field">步骤（每行一步）<textarea id="rp-steps" class="input" placeholder="排骨焯水&#10;炒糖色"></textarea></label>
    <div class="row"><label class="btn"><input type="file" accept="image/*" class="sr-only" onchange="handleImageInput(this, 'recipeSetImg')">📷 添加成品照片</label><img id="rp-preview" alt="" style="height:56px;border-radius:10px;display:none"></div>
    <button class="btn primary block" onclick="recipeSave()">保存菜谱</button>
  </div>`);
}
function recipeSetImg(dataUrl) {
  recipeDraftImg = dataUrl;
  const p = document.getElementById('rp-preview');
  if (p) { p.src = dataUrl; p.style.display = 'block'; }
}
function recipeSave() {
  const name = val('rp-name');
  if (!name) { toast('请填写菜名'); return; }
  const lines = (id) => val(id).split('\n').map((s) => s.trim()).filter(Boolean);
  const r = { id: uid('rc'), name, by: session.userId, icon: val('rp-icon') || '🍲', time: val('rp-time'), tags: val('rp-tags'), ingredients: lines('rp-ing'), steps: lines('rp-steps'), img: recipeDraftImg, createdAt: Date.now() };
  state.public.recipes.push(r);
  if (!save()) { state.public.recipes.pop(); return; }
  recipeDraftImg = '';
  closeModal();
  toast('菜谱已保存', 'ok');
  render();
}
function recipeDelete(id) {
  if (!confirm('确定删除这道菜谱？')) return;
  state.public.recipes = state.public.recipes.filter((x) => x.id !== id);
  save(); closeModal(); render();
}

/* ================= 足迹地图 ================= */
const HOME = { name: '成都（出发地）· 我们温暖的家', china: { x: 50.1, y: 62.4 }, world: { x: 78.9, y: 37.6 } };
let mapAdding = false;

function setMapRegion(r) {
  state.ui.mapRegion = r === 'world' ? 'world' : 'china';
  mapAdding = false;
  save(); render();
}
function mapToggleAdd() { mapAdding = !mapAdding; render(); if (mapAdding) toast('在地图上点一下要添加的位置'); }
function mapClick(e) {
  if (!mapAdding) return;
  const box = document.getElementById('map-box');
  const rect = box.getBoundingClientRect();
  const x = clamp(((e.clientX - rect.left) / rect.width) * 100, 0, 100);
  const y = clamp(((e.clientY - rect.top) / rect.height) * 100, 0, 100);
  mapAdding = false;
  render();
  footprintForm(null, Math.round(x * 10) / 10, Math.round(y * 10) / 10);
}
function arcPath(h, p) {
  const dist = Math.hypot(p.x - h.x, p.y - h.y);
  const cx = (h.x + p.x) / 2;
  const cy = Math.min(h.y, p.y) - dist * 0.35;
  return `M${h.x},${h.y} Q${cx.toFixed(2)},${cy.toFixed(2)} ${p.x},${p.y}`;
}
function viewMap() {
  const region = state.ui.mapRegion === 'world' ? 'world' : 'china';
  const M = MAPS[region];
  const all = state.public.footprints;
  const pins = all.filter((f) => f.region === region);
  const home = HOME[region];
  const visited = pins.filter((f) => f.status === 'visited').sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const latest = visited[0];
  const sorted = pins.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return `
  <div class="row between wrap-row">
    <div class="pill-tabs no-scrollbar" style="padding:0">
      <button class="${region === 'china' ? 'on' : ''}" onclick="setMapRegion('china')">🇨🇳 中国</button>
      <button class="${region === 'world' ? 'on' : ''}" onclick="setMapRegion('world')">🌏 世界</button>
    </div>
    <button class="btn ${mapAdding ? 'red' : 'primary'}" onclick="mapToggleAdd()">${mapAdding ? '取消添加' : '📍 添加足迹'}</button>
  </div>
  <div class="row wrap-row mt"><span class="chip green">已去过 ${visited.length} 处</span><span class="chip blue">计划中 ${pins.length - visited.length} 处</span><span class="chip gray">全部足迹 ${all.length}</span></div>
  <div class="map-box ${region} ${mapAdding ? 'adding' : ''} mt" id="map-box" onclick="mapClick(event)">
    <svg class="land" viewBox="0 0 ${M.w} ${M.h}" aria-label="${region === 'china' ? '中国地图' : '世界地图'}"><path d="${M.d}"/></svg>
    <svg class="arcs" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      ${pins.map((p) => `<path class="flight-arc ${p.status === 'plan' ? 'plan' : ''}" d="${arcPath(home, p)}"/>`).join('')}
    </svg>
    <div class="pin home" style="left:${home.x}%;top:${home.y}%" title="${HOME.name}">🏠</div>
    ${pins.map((p) => `<button class="pin ${p.status === 'plan' ? 'plan' : ''} ${p.status === 'plan' || p === latest ? 'pin-pulse' : ''}" style="left:${clamp(p.x, 0, 100)}%;top:${clamp(p.y, 0, 100)}%" onclick="event.stopPropagation();footprintOpen('${p.id}')" aria-label="${esc(p.name)}"><span class="pin-label">${esc(p.name)}</span>${p.status === 'plan' ? '🚩' : '📍'}<span class="dot"></span></button>`).join('')}
  </div>
  <p class="tiny">📍 去过 · 🚩 计划中 · 🏠 家。地图轮廓：Natural Earth（公有领域），仅作示意。</p>
  <div class="card mt">
    <div class="card-title"><h3>${region === 'china' ? '国内' : '国外'}足迹</h3></div>
    ${sorted.length ? `<ul class="list">${sorted.map((p) => `<li style="cursor:pointer" onclick="footprintOpen('${p.id}')"><span style="font-size:24px">${p.status === 'plan' ? '🚩' : '📍'}</span><div class="grow"><b>${esc(p.name)}</b><div class="tiny">${fmtFullDate(p.date)} · ${p.photos.length} 张照片${safeUrl(p.album) ? ' · 有相册' : ''}</div></div><span class="chip ${p.status === 'plan' ? 'blue' : 'green'}">${p.status === 'plan' ? '计划中' : '去过'}</span></li>`).join('')}</ul>` : '<div class="empty"><span class="e-icon">🗺️</span>点"添加足迹"，在地图上标记去过的地方</div>'}
  </div>`;
}
function footprintForm(id, x, y) {
  const f = id ? state.public.footprints.find((p) => p.id === id) : { name: '', status: 'visited', date: todayStr(), note: '', album: '' };
  if (!f) return;
  openModal(`${modalHead(id ? '✏️ 编辑足迹' : '📍 新足迹')}
  <div class="stack">
    <label class="field">地点名称<input id="fp-name" class="input" value="${esc(f.name)}" placeholder="如：杭州西湖"></label>
    <div class="grid-2">
      <label class="field">状态<select id="fp-status" class="input"><option value="visited" ${f.status === 'visited' ? 'selected' : ''}>📍 去过</option><option value="plan" ${f.status === 'plan' ? 'selected' : ''}>🚩 计划中</option></select></label>
      <label class="field">日期<input id="fp-date" type="date" class="input" value="${esc(f.date)}"></label>
    </div>
    <label class="field">游记 / 备注<textarea id="fp-note" class="input" placeholder="记下好玩的事">${esc(f.note)}</textarea></label>
    <label class="field">相册链接（可选，https://…）<input id="fp-album" class="input" value="${esc(f.album)}" placeholder="https://"></label>
    <button class="btn primary block" onclick="footprintSave(${id ? `'${id}'` : 'null'}, ${x ?? 'null'}, ${y ?? 'null'})">保存</button>
  </div>`);
}
function footprintSave(id, x, y) {
  const name = val('fp-name');
  if (!name) { toast('请填写地点名称'); return; }
  const album = val('fp-album');
  if (album && !safeUrl(album)) { toast('相册链接需要以 http:// 或 https:// 开头'); return; }
  const prev = id ? state.public.footprints.find((p) => p.id === id) : null;
  const data = { name, status: val('fp-status') === 'plan' ? 'plan' : 'visited', date: val('fp-date') || (prev ? prev.date : ''), note: val('fp-note'), album };
  if (id) {
    Object.assign(state.public.footprints.find((p) => p.id === id), data);
  } else {
    state.public.footprints.push({ id: uid('f'), region: state.ui.mapRegion, x, y, photos: [], by: session.userId, ...data });
  }
  save(); closeModal(); render();
  toast('足迹已保存', 'ok');
}
function footprintOpen(id) {
  const f = state.public.footprints.find((p) => p.id === id);
  if (!f) return;
  const album = safeUrl(f.album);
  openModal(`${modalHead(`${f.status === 'plan' ? '🚩' : '📍'} ${esc(f.name)}`)}
    <div class="row wrap-row"><span class="chip ${f.status === 'plan' ? 'blue' : 'green'}">${f.status === 'plan' ? '计划中' : '去过'}</span><span class="small muted">${fmtFullDate(f.date)}</span></div>
    <p>${f.note ? esc(f.note) : '<span class="muted">还没有写游记</span>'}</p>
    ${album ? `<p><a href="${esc(album)}" target="_blank" rel="noopener noreferrer">🖼️ 打开相册链接 ↗</a></p>` : ''}
    <div class="thumbs">
      ${f.photos.map((ph, i) => `<div class="thumb"><button style="all:unset;display:block;width:100%;height:100%;cursor:zoom-in" onclick="footprintPhotoView('${f.id}', ${i})" aria-label="查看照片"><img src="${safeImg(ph)}" alt="${esc(f.name)}"></button><button class="x" aria-label="删除" onclick="footprintPhotoDel('${f.id}', ${i})">✕</button></div>`).join('')}
      ${f.photos.length < 6 ? `<label class="upload-tile"><b>📷</b>加照片<input type="file" accept="image/*" class="sr-only" onchange="handleImageInput(this, 'footprintPhotoAdd', '${f.id}')"></label>` : ''}
    </div>
    <div class="row mt"><button class="btn grow" onclick="footprintForm('${f.id}')">✏️ 编辑</button><button class="btn red" onclick="footprintDelete('${f.id}')">删除</button></div>`);
}
function footprintPhotoView(id, i) {
  const f = state.public.footprints.find((p) => p.id === id);
  if (f && f.photos[i]) openLightbox(f.photos[i], f.name);
}
function footprintPhotoAdd(dataUrl, id) {
  const f = state.public.footprints.find((p) => p.id === id);
  if (!f) return;
  f.photos.push(dataUrl);
  if (!save()) { f.photos.pop(); return; }
  footprintOpen(id);
  render();
}
function footprintPhotoDel(id, i) {
  const f = state.public.footprints.find((p) => p.id === id);
  if (!f || !confirm('删除这张照片？')) return;
  f.photos.splice(i, 1);
  save(); footprintOpen(id); render();
}
function footprintDelete(id) {
  if (!confirm('删除这个足迹（包括照片）？')) return;
  state.public.footprints = state.public.footprints.filter((p) => p.id !== id);
  save(); closeModal(); render();
}
