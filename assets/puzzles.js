'use strict';

/* 两个益智小游戏：不计积分、不加经验、不产生兑换额度。两人各有 20 分钟，按北京时间换日。 */

const PUZZLE_MODES = ['g2048', 'memory'];

function puzzleSlot(id = session.userId) {
  if (!id) return { date: shanghaiToday(), usedSec: 0 };
  if (!state.playtime) state.playtime = {};
  const day = shanghaiToday();
  if (!state.playtime[id] || state.playtime[id].date !== day) state.playtime[id] = { date: day, usedSec: 0 };
  return state.playtime[id];
}
function puzzleLeft(id = session.userId) {
  return Math.max(0, PUZZLE_LIMIT_SEC - (puzzleSlot(id).usedSec || 0));
}
function puzzleLocked(id = session.userId) { return puzzleLeft(id) <= 0; }

let puzzleTickAt = Date.now();
let puzzleSaveAt = 0;
function puzzleClockActive() {
  return !!(session.userId && state.ui && PUZZLE_MODES.includes(state.ui.gameMode) && !document.hidden && !puzzleLocked());
}
function puzzleTick() {
  const now = Date.now();
  if (!puzzleClockActive()) { puzzleTickAt = now; return; }
  const delta = Math.min(2, (now - puzzleTickAt) / 1000);
  puzzleTickAt = now;
  const slot = puzzleSlot();
  slot.usedSec = Math.min(PUZZLE_LIMIT_SEC, (slot.usedSec || 0) + delta);
  const left = PUZZLE_LIMIT_SEC - slot.usedSec;
  const el = document.getElementById('puzzle-left');
  if (el) el.textContent = formatTime(left);
  const bar = document.getElementById('puzzle-bar');
  if (bar) bar.style.width = (left / PUZZLE_LIMIT_SEC) * 100 + '%';
  if (left <= 0) {
    save();
    toast('今天的益智时间用完啦，明天再来玩');
    render();
    return;
  }
  if (now - puzzleSaveAt > 5000) { save(); puzzleSaveAt = now; }
}
setInterval(puzzleTick, 1000);
document.addEventListener('visibilitychange', () => { puzzleTickAt = Date.now(); if (document.hidden) save(); });

function puzzleTimeBar() {
  const left = puzzleLeft();
  return `<div class="puzzle-time">
    <div class="row between"><span>今日剩余</span><b id="puzzle-left" class="mono">${formatTime(left)}</b></div>
    <div class="progress mt" style="margin-top:6px"><i id="puzzle-bar" style="width:${(left / PUZZLE_LIMIT_SEC) * 100}%"></i></div>
    <p class="tiny">2048 和翻牌记忆共用 20 分钟。这两个游戏不计积分、不加经验。时间用完后，要等到北京时间的下一天。</p>
  </div>`;
}
function puzzleLockedView() {
  return `<div class="kid-card center">
    <div style="font-size:56px">🌙</div>
    <h2>今天的益智时间用完啦</h2>
    <p class="muted">两个小游戏加在一起是 20 分钟，已经用完了。好好休息，明天再来。</p>
    ${puzzleTimeBar()}
    <button class="kid-btn gray mt" onclick="setGameMode(null)">返回</button>
  </div>`;
}
function openPuzzle(mode) {
  if (!PUZZLE_MODES.includes(mode)) return;
  if (puzzleLocked()) { toast('今天的 20 分钟用完啦，明天再来玩'); return; }
  setGameMode(mode);
}
function puzzleBestOf() {
  if (!state.puzzleBest) state.puzzleBest = {};
  if (!state.puzzleBest[session.userId]) state.puzzleBest[session.userId] = {};
  return state.puzzleBest[session.userId];
}
function puzzleCardsHtml() {
  const locked = puzzleLocked();
  const best = (state.puzzleBest && state.puzzleBest[session.userId]) || {};
  return `${puzzleTimeBar()}
  <div class="grid-2 mt">
    <button class="kid-card puzzle-card" onclick="openPuzzle('g2048')" ${locked ? 'disabled' : ''}>
      <div style="font-size:54px">🔢</div>
      <h3>2048</h3>
      <p class="muted">把相同的数字滑到一起，合成更大的一块。</p>
      <span class="chip">${locked ? '明天再来' : '不计积分'} · 最高 ${best.s2048 || 0}</span>
    </button>
    <button class="kid-card puzzle-card" onclick="openPuzzle('memory')" ${locked ? 'disabled' : ''}>
      <div style="font-size:54px">🃏</div>
      <h3>翻牌记忆</h3>
      <p class="muted">翻开两张一样的图案，把它们配成一对。</p>
      <span class="chip">${locked ? '明天再来' : '不计积分'}</span>
    </button>
  </div>`;
}
function viewParentPuzzles() {
  if (state.ui.gameMode === 'g2048') return view2048();
  if (state.ui.gameMode === 'memory') return viewMemory();
  return `<div class="section-head"><h2>益智小游戏</h2><span class="tiny">给孩子玩的，爸爸妈妈也可以一起</span></div>${puzzleCardsHtml()}`;
}

