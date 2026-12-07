'use strict';

function requireParent() {
  if (isParent()) return true;
  toast('只有爸爸妈妈可以操作', 'err');
  return false;
}

/* ================= 资讯 ================= */
let newsFeed = { status: 'idle', items: [], updatedAt: '', error: '' };
let newsReq = 0;
let newsDate = 'all';

function resetNewsCache() {
  newsReq += 1;
  newsDate = 'all';
  newsFeed = { status: 'idle', items: [], updatedAt: '', error: '' };
}
function newsMarks() {
  if (!state.parents || typeof state.parents !== 'object') state.parents = {};
  if (!Array.isArray(state.parents.newsRead)) state.parents.newsRead = [];
  if (!Array.isArray(state.parents.newsStarred)) state.parents.newsStarred = [];
  return state.parents;
}
function newsHref(u) {
  const s = String(u || '').trim();
  if (!/^https?:\/\//i.test(s) || /[\s<>"'`\\]/.test(s)) return '';
  if (/^(javascript|data|vbscript|file|blob):/i.test(s)) return '';
  let url;
  try { url = new URL(s); } catch (e) { return ''; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
  if (url.username || url.password) return '';
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return '';
  if (host.includes(':') || !host.includes('.')) return '';
  if (/^(0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host)) return '';
  return url.href;
}
function newsText(s, max) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max) : t;
}
function newsItemOk(n) {
  if (!n || typeof n !== 'object') return false;
  if (!/^[a-f0-9]{32}$/.test(String(n.id || ''))) return false;
  if (!NEWS_CHANNELS.some((c) => c.key === n.channel && c.key !== 'all')) return false;
  if (!newsText(n.title, 180)) return false;
  if (n.summary != null && typeof n.summary !== 'string') return false;
  if (typeof n.source !== 'string' || !newsText(n.source, 40)) return false;
  if (!newsHref(n.url)) return false;
  return !!newsParts(n.publishedAt);
}
function newsParts(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const bag = {};
    fmt.formatToParts(d).forEach((p) => { bag[p.type] = p.value; });
    if (!bag.year || !bag.month || !bag.day) return null;
    const hour = String(bag.hour || '00').padStart(2, '0');
    const minute = String(bag.minute || '00').padStart(2, '0');
    return {
      key: `${bag.year}-${bag.month}-${bag.day}`,
      clock: `${hour}:${minute}`,
      year: +bag.year,
      month: +bag.month,
      day: +bag.day,
    };
  } catch (e) {
    return null;
  }
}
function newsDayText(key) {
  const today = shanghaiToday();
  const bits = String(key || '').split('-');
  if (bits.length !== 3) return '';
  const md = `${+bits[1]}月${+bits[2]}日`;
  if (key === today) return `今天 · ${md}`;
  if (bits[0] !== today.slice(0, 4)) return `${bits[0]}年${md}`;
  return md;
}
function newsUpdatedLabel(iso) {
  if (!iso) return '还没自动更新过';
  const p = newsParts(iso);
  if (!p) return '最近更新过';
  return `最近更新：${p.month}月${p.day}日 ${p.clock}`;
}
function newsChip(channel) {
  const name = (NEWS_CHANNELS.find((c) => c.key === channel) || {}).name || '';
  const extra = channel === 'agent' ? ' blue' : channel === 'opensource' ? ' green' : channel === 'tech' ? ' gray' : '';
  return `<span class="chip${extra}">${esc(name)}</span>`;
}
function pruneNewsMarks(items) {
  const P = newsMarks();
  const ids = new Set(items.map((n) => n.id));
  const trim = (list) => list.filter((id) => ids.has(id));
  const read = trim(P.newsRead);
  const star = trim(P.newsStarred);
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  if (!same(read, P.newsRead) || !same(star, P.newsStarred)) {
    P.newsRead = read;
    P.newsStarred = star;
    save();
  }
}
function needsNewsPaint() {
  return !!(session.userId && isParent() && view && view.space === 'mine' && view.tab && view.tab.mine === 'news');
}
function ensureNews(force) {
  if (!isParent()) return;
  if (!force && newsFeed.status !== 'idle') return;
  const req = ++newsReq;
  newsFeed.status = 'loading';
  newsFeed.error = '';
  api('api/news.php').then((data) => {
    if (req !== newsReq) return;
    const items = Array.isArray(data.items) ? data.items.filter(newsItemOk) : [];
    newsFeed.status = 'ready';
    newsFeed.items = items;
    newsFeed.updatedAt = typeof data.updatedAt === 'string' ? data.updatedAt : '';
    pruneNewsMarks(items);
    if (needsNewsPaint()) render();
  }).catch((err) => {
    if (req !== newsReq) return;
    const message = err && err.message ? String(err.message) : '资讯没有取到';
    if (newsFeed.items.length) {
      newsFeed.status = 'ready';
      if (typeof toast === 'function') toast(message, 'err');
      return;
    }
    newsFeed.status = 'error';
    newsFeed.error = message;
    if (needsNewsPaint()) render();
  });
}
function setNewsChannel(c) {
  if (!state.ui) state.ui = {};
  state.ui.newsChannel = NEWS_CHANNELS.some((x) => x.key === c) ? c : 'all';
  newsDate = 'all';
  save(); render();
}
function setNewsDate(d) {
  newsDate = d === 'all' || /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) ? d : 'all';
  render();
}
function newsReload() {
  if (!isParent()) return;
  newsFeed.status = 'idle';
  ensureNews(true);
  render();
}
function newsToggle(listName, id) {
  if (listName !== 'newsRead' && listName !== 'newsStarred') return;
  if (!/^[a-f0-9]{32}$/.test(String(id || ''))) return;
  const P = newsMarks();
  const list = P[listName];
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1);
  else list.push(id);
  save(); render();
}
function viewNews() {
  if (!isParent()) return '<div class="empty">只有爸爸妈妈可以看资讯</div>';
  ensureNews(false);
  const P = newsMarks();
  if (!state.ui) state.ui = {};
  const ch = NEWS_CHANNELS.some((x) => x.key === state.ui.newsChannel) ? state.ui.newsChannel : 'all';
  if (newsFeed.status === 'loading' && !newsFeed.items.length) {
    return `<div class="card"><div class="empty"><span class="e-icon">📰</span>正在取这一个月的资讯…</div></div>`;
  }
  if (newsFeed.status === 'error' && !newsFeed.items.length) {
    return `<div class="card"><div class="empty"><span class="e-icon">📰</span>资讯暂时没有取到。<br>${esc(newsText(newsFeed.error, 80))}</div><div class="center"><button class="btn" ${act('newsReload')}>再试一次</button></div></div>`;
  }
  const ready = newsFeed.items.map((n) => ({
    id: n.id,
    channel: n.channel,
    source: newsText(n.source, 40),
    title: newsText(n.title, 180),
    summary: newsText(n.summary, 240),
    href: newsHref(n.url),
    parts: newsParts(n.publishedAt),
  })).filter((n) => n.href && n.parts && n.title);
  const inChannel = ready.filter((n) => ch === 'all' || n.channel === ch);
  const dateKeys = [];
  inChannel.forEach((n) => { if (!dateKeys.includes(n.parts.key)) dateKeys.push(n.parts.key); });
  const activeDate = newsDate !== 'all' && dateKeys.includes(newsDate) ? newsDate : 'all';
  const shown = activeDate === 'all' ? inChannel : inChannel.filter((n) => n.parts.key === activeDate);
  const readCount = shown.filter((n) => P.newsRead.includes(n.id)).length;
  const countOf = (key) => (key === 'all' ? ready.length : ready.filter((n) => n.channel === key).length);
  let body = '';
  if (!ready.length) {
    body = '<div class="empty"><span class="e-icon">📰</span>还没有资讯。<br>每天早上 8 点左右会自己更新。</div>';
  } else if (!shown.length) {
    body = `<div class="empty">${ch === 'all' ? '这一天没有新内容' : '这个分类最近没有新内容'}</div>`;
  } else {
    let lastDay = '';
    body = shown.map((n) => {
      const read = P.newsRead.includes(n.id);
      const star = P.newsStarred.includes(n.id);
      const day = n.parts.key !== lastDay ? `<div class="news-day">${esc(newsDayText(n.parts.key))}</div>` : '';
      lastDay = n.parts.key;
      return `${day}<div class="news-item" style="${read ? 'opacity:.62' : ''}">
        <div class="row between">${newsChip(n.channel)}<span class="tiny">${esc(n.source)} · ${esc(n.parts.clock)}</span></div>
        <h4>${esc(n.title)}</h4>
        ${n.summary ? `<p class="small muted" style="margin:0">${esc(n.summary)}</p>` : ''}
        <div class="news-actions">
          <button class="btn sm" ${act('newsToggle', 'newsRead', n.id)}>${read ? '↩ 标为未读' : '✓ 已读'}</button>
          <button class="btn sm ${star ? 'primary' : ''}" ${act('newsToggle', 'newsStarred', n.id)}>${star ? '★ 已收藏' : '☆ 收藏'}</button>
          <a class="btn sm news-link" href="${esc(n.href)}" target="_blank" rel="noopener noreferrer">阅读原文</a>
        </div>
      </div>`;
    }).join('');
  }
  const dates = ready.length ? `<div class="pill-tabs wrap">
    <button class="${activeDate === 'all' ? 'on' : ''}" ${act('setNewsDate', 'all')}>全部日期</button>
    ${dateKeys.map((key) => `<button class="${activeDate === key ? 'on' : ''}" ${act('setNewsDate', key)}>${esc(newsDayText(key))}</button>`).join('')}
  </div>` : '';
  return `
  <div class="pill-tabs no-scrollbar">
    ${NEWS_CHANNELS.map((c) => `<button class="${ch === c.key ? 'on' : ''}" ${act('setNewsChannel', c.key)}>${esc(c.name)} <span class="tiny">${countOf(c.key)}</span></button>`).join('')}
  </div>
  ${dates}
  <div class="card">
    <div class="card-title"><h3>📰 资讯</h3><span class="tiny">已读 ${readCount}/${shown.length}</span></div>
    <div class="row between news-lead"><span class="tiny">最近 30 天 · ${esc(newsUpdatedLabel(newsFeed.updatedAt))}</span><button class="btn sm ghost" ${act('newsReload')}>刷新</button></div>
    ${body}
  </div>`;
}

