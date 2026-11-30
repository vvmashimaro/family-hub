'use strict';

function kid(id = session.userId) { return state.kids[id]; }
function rand(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }

/* ================= 积分 / 等级 ================= */
function addPoints(kidId, delta, reason, by = session.userId) {
  const k = state.kids[kidId];
  if (!k || !delta) return;
  k.points = Math.max(0, k.points + delta);
  if (delta > 0) k.xp += delta;
  k.pointLogs.unshift({ id: uid('pl'), delta, reason, at: Date.now(), by });
  k.pointLogs = k.pointLogs.slice(0, 200);
}
function levelInfo(xp) {
  const level = Math.floor(xp / XP_PER_LEVEL) + 1;
  return { level, into: xp % XP_PER_LEVEL, title: LEVEL_TITLES[Math.min(level - 1, LEVEL_TITLES.length - 1)] };
}
function byName(by) { return by === 'system' ? '系统奖励' : userName(by); }
function updateTopbarPoints() {
  const el = document.getElementById('tb-points');
  const k = kid();
  if (el && k) el.textContent = k.points;
}

/* ================= 练琴计时器 ================= */
const practiceTimer = { running: false, kidId: null, startedAt: 0, baseSec: 0, handle: null, lastSave: 0 };
const RING_C = 2 * Math.PI * 96;

function ensurePracticeDay(k) {
  const t = todayStr();
  if (k.practice.date !== t) {
    k.practice.date = t;
    k.practice.todaySec = k.practice.history[t] || 0;
  }
}
function practiceStart() {
  const k = kid();
  ensurePracticeDay(k);
  getAudio();
  Object.assign(practiceTimer, { running: true, kidId: session.userId, startedAt: Date.now(), baseSec: k.practice.todaySec, lastSave: Date.now() });
  clearInterval(practiceTimer.handle);
  practiceTimer.handle = setInterval(practiceTick, 250);
  render();
}
function practicePause() {
  if (!practiceTimer.running) return;
  practiceTick();
  clearInterval(practiceTimer.handle);
  practiceTimer.running = false;
  save();
  render();
}
function practiceTick() {
  const id = practiceTimer.kidId;
  const k = state.kids[id];
  if (!k) return;
  if (k.practice.date !== todayStr()) {
    // 跨过午夜：昨天的记录已存在 history 中，今天从 0 开始继续计时
    ensurePracticeDay(k);
    practiceTimer.baseSec = 0;
    practiceTimer.startedAt = Date.now();
  }
  const sec = practiceTimer.baseSec + Math.floor((Date.now() - practiceTimer.startedAt) / 1000);
  if (sec !== k.practice.todaySec) {
    k.practice.todaySec = sec;
    k.practice.history[k.practice.date] = sec;
    updatePracticeDom();
  }
  if (checkPracticeGoal(id)) updatePracticeDom();
  if (Date.now() - practiceTimer.lastSave > 5000) { save(); practiceTimer.lastSave = Date.now(); }
}
function checkPracticeGoal(id) {
  const k = state.kids[id];
  if (k.practice.todaySec < k.practice.targetMin * 60 || k.practice.goalDate === k.practice.date) return false;
  k.practice.goalDate = k.practice.date;
  addPoints(id, 10, `完成今日${k.practice.instrument}练习目标`, 'system');
  playSuccess();
  toast('🎉 今日练习目标达成！+10 积分', 'ok');
  save();
  updateTopbarPoints();
  return true;
}
function practiceTimeTexts(k) {
  const target = k.practice.targetMin * 60;
  const sec = k.practice.todaySec;
  const remain = target - sec;
  return {
    main: remain >= 0 ? formatTime(remain) : '+' + formatTime(-remain),
    label: remain > 0 ? '距离今日目标' : '目标达成！超额练习',
    done: formatTime(sec),
    pct: target ? clamp(sec / target, 0, 1) : 0,
  };
}
function updatePracticeDom() {
  const k = state.kids[practiceTimer.kidId];
  if (!k || session.userId !== practiceTimer.kidId) return;
  const t = practiceTimeTexts(k);
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('pt-main', t.main);
  set('pt-label', t.label);
  set('pt-done', t.done);
  set('tb-timer', t.done);
  const ring = document.getElementById('pt-ring');
  if (ring) ring.setAttribute('stroke-dashoffset', String(RING_C * (1 - t.pct)));
}
function practiceSetTarget(delta) {
  const k = kid();
  k.practice.targetMin = clamp(k.practice.targetMin + delta, 5, 120);
  save();
  render();
}
function practiceAddManual(min) {
  const k = kid();
  ensurePracticeDay(k);
  if (practiceTimer.running) { toast('请先暂停计时'); return; }
  k.practice.todaySec += min * 60;
  k.practice.history[k.practice.date] = k.practice.todaySec;
  checkPracticeGoal(session.userId);
  save();
  render();
}
function practiceResetToday() {
  if (!confirm('把今天的练习时间清零吗？')) return;
  const k = kid();
  if (practiceTimer.running) { clearInterval(practiceTimer.handle); practiceTimer.running = false; }
  ensurePracticeDay(k);
  k.practice.todaySec = 0;
  k.practice.history[k.practice.date] = 0;
  save();
  render();
}

/* ================= 节拍器 ================= */
const metro = { running: false, beat: 0, handle: null, next: 0, kidId: null };
function metroToggle() { metro.running ? metroStop() : metroStart(); }
function metroStart() {
  getAudio();
  Object.assign(metro, { running: true, beat: 0, next: performance.now(), kidId: session.userId });
  metroLoop();
  updateMetroBtn();
}
function metroStop() {
  metro.running = false;
  clearTimeout(metro.handle);
  document.querySelectorAll('#beats i').forEach((i) => i.classList.remove('beat-active', 'accent'));
  updateMetroBtn();
}
function metroLoop() {
  if (!metro.running) return;
  const k = state.kids[metro.kidId];
  if (!k) { metroStop(); return; }
  const bpb = k.practice.beatsPerBar;
  const idx = metro.beat % bpb;
  const accent = idx === 0;
  playClick(accent);
  const dots = document.querySelectorAll('#beats i');
  dots.forEach((d) => d.classList.remove('beat-active', 'accent'));
  if (dots[idx]) {
    dots[idx].classList.add('beat-active');
    if (accent) dots[idx].classList.add('accent');
    setTimeout(() => dots[idx] && dots[idx].classList.remove('beat-active', 'accent'), Math.min(140, 30000 / k.practice.bpm));
  }
  metro.beat++;
  metro.next += 60000 / k.practice.bpm;
  const now = performance.now();
  if (metro.next < now - 200) metro.next = now;
  metro.handle = setTimeout(metroLoop, Math.max(0, metro.next - now));
}
function updateMetroBtn() {
  const b = document.getElementById('metro-btn');
  if (b) { b.textContent = metro.running ? '⏹ 停止' : '▶️ 开始'; b.className = 'kid-btn ' + (metro.running ? 'pink' : 'blue'); }
}
function setBpm(v, commit) {
  const k = kid();
  k.practice.bpm = clamp(Math.round(Number(v) || 60), 40, 208);
  const el = document.getElementById('bpm-val');
  if (el) el.textContent = k.practice.bpm;
  const r = document.getElementById('bpm-range');
  if (r && Number(r.value) !== k.practice.bpm) r.value = k.practice.bpm;
  if (commit) save();
}
function setBeatsPerBar(v) {
  const k = kid();
  k.practice.beatsPerBar = clamp(Number(v) || 4, 2, 6);
  metro.beat = 0;
  save();
  render();
}

