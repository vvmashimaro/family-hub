'use strict';

/* 思维闯关（一年级到六年级）、口算计时和语言（每日单词 + 原来的背诵清单）。 */

let thinkSession = null;
const thinkPick = {};
const vocabUI = { phase: 'study', choices: [], lastOk: false };

function clearKidSessions() {
  thinkSession = null;
  oralStop();
  vocabUI.phase = 'study';
  vocabUI.choices = [];
}

const THINK_GRADES = [
  { key: 'g1', name: '一年级' },
  { key: 'g2', name: '二年级' },
  { key: 'g3', name: '三年级' },
  { key: 'g4', name: '四年级' },
  { key: 'g5', name: '五年级' },
  { key: 'g6', name: '六年级' },
];
function thinkGradeName(key) { return (THINK_GRADES.find((g) => g.key === key) || THINK_GRADES[0]).name; }
function thinkGradeOf(k) {
  const picked = thinkPick[session.userId];
  if (picked) return picked;
  const g = k && k.thinking && Number(k.thinking.wordGrade);
  if (g >= 1 && g <= 6) return 'g' + g;
  const u = me();
  return 'g' + clamp(Number(u && u.grade) || 1, 1, 6);
}
function thinkSelectGrade(key) {
  if (!THINK_GRADES.some((g) => g.key === key)) return;
  thinkPick[session.userId] = key;
  const k = kid();
  if (k && k.thinking) {
    k.thinking.wordGrade = Number(key.slice(1));
    const answered = k.thinking.words && k.thinking.words.answered && Object.keys(k.thinking.words.answered).length;
    if (!answered && k.thinking.words) k.thinking.words.date = '';
  }
  save();
  render();
}

function normNum(s) {
  return String(s ?? '').trim()
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFF10 + 0x30))
    .replace(/[．。]/g, '.')
    .replace(/／/g, '/')
    .replace(/[−－]/g, '-')
    .replace(/\s+/g, '');
}
function parseAns(s) {
  if (/^-?\d+\/-?\d+$/.test(s)) {
    const parts = s.split('/');
    const n = Number(parts[0]);
    const d = Number(parts[1]);
    if (!d) return null;
    return n / d;
  }
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return null;
}
function answersMatch(input, expected, unit) {
  let a = normNum(input);
  const b = normNum(expected);
  if (unit) {
    const u = normNum(unit);
    if (u && a.endsWith(u)) a = a.slice(0, -u.length);
  }
  if (a && a === b) return true;
  const va = parseAns(a);
  const vb = parseAns(b);
  return va != null && vb != null && Math.abs(va - vb) < 1e-6;
}

