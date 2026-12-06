'use strict';

/* 两个益智小游戏：不计积分、不加经验、不产生兑换额度。两人各有 20 分钟，按北京时间换日。 */

const PUZZLE_MODES = ['g2048', 'memory', 'sudoku', 'mines'];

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
    save({ quiet: true });
    toast('今天的益智时间用完啦，明天再来玩');
    render();
    return;
  }
  if (now - puzzleSaveAt > 5000) { save({ quiet: true }); puzzleSaveAt = now; }
}
setInterval(puzzleTick, 1000);
document.addEventListener('visibilitychange', () => {
  puzzleTickAt = Date.now();
  if (document.hidden && puzzleClockActive()) save({ quiet: true });
});

function puzzleTimeBar() {
  const left = puzzleLeft();
  return `<div class="puzzle-time">
    <div class="row between"><span>今日剩余</span><b id="puzzle-left" class="mono">${formatTime(left)}</b></div>
    <div class="progress mt" style="margin-top:6px"><i id="puzzle-bar" style="width:${(left / PUZZLE_LIMIT_SEC) * 100}%"></i></div>
    <p class="tiny">这里的益智游戏共用 20 分钟，不计积分、不加经验。时间用完后，要等到北京时间的下一天。</p>
  </div>`;
}
function puzzleLockedView() {
  return `<div class="kid-card center">
    <div style="font-size:56px">🌙</div>
    <h2>今天的益智时间用完啦</h2>
    <p class="muted">今天的 20 分钟已经用完了。好好休息，明天再来。</p>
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
function adultPuzzleCards() {
  const locked = puzzleLocked();
  return `<div class="grid-2 mt">
    <button class="kid-card puzzle-card" onclick="openPuzzle('sudoku')" ${locked ? 'disabled' : ''}>
      <div style="font-size:54px">9️⃣</div>
      <h3>数独</h3>
      <p class="muted">把 1 到 9 填进每一行、每一列和每一个宫，不能重复。</p>
      <span class="chip">${locked ? '明天再来' : '不计积分'}</span>
    </button>
    <button class="kid-card puzzle-card" onclick="openPuzzle('mines')" ${locked ? 'disabled' : ''}>
      <div style="font-size:54px">💣</div>
      <h3>扫雷</h3>
      <p class="muted">根据数字推断哪里有雷，把空地全部翻开。</p>
      <span class="chip">${locked ? '明天再来' : '不计积分'}</span>
    </button>
  </div>`;
}
function viewParentPuzzles() {
  if (state.ui.gameMode === 'sudoku') return viewSudoku();
  if (state.ui.gameMode === 'mines') return viewMines();
  if (state.ui.gameMode === 'g2048') return view2048();
  if (state.ui.gameMode === 'memory') return viewMemory();
  return `<div class="section-head"><h2>益智游戏</h2><span class="tiny">给爸爸妈妈的，不计积分</span></div>
  ${puzzleTimeBar()}
  <h3 class="mt">给大人</h3>
  ${adultPuzzleCards()}
  <h3 class="mt">和孩子一起</h3>
  <div class="grid-2 mt">
    <button class="kid-card puzzle-card" onclick="openPuzzle('g2048')" ${puzzleLocked() ? 'disabled' : ''}><div style="font-size:42px">🔢</div><h3>2048</h3><p class="muted">和孩子一样的合成游戏。</p></button>
    <button class="kid-card puzzle-card" onclick="openPuzzle('memory')" ${puzzleLocked() ? 'disabled' : ''}><div style="font-size:42px">🃏</div><h3>翻牌记忆</h3><p class="muted">和孩子一样的翻牌游戏。</p></button>
  </div>`;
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
      ${memory.cards.map((c) => `<button class="mem-card ${c.up || c.done ? 'up' : ''} ${c.done ? 'done' : ''}" ${act('memoryFlip', c.id)} aria-label="${c.up || c.done ? c.face : '翻牌'}">${c.up || c.done ? c.face : '？'}</button>`).join('')}
    </div>
    ${memory.won ? '<h3 class="mt">🎉 全部配好啦！这个游戏不给积分。</h3>' : '<p class="tiny mt">一次翻两张，图案一样就留在外面。</p>'}
    <button class="btn mt" onclick="memoryNew();render()">再来一局</button>
  </div>`;
}