/* ================= 曲目 & 曲谱 ================= */
function addSong() {
  const name = val('song-name');
  if (!name) { toast('先写下曲目名字'); return; }
  kid().practice.songs.push({ id: uid('s'), name, progress: 0 });
  save();
  render();
}
function songProgress(id, delta) {
  const s = kid().practice.songs.find((x) => x.id === id);
  if (!s) return;
  const before = s.progress;
  s.progress = clamp(s.progress + delta, 0, 100);
  if (before < 100 && s.progress === 100) {
    addPoints(session.userId, 5, `学会曲目「${s.name}」`, 'system');
    playSuccess();
    toast('太棒了！整首曲子学会啦 +5 积分', 'ok');
  }
  save();
  render();
}
function deleteSong(id) {
  if (!confirm('删除这首曲目？')) return;
  const p = kid().practice;
  p.songs = p.songs.filter((x) => x.id !== id);
  save();
  render();
}
function addSheet(dataUrl) {
  const p = kid().practice;
  if (p.sheets.length >= 12) { toast('最多保存 12 张曲谱，请先删除旧的', 'err'); return; }
  p.sheets.unshift({ id: uid('sh'), img: dataUrl, title: `曲谱 ${fmtDate(Date.now())}`, at: Date.now() });
  if (!save()) { p.sheets.shift(); return; }
  toast('曲谱已保存', 'ok');
  render();
}
function deleteSheet(id) {
  if (!confirm('删除这张曲谱？')) return;
  const p = kid().practice;
  p.sheets = p.sheets.filter((x) => x.id !== id);
  save();
  render();
}
function viewSheet(id) {
  const s = kid().practice.sheets.find((x) => x.id === id);
  if (s) openLightbox(s.img, s.title);
}

function viewPractice() {
  const u = me();
  const k = kid();
  ensurePracticeDay(k);
  const p = k.practice;
  const t = practiceTimeTexts(k);
  const running = practiceTimer.running && practiceTimer.kidId === u.id;
  const week = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const key = todayStr(d);
    week.push({ label: '日一二三四五六'[d.getDay()], min: Math.round((p.history[key] || 0) / 60), hit: (p.history[key] || 0) >= p.targetMin * 60 });
  }
  const maxMin = Math.max(p.targetMin, ...week.map((w) => w.min));
  return `
  <div class="grid-2">
    <div class="kid-card center">
      <div class="row between"><h3>${u.instrumentIcon} 今日${esc(p.instrument)}练习</h3><span class="chip">${p.goalDate === p.date ? '✅ 已达标' : `目标 ${p.targetMin} 分钟`}</span></div>
      <div class="timer-ring mt">
        <svg width="220" height="220" viewBox="0 0 220 220" aria-hidden="true">
          <circle cx="110" cy="110" r="96" fill="none" stroke="#f6e6d3" stroke-width="16"/>
          <circle id="pt-ring" cx="110" cy="110" r="96" fill="none" stroke="url(#g1)" stroke-width="16" stroke-linecap="round" stroke-dasharray="${RING_C}" stroke-dashoffset="${RING_C * (1 - t.pct)}"/>
          <defs><linearGradient id="g1" x1="0" x2="1"><stop offset="0" stop-color="#f59e0b"/><stop offset="1" stop-color="#e8602c"/></linearGradient></defs>
        </svg>
        <div class="t"><span class="tiny" id="pt-label">${t.label}</span><span class="big-num" id="pt-main">${t.main}</span><span class="small muted">已练 <b id="pt-done" class="mono">${t.done}</b></span></div>
      </div>
      <div class="row mt" style="justify-content:center">
        ${running ? `<button class="kid-btn pink" onclick="practicePause()">⏸ 暂停</button>` : `<button class="kid-btn green" onclick="practiceStart()">▶️ ${p.todaySec ? '继续' : '开始'}练习</button>`}
      </div>
      <div class="row wrap-row mt" style="justify-content:center">
        <button class="btn sm" onclick="practiceSetTarget(-5)">目标 −5</button>
        <button class="btn sm" onclick="practiceSetTarget(5)">目标 +5</button>
        <button class="btn sm" onclick="practiceAddManual(5)">补记 5 分钟</button>
        <button class="btn sm ghost" onclick="practiceResetToday()">清零</button>
      </div>
      <div class="row mt" style="align-items:flex-end;justify-content:space-around;height:90px">
        ${week.map((w) => `<div class="center" style="flex:1"><div style="margin:0 auto;width:18px;border-radius:6px;height:${Math.max(4, (w.min / maxMin) * 60)}px;background:${w.hit ? 'var(--green)' : '#f3d3ad'}" title="${w.min} 分钟"></div><div class="tiny">${w.label}</div></div>`).join('')}
      </div>
      <div class="tiny">最近 7 天（绿色 = 达标）</div>
    </div>

    <div class="kid-card center">
      <div class="row between"><h3>🎵 节拍器</h3><span class="chip blue">${p.beatsPerBar}/4 拍</span></div>
      <div class="big-num mt"><span id="bpm-val">${p.bpm}</span><span class="small muted"> BPM</span></div>
      <div class="beats" id="beats">${Array.from({ length: p.beatsPerBar }, () => '<i></i>').join('')}</div>
      <input id="bpm-range" type="range" min="40" max="208" value="${p.bpm}" oninput="setBpm(this.value)" onchange="setBpm(this.value, true)" aria-label="速度">
      <div class="row wrap-row mt" style="justify-content:center">
        <button class="btn sm" onclick="setBpm(kid().practice.bpm - 5, true)">−5</button>
        <button class="btn sm" onclick="setBpm(kid().practice.bpm - 1, true)">−1</button>
        <button class="btn sm" onclick="setBpm(kid().practice.bpm + 1, true)">+1</button>
        <button class="btn sm" onclick="setBpm(kid().practice.bpm + 5, true)">+5</button>
        <select class="input" style="width:auto;min-height:36px;padding:4px 10px" onchange="setBeatsPerBar(this.value)" aria-label="拍号">
          ${[2, 3, 4, 6].map((n) => `<option value="${n}" ${n === p.beatsPerBar ? 'selected' : ''}>${n} 拍</option>`).join('')}
        </select>
      </div>
      <div class="mt"><button id="metro-btn" class="kid-btn ${metro.running ? 'pink' : 'blue'}" onclick="metroToggle()">${metro.running ? '⏹ 停止' : '▶️ 开始'}</button></div>
      <p class="tiny">第一拍会更响、更红，跟着数"1-2-3-4"</p>
    </div>
  </div>

  <div class="grid-2 mt">
    <div class="card">
      <div class="card-title"><h3>📒 我的曲目</h3><span class="tiny">${p.songs.filter((s) => s.progress === 100).length}/${p.songs.length} 首已学会</span></div>
      ${p.songs.length ? `<ul class="list">${p.songs.map((s) => `
        <li>
          <div class="grow">
            <div class="row between"><b>${esc(s.name)}</b><span class="small mono">${s.progress === 100 ? '🏅' : ''} ${s.progress}%</span></div>
            <div class="progress ${s.progress === 100 ? 'green' : ''} mt" style="margin-top:6px"><i style="width:${s.progress}%"></i></div>
          </div>
          <button class="icon-btn" aria-label="进度减少" onclick="songProgress('${s.id}', -10)">−</button>
          <button class="icon-btn" aria-label="进度增加" onclick="songProgress('${s.id}', 10)">＋</button>
          <button class="icon-btn" aria-label="删除" onclick="deleteSong('${s.id}')">🗑</button>
        </li>`).join('')}</ul>` : `<div class="empty"><span class="e-icon">🎼</span>还没有曲目，加一首正在学的吧</div>`}
      <div class="row mt"><input id="song-name" class="input" placeholder="新曲目，如：小奏鸣曲" onkeydown="if(event.key==='Enter')addSong()"><button class="btn primary" onclick="addSong()">添加</button></div>
    </div>
    <div class="card">
      <div class="card-title"><h3>📷 曲谱照片</h3><span class="tiny">${p.sheets.length}/12 张 · 自动压缩</span></div>
      <div class="thumbs">
        <label class="upload-tile"><b>📸</b>拍照<input type="file" accept="image/*" capture="environment" class="sr-only" onchange="handleImageInput(this, 'addSheet')"></label>
        <label class="upload-tile"><b>🖼️</b>从相册选<input type="file" accept="image/*" class="sr-only" onchange="handleImageInput(this, 'addSheet')"></label>
        ${p.sheets.map((s) => `<div class="thumb"><button style="all:unset;display:block;width:100%;height:100%;cursor:zoom-in" onclick="viewSheet('${s.id}')" aria-label="查看${esc(s.title)}"><img src="${safeImg(s.img)}" alt="${esc(s.title)}"></button><button class="x" aria-label="删除" onclick="deleteSheet('${s.id}')">✕</button></div>`).join('')}
      </div>
      ${p.sheets.length ? '' : '<p class="tiny mt">把老师布置的曲谱拍下来，练琴时点开放大看。</p>'}
    </div>
  </div>`;
}