/** 加减法。carry: 'no' 不进退位，'yes' 必须进退位，其他随意。结果不超过 max，不出现负数。 */
function qAddSub(max, carry, min = 0, op = '') {
  for (let guard = 0; guard < 400; guard++) {
    const plus = op ? op === '+' : Math.random() < 0.5;
    let a;
    let b;
    if (plus) {
      a = rand(min, max - min);
      b = rand(min, max - a);
    } else {
      a = rand(Math.max(min, 1), max);
      b = rand(min, a);
    }
    const ones = plus ? (a % 10) + (b % 10) >= 10 : (a % 10) < (b % 10);
    if (carry === 'no' && ones) continue;
    if (carry === 'yes' && !ones) continue;
    if (plus) return { prompt: `${a} + ${b} = ?`, answer: String(a + b) };
    return { prompt: `${a} − ${b} = ?`, answer: String(a - b) };
  }
  return op === '-' ? { prompt: '15 − 8 = ?', answer: '7' } : { prompt: '9 + 8 = ?', answer: '17' };
}
function qChain10() {
  const a = rand(1, 9);
  const b = rand(0, 10 - a);
  if (Math.random() < 0.5) {
    const c = rand(0, 10 - a - b);
    return { prompt: `${a} + ${b} + ${c} = ?`, answer: String(a + b + c) };
  }
  const c = rand(0, a + b);
  return { prompt: `${a} + ${b} − ${c} = ?`, answer: String(a + b - c) };
}
function qMissing20() {
  const a = rand(2, 12);
  const b = rand(2, 20 - a);
  if (Math.random() < 0.5) return { prompt: `${a} + （　） = ${a + b}`, answer: String(b) };
  return { prompt: `（　） − ${b} = ${a}`, answer: String(a + b) };
}
function qPattern() {
  const start = rand(1, 10);
  const step = rand(2, 5);
  const seq = [0, 1, 2, 3].map((i) => start + i * step);
  return { prompt: `找规律：${seq.join('，')}，（　）`, answer: String(start + 4 * step) };
}
function qMulAdd() {
  const a = rand(2, 9);
  const b = rand(2, 9);
  const c = rand(1, 20);
  if (Math.random() < 0.5 || a * b <= c) return { prompt: `${a} × ${b} + ${c} = ?`, answer: String(a * b + c) };
  return { prompt: `${a} × ${b} − ${c} = ?`, answer: String(a * b - c) };
}
function qLength() {
  const m = rand(2, 9);
  if (Math.random() < 0.5) return { prompt: `${m} 米 = ? 厘米`, answer: String(m * 100) };
  return { prompt: `${m}00 厘米 = ? 米`, answer: String(m) };
}
function qAdd(max, min) {
  const x = rand(min, max);
  const y = rand(min, max);
  if (Math.random() < 0.5) return { prompt: `${x} + ${y} = ?`, answer: String(x + y) };
  const hi = Math.max(x, y);
  const lo = Math.min(x, y);
  return { prompt: `${hi} − ${lo} = ?`, answer: String(hi - lo) };
}
function qMul(a0, a1, b0, b1) {
  const a = rand(a0, a1);
  const b = rand(b0, b1);
  return { prompt: `${a} × ${b} = ?`, answer: String(a * b) };
}
function qDiv(b0, b1, q0, q1) {
  const b = rand(b0, b1);
  const q = rand(q0, q1);
  return { prompt: `${b * q} ÷ ${b} = ?`, answer: String(q) };
}
function qParen() {
  const a = rand(12, 40);
  const b = rand(6, 20);
  const c = rand(2, 9);
  if (Math.random() < 0.5 && a > b) return { prompt: `(${a} − ${b}) × ${c} = ?`, answer: String((a - b) * c) };
  return { prompt: `(${a} + ${b}) × ${c} = ?`, answer: String((a + b) * c) };
}
function qDecAdd() {
  const a = rand(10, 80) / 10;
  const b = rand(5, 40) / 10;
  const sum = Math.round((a + b) * 10) / 10;
  return { prompt: `${a.toFixed(1)} + ${b.toFixed(1)} = ?`, answer: String(sum) };
}
function qDecSub() {
  const a = rand(30, 90) / 10;
  const b = rand(5, Math.round(a * 10) - 5) / 10;
  const diff = Math.round((a - b) * 10) / 10;
  return { prompt: `${a.toFixed(1)} − ${b.toFixed(1)} = ?`, answer: String(diff) };
}
function qDecMul() {
  const a = rand(12, 48) / 10;
  const b = rand(2, 9);
  const prod = Math.round(a * b * 10) / 10;
  return { prompt: `${a.toFixed(1)} × ${b} = ?`, answer: String(prod) };
}
function qDecDiv() {
  const b = rand(2, 8);
  const q = rand(12, 40) / 10;
  const a = Math.round(q * b * 10) / 10;
  return { prompt: `${a.toFixed(1)} ÷ ${b} = ?`, answer: String(q) };
}
function qFracSame(op) {
  const d = [2, 3, 4, 5, 6, 8][rand(0, 5)];
  let n1 = rand(1, d - 1);
  let n2 = rand(1, d - 1);
  if (op === '-' && n1 < n2) { const t = n1; n1 = n2; n2 = t; }
  if (op === '-' && n1 === n2) n1 = Math.min(d - 1, n1 + 1);
  const n = op === '+' ? n1 + n2 : n1 - n2;
  return { prompt: `${n1}/${d} ${op === '+' ? '+' : '−'} ${n2}/${d} = ?`, answer: `${n}/${d}` };
}
function qEq() {
  const x = rand(8, 80);
  const a = rand(6, 40);
  if (Math.random() < 0.5) return { prompt: `x + ${a} = ${x + a}，x = ?`, answer: String(x) };
  return { prompt: `x − ${a} = ${x}，x = ?`, answer: String(x + a) };
}
function qPerim() {
  const l = rand(6, 24);
  const w = rand(4, 16);
  return { prompt: `长方形长 ${l} 厘米、宽 ${w} 厘米，周长是多少厘米？`, answer: String(2 * (l + w)) };
}
function qArea() {
  const l = rand(6, 20);
  const w = rand(4, 15);
  return { prompt: `长方形长 ${l} 厘米、宽 ${w} 厘米，面积是多少平方厘米？`, answer: String(l * w) };
}
function qCube() {
  const n = rand(2, 6);
  return { prompt: `正方体棱长 ${n} 厘米，体积是多少立方厘米？`, answer: String(n * n * n) };
}
function qPercent() {
  const rates = [10, 20, 25, 50];
  const rate = rates[rand(0, rates.length - 1)];
  const unit = 100 / (rate === 25 ? 4 : rate === 50 ? 2 : rate === 20 ? 5 : 10);
  const base = unit * rand(2, 12);
  return { prompt: `${base} 的 ${rate}% 是多少？`, answer: String(base * rate / 100) };
}
function qRatio() {
  const a = rand(2, 6);
  const b = rand(2, 8);
  const k = rand(2, 9);
  return { prompt: `甲 : 乙 = ${a} : ${b}，甲是 ${a * k}，乙是多少？`, answer: String(b * k) };
}
function qFracMul() {
  const d = [2, 3, 4, 5][rand(0, 3)];
  const n = rand(1, d - 1);
  const k = d * rand(1, 4);
  return { prompt: `${n}/${d} × ${k} = ?`, answer: String(n * k / d) };
}
function qNeg() {
  const a = rand(1, 12);
  const b = rand(a, a + 15);
  return { prompt: `−${a} + ${b} = ?`, answer: String(b - a) };
}
function qCircle() {
  const r = rand(2, 8);
  const val = Math.round(2 * 3.14 * r * 10) / 10;
  return { prompt: `圆的半径是 ${r} 厘米（π 取 3.14），周长约是多少厘米？`, answer: String(val) };
}

const THINK_LEVELS = {
  g1: [
    { name: '10 以内加减', gen: () => qAddSub(10, 'any') },
    { name: '10 以内连加连减', gen: qChain10 },
    { name: '20 以内不进退位', gen: () => qAddSub(20, 'no') },
    { name: '20 以内进位加', gen: () => qAddSub(20, 'yes', 1, '+') },
    { name: '20 以内退位减', gen: () => qAddSub(20, 'yes', 1, '-') },
    { name: '括号里填几', gen: qMissing20 },
    { name: '找规律', gen: qPattern },
    { name: '一年级综合', gen: () => [() => qAddSub(20, 'any'), qMissing20, qPattern, qChain10][rand(0, 3)]() },
  ],
  g2: [
    { name: '100 以内不进退位', gen: () => qAddSub(100, 'no', 10) },
    { name: '100 以内进退位', gen: () => qAddSub(100, 'yes', 10) },
    { name: '2–5 的乘法口诀', gen: () => qMul(2, 5, 1, 9) },
    { name: '6–9 的乘法口诀', gen: () => qMul(6, 9, 1, 9) },
    { name: '用口诀求商', gen: () => qDiv(2, 9, 1, 9) },
    { name: '乘加乘减', gen: qMulAdd },
    { name: '米和厘米', gen: qLength },
    { name: '二年级综合', gen: () => [() => qAddSub(100, 'any', 10), () => qMul(2, 9, 2, 9), () => qDiv(2, 9, 2, 9), qMulAdd][rand(0, 3)]() },
  ],
  g3: [
    { name: '100 以内加减', gen: () => qAdd(80, 10) },
    { name: '表内乘法', gen: () => qMul(2, 9, 2, 9) },
    { name: '表内除法', gen: () => qDiv(2, 9, 2, 9) },
    { name: '两位数乘一位数', gen: () => qMul(12, 40, 2, 9) },
    { name: '千以内加减', gen: () => qAdd(800, 40) },
    { name: '带括号的运算', gen: qParen },
    { name: '周长', gen: qPerim },
    { name: '三年级综合', gen: () => [() => qAdd(200, 20), () => qMul(2, 9, 2, 9), qPerim, () => qDiv(2, 9, 3, 9)][rand(0, 3)]() },
  ],
  g4: [
    { name: '三位数乘一位数', gen: () => qMul(100, 400, 2, 9) },
    { name: '两位数乘两位数', gen: () => qMul(12, 32, 11, 24) },
    { name: '三位数除以一位数', gen: () => qDiv(3, 9, 20, 80) },
    { name: '四则混合', gen: qParen },
    { name: '小数加减', gen: () => (Math.random() < 0.5 ? qDecAdd() : qDecSub()) },
    { name: '面积', gen: qArea },
    { name: '大数加减', gen: () => qAdd(4000, 200) },
    { name: '四年级综合', gen: () => [qArea, qDecAdd, () => qMul(12, 30, 4, 12), () => qDiv(4, 9, 15, 40)][rand(0, 3)]() },
  ],
  g5: [
    { name: '小数乘法', gen: qDecMul },
    { name: '小数除法', gen: qDecDiv },
    { name: '同分母分数加减', gen: () => qFracSame(Math.random() < 0.5 ? '+' : '-') },
    { name: '简易方程', gen: qEq },
    { name: '正方体体积', gen: qCube },
    { name: '多步整数', gen: qParen },
    { name: '小数混合', gen: () => (Math.random() < 0.5 ? qDecMul() : qDecSub()) },
    { name: '五年级综合', gen: () => [qEq, qDecMul, () => qFracSame('+'), qCube][rand(0, 3)]() },
  ],
  g6: [
    { name: '百分数', gen: qPercent },
    { name: '比', gen: qRatio },
    { name: '分数乘法', gen: qFracMul },
    { name: '分数除法', gen: () => { const q = qFracMul(); return { prompt: q.prompt.replace('×', '÷').replace(/=.*/, ''), answer: '' }; } },
    { name: '负数加减', gen: qNeg },
    { name: '圆的周长', gen: qCircle },
    { name: '百分数应用', gen: qPercent },
    { name: '六年级综合', gen: () => [qPercent, qRatio, qNeg, qCircle][rand(0, 3)]() },
  ],
};

