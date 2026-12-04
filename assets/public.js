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

/* ================= 旅行（多份计划、行李和服务器上的附件） ================= */
let tripCreating = false;
let tripFlipClass = '';
function ensureTrips() {
  if (!Array.isArray(state.public.trips)) state.public.trips = [];
  const i = parseInt(state.public.tripIndex, 10);
  state.public.tripIndex = state.public.trips.length && i >= 0 && i < state.public.trips.length ? i : 0;
  return state.public.trips;
}
function currentTrip() {
  const list = ensureTrips();
  return list.length ? list[state.public.tripIndex] : null;
}
function nextTripStart() {
  const list = (state.public.trips || []).slice().filter((t) => t && t.start);
  list.sort((a, b) => String(a.start).localeCompare(String(b.start)));
  const today = todayStr();
  const upcoming = list.find((t) => String(t.start).slice(0, 10) >= today);
  return (upcoming || list[0] || {}).start || '';
}
function takeTripFlip() {
  const cls = tripFlipClass;
  tripFlipClass = '';
  return cls;
}
function tripTurn(dir) {
  const list = ensureTrips();
  const next = state.public.tripIndex + dir;
  if (next < 0 || next >= list.length) return;
  state.public.tripIndex = next;
  tripFlipClass = dir > 0 ? 'flip-next' : 'flip-prev';
  save();
  render();
}
function tripLines(text) {
  return String(text || '').split('\n').map((s) => s.trim()).filter(Boolean);
}
function viewTrip() {
  const list = ensureTrips();
  if (!list.length) {
    return `<div class="card center">
      <div class="empty"><span class="e-icon">✈️</span>还没有旅行计划</div>
      <button class="btn primary" onclick="tripCreate()">添加旅行</button>
    </div>`;
  }
  const i = state.public.tripIndex;
  const t = list[i];
  const left = daysUntil(t.start);
  const end = parseLocal(t.start);
  if (end) end.setDate(end.getDate() + Math.max(1, t.days) - 1);
  const pk = state.public.packing;
  const packed = pk.filter((p) => p.done).length;
  const lines = (t.itinerary || []).map((line) => typeof line === 'string' ? line : '').filter(Boolean);
  let status;
  if (left === null) status = '还没有设置出发日期';
  else if (left > 0) status = `${fmtFullDate(t.start)} ${esc((t.start || '').slice(11, 16))} 出发`;
  else if (left > -t.days) status = `🌴 旅途中 · 第 ${1 - left} 天`;
  else status = '这次旅行已经结束，点「修改」规划下一次吧';
  const flip = takeTripFlip();
  return `
  <div class="trip-nav">
    <button class="trip-turn" aria-label="上一趟旅行" onclick="tripTurn(-1)" ${i <= 0 ? 'disabled' : ''}>‹</button>
    <span class="tiny">第 ${i + 1} / ${list.length} 趟</span>
    <button class="trip-turn" aria-label="下一趟旅行" onclick="tripTurn(1)" ${i >= list.length - 1 ? 'disabled' : ''}>›</button>
  </div>
  <div class="trip-stage mt">
    <div class="trip-sheet ${flip}" id="trip-sheet">
      <div class="hero teal">
        <div class="row between wrap-row">
          <div><div class="small" style="opacity:.85">✈️ 下一次旅行</div><h2>${esc(t.title)}</h2><div class="small" style="opacity:.9">${esc(t.dest)}</div></div>
          <div class="row">
            <button class="btn sm primary" onclick="tripCreate()">添加旅行</button>
            <button class="btn sm" onclick="tripEdit()">修改</button>
          </div>
        </div>
        <div class="countdown mt" data-countdown="${esc(t.start)}">${countdownHtml(t.start)}</div>
        <p class="center small" style="margin:10px 0 0;opacity:.95">${status}</p>
      </div>
      <div class="grid-2 mt">
        <div class="card center"><div class="small muted">日期</div><b>${fmtDate(t.start)} – ${end ? fmtDate(todayStr(end)) : ''}</b><div class="tiny">${t.days} 天</div></div>
        <button class="card center" style="cursor:pointer" onclick="document.getElementById('packing-box').scrollIntoView({behavior:'smooth',block:'start'})"><div class="small muted">行李</div><b>${packed}/${pk.length} 已装好</b><div class="progress green mt" style="margin-top:6px"><i style="width:${pk.length ? (packed / pk.length) * 100 : 0}%"></i></div></button>
      </div>
      <div class="card mt">
        <div class="card-title"><h3>🗺️ 行程安排</h3><span class="tiny">航班：${esc(t.flight || '')}</span></div>
        <ul class="list">${lines.map((line) => `<li>📍 ${esc(line)}</li>`).join('') || '<li class="muted">还没有行程</li>'}</ul>
      </div>
      ${tripFilesHtml(t)}
    </div>
  </div>
  <div class="mt" id="packing-box">${viewPacking()}</div>`;
}
function tripForm(t) {
  const lines = (t && t.itinerary || []).map((line) => typeof line === 'string' ? line : '').join('\n');
  return `
  <div class="stack">
    <label class="field">旅行名称<input id="tp-title" class="input" value="${esc(t ? t.title : '')}"></label>
    <label class="field">路线 / 目的地<input id="tp-dest" class="input" value="${esc(t ? t.dest : '')}"></label>
    <div class="grid-2">
      <label class="field">出发时间<input id="tp-start" type="datetime-local" class="input" value="${esc(t ? dtInputValue(t.start) : '')}"></label>
      <label class="field">天数<input id="tp-days" type="number" min="1" max="60" class="input" value="${t ? t.days : 3}"></label>
    </div>
    <label class="field">航班备注<input id="tp-flight" class="input" value="${esc(t ? t.flight : '')}"></label>
    <label class="field">行程（每行一条）<textarea id="tp-iti" class="input" rows="6">${esc(lines)}</textarea></label>
    <button class="btn primary block" onclick="tripSave()">${tripCreating ? '添加' : '保存'}</button>
  </div>`;
}
function tripCreate() {
  tripCreating = true;
  openModal(`${modalHead('＋ 添加旅行')}${tripForm(null)}`);
}
function tripEdit() {
  const t = currentTrip();
  if (!t) { tripCreate(); return; }
  tripCreating = false;
  openModal(`${modalHead('✏️ 修改旅行信息')}${tripForm(t)}`);
}
function tripSave() {
  const start = val('tp-start');
  if (!val('tp-title') || !parseLocal(start)) { toast('请填写名称和出发时间'); return; }
  const data = {
    title: val('tp-title'), dest: val('tp-dest'), start, flight: val('tp-flight'),
    days: clamp(parseInt(val('tp-days'), 10) || 1, 1, 60),
    itinerary: tripLines(val('tp-iti')),
  };
  const created = tripCreating;
  if (created) {
    ensureTrips().push({ id: uid('trip'), files: [], ...data });
    state.public.tripIndex = state.public.trips.length - 1;
    tripFlipClass = 'flip-next';
  } else Object.assign(currentTrip(), data);
  tripCreating = false;
  save(); closeModal(); render();
  toast(created ? '旅行已添加' : '已保存', 'ok');
}
function fileKind(type, name) {
  const t = String(type || '');
  if (t.startsWith('image/')) return '图片';
  if (t === 'application/pdf' || /\.pdf$/i.test(name || '')) return 'PDF';
  if (t.startsWith('text/')) return '文本';
  return '文件';
}
function tripFilesHtml(t) {
  const files = t.files || [];
  return `<div class="card mt">
    <div class="card-title"><h3>📎 旅行文件</h3><span class="tiny">存在家里的服务器上</span></div>
    <p class="tiny">预订信息、攻略、门票都可以放在这里。单个文件不超过 8 MB，要登录才能打开。导出的备份不含这些文件。</p>
    <label class="btn primary"><input type="file" class="sr-only" onchange="tripFileAdd(this)">＋ 添加文件</label>
    ${files.length ? `<ul class="list mt">${files.map((f) => `<li>
      <span class="chip">${esc(fileKind(f.type, f.name))}</span>
      <div class="grow"><b>${esc(f.name)}</b><div class="tiny">${esc(fileSizeLabel(f.size))} · ${esc(f.type || '未知类型')}</div></div>
      <button class="btn sm" ${act('tripFileOpen', f.id)}>打开</button>
      <button class="btn sm" ${act('tripFileDownload', f.id)}>下载</button>
      ${(isParent() || !f.by || f.by === session.userId) ? `<button class="icon-btn" aria-label="删除文件" ${act('tripFileDelete', f.id)}>✕</button>` : ''}
    </li>`).join('')}</ul>` : '<p class="tiny mt">还没有文件。</p>'}
  </div>`;
}
async function tripFileAdd(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  if (file.size > TRIP_FILE_MAX_BYTES) {
    toast('这个文件有点大（单个不超过 8 MB）。请换一份小一点的，比如压缩后的图片或 PDF。', 'err');
    return;
  }
  const t = currentTrip();
  if (!t) { toast('先添加一趟旅行'); return; }
  if (!t.id) t.id = uid('trip');
  if (!Array.isArray(t.files)) t.files = [];
  try {
    await flushSave();
    const fd = new FormData();
    fd.set('tripId', t.id);
    fd.set('file', file, file.name || 'file');
    const data = await api('api/upload.php', { method: 'POST', body: fd });
    const meta = data.file;
    if (!meta || !meta.id) throw new Error('上传失败');
    t.files.push({ id: meta.id, name: meta.name, type: meta.type, size: meta.size, addedAt: meta.addedAt, by: meta.createdBy || session.userId });
    if (!save()) {
      t.files.pop();
      api('api/file.php?id=' + encodeURIComponent(meta.id), { method: 'DELETE' }).catch(() => {});
      return;
    }
    toast('已上传到家庭服务器', 'ok');
    render();
  } catch (e) {
    toast(e.message || '上传失败', 'err');
  }
}
function tripFileOpen(id) {
  const win = window.open('api/file.php?id=' + encodeURIComponent(id), '_blank', 'noopener');
  if (!win) tripFileDownload(id);
}
function tripFileDownload(id) {
  const a = document.createElement('a');
  a.href = 'api/file.php?id=' + encodeURIComponent(id) + '&download=1';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
async function tripFileDelete(id) {
  if (!confirm('从家庭服务器上删除这个文件？')) return;
  const t = currentTrip();
  if (!t) return;
  try {
    await api('api/file.php?id=' + encodeURIComponent(id), { method: 'DELETE' });
  } catch (e) {
    toast(e.message || '删除失败', 'err');
    return;
  }
  t.files = (t.files || []).filter((f) => f.id !== id);
  save();
  render();
}

/* ================= 待办 ================= */
let todoCreateVis = null;
let todoEditVis = null;
let todoEditId = '';

function todoMine() {
  return (state.public.todos || []).filter((t) => todoCanSee(t));
}
function todoById(id) {
  return todoMine().find((t) => t.id === id) || null;
}
function todoVisSelectionFor(todo) {
  const members = familyMemberIds();
  if (!todo || todoIsPublic(todo)) return members.slice();
  const listed = Array.isArray(todo.visibleTo) ? todo.visibleTo : [];
  const pick = members.filter((id) => listed.includes(id));
  const creator = todo && todo.createdBy;
  if (creator && members.includes(creator) && !pick.includes(creator)) pick.push(creator);
  return pick;
}
function todoVisPayload(pick) {
  const members = familyMemberIds();
  const chosen = [];
  (pick || []).forEach((id) => { if (members.includes(id) && !chosen.includes(id)) chosen.push(id); });
  if (members.length && members.every((id) => chosen.includes(id))) return null;
  return chosen;
}
function applyTodoVisibility(item, pick) {
  const vis = todoVisPayload(pick);
  if (vis) item.visibleTo = vis;
  else delete item.visibleTo;
}
function todoVisLabel(t) {
  if (todoIsPublic(t)) return '所有人可见';
  const ids = [];
  const add = (id) => { if (id && !ids.includes(id)) ids.push(id); };
  add(t.createdBy);
  (Array.isArray(t.visibleTo) ? t.visibleTo : []).forEach(add);
  const names = ids.map((id) => userName(id)).filter(Boolean);
  return names.length ? `可见：${names.join('、')}` : '只有自己可见';
}
function todoVisHtml(scope, pick, creatorId) {
  const members = familyMemberIds();
  return `
    <div class="vis-block">
      <div class="tiny">对谁可见</div>
      <div class="vis-row" role="group" aria-label="对谁可见">
        ${members.map((id) => {
          const u = person(id);
          const name = u ? u.name : userName(id);
          const avatar = u ? u.avatar : '🙂';
          const locked = !!creatorId && id === creatorId;
          const on = locked || (pick || []).includes(id);
          return `<button type="button" class="vis-chip${on ? ' on' : ''}${locked ? ' locked' : ''}" data-vis-scope="${esc(scope)}" data-vis="${esc(id)}" aria-pressed="${on ? 'true' : 'false'}" ${act('todoVisToggle', scope, id)}>${esc(avatar)} ${esc(name)}${locked ? ' · 始终' : ''}</button>`;
        }).join('')}
      </div>
      <p class="tiny">全都选上时，以后新来的家人也能看到。去掉某个人，就只有勾选的人，以及写下这条的人，能看到。</p>
    </div>`;
}
function paintVisChips(scope) {
  document.querySelectorAll(`.vis-chip[data-vis-scope="${scope}"]`).forEach((btn) => {
    const id = btn.getAttribute('data-vis') || '';
    const pick = scope === 'edit' ? todoEditVis : todoCreateVis;
    const creatorId = scope === 'edit' ? ((todoById(todoEditId) || {}).createdBy) : session.userId;
    const on = id === creatorId || !!(pick && pick.includes(id));
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}
function todoVisToggle(scope, id) {
  if (!memberIdOk(id)) return;
  const creatorId = scope === 'edit' ? ((todoById(todoEditId) || {}).createdBy) : session.userId;
  if (id === creatorId) return;
  const pick = scope === 'edit' ? todoEditVis : todoCreateVis;
  if (!pick) return;
  const i = pick.indexOf(id);
  if (i >= 0) pick.splice(i, 1);
  else pick.push(id);
  paintVisChips(scope);
}
function todoWhoOptions(selected) {
  return `<option value="">谁来做？</option>${familyMemberIds().map((id) => `<option value="${esc(id)}" ${selected === id ? 'selected' : ''}>${esc(userName(id))}</option>`).join('')}`;
}
function todoAdd() {
  const text = val('todo-text');
  if (!text) { toast('写点什么吧'); return; }
  const item = { id: uid('t'), text, assignee: val('todo-who') || '', createdBy: session.userId, createdAt: Date.now(), done: false, archived: false };
  applyTodoVisibility(item, todoCreateVis || familyMemberIds());
  state.public.todos.unshift(item);
  todoCreateVis = familyMemberIds().slice();
  save(); render();
}
function todoToggle(id) {
  const t = todoById(id);
  if (!t) return;
  t.done = !t.done;
  if (t.done) { t.doneBy = session.userId; t.doneAt = Date.now(); playTap(); } else { delete t.doneBy; delete t.doneAt; }
  save(); render();
}
function todoDelete(id) {
  const t = todoById(id);
  if (!t) return;
  if (!todoCanDelete(t)) { toast('只能删除自己添加的待办'); return; }
  if (!confirm('删除这条待办？')) return;
  state.public.todos = state.public.todos.filter((x) => x.id !== id);
  save(); render();
}
function todoEdit(id) {
  const t = todoById(id);
  if (!t || !todoCanEditMeta(t)) { toast('这条待办你不能改'); return; }
  todoEditId = id;
  todoEditVis = todoVisSelectionFor(t);
  openModal(`${modalHead('✏️ 改一条待办')}
    <div class="stack">
      <label class="field">要做的事<input id="todo-edit-text" class="input" maxlength="500" value="${esc(t.text)}"></label>
      <label class="field">谁来做<select id="todo-edit-who" class="input">${todoWhoOptions(t.assignee || '')}</select></label>
      ${todoVisHtml('edit', todoEditVis, t.createdBy || '')}
      <button class="btn primary block" type="button" ${act('todoSaveEdit', id)}>保存</button>
    </div>`);
}
function todoSaveEdit(id) {
  const t = todoById(id);
  if (!t || !todoCanEditMeta(t)) { toast('这条待办你不能改'); return; }
  const text = val('todo-edit-text');
  if (!text) { toast('写点什么吧'); return; }
  t.text = text.slice(0, 500);
  t.assignee = val('todo-edit-who') || '';
  applyTodoVisibility(t, todoEditVis || todoVisSelectionFor(t));
  save();
  closeModal();
  render();
}
function todoArchiveDone() {
  let n = 0;
  todoMine().forEach((t) => { if (t.done && !t.archived) { t.archived = true; n++; } });
  save();
  toast(n ? `已归档 ${n} 条` : '没有可以归档的');
  render();
}
function todoRestore(id) {
  const t = todoById(id);
  if (t) { t.archived = false; save(); render(); }
}
function toggleArchivedTodos() {
  state.ui.showArchivedTodos = !state.ui.showArchivedTodos;
  save(); render();
}
function todoRow(t) {
  return `<li>
    <button class="check ${t.done ? 'on' : ''}" aria-label="完成" ${act('todoToggle', t.id)}>${t.done ? '✓' : ''}</button>
    <div class="grow">
      <div class="${t.done ? 'done-text' : ''}">${esc(t.text)}</div>
      <div class="tiny">${t.assignee ? `👉 ${esc(userName(t.assignee))} · ` : ''}${t.createdBy ? `${esc(userName(t.createdBy))}添加 · ` : ''}${esc(todoVisLabel(t))}${t.done && t.doneBy ? ` · ✓ ${esc(userName(t.doneBy))} 于 ${fmtDateTime(t.doneAt)} 完成` : ''}</div>
    </div>
    ${t.archived ? `<button class="btn sm" ${act('todoRestore', t.id)}>恢复</button>` : ''}
    ${todoCanEditMeta(t) ? `<button class="icon-btn" aria-label="编辑" ${act('todoEdit', t.id)}>✏️</button>` : ''}
    <button class="icon-btn" aria-label="删除" ${act('todoDelete', t.id)}>🗑</button>
  </li>`;
}
function viewTodos() {
  if (!todoCreateVis) todoCreateVis = familyMemberIds().slice();
  const all = todoMine();
  const active = all.filter((t) => !t.archived).sort((a, b) => a.done - b.done || b.createdAt - a.createdAt);
  const archived = all.filter((t) => t.archived);
  const doneActive = active.filter((t) => t.done).length;
  return `
  <div class="card">
    <div class="row wrap-row">
      <input id="todo-text" class="input grow" style="min-width:200px" placeholder="新待办，如：周末买菜" onkeydown="if(event.key==='Enter')todoAdd()">
      <select id="todo-who" class="input" style="width:auto">${todoWhoOptions('')}</select>
      <button class="btn primary" onclick="todoAdd()">添加</button>
    </div>
    ${todoVisHtml('create', todoCreateVis, session.userId)}
  </div>
  <div class="card mt">
    <div class="card-title"><h3>✅ 家庭待办 <span class="tiny">${active.length - doneActive} 件未完成</span></h3>
      <button class="btn sm" onclick="todoArchiveDone()" ${doneActive ? '' : 'disabled'}>📦 归档已完成 (${doneActive})</button></div>
    ${active.length ? `<ul class="list">${active.map(todoRow).join('')}</ul>` : (archived.length ? '<div class="empty"><span class="e-icon">🎉</span>全部搞定！</div>' : '<div class="empty"><span class="e-icon">✅</span>还没有待办</div>')}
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
  <div class="card" id="packing-card">
    <div class="row between"><h3>🧳 ${esc(currentTrip().title)} 行李</h3><b>${done}/${pk.length}</b></div>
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
        <ul class="list">${items.map((p) => `<li><button class="check ${p.done ? 'on' : ''}" aria-label="装好了" ${act('packToggle', p.id)}>${p.done ? '✓' : ''}</button><span class="grow ${p.done ? 'done-text' : ''}" ${act('packToggle', p.id)}>${esc(p.name)}</span><button class="icon-btn" aria-label="删除" ${act('packDel', p.id)}>✕</button></li>`).join('')}</ul></div>`;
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
  if (n < 2) {
    return `<svg id="wheel-svg" viewBox="-152 -152 304 304"><circle r="148" fill="#fff7ec" stroke="#f0dfcb" stroke-width="4"/><text text-anchor="middle" dominant-baseline="middle" font-size="16" fill="#8b6a50">先加上至少 2 个选项</text></svg>`;
  }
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
      <div class="row wrap-row">${opts.map((o, i) => `<span class="chip" style="font-size:15px;padding:6px 6px 6px 12px">${esc(o)} <button class="btn ghost sm" aria-label="删除" ${act('wheelDel', i)}>✕</button></span>`).join('')}</div>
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
    <button class="card recipe-card" ${act('recipeOpen', r.id)}>
      <div class="cover">${safeImg(r.img) ? `<img src="${safeImg(r.img)}" alt="${esc(r.name)}">` : esc(r.icon || '🍲')}</div>
      <div class="body"><b>${esc(r.name)}</b><div class="tiny">${esc(userName(r.by))} · ${esc(r.time || '')}</div>${r.tags ? `<span class="chip mt" style="margin-top:6px">${esc(r.tags)}</span>` : ''}</div>
    </button>`).join('')}</div>` : `<div class="card empty"><span class="e-icon">🍳</span>还没有菜谱，记下家里的拿手菜吧</div>`}`;
}
function recipeOpen(id) {
  const r = state.public.recipes.find((x) => x.id === id);
  if (!r) return;
  const canDel = isParent() || r.by === session.userId;
  openModal(`${modalHead(`${esc(r.icon || '🍲')} ${esc(r.name)}`)}
    ${safeImg(r.img) ? `<img src="${safeImg(r.img)}" alt="${esc(r.name)}" style="width:100%;border-radius:16px;cursor:zoom-in" ${act('recipeImgView', r.id)}>` : ''}
    <p class="small muted">👩‍🍳 ${esc(userName(r.by))} · ⏱ ${esc(r.time || '—')} ${r.tags ? '· ' + esc(r.tags) : ''}</p>
    <h4>食材</h4>
    <ul>${r.ingredients.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <h4>步骤</h4>
    <ol>${r.steps.map((x) => `<li style="margin-bottom:6px">${esc(x)}</li>`).join('')}</ol>
    ${canDel ? `<button class="btn red block mt" ${act('recipeDelete', r.id)}>删除这道菜谱</button>` : ''}`);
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
let fpMap = null;
let placePicker = null;

const CONTINENT_COLOR = {
  Asia: '#f6d7a8',
  Europe: '#d9eec8',
  Africa: '#f8d0b0',
  'North America': '#f8e7b4',
  'South America': '#d5ebc8',
  Oceania: '#f7d4cc',
  Antarctica: '#eef3f6',
};

function destroyFootprintMap() {
  if (fpMap) {
    fpMap.remove();
    fpMap = null;
  }
}
function homePin() {
  const h = state.public && state.public.home;
  if (h && h.lat != null && h.lng != null) return h;
  return { name: '成都（出发地）', lat: 30.67, lng: 104.066 };
}
function fpIcon(emoji, label, cls) {
  return L.divIcon({
    className: 'fp-marker ' + (cls || ''),
    html: `<span class="fp-label">${esc(label)}</span><span class="fp-emoji">${emoji}</span>`,
    iconSize: [30, 30],
    iconAnchor: [15, 28],
  });
}
function arcLatLng(a, b) {
  let lng1 = Number(a.lng);
  let lng2 = Number(b.lng);
  if (Math.abs(lng2 - lng1) > 180) lng2 += lng2 > lng1 ? -360 : 360;
  const lift = Math.min(18, Math.hypot(a.lat - b.lat, lng1 - lng2) * 0.25);
  const midLat = (Number(a.lat) + Number(b.lat)) / 2 + lift;
  const midLng = (lng1 + lng2) / 2;
  const pts = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const u = 1 - t;
    pts.push([
      u * u * a.lat + 2 * u * t * midLat + t * t * b.lat,
      u * u * lng1 + 2 * u * t * midLng + t * t * lng2,
    ]);
  }
  return pts;
}
function initFootprintMap() {
  destroyFootprintMap();
  const el = document.getElementById('fp-map');
  if (!el || typeof L === 'undefined' || typeof WORLD_FC === 'undefined') return;
  el.querySelectorAll('.map-wait').forEach((n) => n.remove());
  const region = state.ui.mapRegion === 'world' ? 'world' : 'china';
  const map = L.map(el, {
    attributionControl: true,
    zoomControl: true,
    minZoom: 2,
    maxZoom: 7,
    scrollWheelZoom: false,
    worldCopyJump: false,
  });
  fpMap = map;
  map.attributionControl.setPrefix('');
  map.attributionControl.addAttribution('Natural Earth（公有领域） · Leaflet');
  const data = region === 'china' ? CHINA_FC : WORLD_FC;
  const layer = L.geoJSON(data, {
    style: (f) => ({
      color: '#ffffff',
      weight: 1,
      fillColor: region === 'china' ? '#f3e2c4' : (CONTINENT_COLOR[f.properties.continent] || '#f6e7cf'),
      fillOpacity: 0.96,
    }),
    onEachFeature: (feature, lyr) => {
      lyr.on('mouseover', () => { lyr.setStyle({ fillColor: '#f3b56a', weight: 1.6 }); });
      lyr.on('mouseout', () => { layer.resetStyle(lyr); });
      lyr.on('click', (ev) => {
        if (L.DomEvent) L.DomEvent.stopPropagation(ev);
        if (region === 'china') openProvinceCities(feature.properties.name, feature.properties.lat, feature.properties.lng);
        else openCountry(feature.properties);
      });
    },
  }).addTo(map);
  if (region === 'china') map.fitBounds(layer.getBounds(), { padding: [16, 16] });
  else map.setView([28, 12], 2);

  const home = homePin();
  const visible = state.public.footprints.filter((f) => f.region === region && f.lat != null && f.lng != null);
  visible.forEach((p) => {
    L.polyline(arcLatLng(home, p), {
      className: p.status === 'plan' ? 'fp-arc plan' : 'fp-arc',
      interactive: false,
      weight: 2,
      opacity: 0.85,
    }).addTo(map);
    const marker = L.marker([p.lat, p.lng], {
      icon: fpIcon(p.status === 'plan' ? '🚩' : '📍', p.name, p.status === 'plan' ? 'plan' : ''),
      draggable: true,
      autoPan: true,
    }).addTo(map);
    marker.on('click', (ev) => {
      if (L.DomEvent) L.DomEvent.stopPropagation(ev);
      footprintOpen(p.id);
    });
    marker.on('dragend', () => {
      const ll = marker.getLatLng();
      const item = state.public.footprints.find((x) => x.id === p.id);
      if (!item) return;
      item.lat = Math.round(ll.lat * 1000) / 1000;
      item.lng = Math.round(ll.lng * 1000) / 1000;
      item.approx = false;
      save();
    });
  });
  L.marker([home.lat, home.lng], {
    icon: fpIcon('🏠', home.name || '成都（出发地）', 'home'),
    interactive: false,
    keyboard: false,
    zIndexOffset: 400,
  }).addTo(map);
  setTimeout(() => { if (fpMap) fpMap.invalidateSize(); }, 80);
}
function setMapRegion(r) {
  state.ui.mapRegion = r === 'world' ? 'world' : 'china';
  save();
  render();
}
function shortPlace(name) {
  return String(name || '').replace(/(壮族自治区|回族自治区|维吾尔自治区|特别行政区|自治区|省)$/u, '');
}
function provinceCenter(name) {
  const feature = (typeof CHINA_FC !== 'undefined' ? CHINA_FC.features : []).find((f) => f.properties.name === name);
  if (feature) return { lat: feature.properties.lat, lng: feature.properties.lng };
  const cities = CHINA_CITIES[name] || [];
  if (cities.length) return { lat: cities[0].lat, lng: cities[0].lng };
  return { lat: 35, lng: 104 };
}
function openCountry(props) {
  if (!props) return;
  if (props.id === 'CHN') { openChinaProvinces(); return; }
  if (props.id === 'TWN') { openProvinceCities('台湾省', props.lat, props.lng); return; }
  const cities = (typeof CITY_BY_COUNTRY !== 'undefined' && CITY_BY_COUNTRY[props.id]) || [];
  openCityPicker({
    title: props.name,
    place: props.name,
    cities,
    lat: props.lat,
    lng: props.lng,
    region: 'world',
    province: '',
  });
}
function openChinaProvinces() {
  const buttons = CHINA_PROVINCE_ORDER.map((name) => `<button class="btn" ${act('pickProvince', name)}>${esc(name)}</button>`).join('');
  openModal(`${modalHead('🇨🇳 先选省份')}
    <p class="small muted">点一个省、自治区或直辖市，再选城市。香港、澳门、台湾也在名单里。</p>
    <div class="choice-grid">${buttons}</div>`);
}
function pickProvince(name) {
  const c = provinceCenter(name);
  openProvinceCities(name, c.lat, c.lng);
}
function openProvinceCities(name, lat, lng) {
  const cities = CHINA_CITIES[name] || [];
  openCityPicker({
    title: name,
    place: shortPlace(name),
    cities,
    lat,
    lng,
    region: 'china',
    province: name,
  });
}
function openCityPicker(picker) {
  placePicker = picker;
  const cities = picker.cities || [];
  openModal(`${modalHead('📍 ' + esc(picker.title))}
    <p class="small muted">${picker.region === 'china' ? '选一个城市，或自己填写。' : '选一个主要城市，或自己填写。'}</p>
    <label class="field">这一处<select id="fp-quick-status" class="input"><option value="visited">📍 去过</option><option value="plan">🚩 计划中</option></select></label>
    ${cities.length ? `<div class="choice-grid mt">${cities.map((c, i) => `<button class="btn" ${act('choosePlaceCity', i)}>${esc(c.name)}</button>`).join('')}</div>` : '<p class="tiny">这里还没有收录城市，可以直接写一个名字。</p>'}
    <div class="row mt">
      <input id="custom-city" class="input" placeholder="自己填写城市名" maxlength="24">
      <button class="btn primary" onclick="chooseCustomCity()">添加</button>
    </div>
    <p class="tiny">没收录的城市会先标在${picker.region === 'china' ? '这个省' : '这个国家'}附近，之后可以拖动图钉。</p>`);
}
function choosePlaceCity(i) {
  const picker = placePicker;
  const city = picker && picker.cities && picker.cities[i];
  if (!city) return;
  const label = picker.region === 'china' ? `${city.name} · ${picker.place}` : `${city.name} · ${picker.place}`;
  addFootprint({
    name: label,
    city: city.name,
    province: picker.province || '',
    country: picker.region === 'china' ? '中国' : picker.place,
    lat: city.lat,
    lng: city.lng,
    region: picker.region,
    approx: false,
  });
}
function chooseCustomCity() {
  const picker = placePicker;
  const name = val('custom-city');
  if (!picker || !name) { toast('先写一个城市名'); return; }
  addFootprint({
    name: `${name} · ${picker.place}`,
    city: name,
    province: picker.province || '',
    country: picker.region === 'china' ? '中国' : picker.place,
    lat: Math.round((Number(picker.lat) + 0.25) * 1000) / 1000,
    lng: Math.round((Number(picker.lng) + 0.25) * 1000) / 1000,
    region: picker.region,
    approx: true,
  });
}
function addFootprint(info) {
  state.public.footprints.push({
    id: uid('f'),
    region: info.region === 'china' ? 'china' : 'world',
    name: info.name,
    city: info.city || '',
    province: info.province || '',
    country: info.country || '',
    lat: info.lat,
    lng: info.lng,
    approx: !!info.approx,
    date: todayStr(),
    status: val('fp-quick-status') === 'plan' ? 'plan' : 'visited',
    note: '',
    album: '',
    photos: [],
    by: session.userId,
  });
  state.ui.mapRegion = info.region === 'china' ? 'china' : 'world';
  save();
  closeModal();
  render();
  toast('足迹已标上', 'ok');
}
function viewMap() {
  const region = state.ui.mapRegion === 'world' ? 'world' : 'china';
  const all = state.public.footprints;
  const pins = all.filter((f) => f.region === region);
  const visited = pins.filter((f) => f.status === 'visited').sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const sorted = pins.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const home = homePin();
  return `
  <div class="row between wrap-row">
    <div class="pill-tabs no-scrollbar" style="padding:0">
      <button class="${region === 'china' ? 'on' : ''}" onclick="setMapRegion('china')">🇨🇳 中国</button>
      <button class="${region === 'world' ? 'on' : ''}" onclick="setMapRegion('world')">🌏 世界</button>
    </div>
    ${region === 'china' ? '<button class="btn primary" onclick="openChinaProvinces()">选择省份</button>' : '<button class="btn" onclick="openChinaProvinces()">中国省市</button>'}
  </div>
  <div class="row wrap-row mt"><span class="chip green">已去过 ${visited.length} 处</span><span class="chip blue">计划中 ${pins.length - visited.length} 处</span><span class="chip gray">全部足迹 ${all.length}</span></div>
  <div id="fp-map" class="mt" role="application" aria-label="${region === 'china' ? '中国足迹地图' : '世界足迹地图'}"><p class="map-wait">地图正在打开…</p></div>
  <p class="tiny">点国家（中国再点省份）选择城市，也可以自己填写。🏠 ${esc(home.name || '成都（出发地）')}。图钉可以拖动。轮廓来自 Natural Earth（公有领域），用 Leaflet 绘制，不需要密钥，断网也能看。</p>
  <div class="card mt">
    <div class="card-title"><h3>${region === 'china' ? '国内' : '国外'}足迹</h3></div>
    ${sorted.length ? `<ul class="list">${sorted.map((p) => `<li style="cursor:pointer" ${act('footprintOpen', p.id)}><span style="font-size:24px">${p.status === 'plan' ? '🚩' : '📍'}</span><div class="grow"><b>${esc(p.name)}</b><div class="tiny">${fmtFullDate(p.date)} · ${(p.photos || []).length} 张照片${safeUrl(p.album) ? ' · 有相册' : ''}${p.approx ? ' · 位置大约' : ''}</div></div><span class="chip ${p.status === 'plan' ? 'blue' : 'green'}">${p.status === 'plan' ? '计划中' : '去过'}</span></li>`).join('')}</ul>` : '<div class="empty"><span class="e-icon">🗺️</span>在地图上点一个地方，记下你们去过的城市</div>'}
  </div>`;
}
function footprintForm(id) {
  const f = state.public.footprints.find((p) => p.id === id);
  if (!f) return;
  openModal(`${modalHead('✏️ 编辑足迹')}
  <div class="stack">
    <label class="field">地点名称<input id="fp-name" class="input" value="${esc(f.name)}" placeholder="如：杭州西湖"></label>
    <div class="grid-2">
      <label class="field">状态<select id="fp-status" class="input"><option value="visited" ${f.status === 'visited' ? 'selected' : ''}>📍 去过</option><option value="plan" ${f.status === 'plan' ? 'selected' : ''}>🚩 计划中</option></select></label>
      <label class="field">日期<input id="fp-date" type="date" class="input" value="${esc((f.date || '').slice(0, 10))}"></label>
    </div>
    <label class="field">游记 / 备注<textarea id="fp-note" class="input" placeholder="记下好玩的事">${esc(f.note)}</textarea></label>
    <label class="field">相册链接（可选，https://…）<input id="fp-album" class="input" value="${esc(f.album)}" placeholder="https://"></label>
    <button class="btn primary block" ${act('footprintSave', id)}>保存</button>
  </div>`);
}
function footprintSave(id) {
  const item = state.public.footprints.find((p) => p.id === id);
  if (!item) return;
  const name = val('fp-name');
  if (!name) { toast('请填写地点名称'); return; }
  const album = val('fp-album');
  if (album && !safeUrl(album)) { toast('相册链接需要以 http:// 或 https:// 开头'); return; }
  Object.assign(item, { name, status: val('fp-status') === 'plan' ? 'plan' : 'visited', date: val('fp-date') || item.date, note: val('fp-note'), album });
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
    ${f.approx ? '<p class="tiny">这个位置是大约标的，可以在地图上拖动图钉。</p>' : ''}
    ${album ? `<p><a href="${esc(album)}" target="_blank" rel="noopener noreferrer">🖼️ 打开相册链接 ↗</a></p>` : ''}
    <div class="thumbs">
      ${(f.photos || []).map((ph, i) => `<div class="thumb"><button style="all:unset;display:block;width:100%;height:100%;cursor:zoom-in" ${act('footprintPhotoView', f.id, i)} aria-label="查看照片"><img src="${safeImg(ph)}" alt="${esc(f.name)}"></button><button class="x" aria-label="删除" ${act('footprintPhotoDel', f.id, i)}>✕</button></div>`).join('')}
      ${(f.photos || []).length < 6 ? `<label class="upload-tile"><b>📷</b>加照片<input type="file" accept="image/*" class="sr-only" onchange="handleImageInput(this, 'footprintPhotoAdd', '${f.id}')"></label>` : ''}
    </div>
    <div class="row mt"><button class="btn grow" ${act('footprintForm', f.id)}>✏️ 编辑</button><button class="btn red" ${act('footprintDelete', f.id)}>删除</button></div>`);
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