/* ================= 啦啦操（仅姐姐） ================= */
function cheerData() { const k = kid(); return k && k.cheer; }
function cheerToggleGear(id) {
  const g = cheerData().gear.find((x) => x.id === id);
  if (g) { g.done = !g.done; save(); render(); }
}
function cheerAddGear() {
  const name = val('gear-name');
  if (!name) return;
  cheerData().gear.push({ id: uid('g'), name, done: false });
  save(); render();
}
function cheerDelGear(id) {
  const c = cheerData();
  c.gear = c.gear.filter((x) => x.id !== id);
  save(); render();
}
function cheerSession(delta) {
  const c = cheerData();
  if (delta > 0) {
    c.sessions += 1;
    c.sessionLog.unshift(Date.now());
    c.sessionLog = c.sessionLog.slice(0, 50);
    addPoints(session.userId, 2, '完成一次啦啦操训练', 'system');
    playSuccess();
    toast('训练打卡成功 +2 积分', 'ok');
  } else if (c.sessions > 0) {
    c.sessions -= 1;
    c.sessionLog.shift();
  }
  save(); render();
}
function cheerEdit() {
  const c = cheerData();
  openModal(`${modalHead('✏️ 修改比赛信息')}
    <div class="stack">
      <label class="field">比赛名称<input id="ce-name" class="input" value="${esc(c.eventName)}"></label>
      <label class="field">比赛时间<input id="ce-date" type="datetime-local" class="input" value="${esc(dtInputValue(c.eventDate))}"></label>
      <button class="btn primary block" onclick="cheerSave()">保存</button>
    </div>`);
}
function cheerSave() {
  const c = cheerData();
  const name = val('ce-name');
  const date = val('ce-date');
  if (!name || !parseLocal(date)) { toast('请填写名称和时间'); return; }
  c.eventName = name; c.eventDate = date;
  save(); closeModal(); render();
}
function viewCheer() {
  const c = cheerData();
  if (!c || !me().cheer) return `<div class="empty">这个页面只给姐姐用哦</div>`;
  const ready = c.gear.filter((g) => g.done).length;
  return `
  <div class="hero purple">
    <div class="row between"><div><div class="small" style="opacity:.85">📣 下一场比赛</div><h2>${esc(c.eventName)}</h2><div class="small" style="opacity:.85">${fmtFullDate(c.eventDate)} ${esc((c.eventDate || '').slice(11, 16))}</div></div>
    <button class="btn sm" onclick="cheerEdit()">修改</button></div>
    <div class="countdown mt" data-countdown="${esc(c.eventDate)}">${countdownHtml(c.eventDate)}</div>
  </div>
  <div class="grid-2 mt">
    <div class="kid-card">
      <div class="card-title"><h3>🎒 装备清单</h3><span class="chip ${ready === c.gear.length ? 'green' : ''}">${ready}/${c.gear.length} 准备好</span></div>
      <div class="progress green"><i style="width:${c.gear.length ? (ready / c.gear.length) * 100 : 0}%"></i></div>
      <ul class="list mt">${c.gear.map((g) => `
        <li><button class="check ${g.done ? 'on' : ''}" aria-label="勾选" onclick="cheerToggleGear('${g.id}')">${g.done ? '✓' : ''}</button>
        <span class="grow ${g.done ? 'done-text' : ''}" onclick="cheerToggleGear('${g.id}')">${esc(g.name)}</span>
        <button class="icon-btn" aria-label="删除" onclick="cheerDelGear('${g.id}')">✕</button></li>`).join('')}</ul>
      <div class="row mt"><input id="gear-name" class="input" placeholder="还要带什么？" onkeydown="if(event.key==='Enter')cheerAddGear()"><button class="btn primary" onclick="cheerAddGear()">添加</button></div>
    </div>
    <div class="kid-card center">
      <h3>💪 训练次数</h3>
      <div class="big-num mt" style="font-size:64px;color:var(--purple)">${c.sessions}</div>
      <div class="muted">次训练已完成</div>
      <div class="row mt" style="justify-content:center">
        <button class="kid-btn gray" onclick="cheerSession(-1)" aria-label="撤销一次">−</button>
        <button class="kid-btn purple" onclick="cheerSession(1)">＋ 打卡一次</button>
      </div>
      <p class="tiny mt">${c.sessionLog.length ? '最近一次：' + fmtDateTime(c.sessionLog[0]) : '每次训练完来打卡，+2 积分'}</p>
    </div>
  </div>`;
}