/* ================= 创业笔记（爸爸、妈妈各自一本，互不读写） ================= */
function startupBook() {
  const id = session.userId;
  if (id !== 'dad' && id !== 'mom') return emptyStartupBook();
  if (!state.parents.startupByUser) state.parents.startupByUser = { dad: emptyStartupBook(), mom: emptyStartupBook() };
  if (!state.parents.startupByUser[id]) state.parents.startupByUser[id] = emptyStartupBook();
  const book = state.parents.startupByUser[id];
  if (!Array.isArray(book.notes)) book.notes = [];
  if (!Array.isArray(book.ledger)) book.ledger = [];
  if (!Array.isArray(book.bookmarks)) book.bookmarks = [];
  return book;
}
function startupSection() {
  if (!state.ui.startupSectionByUser) state.ui.startupSectionByUser = {};
  const cur = state.ui.startupSectionByUser[session.userId];
  return cur || 'notes';
}
function setStartupSection(s) {
  if (!state.ui.startupSectionByUser) state.ui.startupSectionByUser = {};
  state.ui.startupSectionByUser[session.userId] = s;
  save(); render();
}
function noteAdd() {
  const text = val('note-text');
  if (!text) return;
  startupBook().notes.unshift({ id: uid('n'), text, at: Date.now(), by: session.userId });
  save(); render();
}
function noteDel(id) {
  if (!confirm('删除这条笔记？')) return;
  const s = startupBook();
  s.notes = s.notes.filter((x) => x.id !== id);
  save(); render();
}
function ledgerAdd() {
  const amount = parseFloat(val('lg-amount'));
  if (!(amount > 0)) { toast('请输入正确的金额'); return; }
  startupBook().ledger.unshift({ id: uid('l'), type: val('lg-type') === 'in' ? 'in' : 'out', amount: Math.round(amount * 100) / 100, cat: val('lg-cat') || '其他', note: val('lg-note'), date: val('lg-date') || todayStr() });
  save(); render();
}
function ledgerDel(id) {
  if (!confirm('删除这笔记录？')) return;
  const s = startupBook();
  s.ledger = s.ledger.filter((x) => x.id !== id);
  save(); render();
}
function bookmarkAdd() {
  const title = val('bm-title');
  const url = val('bm-url');
  if (!title || !safeUrl(url)) { toast('请填写标题和以 https:// 开头的链接'); return; }
  startupBook().bookmarks.unshift({ id: uid('b'), title, url, note: val('bm-note') });
  save(); render();
}
function bookmarkDel(id) {
  const s = startupBook();
  s.bookmarks = s.bookmarks.filter((x) => x.id !== id);
  save(); render();
}
function viewStartup() {
  if (session.userId !== 'dad' && session.userId !== 'mom') return '<div class="empty">这是爸爸妈妈各自的创业记录</div>';
  const sec = startupSection();
  const S = startupBook();
  const inc = S.ledger.filter((l) => l.type === 'in').reduce((a, l) => a + l.amount, 0);
  const out = S.ledger.filter((l) => l.type === 'out').reduce((a, l) => a + l.amount, 0);
  const tabs = [['notes', '📝 笔记'], ['ledger', '💰 账本'], ['bookmarks', '🔖 收藏']];
  let body = '';
  if (sec === 'ledger') {
    const ledger = S.ledger.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    body = `
    <div class="grid-3">
      <div class="card center"><div class="tiny">收入</div><b style="color:var(--green)">${money(inc)}</b></div>
      <div class="card center"><div class="tiny">支出</div><b style="color:var(--red)">${money(out)}</b></div>
      <div class="card center"><div class="tiny">结余</div><b>${money(inc - out)}</b></div>
    </div>
    <div class="card mt">
      <div class="grid-2">
        <div class="row"><select id="lg-type" class="input" style="width:auto"><option value="out">支出</option><option value="in">收入</option></select><input id="lg-amount" class="input" type="number" inputmode="decimal" min="0" step="0.01" placeholder="金额"></div>
        <div class="row"><input id="lg-cat" class="input" placeholder="分类，如：物料"><input id="lg-date" class="input" type="date" value="${todayStr()}"></div>
      </div>
      <div class="row mt"><input id="lg-note" class="input" placeholder="备注" onkeydown="if(event.key==='Enter')ledgerAdd()"><button class="btn primary" onclick="ledgerAdd()">记一笔</button></div>
    </div>
    <div class="card mt">${ledger.length ? `<ul class="list">${ledger.map((l) => `<li><span class="chip ${l.type === 'in' ? 'green' : 'red'}">${l.type === 'in' ? '收' : '支'}</span><div class="grow">${l.cat ? `<b>${esc(l.cat)}</b> ` : ''}<span class="small muted">${esc(l.note)}</span><div class="tiny">${esc(l.date)}</div></div><b class="mono" style="color:${l.type === 'in' ? 'var(--green)' : 'var(--red)'}">${l.type === 'in' ? '+' : '−'}${money(l.amount)}</b><button class="icon-btn" aria-label="删除" ${act('ledgerDel', l.id)}>✕</button></li>`).join('')}</ul>` : '<div class="empty">还没有记账</div>'}</div>`;
  } else if (sec === 'bookmarks') {
    body = `
    <div class="card">
      <div class="grid-2"><input id="bm-title" class="input" placeholder="标题"><input id="bm-url" class="input" placeholder="https://"></div>
      <div class="row mt"><input id="bm-note" class="input" placeholder="备注（可选）" onkeydown="if(event.key==='Enter')bookmarkAdd()"><button class="btn primary" onclick="bookmarkAdd()">收藏</button></div>
    </div>
    <div class="card mt">${S.bookmarks.length ? `<ul class="list">${S.bookmarks.map((b) => `<li><span style="font-size:22px">🔖</span><div class="grow"><a href="${esc(safeUrl(b.url))}" target="_blank" rel="noopener noreferrer"><b>${esc(b.title)}</b></a><div class="tiny" style="word-break:break-all">${esc(b.url)}${b.note ? ' · ' + esc(b.note) : ''}</div></div><button class="icon-btn" aria-label="删除" ${act('bookmarkDel', b.id)}>✕</button></li>`).join('')}</ul>` : '<div class="empty">还没有收藏</div>'}</div>`;
  } else {
    body = `
    <div class="card"><textarea id="note-text" class="input" placeholder="灵感、待验证的想法、本周目标…"></textarea><div class="row mt" style="justify-content:flex-end"><button class="btn primary" onclick="noteAdd()">保存笔记</button></div></div>
    <div class="mt">${S.notes.length ? S.notes.map((n) => `<div class="card mb"><div style="white-space:pre-wrap">${esc(n.text)}</div><div class="row between mt"><span class="tiny">${esc(userName(n.by))} · ${fmtDateTime(n.at)}</span><button class="btn sm ghost" ${act('noteDel', n.id)}>删除</button></div></div>`).join('') : '<div class="card empty">还没有笔记</div>'}</div>`;
  }
  return `
  <div class="hero"><div class="small" style="opacity:.85">🚀 ${esc(me().name)}的创业小本本</div><h2>${S.notes.length} 条笔记 · 结余 ${money(inc - out)}</h2><p class="tiny" style="opacity:.85">只显示你自己的笔记、账本和收藏。</p></div>
  <div class="pill-tabs no-scrollbar mt">${tabs.map(([k, n]) => `<button class="${sec === k ? 'on' : ''}" ${act('setStartupSection', k)}>${n}</button>`).join('')}</div>
  ${body}`;
}