/* ================= 2048 ================= */
const g2048 = { grid: null, score: 0, over: false, won: false, owner: '' };
function g2048Blank() { return [0, 0, 0, 0].map(() => [0, 0, 0, 0]); }
function g2048Spawn(grid) {
  const empty = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (!grid[r][c]) empty.push([r, c]);
  if (!empty.length) return;
  const spot = empty[Math.floor(Math.random() * empty.length)];
  grid[spot[0]][spot[1]] = Math.random() < 0.9 ? 2 : 4;
}
function g2048New() {
  const grid = g2048Blank();
  g2048Spawn(grid);
  g2048Spawn(grid);
  Object.assign(g2048, { grid, score: 0, over: false, won: false, owner: session.userId });
}
function g2048Ensure() {
  if (!g2048.grid || g2048.owner !== session.userId) g2048New();
}
function g2048Slide(line) {
  const nums = line.filter(Boolean);
  const out = [];
  let gained = 0;
  for (let i = 0; i < nums.length; i++) {
    if (nums[i] === nums[i + 1]) { const v = nums[i] * 2; out.push(v); gained += v; i++; }
    else out.push(nums[i]);
  }
  while (out.length < 4) out.push(0);
  return { line: out, gained, changed: out.join(',') !== line.join(',') };
}
function g2048CanMove(grid) {
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    if (!grid[r][c]) return true;
    if (c < 3 && grid[r][c] === grid[r][c + 1]) return true;
    if (r < 3 && grid[r][c] === grid[r + 1][c]) return true;
  }
  return false;
}
function g2048Move(dir) {
  if (puzzleLocked() || !g2048.grid || g2048.over) return;
  if (!['left', 'right', 'up', 'down'].includes(dir)) return;
  const g = g2048.grid.map((row) => row.slice());
  let gained = 0;
  let changed = false;
  for (let i = 0; i < 4; i++) {
    const line = [];
    for (let k = 0; k < 4; k++) {
      if (dir === 'left') line.push(g[i][k]);
      else if (dir === 'right') line.push(g[i][3 - k]);
      else if (dir === 'up') line.push(g[k][i]);
      else line.push(g[3 - k][i]);
    }
    const slid = g2048Slide(line);
    gained += slid.gained;
    if (slid.changed) changed = true;
    for (let k = 0; k < 4; k++) {
      const v = slid.line[k];
      if (dir === 'left') g[i][k] = v;
      else if (dir === 'right') g[i][3 - k] = v;
      else if (dir === 'up') g[k][i] = v;
      else g[3 - k][i] = v;
    }
  }
  if (!changed) return;
  g2048.grid = g;
  g2048.score += gained;
  const best = puzzleBestOf();
  if (g2048.score > (best.s2048 || 0)) best.s2048 = g2048.score;
  g2048Spawn(g);
  if (g.some((row) => row.some((n) => n >= 2048))) g2048.won = true;
  if (!g2048CanMove(g)) g2048.over = true;
  playTap();
  save();
  render();
}
let g2048Swipe = null;
function g2048Down(e) {
  const p = e.touches ? e.touches[0] : e;
  g2048Swipe = { x: p.clientX, y: p.clientY };
}
function g2048Up(e) {
  if (!g2048Swipe) return;
  const p = e.changedTouches ? e.changedTouches[0] : e;
  const dx = p.clientX - g2048Swipe.x;
  const dy = p.clientY - g2048Swipe.y;
  g2048Swipe = null;
  if (Math.hypot(dx, dy) < 28) return;
  if (Math.abs(dx) > Math.abs(dy)) g2048Move(dx > 0 ? 'right' : 'left');
  else g2048Move(dy > 0 ? 'down' : 'up');
}
function view2048() {
  if (puzzleLocked()) return puzzleLockedView();
  g2048Ensure();
  const tiles = [];
  g2048.grid.forEach((row) => row.forEach((n) => {
    tiles.push(`<div class="t2048 t${n || 0}">${n || ''}</div>`);
  }));
  return `
  <div class="row between mb"><button class="btn" onclick="setGameMode(null)">← 返回</button><b>2048 · 不计积分</b></div>
  ${puzzleTimeBar()}
  <div class="kid-card center mt">
    <div class="row" style="justify-content:center;gap:14px">
      <span class="chip">本局 <b>${g2048.score}</b></span>
      <span class="chip green">最高 ${puzzleBestOf().s2048 || 0}</span>
    </div>
    <div class="board-2048 mt" onpointerdown="g2048Down(event)" onpointerup="g2048Up(event)">${tiles.join('')}</div>
    <div class="grid mt pad-2048">
      <span></span><button class="kid-btn blue" onclick="g2048Move('up')" aria-label="向上">↑</button><span></span>
      <button class="kid-btn blue" onclick="g2048Move('left')" aria-label="向左">←</button>
      <button class="kid-btn blue" onclick="g2048Move('down')" aria-label="向下">↓</button>
      <button class="kid-btn blue" onclick="g2048Move('right')" aria-label="向右">→</button>
    </div>
    ${g2048.won ? '<h3 class="mt">🎉 合成了 2048！可以继续挑战，也可以重新开始。</h3>' : ''}
    ${g2048.over ? '<h3 class="mt">格子满了，这一局结束。</h3>' : '<p class="tiny mt">滑动棋盘，或点方向键。相同数字会合成一个。</p>'}
    <button class="btn mt" onclick="g2048New();render()">重新开始</button>
  </div>`;
}
document.addEventListener('keydown', (e) => {
  if (!session.userId || !state.ui || state.ui.gameMode !== 'g2048') return;
  if (document.getElementById('modal')) return;
  const tag = e.target && e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  const map = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
  if (!map[e.key]) return;
  e.preventDefault();
  g2048Move(map[e.key]);
});