/* ================= 口算 ================= */
let mathSession = null;
const mathPick = {};

function genQuestion(level) {
  for (let tries = 0; tries < 500; tries++) {
    const op = Math.random() < 0.5 ? '+' : '-';
    const max = level.max;
    let a, b;
    if (op === '+') { a = rand(0, max); b = rand(0, max - a); } else { a = rand(0, max); b = rand(0, a); }
    if (max > 10 && (a < 2 || b < 2)) continue;
    const carry = op === '+' ? (a % 10) + (b % 10) >= 10 : a % 10 < b % 10;
    if (level.carry === 'no' && carry) continue;
    if (level.carry === 'yes' && !carry) continue;
    if (level.key === 'add20_no' && Math.max(a, op === '+' ? a + b : a) < 10) continue;
    if (level.key === 'add100_no' && (a < 10 || (op === '+' && b < 10))) continue;
    if (level.key === 'add100_yes' && a < 20) continue;
    return { a, b, op, ans: op === '+' ? a + b : a - b };
  }
  return { a: 1, b: 1, op: '+', ans: 2 };
}
function mathLevel(key) { return MATH_LEVELS.find((l) => l.key === key) || MATH_LEVELS[0]; }
function mathSelected() {
  const id = session.userId;
  return mathPick[id] || (USERS[id].grade >= 3 ? 'add20_yes' : 'add10');
}
function mathSelect(key) { mathPick[session.userId] = key; render(); }
function mathStart() {
  const level = mathLevel(mathSelected());
  const qs = [];
  while (qs.length < MATH_QUESTION_COUNT) {
    const q = genQuestion(level);
    const last = qs[qs.length - 1];
    if (last && last.a === q.a && last.b === q.b && last.op === q.op) continue;
    qs.push(q);
  }
  getAudio();
  clearInterval(mathSession && mathSession.handle);
  mathSession = { kidId: session.userId, diff: level.key, qs, i: 0, input: '', mistakes: 0, startedAt: Date.now(), handle: setInterval(mathTick, 250), result: null };
  render();
}
function mathElapsed() { return mathSession ? (Date.now() - mathSession.startedAt) / 1000 : 0; }
function mathTick() {
  const el = document.getElementById('math-clock');
  if (el) el.textContent = formatTime(mathElapsed());
}
function mathKey(d) {
  if (!mathSession || mathSession.result) return;
  if (mathSession.input.length >= 3) return;
  mathSession.input += d;
  playTap();
  updateMathDom();
}
function mathBack() {
  if (!mathSession || mathSession.result) return;
  mathSession.input = mathSession.input.slice(0, -1);
  updateMathDom();
}
function mathSubmit() {
  const s = mathSession;
  if (!s || s.result || s.input === '') return;
  const q = s.qs[s.i];
  if (Number(s.input) === q.ans) {
    beep(988, 0.08, 'triangle', 0.2);
    s.i += 1;
    s.input = '';
    if (s.i >= s.qs.length) { mathFinish(); return; }
    updateMathDom();
  } else {
    s.mistakes += 1;
    s.input = '';
    playError();
    updateMathDom();
    const box = document.getElementById('math-answer');
    if (box) { box.classList.add('wrong', 'shake'); setTimeout(() => box.classList.remove('wrong', 'shake'), 450); }
  }
}
function updateMathDom() {
  const s = mathSession;
  if (!s) return;
  const q = s.qs[s.i];
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('math-q', `${q.a} ${q.op === '+' ? '+' : '−'} ${q.b} =`);
  set('math-answer', s.input || '?');
  set('math-idx', `${s.i + 1}/${s.qs.length}`);
  set('math-miss', s.mistakes);
  const bar = document.getElementById('math-bar');
  if (bar) bar.style.width = (s.i / s.qs.length) * 100 + '%';
}
function mathFinish() {
  const s = mathSession;
  clearInterval(s.handle);
  const sec = Math.max(1, Math.round(mathElapsed()));
  const k = state.kids[s.kidId];
  const rec = { sec, date: todayStr(), mistakes: s.mistakes };
  const list = (k.mathRecords[s.diff] || []).concat([rec]);
  list.sort((a, b) => a.sec - b.sec || a.mistakes - b.mistakes);
  const rank = list.indexOf(rec);
  k.mathRecords[s.diff] = list.slice(0, 3);
  const pts = 5 + (s.mistakes === 0 ? 3 : 0);
  addPoints(s.kidId, pts, `口算练习：${mathLevel(s.diff).name}`, 'system');
  s.result = { sec, mistakes: s.mistakes, rank: rank < 3 ? rank : -1, pts };
  save();
  playSuccess();
  render();
}
function mathQuit() {
  if (mathSession && !mathSession.result && !confirm('现在退出，这次成绩不会保存哦。确定退出？')) return;
  if (mathSession) clearInterval(mathSession.handle);
  mathSession = null;
  render();
}
document.addEventListener('keydown', (e) => {
  if (!mathSession || mathSession.result || !session.userId) return;
  if (document.getElementById('math-q') === null) return;
  if (/^\d$/.test(e.key)) { mathKey(e.key); e.preventDefault(); }
  else if (e.key === 'Backspace') { mathBack(); e.preventDefault(); }
  else if (e.key === 'Enter') { mathSubmit(); e.preventDefault(); }
});