// 分数除法单独写清楚，避免上面那个半成品。
THINK_LEVELS.g6[3].gen = function qFracDiv() {
  const d = [2, 3, 4, 5][rand(0, 3)];
  const n = rand(1, d - 1);
  const k = rand(2, 6);
  return { prompt: `${n * k}/${d} ÷ ${k} = ?`, answer: `${n}/${d}` };
};

function makeQuiz(gen, n) {
  const qs = [];
  let guard = 0;
  while (qs.length < n && guard < Math.max(80, n * 8)) {
    guard += 1;
    const q = gen();
    if (!q || !q.prompt || qs.some((x) => x.prompt === q.prompt)) continue;
    qs.push(q);
  }
  while (qs.length < n) {
    let q = gen();
    for (let t = 0; t < 6 && q.prompt === qs[qs.length - 1].prompt; t++) q = gen();
    qs.push(q);
  }
  return qs;
}
function thinkStart(level) {
  const grade = thinkGradeOf(kid());
  const levels = THINK_LEVELS[grade];
  const cleared = (kid().thinking.cleared[grade] || 0);
  if (level > cleared || level < 0 || level >= levels.length) { toast('先通过前面的关卡'); return; }
  const spec = levels[level];
  thinkSession = {
    kidId: session.userId,
    grade,
    level,
    name: spec.name,
    qs: makeQuiz(spec.gen, THINK_QUESTION_COUNT),
    i: 0,
    input: '',
    mistakes: 0,
    phase: 'ask',
    lastOk: false,
    result: null,
  };
  render();
}
function thinkType(v) {
  if (!thinkSession || thinkSession.phase !== 'ask') return;
  thinkSession.input = String(v).slice(0, 16);
}
function thinkKey(ch) {
  if (!thinkSession || thinkSession.phase !== 'ask') return;
  if (thinkSession.input.length >= 16) return;
  thinkSession.input += ch;
  const el = document.getElementById('think-input');
  if (el) el.value = thinkSession.input;
  playTap();
}
function thinkBack() {
  if (!thinkSession || thinkSession.phase !== 'ask') return;
  thinkSession.input = thinkSession.input.slice(0, -1);
  const el = document.getElementById('think-input');
  if (el) el.value = thinkSession.input;
}
function thinkSubmit() {
  const s = thinkSession;
  if (!s || s.phase !== 'ask') return;
  if (s.input === '') { toast('先填一个答案'); return; }
  const q = s.qs[s.i];
  const ok = answersMatch(s.input, q.answer);
  if (!ok) s.mistakes += 1;
  s.lastOk = ok;
  s.phase = 'feedback';
  if (ok) beep(988, 0.08, 'triangle', 0.2);
  else playError();
  render();
}
function thinkNext() {
  const s = thinkSession;
  if (!s || s.phase !== 'feedback') return;
  s.i += 1;
  s.input = '';
  s.phase = 'ask';
  if (s.i >= s.qs.length) { thinkFinish(); return; }
  render();
}
function thinkFinish() {
  const s = thinkSession;
  const passed = s.mistakes <= THINK_PASS_MAX_WRONG;
  const k = state.kids[s.kidId];
  const cleared = k.thinking.cleared[s.grade] || 0;
  let pts = 0;
  if (passed && s.level === cleared) {
    k.thinking.cleared[s.grade] = cleared + 1;
    pts = 5 + (s.mistakes === 0 ? 3 : 0);
    addPoints(s.kidId, pts, `思维闯关：${thinkGradeName(s.grade)} 第 ${s.level + 1} 关`, 'system');
  }
  s.result = { passed, mistakes: s.mistakes, pts };
  save();
  if (passed) playSuccess();
  else playError();
  render();
}
function thinkQuit() {
  if (thinkSession && !thinkSession.result && !confirm('现在退出，这一关的进度不会保存。')) return;
  thinkSession = null;
  render();
}
function thinkPad() {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '.', '/', '-'];
  return `<div class="num-pad think-pad">
    ${keys.map((k) => `<button class="kid-btn blue" onclick="thinkKey('${k}')">${k === '-' ? '−' : k}</button>`).join('')}
    <button class="kid-btn gray" onclick="thinkBack()">⌫</button>
    <button class="kid-btn green" onclick="thinkSubmit()">确定</button>
  </div>`;
}