/* ================= 翻牌记忆 ================= */
const MEM_FACES = ['🐼', '🐰', '🦊', '🐸', '🐧', '🦄', '🌸', '🍓'];
const memory = { cards: [], lock: false, moves: 0, matched: 0, won: false, owner: '' };
function memoryNew() {
  const deck = seededShuffle(MEM_FACES.concat(MEM_FACES).map((face, i) => ({ id: 'c' + i, face, up: false, done: false })), String(Date.now()) + session.userId);
  Object.assign(memory, { cards: deck, lock: false, moves: 0, matched: 0, won: false, owner: session.userId });
}
function memoryEnsure() {
  if (!memory.cards.length || memory.owner !== session.userId) memoryNew();
}
function memoryFlip(id) {
  if (memory.lock || memory.won || puzzleLocked()) return;
  const card = memory.cards.find((c) => c.id === id);
  if (!card || card.up || card.done) return;
  card.up = true;
  const open = memory.cards.filter((c) => c.up && !c.done);
  playTap();
  if (open.length >= 2) {
    memory.moves += 1;
    const [a, b] = open;
    if (a.face === b.face) {
      a.done = b.done = true;
      memory.matched += 1;
      if (memory.matched === MEM_FACES.length) {
        memory.won = true;
        playSuccess();
      }
    } else {
      memory.lock = true;
      const aid = a.id;
      const bid = b.id;
      setTimeout(() => {
        memory.cards.forEach((c) => { if (c.id === aid || c.id === bid) c.up = false; });
        memory.lock = false;
        if (session.userId && state.ui && state.ui.gameMode === 'memory') render();
      }, 680);
    }
  }
  render();
}
function viewMemory() {
  if (puzzleLocked()) return puzzleLockedView();
  memoryEnsure();
  return `
  <div class="row between mb"><button class="btn" onclick="setGameMode(null)">← 返回</button><b>翻牌记忆 · 不计积分</b></div>
  ${puzzleTimeBar()}
  <div class="kid-card center mt">
    <div class="row" style="justify-content:center;gap:14px">
      <span class="chip">翻开 ${memory.moves} 次</span>
      <span class="chip green">配成 ${memory.matched}/${MEM_FACES.length} 对</span>
    </div>
    <div class="mem-grid mt">
      ${memory.cards.map((c) => `<button class="mem-card ${c.up || c.done ? 'up' : ''} ${c.done ? 'done' : ''}" onclick="memoryFlip('${c.id}')" aria-label="${c.up || c.done ? c.face : '翻牌'}">${c.up || c.done ? c.face : '？'}</button>`).join('')}
    </div>
    ${memory.won ? '<h3 class="mt">🎉 全部配好啦！这个游戏不给积分。</h3>' : '<p class="tiny mt">一次翻两张，图案一样就留在外面。</p>'}
    <button class="btn mt" onclick="memoryNew();render()">再来一局</button>
  </div>`;
}