/* ================= 数独（家长，不计积分） ================= */
const sudoku = { puzzle: null, given: null, sel: null, owner: '' };
function sudokuBlank() { return Array.from({ length: 9 }, () => Array(9).fill(0)); }
function sudokuOk(grid, r, c, n) {
  for (let i = 0; i < 9; i++) if (grid[r][i] === n || grid[i][c] === n) return false;
  const br = Math.floor(r / 3) * 3;
  const bc = Math.floor(c / 3) * 3;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (grid[br + i][bc + j] === n) return false;
  return true;
}
function sudokuShuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
  }
  return a;
}
function sudokuFill(grid) {
  const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  function rec() {
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
      if (grid[r][c]) continue;
      for (const n of sudokuShuffle(nums)) {
        if (!sudokuOk(grid, r, c, n)) continue;
        grid[r][c] = n;
        if (rec()) return true;
        grid[r][c] = 0;
      }
      return false;
    }
    return true;
  }
  return rec();
}
function sudokuSolutions(grid, cap) {
  let count = 0;
  function rec() {
    if (count >= cap) return;
    let r = -1; let c = -1; let best = 10;
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) {
      if (grid[i][j]) continue;
      let opts = 0;
      for (let n = 1; n <= 9; n++) if (sudokuOk(grid, i, j, n)) opts++;
      if (opts < best) { best = opts; r = i; c = j; }
    }
    if (r < 0) { count += 1; return; }
    if (best === 0) return;
    for (let n = 1; n <= 9; n++) {
      if (!sudokuOk(grid, r, c, n)) continue;
      grid[r][c] = n;
      rec();
      grid[r][c] = 0;
      if (count >= cap) return;
    }
  }
  rec();
  return count;
}
function sudokuNew() {
  const full = sudokuBlank();
  sudokuFill(full);
  const puzzle = full.map((row) => row.slice());
  const holes = sudokuShuffle(Array.from({ length: 81 }, (_, i) => i));
  let removed = 0;
  holes.forEach((idx) => {
    if (removed >= 46) return;
    const r = Math.floor(idx / 9);
    const c = idx % 9;
    const keep = puzzle[r][c];
    puzzle[r][c] = 0;
    const copy = puzzle.map((row) => row.slice());
    if (sudokuSolutions(copy, 2) === 1) removed += 1;
    else puzzle[r][c] = keep;
  });
  const given = puzzle.map((row) => row.map((n) => n > 0));
  Object.assign(sudoku, { puzzle, given, sel: [0, 0], owner: session.userId });
}
function sudokuEnsure() {
  if (!sudoku.puzzle || sudoku.owner !== session.userId) sudokuNew();
}
function sudokuConflict(r, c) {
  const n = sudoku.puzzle[r][c];
  if (!n) return false;
  for (let i = 0; i < 9; i++) {
    if (i !== c && sudoku.puzzle[r][i] === n) return true;
    if (i !== r && sudoku.puzzle[i][c] === n) return true;
  }
  const br = Math.floor(r / 3) * 3;
  const bc = Math.floor(c / 3) * 3;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    if ((br + i !== r || bc + j !== c) && sudoku.puzzle[br + i][bc + j] === n) return true;
  }
  return false;
}
function sudokuSolved() {
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
    if (!sudoku.puzzle[r][c] || sudokuConflict(r, c)) return false;
  }
  return true;
}
function sudokuSelect(r, c) {
  if (puzzleLocked()) return;
  sudoku.sel = [r, c];
  render();
}
function sudokuPut(n) {
  if (puzzleLocked() || !sudoku.sel) return;
  const r = sudoku.sel[0];
  const c = sudoku.sel[1];
  if (sudoku.given[r][c]) return;
  sudoku.puzzle[r][c] = n;
  playTap();
  if (sudokuSolved()) playSuccess();
  render();
}
function viewSudoku() {
  if (puzzleLocked()) return puzzleLockedView();
  sudokuEnsure();
  const done = sudokuSolved();
  const cells = [];
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
    const n = sudoku.puzzle[r][c];
    const on = sudoku.sel && sudoku.sel[0] === r && sudoku.sel[1] === c;
    const cls = ['sdk-cell', sudoku.given[r][c] ? 'given' : '', on ? 'on' : '', n && sudokuConflict(r, c) ? 'bad' : '', c % 3 === 2 ? 'box-r' : '', r % 3 === 2 ? 'box-b' : ''].filter(Boolean).join(' ');
    cells.push(`<button class="${cls}" ${act('sudokuSelect', r, c)} aria-label="第${r + 1}行第${c + 1}列">${n || ''}</button>`);
  }
  return `
  <div class="row between mb"><button class="btn" onclick="setGameMode(null)">← 返回</button><b>数独 · 不计积分</b></div>
  ${puzzleTimeBar()}
  <div class="kid-card center mt">
    <div class="sdk-grid">${cells.join('')}</div>
    <div class="sdk-pad mt">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button class="kid-btn blue" ${act('sudokuPut', n)}>${n}</button>`).join('')}
      <button class="kid-btn gray" onclick="sudokuPut(0)">擦掉</button>
    </div>
    ${done ? '<h3 class="mt">🎉 解开了。这个游戏不给积分。</h3>' : '<p class="tiny mt">先点一格，再点数字。题目里印好的数字不能改。</p>'}
    <button class="btn mt" onclick="sudokuNew();render()">新的一局</button>
  </div>`;
}

/* ================= 扫雷（家长，不计积分） ================= */
const MINES_LEVELS = {
  easy: { rows: 9, cols: 9, mines: 10, name: '初级' },
  mid: { rows: 16, cols: 16, mines: 40, name: '中级' },
};
const mines = { level: 'easy', board: [], started: false, over: false, won: false, flagMode: false, owner: '' };
function minesSpec() { return MINES_LEVELS[mines.level] || MINES_LEVELS.easy; }
function minesNew(level) {
  if (level && MINES_LEVELS[level]) mines.level = level;
  const spec = minesSpec();
  const board = [];
  for (let r = 0; r < spec.rows; r++) {
    const row = [];
    for (let c = 0; c < spec.cols; c++) row.push({ mine: false, open: false, flag: false, near: 0 });
    board.push(row);
  }
  Object.assign(mines, { board, started: false, over: false, won: false, owner: session.userId });
}
function minesEnsure() {
  if (!mines.board.length || mines.owner !== session.userId) minesNew();
}
function minesNeighbors(r, c) {
  const out = [];
  const spec = minesSpec();
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    if (!dr && !dc) continue;
    const rr = r + dr; const cc = c + dc;
    if (rr >= 0 && cc >= 0 && rr < spec.rows && cc < spec.cols) out.push(mines.board[rr][cc]);
  }
  return out;
}
function minesPlace(safeR, safeC) {
  const spec = minesSpec();
  const spots = [];
  for (let r = 0; r < spec.rows; r++) for (let c = 0; c < spec.cols; c++) {
    if (Math.abs(r - safeR) <= 1 && Math.abs(c - safeC) <= 1) continue;
    spots.push([r, c]);
  }
  sudokuShuffle(spots).slice(0, spec.mines).forEach(([r, c]) => { mines.board[r][c].mine = true; });
  for (let r = 0; r < spec.rows; r++) for (let c = 0; c < spec.cols; c++) {
    if (mines.board[r][c].mine) continue;
    mines.board[r][c].near = minesNeighbors(r, c).filter((cell) => cell.mine).length;
  }
  mines.started = true;
}
function minesOpen(r, c) {
  const spec = minesSpec();
  if (r < 0 || c < 0 || r >= spec.rows || c >= spec.cols) return;
  const cell = mines.board[r][c];
  if (!cell || cell.open || cell.flag) return;
  cell.open = true;
  if (cell.mine) {
    mines.over = true;
    mines.board.forEach((row) => row.forEach((item) => { if (item.mine) item.open = true; }));
    return;
  }
  if (cell.near === 0) {
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (dr || dc) minesOpen(r + dr, c + dc);
    }
  }
}
function minesWon() {
  return mines.board.every((row) => row.every((cell) => cell.mine || cell.open));
}
function minesFlagCount() {
  return mines.board.reduce((n, row) => n + row.filter((cell) => cell.flag).length, 0);
}
function minesClick(r, c) {
  if (puzzleLocked() || mines.over || mines.won) return;
  const cell = mines.board[r][c];
  if (!cell || cell.open) return;
  if (mines.flagMode) {
    if (!cell.open) cell.flag = !cell.flag;
    playTap();
    render();
    return;
  }
  if (cell.flag) return;
  if (!mines.started) minesPlace(r, c);
  minesOpen(r, c);
  if (!mines.over && minesWon()) { mines.won = true; playSuccess(); }
  else if (mines.over) playError();
  else playTap();
  render();
}
function minesSetLevel(level) { minesNew(level); render(); }
function minesToggleFlag() { mines.flagMode = !mines.flagMode; render(); }
function viewMines() {
  if (puzzleLocked()) return puzzleLockedView();
  minesEnsure();
  const spec = minesSpec();
  const left = Math.max(0, spec.mines - minesFlagCount());
  const cells = [];
  mines.board.forEach((row, r) => row.forEach((cell, c) => {
    let text = '';
    let cls = 'mine-cell';
    if (cell.open) {
      cls += cell.mine ? ' boom' : ' open';
      text = cell.mine ? '💣' : (cell.near ? String(cell.near) : '');
      if (cell.near) cls += ' n' + cell.near;
    } else if (cell.flag) text = '🚩';
    cells.push(`<button class="${cls}" ${act('minesClick', r, c)} aria-label="${cell.open ? text || '空' : '未翻开'}">${text}</button>`);
  }));
  return `
  <div class="row between mb"><button class="btn" onclick="setGameMode(null)">← 返回</button><b>扫雷 · 不计积分</b></div>
  ${puzzleTimeBar()}
  <div class="kid-card center mt">
    <div class="row wrap-row" style="justify-content:center">
      <button class="btn sm ${mines.level === 'easy' ? 'primary' : ''}" onclick="minesSetLevel('easy')">初级 9×9</button>
      <button class="btn sm ${mines.level === 'mid' ? 'primary' : ''}" onclick="minesSetLevel('mid')">中级 16×16</button>
      <button class="btn sm ${mines.flagMode ? 'primary' : ''}" onclick="minesToggleFlag()">${mines.flagMode ? '正在插旗' : '翻开'}</button>
      <span class="chip">剩余 ${left}</span>
    </div>
    <div class="mine-grid ${mines.level}" style="grid-template-columns:repeat(${spec.cols},1fr)">${cells.join('')}</div>
    ${mines.won ? '<h3 class="mt">🎉 雷都标出来了。这个游戏不给积分。</h3>' : ''}
    ${mines.over ? '<h3 class="mt">踩到雷了，再来一局吧。也不扣积分。</h3>' : ''}
    ${!mines.won && !mines.over ? '<p class="tiny mt">点格子翻开。先按「插旗」再点，可以标出怀疑有雷的地方。</p>' : ''}
    <button class="btn mt" onclick="minesNew();render()">新的一局</button>
  </div>`;
}