function ensureWordDay(k, kidId) {
  if (!k.thinking) return;
  const w = k.thinking.words;
  const day = shanghaiToday();
  if (w.date === day && Array.isArray(w.assigned) && w.assigned.length) return;
  const grade = clamp(Number(k.thinking.wordGrade) || 1, 1, 6);
  let pool = WORD_PROBLEMS.filter((p) => p.grade === grade && !w.seen.includes(p.id));
  if (pool.length < 2) pool = pool.concat(WORD_PROBLEMS.filter((p) => !w.seen.includes(p.id) && p.grade !== grade));
  if (pool.length < 2) pool = WORD_PROBLEMS.filter((p) => p.grade === grade && !(w.assigned || []).includes(p.id));
  if (pool.length < 2) pool = WORD_PROBLEMS.filter((p) => p.grade === grade);
  const pick = seededShuffle(pool, day + ':' + kidId).slice(0, 2);
  w.date = day;
  w.assigned = pick.map((p) => p.id);
  w.answered = {};
  pick.forEach((p) => { if (!w.seen.includes(p.id)) w.seen.push(p.id); });
  save();
}
function wordProblem(id) { return WORD_PROBLEMS.find((p) => p.id === id); }
function wordSubmit(id) {
  const k = kid();
  const w = k.thinking.words;
  if (!w.assigned.includes(id) || w.answered[id]) return;
  const p = wordProblem(id);
  const ok = answersMatch(val('wp-' + id), p.a, p.unit);
  w.answered[id] = { ok };
  if (ok) {
    addPoints(session.userId, 2, '思维应用题答对', 'system');
    playSuccess();
  } else playError();
  save();
  render();
}
function viewThinking() {
  const k = kid();
  if (!k.thinking) return '<div class="empty">思维数据还没准备好</div>';
  const s = thinkSession && thinkSession.kidId === session.userId ? thinkSession : null;
  if (s && s.result) {
    const r = s.result;
    return `<div class="kid-card center">
      <div style="font-size:64px">${r.passed ? (r.mistakes === 0 ? '🏆' : '🌟') : '💪'}</div>
      <h2>${r.passed ? (r.pts ? '过关啦！' : '又练了一遍！') : '还差一点点'}</h2>
      <p class="muted">${esc(thinkGradeName(s.grade))} · ${esc(s.name)} · 错 ${r.mistakes} 题</p>
      <p>${r.passed ? (r.pts ? `积分 +${r.pts}` : '这一关已经拿过积分了') : '答对 4 题就能过关，再试一次吧'}</p>
      <div class="row mt" style="justify-content:center">
        <button class="kid-btn green" onclick="thinkStart(${s.level})">再挑战</button>
        <button class="kid-btn gray" onclick="thinkQuit()">返回</button>
      </div>
    </div>`;
  }
  if (s) {
    const q = s.qs[s.i];
    if (s.phase === 'feedback') {
      return `<div class="kid-card center">
        <div class="chip ${s.lastOk ? 'green' : 'red'}">${s.lastOk ? '答对啦' : '这题再看看'}</div>
        <div class="question" style="font-size:32px">${esc(q.prompt)}</div>
        <p>你的答案：<b>${esc(s.input)}</b></p>
        ${s.lastOk ? '<p class="muted">漂亮！</p>' : `<p>参考答案是 <b>${esc(q.answer)}</b></p>`}
        <button class="kid-btn green mt" onclick="thinkNext()">${s.i + 1 >= s.qs.length ? '看结果' : '下一题'}</button>
      </div>`;
    }
    return `<div class="kid-card center">
      <div class="row between"><span class="chip blue">${esc(thinkGradeName(s.grade))} · ${esc(s.name)}</span><span class="chip">第 ${s.i + 1}/${s.qs.length} 题</span><span class="chip red">错 ${s.mistakes}</span></div>
      <div class="progress mt"><i style="width:${(s.i / s.qs.length) * 100}%"></i></div>
      <div class="question" style="font-size:34px">${esc(q.prompt)}</div>
      <input id="think-input" class="input answer-line" inputmode="decimal" autocomplete="off" value="${esc(s.input)}" oninput="thinkType(this.value)" placeholder="填数字，分数写成 a/b">
      ${thinkPad()}
      <button class="btn ghost mt" onclick="thinkQuit()">退出本关</button>
    </div>`;
  }

  ensureWordDay(k, session.userId);
  const grade = thinkGradeOf(k);
  const levels = THINK_LEVELS[grade];
  const cleared = k.thinking.cleared[grade] || 0;
  const w = k.thinking.words;
  const problems = (w.assigned || []).map(wordProblem).filter(Boolean);
  return `
  <div class="kid-card">
    <h3>🧠 思维闯关</h3>
    <p class="tiny">从一年级闯到六年级，可以随时换年级。每关 ${THINK_QUESTION_COUNT} 题，错不超过 ${THINK_PASS_MAX_WRONG} 题就过关。第一次过关 +5 积分，全对再 +3。</p>
    <div class="pill-tabs no-scrollbar mt">
      ${THINK_GRADES.map((g) => `<button class="${grade === g.key ? 'on' : ''}" onclick="thinkSelectGrade('${g.key}')">${g.name}</button>`).join('')}
    </div>
    <div class="diff-grid mt">
      ${levels.map((lv, i) => {
        const stateName = i < cleared ? 'done' : i === cleared ? 'now' : 'lock';
        return `<button class="diff-btn ${stateName === 'now' ? 'on' : ''}" onclick="thinkStart(${i})"><b>第 ${i + 1} 关</b><span class="tiny">${esc(lv.name)}</span><div class="small">${stateName === 'done' ? '✅ 已过关' : stateName === 'now' ? '👉 当前' : '🔒 未解锁'}</div></button>`;
      }).join('')}
    </div>
  </div>
  <div class="card mt">
    <div class="card-title"><h3>📝 今日应用题</h3><span class="chip">${problems.filter((p) => w.answered[p.id]).length}/${problems.length}</span></div>
    <p class="tiny">每个孩子每天 2 道新的应用题，按北京时间换一天。答对 +2 积分。年级跟着上面选的闯关年级。</p>
    ${problems.map((p) => {
      const ans = w.answered[p.id];
      return `<div class="word-card">
        <p><b>${esc(p.q)}</b></p>
        ${ans ? `<div class="chip ${ans.ok ? 'green' : 'red'}">${ans.ok ? '答对了 +2 积分' : '这次没对'}</div>
          <p class="small">${ans.ok ? '' : `答案是 ${esc(p.a)}${p.unit ? ' ' + esc(p.unit) : ''}。`}${esc(p.explain)}</p>`
          : `<div class="row mt"><input id="wp-${p.id}" class="input" inputmode="decimal" autocomplete="off" placeholder="只填数字${p.unit ? '，单位：' + esc(p.unit) : ''}"><button class="btn primary" onclick="wordSubmit('${p.id}')">检查</button></div>`}
      </div>`;
    }).join('') || '<p class="tiny">今天的题目还在准备。</p>'}
  </div>`;
}