/* ================= 孩子管理 ================= */
function parentPoints(kidId, delta) {
  if (!requireParent()) return;
  const reason = val(fieldId('pr-', kidId)) || (delta > 0 ? '爸妈奖励' : '扣分');
  addPoints(kidId, delta, reason);
  save();
  toast(`${userName(kidId)} ${delta > 0 ? '+' : ''}${delta} 积分`, 'ok');
  render();
}
function parentPiggy(kidId, sign) {
  if (!requireParent()) return;
  const amount = parseFloat(val(fieldId('pg-', kidId)));
  if (!(amount > 0)) { toast('请输入金额'); return; }
  const k = state.kids[kidId];
  const a = Math.round(amount * 100) / 100;
  if (sign < 0 && a > k.piggy.balance) { toast('存钱罐里没有这么多钱', 'err'); return; }
  k.piggy.balance = Math.round((k.piggy.balance + sign * a) * 100) / 100;
  k.piggy.logs.unshift({ id: uid('pg'), amount: sign * a, note: val(fieldId('pgn-', kidId)) || (sign > 0 ? '存入' : '取出'), at: Date.now(), by: session.userId });
  k.piggy.logs = k.piggy.logs.slice(0, 200);
  save(); render();
}
function voucherDecide(id, ok) {
  if (!requireParent()) return;
  const v = state.vouchers.find((x) => x.id === id);
  if (!v || v.status !== 'pending') return;
  v.status = ok ? 'approved' : 'rejected';
  v.decidedBy = session.userId;
  v.decidedAt = Date.now();
  if (!ok) addPoints(v.kidId, v.cost, `兑换未通过，退回：${v.name}`);
  save();
  toast(ok ? '已批准' : '已拒绝并退回积分', ok ? 'ok' : '');
  render();
}
function shopItemAdd() {
  if (!requireParent()) return;
  const name = val('si-name');
  const cost = parseInt(val('si-cost'), 10);
  if (!name || !(cost > 0)) { toast('请填写奖励名称和积分'); return; }
  state.shop.push({ id: uid('sh'), name, icon: val('si-icon') || '🎁', cost });
  save(); render();
}
function shopItemDel(id) {
  if (!requireParent() || !confirm('下架这个奖励？')) return;
  state.shop = state.shop.filter((x) => x.id !== id);
  save(); render();
}
function viewKidsAdmin() {
  const pending = state.vouchers.filter((v) => v.status === 'pending');
  const recent = state.vouchers.filter((v) => v.status !== 'pending').slice(0, 6);
  return `
  <div class="card">
    <div class="card-title"><h3>🎟️ 待审批兑换券</h3><span class="chip ${pending.length ? 'red' : 'green'}">${pending.length} 张</span></div>
    ${pending.length ? `<ul class="list">${pending.map((v) => voucherCard(v, true)).join('')}</ul>` : '<div class="empty">没有待审批的兑换</div>'}
    ${recent.length ? `<details class="mt"><summary class="small muted">最近处理记录</summary><ul class="list">${recent.map((v) => voucherCard(v, false)).join('')}</ul></details>` : ''}
  </div>
  <div class="grid-2 mt">
    ${KID_IDS.map((id) => {
      const u = person(id);
      const k = state.kids[id];
      const lv = levelInfo(k.xp);
      const today = k.practice.history[todayStr()] || 0;
      return `<div class="card">
        <div class="row">${avatarHtml(u, 'sm')}<div class="grow"><b>${esc(u.name)}</b> <span class="tiny">${u.grade} 年级 · Lv${lv.level} ${lv.title}</span><div class="tiny">今日${esc(k.practice.instrument)} ${formatTime(today)} / ${k.practice.targetMin} 分钟</div></div><span class="points-badge">⭐ ${k.points}</span></div>
        <h4 class="mt">积分</h4>
        <input id="${fieldId('pr-', id)}" class="input mt" placeholder="原因（如：主动收拾房间）">
        <div class="row wrap-row mt">${[1, 5, 10].map((n) => `<button class="btn sm green" ${act('parentPoints', id, n)}>+${n}</button>`).join('')}${[-5, -10].map((n) => `<button class="btn sm red" ${act('parentPoints', id, n)}>${n}</button>`).join('')}</div>
        <h4 class="mt">🐷 存钱罐 <span class="small muted">${money(k.piggy.balance)}</span></h4>
        <div class="row mt"><input id="${fieldId('pg-', id)}" class="input" type="number" inputmode="decimal" min="0" step="0.5" placeholder="金额" style="max-width:110px"><input id="${fieldId('pgn-', id)}" class="input" placeholder="备注"></div>
        <div class="row mt"><button class="btn sm green grow" ${act('parentPiggy', id, 1)}>存入</button><button class="btn sm red grow" ${act('parentPiggy', id, -1)}>取出</button></div>
        <details class="mt"><summary class="small muted">积分记录（${k.pointLogs.length}）</summary>${logList(k.pointLogs.slice(0, 15), (l) => `${l.delta > 0 ? '+' : ''}${l.delta}`, (l) => l.reason)}</details>
        <details><summary class="small muted">存钱罐记录（${k.piggy.logs.length}）</summary>${logList(k.piggy.logs.slice(0, 15), (l) => `${l.amount > 0 ? '+' : ''}${money(l.amount)}`, (l) => l.note)}</details>
      </div>`;
    }).join('')}
  </div>
  <div class="card mt">
    <div class="card-title"><h3>🛍️ 奖励商店管理</h3></div>
    ${state.shop.length ? `<ul class="list">${state.shop.map((it) => `<li><span style="font-size:24px">${esc(it.icon)}</span><b class="grow">${esc(it.name)}</b><span class="chip">${it.cost} 积分</span><button class="icon-btn" aria-label="下架" ${act('shopItemDel', it.id)}>✕</button></li>`).join('')}</ul>` : '<p class="tiny">还没有上架的奖励。</p>'}
    <div class="row wrap-row mt"><input id="si-icon" class="input" style="width:70px" value="🎁" maxlength="4"><input id="si-name" class="input grow" style="min-width:150px" placeholder="奖励名称"><input id="si-cost" class="input" style="width:100px" type="number" min="1" placeholder="积分"><button class="btn primary" onclick="shopItemAdd()">上架</button></div>
  </div>`;
}