function viewMath() {
  const k = kid();
  const s = mathSession && mathSession.kidId === session.userId ? mathSession : null;
  const medals = ['🥇', '🥈', '🥉'];
  if (s && s.result) {
    const r = s.result;
    return `<div class="kid-card center">
      <div style="font-size:64px">${r.rank === 0 ? '🏆' : r.mistakes === 0 ? '🌟' : '👏'}</div>
      <h2>${r.rank === 0 ? '新纪录！' : r.rank > 0 ? `进入前三，第 ${r.rank + 1} 名！` : '完成啦！'}</h2>
      <p class="muted">${esc(mathLevel(s.diff).name)} · ${s.qs.length} 题</p>
      <div class="row mt" style="justify-content:center;gap:24px">
        <div><div class="big-num">${formatTime(r.sec)}</div><div class="tiny">用时</div></div>
        <div><div class="big-num">${r.mistakes}</div><div class="tiny">答错次数</div></div>
        <div><div class="big-num" style="color:var(--brand)">+${r.pts}</div><div class="tiny">积分</div></div>
      </div>
      <div class="row mt" style="justify-content:center"><button class="kid-btn green" onclick="mathStart()">🔁 再来一次</button><button class="kid-btn gray" onclick="mathQuit()">返回</button></div>
    </div>`;
  }
  if (s) {
    const q = s.qs[s.i];
    return `<div class="kid-card center">
      <div class="row between"><span class="chip blue">第 <b id="math-idx">${s.i + 1}/${s.qs.length}</b> 题</span><span class="chip">⏱ <b id="math-clock" class="mono">${formatTime(mathElapsed())}</b></span><span class="chip red">错 <b id="math-miss">${s.mistakes}</b></span></div>
      <div class="progress mt"><i id="math-bar" style="width:${(s.i / s.qs.length) * 100}%"></i></div>
      <div class="question" id="math-q">${q.a} ${q.op === '+' ? '+' : '−'} ${q.b} =</div>
      <div class="answer-box" id="math-answer">${s.input || '?'}</div>
      <div class="num-pad">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button class="kid-btn blue" onclick="mathKey('${n}')">${n}</button>`).join('')}
        <button class="kid-btn gray" onclick="mathBack()" aria-label="删除">⌫</button>
        <button class="kid-btn blue" onclick="mathKey('0')">0</button>
        <button class="kid-btn green" onclick="mathSubmit()">✓</button>
      </div>
      <button class="btn ghost mt" onclick="mathQuit()">退出练习</button>
    </div>`;
  }
  const sel = mathSelected();
  return `
  <div class="kid-card">
    <h3>🧮 选择难度</h3>
    <p class="tiny">每次 ${MATH_QUESTION_COUNT} 题，答对才进入下一题。完成 +5 积分，全对再 +3！</p>
    <div class="diff-grid mt">
      ${MATH_LEVELS.map((l) => {
        const best = (k.mathRecords[l.key] || [])[0];
        return `<button class="diff-btn ${sel === l.key ? 'on' : ''}" onclick="mathSelect('${l.key}')"><b>${l.name}</b><span class="tiny">${l.desc}</span><div class="small">${best ? `🥇 ${formatTime(best.sec)}` : '<span class="tiny">还没有成绩</span>'}</div></button>`;
      }).join('')}
    </div>
    <div class="center mt"><button class="kid-btn green" onclick="mathStart()">🚀 开始计时练习</button></div>
  </div>
  <div class="card mt">
    <div class="card-title"><h3>🏅 最快纪录（前 3 名）</h3></div>
    <div class="grid-3">
      ${MATH_LEVELS.map((l) => {
        const recs = k.mathRecords[l.key] || [];
        return `<div><b class="small">${l.name}</b>${recs.length ? `<ul class="list">${recs.map((r, i) => `<li class="small"><span class="medal">${medals[i]}</span><b class="mono">${formatTime(r.sec)}</b><span class="tiny">${fmtDate(r.date)}${r.mistakes ? ` · 错${r.mistakes}` : ' · 全对'}</span></li>`).join('')}</ul>` : '<p class="tiny">暂无</p>'}</div>`;
      }).join('')}
    </div>
  </div>`;
}

/* ================= 背诵 ================= */
function reciteAdd() {
  const title = val('rc-title');
  if (!title) { toast('写下要背的篇目'); return; }
  kid().recite.push({ id: uid('r'), title, type: val('rc-type') || '古诗', count: 0, done: false });
  save(); render();
}
function reciteCount(id) {
  const r = kid().recite.find((x) => x.id === id);
  if (!r) return;
  r.count += 1;
  playTap();
  save(); render();
}
function reciteToggle(id) {
  const r = kid().recite.find((x) => x.id === id);
  if (!r) return;
  r.done = !r.done;
  if (r.done && !r.rewarded) {
    r.rewarded = true;
    addPoints(session.userId, 2, `会背「${r.title}」`, 'system');
    playSuccess();
    toast('会背啦！+2 积分', 'ok');
  }
  save(); render();
}
function reciteDel(id) {
  if (!confirm('删除这一篇？')) return;
  const k = kid();
  k.recite = k.recite.filter((x) => x.id !== id);
  save(); render();
}
function viewRecite() {
  const list = kid().recite;
  const done = list.filter((r) => r.done).length;
  const total = list.reduce((a, r) => a + r.count, 0);
  return `
  <div class="grid-3">
    <div class="kid-card center"><div class="big-num" style="color:var(--green)">${done}</div><div class="small muted">已会背</div></div>
    <div class="kid-card center"><div class="big-num">${list.length - done}</div><div class="small muted">还在背</div></div>
    <div class="kid-card center"><div class="big-num" style="color:var(--brand)">${total}</div><div class="small muted">累计背诵次数</div></div>
  </div>
  <div class="card mt">
    <div class="card-title"><h3>📖 背诵清单</h3><span class="tiny">每背一遍点 "+1"，会背了就打勾</span></div>
    ${list.length ? `<ul class="list">${list.map((r) => `
      <li>
        <button class="check ${r.done ? 'on' : ''}" aria-label="会背了" onclick="reciteToggle('${r.id}')">${r.done ? '✓' : ''}</button>
        <div class="grow"><b class="${r.done ? 'done-text' : ''}">${esc(r.title)}</b><div class="tiny">${esc(r.type)} · 背了 ${r.count} 次</div></div>
        <button class="btn sm" onclick="reciteCount('${r.id}')">+1 遍</button>
        <button class="icon-btn" aria-label="删除" onclick="reciteDel('${r.id}')">✕</button>
      </li>`).join('')}</ul>` : `<div class="empty"><span class="e-icon">📜</span>清单是空的，添加一首古诗吧</div>`}
    <div class="row wrap-row mt">
      <input id="rc-title" class="input grow" placeholder="如：《春晓》孟浩然" onkeydown="if(event.key==='Enter')reciteAdd()">
      <select id="rc-type" class="input" style="width:auto">${['古诗', '课文', '语文', '英语', '其他'].map((t) => `<option>${t}</option>`).join('')}</select>
      <button class="btn primary" onclick="reciteAdd()">添加</button>
    </div>
  </div>`;
}

/* ================= 积分 & 存钱罐 ================= */
function viewPoints() {
  const k = kid();
  const lv = levelInfo(k.xp);
  return `
  <div class="kid-card">
    <div class="row">
      <div class="level-badge"><small>Lv</small>${lv.level}</div>
      <div class="grow">
        <div class="row between"><b>${lv.title}</b><span class="tiny">经验 ${lv.into}/${XP_PER_LEVEL}</span></div>
        <div class="progress mt" style="margin-top:6px"><i style="width:${lv.into}%"></i></div>
        <div class="tiny mt" style="margin-top:4px">累计经验 ${k.xp}，再得 ${XP_PER_LEVEL - lv.into} 分升级</div>
      </div>
    </div>
  </div>
  <div class="grid-2 mt">
    <div class="kid-card center"><div style="font-size:40px">⭐</div><div class="big-num" style="color:var(--brand2)">${k.points}</div><div class="muted">可用积分</div><button class="btn mt" onclick="go('shop')">去兑换 →</button></div>
    <div class="kid-card center"><div style="font-size:40px">🐷</div><div class="big-num" style="color:var(--pink)">${money(k.piggy.balance)}</div><div class="muted">存钱罐</div><p class="tiny">存钱和取钱请找爸爸妈妈</p></div>
  </div>
  <div class="grid-2 mt">
    <div class="card"><div class="card-title"><h3>积分记录</h3></div>${logList(k.pointLogs.slice(0, 20), (l) => `${l.delta > 0 ? '+' : ''}${l.delta}`, (l) => l.reason)}</div>
    <div class="card"><div class="card-title"><h3>存钱罐记录</h3></div>${logList(k.piggy.logs.slice(0, 20), (l) => `${l.amount > 0 ? '+' : ''}${money(l.amount)}`, (l) => l.note)}</div>
  </div>`;
}
function logList(logs, amt, text) {
  if (!logs.length) return `<div class="empty">还没有记录</div>`;
  return `<ul class="list">${logs.map((l) => {
    const a = amt(l);
    const pos = !a.startsWith('-');
    return `<li><div class="grow"><div>${esc(text(l))}</div><div class="tiny">${fmtDateTime(l.at)} · ${esc(byName(l.by))}</div></div><b class="mono" style="color:${pos ? 'var(--green)' : 'var(--red)'}">${esc(a)}</b></li>`;
  }).join('')}</ul>`;
}

/* ================= 奖励商店 ================= */
const VOUCHER_STATUS = {
  pending: ['等待爸妈审批', ''],
  approved: ['已批准，可以使用', 'green'],
  rejected: ['未通过，积分已退回', 'red'],
  used: ['已使用', 'gray'],
};
function shopRedeem(itemId) {
  const it = state.shop.find((x) => x.id === itemId);
  const k = kid();
  if (!it || !k) return;
  if (k.points < it.cost) { toast(`积分不够，还差 ${it.cost - k.points} 分`); return; }
  if (!confirm(`用 ${it.cost} 积分兑换「${it.name}」吗？\n需要爸爸或妈妈批准。`)) return;
  addPoints(session.userId, -it.cost, `兑换：${it.name}（待审批）`);
  state.vouchers.unshift({ id: uid('v'), kidId: session.userId, itemId: it.id, name: it.name, icon: it.icon, cost: it.cost, status: 'pending', createdAt: Date.now() });
  save();
  playSuccess();
  toast('兑换券已生成，等爸妈批准吧！', 'ok');
  render();
}
function voucherUse(id) {
  const v = state.vouchers.find((x) => x.id === id);
  if (!v || v.status !== 'approved' || v.kidId !== session.userId) return;
  v.status = 'used';
  v.usedAt = Date.now();
  save(); render();
}
function voucherCard(v, withActions) {
  const [label, cls] = VOUCHER_STATUS[v.status] || ['', ''];
  return `<li>
    <span style="font-size:28px">${esc(v.icon)}</span>
    <div class="grow"><b>${esc(v.name)}</b><div class="tiny">${USERS[v.kidId] ? esc(USERS[v.kidId].name) + ' · ' : ''}${v.cost} 积分 · ${fmtDateTime(v.createdAt)}${v.decidedBy ? ` · ${esc(userName(v.decidedBy))}处理` : ''}</div></div>
    ${withActions && v.status === 'pending'
      ? `<button class="btn sm green" onclick="voucherDecide('${v.id}', true)">批准</button><button class="btn sm red" onclick="voucherDecide('${v.id}', false)">拒绝</button>`
      : `<span class="chip ${cls}">${label}</span>`}
    ${!withActions && v.status === 'approved' ? `<button class="btn sm primary" onclick="voucherUse('${v.id}')">我用掉了</button>` : ''}
  </li>`;
}
function viewShop() {
  const k = kid();
  const mine = state.vouchers.filter((v) => v.kidId === session.userId);
  return `
  <div class="kid-card row between"><div><div class="muted small">我的积分</div><div class="big-num" style="color:var(--brand2)">⭐ ${k.points}</div></div><div style="font-size:54px">🛍️</div></div>
  <div class="grid-3 mt">
    ${state.shop.map((it) => `
      <div class="card shop-item">
        <div class="ico">${esc(it.icon)}</div>
        <b>${esc(it.name)}</b>
        <div class="small muted">${it.cost} 积分</div>
        <button class="kid-btn ${k.points >= it.cost ? 'green' : 'gray'} mt" style="width:100%;font-size:18px;min-height:50px" onclick="shopRedeem('${it.id}')">${k.points >= it.cost ? '兑换' : `差 ${it.cost - k.points}`}</button>
      </div>`).join('')}
  </div>
  <div class="card mt">
    <div class="card-title"><h3>🎟️ 我的兑换券</h3></div>
    ${mine.length ? `<ul class="list">${mine.map((v) => voucherCard(v, false)).join('')}</ul>` : `<div class="empty"><span class="e-icon">🎟️</span>还没有兑换券，攒够积分来换吧</div>`}
  </div>`;
}

/* ================= 小游戏 ================= */
function setGameMode(mode) {
  state.ui.gameMode = mode;
  save();
  if (mode === 'klotski' && !kl.tiles.length) klNew(kl.size);
  render();
}
function viewGames() {
  const mode = state.ui.gameMode;
  if (mode === 'lightbot') return viewLightbot();
  if (mode === 'klotski') return viewKlotski();
  const g = kid().games;
  return `
  <div class="grid-2">
    <button class="kid-card" style="text-align:left;cursor:pointer" onclick="setGameMode('lightbot')">
      <div style="font-size:54px">🤖💡</div>
      <h3>机器人点灯</h3>
      <p class="muted">排好指令，让小机器人走到蓝色格子把灯点亮。练习编程思维！</p>
      <span class="chip green">已通关 ${g.lightbotCleared.length}/${LIGHTBOT_LEVELS.length}</span>
    </button>
    <button class="kid-card" style="text-align:left;cursor:pointer" onclick="setGameMode('klotski')">
      <div style="font-size:54px">🔢🧩</div>
      <h3>数字华容道</h3>
      <p class="muted">滑动方块，把数字按 1、2、3… 的顺序排好。</p>
      <span class="chip">每天前 3 次完成各 +3 积分</span>
    </button>
  </div>`;
}

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const DIR_ICON = ['⬆', '➡', '⬇', '⬅'];
const LB_CMDS = { F: ['⬆️', '前进'], L: ['↰', '左转'], R: ['↱', '右转'], P: ['💡', '点灯'] };
const lb = { level: 0, program: [], running: false, bot: null, lit: [], step: -1, msg: '', handle: null };

function lbReset(keepProgram = true) {
  clearInterval(lb.handle);
  const L = LIGHTBOT_LEVELS[lb.level];
  lb.bot = { ...L.start };
  lb.lit = [];
  lb.step = -1;
  lb.running = false;
  lb.msg = '';
  if (!keepProgram) lb.program = [];
}
function lbSelect(i) { lb.level = i; lbReset(false); render(); }
function lbAdd(c) {
  if (lb.running) return;
  if (lb.program.length >= LIGHTBOT_MAX_STEPS) { toast('指令太多啦'); return; }
  lb.program.push(c);
  playTap();
  lbReset(true);
  render();
}
function lbRemove(i) { if (lb.running) return; lb.program.splice(i, 1); lbReset(true); render(); }
function lbClear() { lbReset(false); render(); }
function lbRun() {
  if (lb.running || !lb.program.length) return;
  lbReset(true);
  lb.running = true;
  getAudio();
  render();
  lb.handle = setInterval(lbStep, 480);
}
function lbStep() {
  const L = LIGHTBOT_LEVELS[lb.level];
  lb.step += 1;
  if (lb.step >= lb.program.length) { lbFinish(); return; }
  const c = lb.program[lb.step];
  const b = lb.bot;
  if (c === 'L') b.d = (b.d + 3) % 4;
  else if (c === 'R') b.d = (b.d + 1) % 4;
  else if (c === 'F') {
    const nx = b.x + DIRS[b.d][0];
    const ny = b.y + DIRS[b.d][1];
    if (ny < 0 || ny >= L.rows.length || nx < 0 || nx >= L.rows[0].length || L.rows[ny][nx] === '#') {
      clearInterval(lb.handle);
      lb.running = false;
      lb.msg = '哎呀，撞墙了！改一改指令再试试';
      playError();
      render();
      return;
    }
    b.x = nx; b.y = ny;
  } else if (c === 'P') {
    const key = b.x + ',' + b.y;
    if (L.rows[b.y][b.x] === '*' && !lb.lit.includes(key)) { lb.lit.push(key); beep(1175, 0.12, 'triangle', 0.2); }
  }
  playTap();
  render();
}
function lbFinish() {
  clearInterval(lb.handle);
  lb.running = false;
  const L = LIGHTBOT_LEVELS[lb.level];
  let goals = 0;
  L.rows.forEach((r) => { for (const ch of r) if (ch === '*') goals++; });
  if (lb.lit.length === goals) {
    const g = kid().games;
    if (!g.lightbotCleared.includes(lb.level)) {
      g.lightbotCleared.push(lb.level);
      addPoints(session.userId, 3, `机器人点灯：通过${L.name}`, 'system');
      lb.msg = `🎉 过关啦！用了 ${lb.program.length} 条指令，+3 积分`;
      save();
    } else lb.msg = `🎉 又过关啦！用了 ${lb.program.length} 条指令`;
    playSuccess();
  } else {
    lb.msg = `还有 ${goals - lb.lit.length} 盏灯没点亮，加油！`;
    playError();
  }
  render();
}
function viewLightbot() {
  const L = LIGHTBOT_LEVELS[lb.level];
  if (!lb.bot) lbReset(true);
  const cleared = kid().games.lightbotCleared;
  const cols = L.rows[0].length;
  const cells = [];
  L.rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      const lit = lb.lit.includes(x + ',' + y);
      const cls = ch === '#' ? 'wall' : ch === '*' ? (lit ? 'lit' : 'goal') : '';
      const here = lb.bot.x === x && lb.bot.y === y;
      cells.push(`<div class="lb-cell ${cls}">${here ? `<span class="lb-bot">🤖</span><span style="position:absolute;bottom:2px;right:4px;font-size:14px">${DIR_ICON[lb.bot.d]}</span>` : ch === '*' ? (lit ? '💡' : '') : ''}</div>`);
    });
  });
  return `
  <div class="row between mb"><button class="btn" onclick="setGameMode(null)">← 游戏列表</button><b>🤖 机器人点灯</b></div>
  <div class="pill-tabs no-scrollbar">${LIGHTBOT_LEVELS.map((lv, i) => `<button class="${i === lb.level ? 'on' : ''}" onclick="lbSelect(${i})">${cleared.includes(i) ? '✅ ' : ''}${i + 1}</button>`).join('')}</div>
  <div class="grid-2">
    <div class="kid-card">
      <h3 class="center">${esc(L.name)}</h3>
      <p class="tiny center">把所有蓝色格子的灯点亮。机器人箭头 = 面朝方向</p>
      <div class="lb-grid" style="grid-template-columns:repeat(${cols},1fr)">${cells.join('')}</div>
      ${lb.msg ? `<p class="center mt"><b>${esc(lb.msg)}</b></p>` : ''}
    </div>
    <div class="kid-card">
      <h3>我的指令 <span class="tiny">（点一下指令可以删掉）</span></h3>
      <div class="prog-strip mt">${lb.program.map((c, i) => `<span class="${i === lb.step ? 'run' : ''}" onclick="lbRemove(${i})" title="${LB_CMDS[c][1]}">${LB_CMDS[c][0]}</span>`).join('') || '<span style="background:none;color:var(--muted);width:auto;font-size:14px">点下面的按钮添加指令</span>'}</div>
      <div class="grid mt" style="grid-template-columns:repeat(4,1fr);gap:8px">
        ${Object.keys(LB_CMDS).map((c) => `<button class="kid-btn blue" style="flex-direction:column;gap:0;font-size:22px;padding:6px" onclick="lbAdd('${c}')" ${lb.running ? 'disabled' : ''}>${LB_CMDS[c][0]}<span style="font-size:13px">${LB_CMDS[c][1]}</span></button>`).join('')}
      </div>
      <div class="row mt" style="justify-content:center">
        <button class="kid-btn green" onclick="lbRun()" ${lb.running || !lb.program.length ? 'disabled' : ''}>▶️ 运行</button>
        <button class="kid-btn gray" onclick="lbClear()" ${lb.running ? 'disabled' : ''}>🔄 清空</button>
      </div>
    </div>
  </div>`;
}

const kl = { size: 3, tiles: [], moves: 0, startedAt: 0, handle: null, solved: false, sec: 0 };
function klSolvedTiles(n) { return [...Array(n * n - 1).keys()].map((i) => i + 1).concat([0]); }
function klNew(size) {
  clearInterval(kl.handle);
  const n = size;
  let t = klSolvedTiles(n);
  let blank = t.length - 1;
  let prev = -1;
  for (let i = 0; i < n * n * 25; i++) {
    const r = Math.floor(blank / n);
    const c = blank % n;
    const opts = [];
    if (r > 0) opts.push(blank - n);
    if (r < n - 1) opts.push(blank + n);
    if (c > 0) opts.push(blank - 1);
    if (c < n - 1) opts.push(blank + 1);
    const choices = opts.filter((o) => o !== prev);
    const nb = choices[Math.floor(Math.random() * choices.length)];
    t[blank] = t[nb]; t[nb] = 0;
    prev = blank; blank = nb;
  }
  if (t.every((v, i) => v === klSolvedTiles(n)[i])) return klNew(size);
  Object.assign(kl, { size: n, tiles: t, moves: 0, startedAt: 0, solved: false, sec: 0 });
}
function klRestart(size) { klNew(size); render(); }
function klTap(i) {
  if (kl.solved) return;
  const n = kl.size;
  const b = kl.tiles.indexOf(0);
  const sameRow = Math.floor(i / n) === Math.floor(b / n);
  const sameCol = i % n === b % n;
  if (i === b || (!sameRow && !sameCol)) return;
  const step = sameRow ? Math.sign(i - b) : Math.sign(i - b) * n;
  for (let j = b; j !== i; j += step) kl.tiles[j] = kl.tiles[j + step];
  kl.tiles[i] = 0;
  kl.moves += 1;
  if (!kl.startedAt) {
    kl.startedAt = Date.now();
    kl.handle = setInterval(() => { const el = document.getElementById('kl-clock'); if (el) el.textContent = formatTime((Date.now() - kl.startedAt) / 1000); }, 500);
  }
  playTap();
  if (kl.tiles.every((v, idx) => v === klSolvedTiles(n)[idx])) klWin();
  render();
}
function klWin() {
  clearInterval(kl.handle);
  kl.solved = true;
  kl.sec = Math.max(1, Math.round((Date.now() - kl.startedAt) / 1000));
  const g = kid().games;
  const best = g.klotski[kl.size];
  if (!best || kl.sec < best.sec) g.klotski[kl.size] = { sec: kl.sec, moves: kl.moves, date: todayStr() };
  const t = todayStr();
  if (g.klotskiAwards.date !== t) g.klotskiAwards = { date: t, count: 0 };
  let msg = '完成啦！';
  if (g.klotskiAwards.count < 3) {
    g.klotskiAwards.count += 1;
    addPoints(session.userId, 3, `数字华容道 ${kl.size}×${kl.size} 完成`, 'system');
    msg += ' +3 积分';
  }
  save();
  playSuccess();
  toast('🧩 ' + msg, 'ok');
}
function viewKlotski() {
  if (!kl.tiles.length) klNew(kl.size);
  const best = kid().games.klotski[kl.size];
  return `
  <div class="row between mb"><button class="btn" onclick="setGameMode(null)">← 游戏列表</button><b>🔢 数字华容道</b></div>
  <div class="kid-card center">
    <div class="pill-tabs no-scrollbar" style="justify-content:center">
      <button class="${kl.size === 3 ? 'on' : ''}" onclick="klRestart(3)">3×3 简单</button>
      <button class="${kl.size === 4 ? 'on' : ''}" onclick="klRestart(4)">4×4 挑战</button>
    </div>
    <div class="row mb" style="justify-content:center;gap:12px">
      <span class="chip">步数 <b>${kl.moves}</b></span>
      <span class="chip blue">⏱ <b id="kl-clock" class="mono">${kl.solved ? formatTime(kl.sec) : kl.startedAt ? formatTime((Date.now() - kl.startedAt) / 1000) : '00:00'}</b></span>
      ${best ? `<span class="chip green">最佳 ${formatTime(best.sec)}</span>` : ''}
    </div>
    <div class="kl-board" style="grid-template-columns:repeat(${kl.size},1fr);max-width:${kl.size === 3 ? 300 : 340}px">
      ${kl.tiles.map((v, i) => v ? `<button class="kl-tile" style="font-size:${kl.size === 3 ? 34 : 26}px" onclick="klTap(${i})">${v}</button>` : `<div class="kl-tile blank"></div>`).join('')}
    </div>
    ${kl.solved ? `<h3 class="mt">🎉 排好啦！${kl.moves} 步，用时 ${formatTime(kl.sec)}</h3>` : '<p class="tiny mt">点和空格同一行或同一列的数字，就能把它们滑过去</p>'}
    <button class="kid-btn mt" onclick="klRestart(${kl.size})">🔀 ${kl.solved ? '再玩一局' : '重新打乱'}</button>
  </div>`;
}