/* ================= 口算计时 ================= */
function qRoundMulDiv() {
  const a = rand(2, 9);
  const b = rand(2, 9);
  const z = Math.random() < 0.5 ? 10 : 100;
  if (Math.random() < 0.5) return { prompt: `${a * z} × ${b} = ?`, answer: String(a * z * b) };
  return { prompt: `${a * b * z} ÷ ${b} = ?`, answer: String(a * z) };
}
function qMulTens() {
  const a = rand(11, 39);
  const b = rand(2, 9) * 10;
  return { prompt: `${a} × ${b} = ?`, answer: String(a * b) };
}
function qDivTens() {
  const d = rand(2, 9) * 10;
  const q = rand(2, 9);
  return { prompt: `${d * q} ÷ ${d} = ?`, answer: String(q) };
}
function qNegMix() {
  const a = rand(1, 20);
  const b = rand(1, 20);
  const forms = [
    () => ({ prompt: `−${a} + ${b} = ?`, answer: String(b - a) }),
    () => ({ prompt: `${a} − ${a + b} = ?`, answer: String(-b) }),
    () => ({ prompt: `−${a} − ${b} = ?`, answer: String(-a - b) }),
  ];
  return forms[rand(0, forms.length - 1)]();
}
const ORAL_SETS = [
  { key: 'add10', grade: 1, name: '10 以内加减', gen: () => qAddSub(10, 'any') },
  { key: 'add20_no', grade: 1, name: '20 以内不进退位', gen: () => qAddSub(20, 'no') },
  { key: 'add20_yes', grade: 1, name: '20 以内进退位', gen: () => qAddSub(20, 'yes', 1) },
  { key: 'add50', grade: 1, name: '50 以内加减', gen: () => qAddSub(50, 'any') },
  { key: 'add100_no', grade: 2, name: '100 以内不进退位', gen: () => qAddSub(100, 'no', 10) },
  { key: 'add100_yes', grade: 2, name: '100 以内进退位', gen: () => qAddSub(100, 'yes', 10) },
  { key: 'mul_table', grade: 2, name: '表内乘法', gen: () => qMul(1, 9, 1, 9) },
  { key: 'div_table', grade: 2, name: '表内除法', gen: () => qDiv(1, 9, 1, 9) },
  { key: 'round_md', grade: 3, name: '整十整百乘除', gen: qRoundMulDiv },
  { key: 'mul_2x1', grade: 3, name: '两位数乘一位数', gen: () => qMul(11, 49, 2, 9) },
  { key: 'add1000', grade: 3, name: '三位数加减', gen: () => qAddSub(1000, 'any', 100) },
  { key: 'mul_tens', grade: 4, name: '两位数乘整十数', gen: qMulTens },
  { key: 'div_tens', grade: 4, name: '除数是整十数', gen: qDivTens },
  { key: 'dec_add', grade: 4, name: '一位小数加减', gen: () => (Math.random() < 0.5 ? qDecAdd() : qDecSub()) },
  { key: 'dec_mul', grade: 5, name: '小数乘整数', gen: qDecMul },
  { key: 'dec_div', grade: 5, name: '小数除以整数', gen: qDecDiv },
  { key: 'frac_same', grade: 5, name: '同分母分数加减', gen: () => qFracSame(Math.random() < 0.5 ? '+' : '-') },
  { key: 'frac_mul', grade: 6, name: '分数乘整数', gen: qFracMul },
  { key: 'percent', grade: 6, name: '求百分数', gen: qPercent },
  { key: 'neg', grade: 6, name: '正负数加减', gen: qNegMix },
];
const oralPick = {};
let oralSession = null;
let oralHandle = null;