/* ================= 家长保险箱 ================= */
let vaultReveal = false;
function vaultToggleReveal() { vaultReveal = !vaultReveal; render(); }
function vaultCopy(text) {
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast('已复制', 'ok'), () => toast('复制失败'));
  else toast('当前浏览器不支持复制');
}
function vaultEdit() {
  if (!requireParent()) return;
  const V = state.parents.vault;
  openModal(`${modalHead('✏️ 编辑保险箱')}
  <p class="tiny">只有登录后的爸爸妈妈能看到这些内容。它们存在家里的服务器上，请不要把备份文件外传。</p>
  <div class="stack">
    <h4>尺码</h4>
    ${V.sizes.map((z) => `<div class="row"><b style="width:44px">${esc(z.who)}</b><input id="${fieldId('vz-top-', z.id)}" class="input" value="${esc(z.top)}" placeholder="上衣"><input id="${fieldId('vz-bottom-', z.id)}" class="input" value="${esc(z.bottom)}" placeholder="裤"><input id="${fieldId('vz-shoe-', z.id)}" class="input" value="${esc(z.shoe)}" placeholder="鞋"></div>`).join('')}
    <h4>网络</h4>
    <div class="grid-2"><label class="field">名称<input id="v-ssid" class="input" value="${esc(V.network.ssid)}"></label><label class="field">密码<input id="v-pass" class="input" value="${esc(V.network.password)}"></label></div>
    <h4>护照到期日</h4>
    ${V.passports.map((p) => `<label class="field">${esc(p.who)}<input id="${fieldId('vp-', p.id)}" type="date" class="input" value="${esc(p.expire)}"></label>`).join('')}
    <h4>电话</h4>
    <div class="grid-2"><input id="v-plabel" class="input" value="${esc(V.phone.label)}"><input id="v-phone" class="input" value="${esc(V.phone.number)}"></div>
    <label class="field">备注<textarea id="v-memo" class="input">${esc(V.memo)}</textarea></label>
    <button class="btn primary block" onclick="vaultSave()">保存</button>
  </div>`);
}
function vaultSave() {
  if (!requireParent()) return;
  const V = state.parents.vault;
  V.sizes.forEach((z) => { z.top = val(fieldId('vz-top-', z.id)); z.bottom = val(fieldId('vz-bottom-', z.id)); z.shoe = val(fieldId('vz-shoe-', z.id)); });
  V.network = { ssid: val('v-ssid'), password: val('v-pass') };
  V.passports.forEach((p) => { p.expire = val(fieldId('vp-', p.id)) || p.expire; });
  V.phone = { label: val('v-plabel'), number: val('v-phone') };
  V.memo = val('v-memo');
  save(); closeModal(); render();
  toast('已保存', 'ok');
}
function viewVault() {
  if (!isParent()) return '<div class="empty">🔒 只有爸爸妈妈可以查看</div>';
  const V = state.parents.vault;
  const tripStart = nextTripStart();
  return `
  <div class="card" style="background:#fffaf0">
    <div class="row between"><h3>🔐 家长保险箱</h3><button class="btn sm" onclick="vaultEdit()">✏️ 编辑</button></div>
    <p class="tiny">只有爸爸妈妈登录后可以查看。内容存在家里的服务器上，请不要把备份文件外传。</p>
  </div>
  <div class="grid-2 mt">
    <div class="card">
      <div class="card-title"><h3>📏 全家尺码</h3></div>
      <table style="width:100%;border-collapse:collapse;text-align:center">
        <tr class="tiny"><th></th><th>上衣</th><th>裤子</th><th>鞋</th></tr>
        ${V.sizes.map((z) => `<tr style="border-top:1px dashed var(--line)"><td style="padding:8px 0"><b>${esc(z.who)}</b></td><td>${esc(z.top)}</td><td>${esc(z.bottom)}</td><td>${esc(z.shoe)}</td></tr>`).join('')}
      </table>
    </div>
    <div class="card">
      <div class="card-title"><h3>📶 家庭网络</h3></div>
      <dl class="kv">
        <dt>名称</dt><dd>${esc(V.network.ssid) || '<span class="muted">还没有填写</span>'}</dd>
        <dt>密码</dt><dd class="row"><span class="mono">${V.network.password ? (vaultReveal ? esc(V.network.password) : '••••••••••') : '<span class="muted">还没有填写</span>'}</span>${V.network.password ? `<button class="btn sm" onclick="vaultToggleReveal()">${vaultReveal ? '隐藏' : '显示'}</button><button class="btn sm" onclick="vaultCopy(state.parents.vault.network.password)">复制</button>` : ''}</dd>
      </dl>
      <div class="card-title mt"><h3>☎️ 常用电话</h3></div>
      <dl class="kv"><dt>${esc(V.phone.label) || '电话'}</dt><dd>${V.phone.number ? `<a href="tel:${esc(V.phone.number.replace(/[^\d+]/g, ''))}">${esc(V.phone.number)}</a>` : '<span class="muted">还没有填写</span>'}</dd></dl>
    </div>
    <div class="card">
      <div class="card-title"><h3>🛂 护照提醒</h3></div>
      <p class="tiny">许多国家要求护照在入境时剩余有效期不少于 6 个月。</p>
      <ul class="list">${V.passports.map((p) => {
        const d = daysUntil(p.expire);
        const tripLeft = daysUntil(tripStart);
        const validAtTrip = d !== null && tripLeft !== null ? d - Math.max(0, tripLeft) : d;
        const warn = d !== null && (d < 0 || validAtTrip < 183);
        return `<li style="flex-wrap:wrap"><b class="grow" style="white-space:nowrap">${esc(p.who)}</b><span class="small muted">${fmtFullDate(p.expire)}</span><span class="chip ${d !== null && d < 0 ? 'red' : warn ? 'red' : 'green'}">${d === null ? '未填' : d < 0 ? '已过期' : warn ? `⚠️ ${d} 天后到期，需续办` : `剩 ${d} 天`}</span></li>`;
      }).join('')}</ul>
    </div>
    <div class="card"><div class="card-title"><h3>🗒️ 备注</h3></div><p style="white-space:pre-wrap;margin:0">${esc(V.memo) || '<span class="muted">无</span>'}</p></div>
  </div>`;
}