function oralSet(key) { return ORAL_SETS.find((s) => s.key === key) || ORAL_SETS[0]; }
function oralPrefs() {
  const id = session.userId;
  if (!oralPick[id]) {
    const u = me();
    const grade = clamp(Number(u && u.grade) || 1, 1, 6);
    const first = ORAL_SETS.find((s) => s.grade === grade) || ORAL_SETS[0];
    oralPick[id] = { grade, key: first.key, count: 20 };
  }
  return oralPick[id];
}
function oralPickGrade(g) {
  const p = oralPrefs();
  p.grade = clamp(g, 1, 6);
  const first = ORAL_SETS.find((s) => s.grade === p.grade);
  if (first && oralSet(p.key).grade !== p.grade) p.key = first.key;
  render();
}
function oralPickSet(key) { oralPrefs().key = oralSet(key).key; render(); }
function oralPickCount(n) {
  oralPrefs().count = clamp(Math.round(Number(n) || ORAL_COUNT_MIN), ORAL_COUNT_MIN, ORAL_COUNT_MAX);
  render();
}
function oralNudge(d) { oralPickCount(oralPrefs().count + d); }
function oralCustomCount() {
  const n = parseInt(val('oral-count'), 10);
  if (!n) { toast(`填 ${ORAL_COUNT_MIN}–${ORAL_COUNT_MAX} 之间的数字`); return; }
  oralPickCount(n);
}
function oralRecords(k, key) {
  if (!isPlainObject(k.mathRecords)) k.mathRecords = {};
  if (!Array.isArray(k.mathRecords[key])) k.mathRecords[key] = [];
  return k.mathRecords[key];
}
function oralPer(r) { return r.sec / Math.max(1, r.count || MATH_QUESTION_COUNT); }
function oralBest(k, key) {
  const list = oralRecords(k, key).filter((r) => r && r.sec > 0 && (r.count || MATH_QUESTION_COUNT) >= ORAL_COUNT_MIN);
  const good = list.filter((r) => (r.mistakes || 0) / (r.count || MATH_QUESTION_COUNT) <= 0.1);
  if (!good.length) return null;
  return good.reduce((a, b) => (oralPer(b) < oralPer(a) ? b : a));
}
function oralStop() {
  clearInterval(oralHandle);
  oralHandle = null;
  oralSession = null;
}
function oralElapsed() {
  const s = oralSession;
  if (!s) return 0;
  return (s.endedAt || Date.now()) - s.startedAt;
}
function oralClock(ms) {
  const t = Math.max(0, ms) / 1000;
  const m = Math.floor(t / 60);
  const sec = t - m * 60;
  return `${String(m).padStart(2, '0')}:${sec.toFixed(1).padStart(4, '0')}`;
}
function oralTick() {
  const el = document.getElementById('oral-time');
  if (!oralSession || oralSession.endedAt) return;
  if (el) el.textContent = oralClock(oralElapsed());
}
function oralStart() {
  const p = oralPrefs();
  const set = oralSet(p.key);
  oralStop();
  getAudio();
  oralSession = {
    kidId: session.userId,
    key: set.key,
    name: set.name,
    count: p.count,
    qs: makeQuiz(set.gen, p.count),
    i: 0,
    input: '',
    wrong: [],
    startedAt: Date.now(),
    endedAt: 0,
    flash: '',
    result: null,
  };
  oralHandle = setInterval(oralTick, 100);
  render();
}
function oralShowInput() {
  const el = document.getElementById('oral-input');
  if (el) el.textContent = oralSession.input || '';
}
function oralKey(ch) {
  const s = oralSession;
  if (!s || s.endedAt || s.input.length >= 10) return;
  s.input += ch;
  playTap();
  oralShowInput();
}
function oralBack() {
  const s = oralSession;
  if (!s || s.endedAt) return;
  s.input = s.input.slice(0, -1);
  oralShowInput();
}
function oralSubmit() {
  const s = oralSession;
  if (!s || s.endedAt) return;
  if (s.input === '') { toast('先写答案'); return; }
  const q = s.qs[s.i];
  const ok = answersMatch(s.input, q.answer);
  if (!ok) s.wrong.push({ prompt: q.prompt, answer: q.answer, given: s.input });
  s.flash = ok ? 'ok' : 'bad';
  if (ok) beep(988, 0.05, 'triangle', 0.15);
  else playError();
  s.i += 1;
  s.input = '';
  if (s.i >= s.qs.length) { oralFinish(); return; }
  render();
}
function oralFinish() {
  const s = oralSession;
  s.endedAt = Date.now();
  clearInterval(oralHandle);
  oralHandle = null;
  const k = state.kids[s.kidId];
  const sec = Math.round(oralElapsed() / 100) / 10;
  const best = oralBest(k, s.key);
  const rec = { sec, count: s.count, mistakes: s.wrong.length, date: todayStr(), at: Date.now() };
  const list = oralRecords(k, s.key);
  list.unshift(rec);
  k.mathRecords[s.key] = list.slice(0, 30);
  const accurate = s.wrong.length / s.count <= 0.1;
  const newBest = accurate && s.count >= ORAL_COUNT_MIN && (!best || oralPer(rec) < oralPer(best));
  if (!isPlainObject(k.oralAwards) || k.oralAwards.date !== shanghaiToday()) k.oralAwards = { date: shanghaiToday(), count: 0 };
  let pts = 0;
  if (s.count >= 10 && accurate && k.oralAwards.count < ORAL_DAILY_AWARDS) {
    pts = 2;
    k.oralAwards.count += 1;
    addPoints(s.kidId, pts, `口算计时：${s.name} ${s.count} 题`, 'system');
  }
  s.result = { sec, pts, newBest, accurate };
  save();
  if (accurate) playSuccess();
  render();
}
function oralQuit() {
  if (oralSession && !oralSession.endedAt && !confirm('现在退出，这一轮不记成绩。')) return;
  oralStop();
  render();
}
document.addEventListener('keydown', (e) => {
  if (!oralSession || oralSession.endedAt || oralSession.kidId !== session.userId) return;
  if (document.getElementById('modal')) return;
  if (/^[0-9./-]$/.test(e.key)) { e.preventDefault(); oralKey(e.key); }
  else if (e.key === 'Backspace') { e.preventDefault(); oralBack(); }
  else if (e.key === 'Enter') { e.preventDefault(); oralSubmit(); }
});

function viewOral() {
  const k = kid();
  const s = oralSession && oralSession.kidId === session.userId ? oralSession : null;
  if (s && s.result) {
    const r = s.result;
    const right = s.count - s.wrong.length;
    return `<div class="kid-card center oral-result">
      <div class="oral-medal">${r.newBest ? '🏆' : r.accurate ? '🌟' : '💪'}</div>
      <h2>${r.newBest ? '新纪录！' : r.accurate ? '完成啦！' : '完成了，再细心一点'}</h2>
      <p class="muted">${esc(s.name)} · ${s.count} 题</p>
      <div class="stat-row mt">
        <div><b class="mono">${oralClock(s.endedAt - s.startedAt)}</b><span>用时</span></div>
        <div><b>${right}/${s.count}</b><span>答对</span></div>
        <div><b class="mono">${(r.sec / s.count).toFixed(1)} 秒</b><span>平均每题</span></div>
      </div>
      <p class="mt">${r.pts ? `积分 +${r.pts}` : s.count < 10 ? '10 题以上、错题不超过一成，可以拿积分。' : r.accurate ? `今天的口算积分已经拿满 ${ORAL_DAILY_AWARDS} 次，成绩照样记下。` : '错题不超过一成才有积分，成绩照样记下。'}</p>
      ${s.wrong.length ? `<div class="card mt" style="text-align:left"><div class="card-title"><h3>📌 错题</h3><span class="chip red">${s.wrong.length} 题</span></div>
        <ul class="list">${s.wrong.map((w) => `<li><span class="grow mono">${esc(w.prompt.replace(/\s*=\s*\?$/, ''))} = <b>${esc(w.answer)}</b></span><span class="chip red">写了 ${esc(w.given)}</span></li>`).join('')}</ul></div>` : ''}
      <div class="row mt" style="justify-content:center">
        <button class="kid-btn green" onclick="oralStart()">再来一轮</button>
        <button class="kid-btn gray" onclick="oralQuit()">换一组</button>
      </div>
    </div>`;
  }
  if (s) {
    const q = s.qs[s.i];
    const shown = q.prompt.replace(/\s*=\s*\?$/, '');
    const hasBlank = !/=\s*\?$/.test(q.prompt);
    return `<div class="kid-card center oral-run">
      <div class="row between">
        <span class="chip blue">${esc(s.name)}</span>
        <span class="oral-clock">⏱ <b id="oral-time" class="mono">${oralClock(oralElapsed())}</b></span>
        <span class="chip">${s.i + 1}/${s.count}</span>
      </div>
      <div class="progress mt"><i style="width:${(s.i / s.count) * 100}%"></i></div>
      <div class="oral-q ${s.flash ? 'flash-' + s.flash : ''}">
        <span class="mono">${esc(shown)}</span>${hasBlank ? '' : ' <span class="muted">=</span>'}
      </div>
      <div class="answer-box" id="oral-input">${esc(s.input)}</div>
      <div class="num-pad oral-pad">
        ${['7', '8', '9', '4', '5', '6', '1', '2', '3'].map((d) => `<button class="kid-btn blue" onclick="oralKey('${d}')">${d}</button>`).join('')}
        <button class="kid-btn gray" onclick="oralBack()" aria-label="删除">⌫</button>
        <button class="kid-btn blue" onclick="oralKey('0')">0</button>
        <button class="kid-btn green" onclick="oralSubmit()">确定</button>
        ${oralSet(s.key).grade >= 4 ? `<button class="kid-btn purple" onclick="oralKey('.')">.</button><button class="kid-btn purple" onclick="oralKey('/')">/</button><button class="kid-btn purple" onclick="oralKey('-')">−</button>` : ''}
      </div>
      <p class="tiny mt">答完按「确定」马上进入下一题。错 ${s.wrong.length} 题。</p>
      <button class="btn ghost" onclick="oralQuit()">结束这一轮</button>
    </div>`;
  }

  const p = oralPrefs();
  const sets = ORAL_SETS.filter((x) => x.grade === p.grade);
  const cur = oralSet(p.key);
  const best = oralBest(k, cur.key);
  const recent = oralRecords(k, cur.key).slice(0, 5);
  const awards = isPlainObject(k.oralAwards) && k.oralAwards.date === shanghaiToday() ? k.oralAwards.count : 0;
  return `
  <div class="kid-card">
    <div class="card-title"><h3>⏱️ 口算计时</h3><span class="chip">今日积分 ${awards}/${ORAL_DAILY_AWARDS}</span></div>
    <p class="tiny">先选年级和题型，再定题数，按「开始」计时。10 题以上、错题不超过一成，每天前 ${ORAL_DAILY_AWARDS} 次各 +2 积分。</p>
    <h4 class="mt">① 难度</h4>
    <div class="pill-tabs no-scrollbar">
      ${[1, 2, 3, 4, 5, 6].map((g) => `<button class="${p.grade === g ? 'on' : ''}" onclick="oralPickGrade(${g})">${THINK_GRADES[g - 1].name}</button>`).join('')}
    </div>
    <div class="diff-grid mt">
      ${sets.map((x) => {
        const b = oralBest(k, x.key);
        return `<button class="diff-btn ${p.key === x.key ? 'on' : ''}" onclick="oralPickSet('${x.key}')"><b>${esc(x.name)}</b><span class="tiny">${b ? `最快每题 ${oralPer(b).toFixed(1)} 秒` : '还没有纪录'}</span></button>`;
      }).join('')}
    </div>
    <h4 class="mt">② 题数</h4>
    <div class="choice-grid">
      ${ORAL_COUNT_PRESETS.map((n) => `<button class="btn ${p.count === n ? 'primary' : ''}" onclick="oralPickCount(${n})">${n} 题</button>`).join('')}
    </div>
    <div class="row mt oral-count-row">
      <button class="icon-btn" aria-label="少 5 题" onclick="oralNudge(-5)">−</button>
      <input id="oral-count" class="input" type="number" inputmode="numeric" min="${ORAL_COUNT_MIN}" max="${ORAL_COUNT_MAX}" value="${p.count}" onchange="oralCustomCount()" aria-label="自定义题数">
      <button class="icon-btn" aria-label="多 5 题" onclick="oralNudge(5)">＋</button>
      <span class="tiny">自定义 ${ORAL_COUNT_MIN}–${ORAL_COUNT_MAX} 题</span>
    </div>
    <button class="kid-btn green block mt oral-go" onclick="oralStart()">▶ 开始：${esc(cur.name)} · ${p.count} 题</button>
  </div>
  <div class="card mt">
    <div class="card-title"><h3>🏅 ${esc(cur.name)} 的成绩</h3>${best ? `<span class="chip green">最快每题 ${oralPer(best).toFixed(1)} 秒</span>` : ''}</div>
    ${recent.length ? `<ul class="list">${recent.map((r) => `<li><span class="grow">${r.date ? fmtDate(r.date) : '早先'} · ${r.count || MATH_QUESTION_COUNT} 题</span><span class="mono">${oralClock(r.sec * 1000)}</span><span class="chip ${r.mistakes ? 'red' : 'green'}">错 ${r.mistakes || 0}</span></li>`).join('')}</ul>` : '<div class="empty">还没有成绩，开始第一轮吧</div>'}
  </div>`;
}

/* ================= 语言 ================= */
const langTab = {};
function setLangTab(tab) { langTab[session.userId] = tab; render(); }
function vocabById(id) { return VOCAB.find((w) => w.id === id); }
function ensureVocab(k) {
  if (!k.vocab) return;
  const v = k.vocab;
  if (!Array.isArray(v.learned)) v.learned = [];
  if (!Array.isArray(v.weak)) v.weak = [];
  if (!Array.isArray(v.retry)) v.retry = [];
  if (!v.done) v.done = {};
}
function ensureVocabDay(k, kidId) {
  ensureVocab(k);
  const v = k.vocab;
  const day = shanghaiToday();
  if (v.date === day && Array.isArray(v.queue)) return;
  const learned = v.learned.filter((id) => vocabById(id));
  v.learned = learned;
  const weak = v.weak.filter((id) => learned.includes(id));
  const rest = seededShuffle(learned.filter((id) => !weak.includes(id)), day + ':rv:' + kidId);
  const review = weak.concat(rest).slice(0, Math.min(VOCAB_REVIEW_PER_DAY, learned.length));
  const retry = v.retry.filter((id) => vocabById(id) && !learned.includes(id));
  const fresh = [];
  retry.forEach((id) => { if (fresh.length < VOCAB_NEW_PER_DAY && !fresh.includes(id)) fresh.push(id); });
  VOCAB.forEach((w) => {
    if (fresh.length >= VOCAB_NEW_PER_DAY) return;
    if (!learned.includes(w.id) && !fresh.includes(w.id)) fresh.push(w.id);
  });
  v.date = day;
  v.queue = [
    ...fresh.map((id) => ({ id, kind: 'new' })),
    ...review.map((id) => ({ id, kind: 'review' })),
  ];
  v.pos = 0;
  v.done = {};
  v.retry = retry.filter((id) => !fresh.includes(id));
  save();
}
function vocabStartQuiz() {
  const k = kid();
  const item = k.vocab.queue[k.vocab.pos];
  const word = vocabById(item.id);
  if (!word) return;
  const pool = VOCAB.filter((w) => w.zh !== word.zh);
  const opts = [word].concat(seededShuffle(pool, word.id + shanghaiToday()).slice(0, 3));
  vocabUI.choices = seededShuffle(opts, word.id + ':c:' + shanghaiToday());
  vocabUI.phase = 'quiz';
  render();
}
function vocabAnswer(choiceId) {
  const k = kid();
  const v = k.vocab;
  const item = v.queue[v.pos];
  if (!item) return;
  if (!v.done[item.id]) {
    const ok = choiceId === item.id;
    v.done[item.id] = ok ? 'ok' : 'no';
    vocabUI.lastOk = ok;
    if (item.kind === 'new') {
      if (ok) {
        if (!v.learned.includes(item.id)) v.learned.push(item.id);
        v.retry = v.retry.filter((id) => id !== item.id);
      } else if (!v.learned.includes(item.id) && !v.retry.includes(item.id)) v.retry.push(item.id);
    } else if (ok) v.weak = v.weak.filter((id) => id !== item.id);
    else if (!v.weak.includes(item.id)) v.weak.push(item.id);
    if (ok) beep(988, 0.08, 'triangle', 0.2);
    else playError();
    save();
  } else vocabUI.lastOk = v.done[item.id] === 'ok';
  vocabUI.phase = 'reveal';
  render();
}
function vocabContinue() {
  const k = kid();
  const v = k.vocab;
  v.pos += 1;
  vocabUI.phase = 'study';
  vocabUI.choices = [];
  if (v.pos >= v.queue.length && v.rewardDate !== v.date && v.queue.length) {
    const news = v.queue.filter((it) => it.kind === 'new');
    const target = news.length ? news : v.queue;
    const ok = target.every((it) => v.done[it.id] === 'ok');
    v.rewardDate = v.date;
    if (ok) {
      addPoints(session.userId, 2, '语言：完成今日单词打卡', 'system');
      toast('今日单词打卡完成 +2 积分', 'ok');
      playSuccess();
    } else toast('今天的单词看完啦。没记住的，下次还会出现');
  }
  save();
  render();
}
function viewLanguage() {
  const k = kid();
  ensureVocabDay(k, session.userId);
  const tab = langTab[session.userId] === 'recite' ? 'recite' : 'vocab';
  const v = k.vocab;
  const news = (v.queue || []).filter((it) => it.kind === 'new').length;
  const reviews = (v.queue || []).filter((it) => it.kind === 'review').length;
  return `
  <div class="pill-tabs no-scrollbar">
    <button class="${tab === 'vocab' ? 'on' : ''}" onclick="setLangTab('vocab')">🔤 每日单词</button>
    <button class="${tab === 'recite' ? 'on' : ''}" onclick="setLangTab('recite')">📜 背诵清单</button>
  </div>
  ${tab === 'recite' ? recitePanel() : vocabPanel(k, news, reviews)}`;
}
function vocabPanel(k, news, reviews) {
  const v = k.vocab;
  const total = (v.queue || []).length;
  const learnedN = v.learned.length;
  if (!total) {
    return `<div class="kid-card center"><div style="font-size:54px">📚</div><h3>词库暂时没有新的安排</h3><p class="muted">已经记住 ${learnedN} 个单词。</p></div>`;
  }
  if (v.pos >= total) {
    const correct = v.queue.filter((it) => v.done[it.id] === 'ok').length;
    return `<div class="kid-card center">
      <div style="font-size:56px">🌟</div>
      <h2>今天的单词完成啦</h2>
      <p class="muted">新词 ${news} 个，复习 ${reviews} 个，答对 ${correct}/${total}。已经记住 ${learnedN} 个。</p>
      <p class="tiny">明天（北京时间）会再来 3 个新词，并复习最多 7 个已经学过的。</p>
    </div>`;
  }
  const item = v.queue[v.pos];
  const word = vocabById(item.id);
  if (!word) return '<div class="empty">这个单词找不到了</div>';
  const head = `<div class="row between"><span class="chip ${item.kind === 'new' ? 'blue' : 'green'}">${item.kind === 'new' ? '新词' : '复习'}</span><span class="tiny">第 ${v.pos + 1}/${total} · 已记住 ${learnedN}</span></div>
    <p class="tiny">${reviews < VOCAB_REVIEW_PER_DAY && item.kind === 'review' ? `已学单词还不到 ${VOCAB_REVIEW_PER_DAY} 个，今天复习 ${reviews} 个，同时学习 ${news} 个新词。` : `今天 ${news} 个新词 + ${reviews} 个复习。`}</p>`;
  if (vocabUI.phase === 'reveal') {
    const ok = v.done[item.id] === 'ok';
    return `<div class="kid-card vocab-card">
      ${head}
      <div class="chip ${ok ? 'green' : 'red'}">${ok ? '记住啦' : '再看一眼'}</div>
      <div class="vocab-word">${esc(word.word)}</div>
      <div class="tiny">${esc(word.ipa)}</div>
      <h3>${esc(word.zh)}</h3>
      <p class="ex">${esc(word.ex)}</p>
      <p class="small muted">${esc(word.exZh)}</p>
      <button class="kid-btn green mt" onclick="vocabContinue()">${v.pos + 1 >= total ? '完成今天' : '下一个'}</button>
    </div>`;
  }
  if (vocabUI.phase === 'quiz') {
    return `<div class="kid-card vocab-card">
      ${head}
      <div class="vocab-word">${esc(word.word)}</div>
      <div class="tiny">${esc(word.ipa)}</div>
      <p>选出正确的中文意思</p>
      <div class="stack">
        ${vocabUI.choices.map((c) => `<button class="btn block" onclick="vocabAnswer('${c.id}')">${esc(c.zh)}</button>`).join('')}
      </div>
    </div>`;
  }
  if (item.kind === 'review') {
    return `<div class="kid-card vocab-card center">
      ${head}
      <div class="vocab-word">${esc(word.word)}</div>
      <div class="tiny">${esc(word.ipa)}</div>
      <p class="muted">先回忆它的意思，再来选一选。</p>
      <button class="kid-btn green" onclick="vocabStartQuiz()">我来选</button>
    </div>`;
  }
  return `<div class="kid-card vocab-card center">
    ${head}
    <div class="vocab-word">${esc(word.word)}</div>
    <div class="tiny">${esc(word.ipa)}</div>
    <h3>${esc(word.zh)}</h3>
    <p class="ex">${esc(word.ex)}</p>
    <p class="small muted">${esc(word.exZh)}</p>
    <button class="kid-btn green" onclick="vocabStartQuiz()">我来选一选</button>
  </div>`;
}
