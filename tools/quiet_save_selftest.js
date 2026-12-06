'use strict';

// 练习计时的自动保存，和 409 冲突时要不要弹出红条。
// 直接跑 assets/core.js 里的保存函数（抽出来放进沙箱），不连数据库。

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const core = fs.readFileSync(path.join(root, 'assets/core.js'), 'utf8');
const kids = fs.readFileSync(path.join(root, 'assets/kids.js'), 'utf8');
const puzzles = fs.readFileSync(path.join(root, 'assets/puzzles.js'), 'utf8');

let failed = 0;
function check(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error('FAIL ' + msg);
  }
}

function extractFunction(src, name) {
  const re = new RegExp('(?:async\\s+)?function ' + name + '\\b');
  const found = re.exec(src);
  if (!found) throw new Error('找不到函数 ' + name);
  let quote = null;
  let depth = 0;
  let started = false;
  for (let j = found.index; j < src.length; j++) {
    const c = src[j];
    if (quote) {
      if (c === '\\') { j += 1; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '/' && src[j + 1] === '/') {
      const nl = src.indexOf('\n', j);
      j = nl === -1 ? src.length : nl;
      continue;
    }
    if (c === '/' && src[j + 1] === '*') {
      const end = src.indexOf('*/', j + 2);
      j = end === -1 ? src.length : end + 1;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '{') {
      depth += 1;
      started = true;
    } else if (c === '}') {
      depth -= 1;
      if (started && depth === 0) return src.slice(found.index, j + 1);
    }
  }
  throw new Error('函数没有结束 ' + name);
}

const flushSrc = core.slice(core.indexOf('function flushSave'), core.indexOf('function captureQuietOverlay'));
check(!flushSrc.includes('stateRevision'), '排队时不能先抄下版本号');
check(flushSrc.includes('if (saveRunning) return saveGate'), '上一次保存还没回来时，不能再开一条');
const sendSrc = core.slice(core.indexOf('async function sendState'), core.indexOf('function beaconState'));
check(sendSrc.includes('const revision = stateRevision'), '真正发出去时才读版本号');
check(sendSrc.includes('conflictAction(userEdit'), '409 要区分是人点的还是后台计时');
check(sendSrc.includes('家里有人刚保存过，请再试一次'), '人点的保存仍然用原来的冲突提示');
check(!core.includes('sendState(payload, revision)'), '不能把排队时的旧版本号传进发送函数');
check(kids.includes('save({ quiet: true })'), '练习计时的自动保存是安静保存');
check(puzzles.includes('save({ quiet: true })'), '益智计时的自动保存是安静保存');
check(puzzles.includes('puzzleClockActive()'), '切到后台时，只有益智计时还在走才保存');

const pureSrc = [
  extractFunction(core, 'mergeQuietCounter'),
  extractFunction(core, 'conflictAction'),
  extractFunction(core, 'restoreQuietOverlay'),
].join('\n');

function runPure(extra) {
  const src = pureSrc + '\n' + extra;
  const box = { Math, Number, Array, Object, Date };
  vm.createContext(box);
  vm.runInContext(src, box);
  return box;
}

{
  const box = runPure(`
    globalThis.out = {
      ahead: mergeQuietCounter(100, 150),
      behind: mergeQuietCounter(400, 100),
      same: mergeQuietCounter(10, 10),
      float: mergeQuietCounter(10, 10.0000001),
    };
  `);
  check(box.out.ahead.needsSave && box.out.ahead.sec === 150 && !box.out.ahead.adoptBase, '本机计时更长就要写回去');
  check(!box.out.behind.needsSave && box.out.behind.adoptBase && box.out.behind.sec === 400, '服务器计时更长就跟着服务器，不能盖短');
  check(!box.out.same.needsSave && !box.out.float.needsSave, '一样长就不必再存一次');
}

{
  const box = runPure(`
    globalThis.actions = {
      quiet: conflictAction(false, false, 0),
      stop: conflictAction(false, false, 1),
      keep: conflictAction(false, true, 0),
      user: conflictAction(true, false, 0),
      userPending: conflictAction(true, true, 0),
    };
  `);
  check(box.actions.quiet === 'quiet-retry', '后台保存第一次撞上新版本：安静地重试');
  check(box.actions.stop === 'quiet-stop', '后台保存重试仍失败：不要弹出红条，也不要空转');
  check(box.actions.keep === 'keep', '后台保存还在飞时人开始改了：先留着本地');
  check(box.actions.user === 'toast' && box.actions.userPending === 'toast', '人点的保存版本不对：要提示');
}

{
  const awards = [];
  const box = {
    Math, Number, Array, Object, Date,
    practiceTimer: { running: true, kidId: 'older', baseSec: 150, startedAt: Date.now() },
    addPoints(id, delta, reason) { awards.push({ id, delta, reason }); },
  };
  vm.createContext(box);
  vm.runInContext(pureSrc + `
    globalThis.run = function () {
      const stateLocal = {
        kids: { older: { points: 0, xp: 0, pointLogs: [], practice: {
          instrument: '钢琴', targetMin: 30, todaySec: 100, date: '2026-12-06', goalDate: '',
          history: { '2026-12-06': 100 },
        } } },
        playtime: { older: { date: '2026-12-06', usedSec: 10 } },
        note: '来自另一台',
      };
      const overlay = {
        practice: { kidId: 'older', sec: 150, date: '2026-12-06', awarded: false },
        puzzle: { id: 'older', date: '2026-12-06', usedSec: 18 },
      };
      const needs = restoreQuietOverlay.call(null, overlay);
      return { needs, state: stateLocal, base: practiceTimer.baseSec };
    };
    globalThis.state = {
      kids: { older: { points: 0, xp: 0, pointLogs: [], practice: {
        instrument: '钢琴', targetMin: 30, todaySec: 100, date: '2026-12-06', goalDate: '',
        history: { '2026-12-06': 100 },
      } } },
      playtime: { older: { date: '2026-12-06', usedSec: 10 } },
      note: '来自另一台',
    };
  `, box);
  // restoreQuietOverlay reads the free variable `state`. The call above built a local.
  // Re-run against the sandbox state.
  const result = vm.runInContext(`
    const needs = restoreQuietOverlay({
      practice: { kidId: 'older', sec: 150, date: '2026-12-06', awarded: false },
      puzzle: { id: 'older', date: '2026-12-06', usedSec: 18 },
    });
    ({ needs, note: state.note, sec: state.kids.older.practice.todaySec, hist: state.kids.older.practice.history['2026-12-06'], used: state.playtime.older.usedSec, base: practiceTimer.baseSec });
  `, box);
  check(result.needs === true, '本机练习更长时需要再存一次');
  check(result.note === '来自另一台', '安静合并不能改掉服务器上的其他内容');
  check(result.sec === 150 && result.hist === 150, '把本机已经练的秒数补回去');
  check(result.used === 18, '益智剩余时间本机更大就保留');
  check(result.base === 150, '本机更长时不要把计时器拨回去');
  check(awards.length === 0, '还没达标就不要补发积分');
}

{
  const awards = [];
  const box = {
    Math, Number, Array, Object, Date,
    practiceTimer: { running: true, kidId: 'older', baseSec: 100, startedAt: Date.now() },
    addPoints(id, delta) { awards.push(delta); },
  };
  vm.createContext(box);
  vm.runInContext(pureSrc + `
    globalThis.state = {
      kids: { older: { points: 20, xp: 20, pointLogs: [], practice: {
        instrument: '钢琴', targetMin: 30, todaySec: 4000, date: '2026-12-06', goalDate: '2026-12-06',
        history: { '2026-12-06': 4000 },
      } } },
      playtime: {},
    };
  `, box);
  const result = vm.runInContext(`
    const needs = restoreQuietOverlay({
      practice: { kidId: 'older', sec: 1900, date: '2026-12-06', awarded: true },
      puzzle: null,
    });
    ({ needs, sec: state.kids.older.practice.todaySec, goal: state.kids.older.practice.goalDate, base: practiceTimer.baseSec, points: state.kids.older.points });
  `, box);
  check(result.needs === false, '服务器的练习时间更长，并且目标已经记过，就不必再写');
  check(result.sec === 4000 && result.base === 4000, '计时器改跟服务器上更长的时间，避免下一秒把别人的记录盖短');
  check(result.points === 20 && awards.length === 0, '服务器已经发过达标积分时不能再发一次');
}

{
  const awards = [];
  const box = {
    Math, Number, Array, Object, Date,
    practiceTimer: { running: true, kidId: 'older', baseSec: 2000, startedAt: Date.now() },
    addPoints(id, delta, reason) {
      box.state.kids[id].points += delta;
      awards.push(reason);
    },
  };
  vm.createContext(box);
  vm.runInContext(pureSrc + `
    globalThis.state = {
      kids: { older: { points: 0, xp: 0, pointLogs: [], practice: {
        instrument: '钢琴', targetMin: 30, todaySec: 100, date: '2026-12-06', goalDate: '',
        history: { '2026-12-06': 100 },
      } } },
      playtime: {},
    };
  `, box);
  const result = vm.runInContext(`
    const needs = restoreQuietOverlay({
      practice: { kidId: 'older', sec: 2000, date: '2026-12-06', awarded: true },
      puzzle: null,
    });
    ({ needs, goal: state.kids.older.practice.goalDate, points: state.kids.older.points });
  `, box);
  check(result.needs && result.goal === '2026-12-06' && result.points === 10 && awards.length === 1, '达标已经在本机发生、服务器还没有时，补上一次积分');
}

function harness() {
  const server = { rev: 1, state: null, puts: [] };
  let hold = null;
  const toasts = [];
  const script = [
    'let state = {};',
    'let stateRevision = 0;',
    'let stateReady = true;',
    'let session = { userId: "older", mustChangePin: false };',
    'let saveTimer = null;',
    'let saveDirty = false;',
    'let saveUserEdits = false;',
    'let saveRunning = false;',
    'let saveRetryLater = false;',
    'let revisionUncertain = false;',
    'let saveGate = Promise.resolve();',
    'let saveErrorShown = false;',
    'const SAVE_LIMIT = 8 * 1024 * 1024;',
    'const toasts = [];',
    'function toast(msg, type) { toasts.push({ msg: msg, type: type || "" }); }',
    'function render() {}',
    'function stateForServer() { return structuredClone(state); }',
    'function applyServerState(doc, profiles, revision) { state = structuredClone(doc); stateRevision = revision; }',
    extractFunction(core, 'mergeQuietCounter'),
    extractFunction(core, 'conflictAction'),
    extractFunction(core, 'save'),
    extractFunction(core, 'flushSave'),
    extractFunction(core, 'captureQuietOverlay'),
    extractFunction(core, 'mergeClockOverlay'),
    extractFunction(core, 'restoreQuietOverlay'),
    extractFunction(core, 'adoptServerKeepingQuietEdits'),
    extractFunction(core, 'reloadAfterConflict'),
    extractFunction(core, 'sendState'),
    'globalThis.__h = {',
    '  save, flushSave,',
    '  toasts,',
    '  rev() { return stateRevision; },',
    '  setRev(n) { stateRevision = n; },',
    '  setState(s) { state = s; },',
    '  read() { return state; },',
    '};',
  ].join('\n');
  const box = {
    Math, Number, Array, Object, Date, Promise, JSON, structuredClone,
    practiceTimer: { running: false, kidId: null, baseSec: 0, startedAt: 0 },
    setTimeout(fn) { return { fn, cleared: false }; },
    clearTimeout(t) { if (t) t.cleared = true; },
    async api() {
      return { state: structuredClone(server.state), profiles: [], revision: server.rev };
    },
    async fetch(url, opts) {
      if (hold) {
        const gate = hold;
        hold = null;
        await gate;
      }
      const body = JSON.parse(opts.body);
      server.puts.push(body.revision);
      if (body.revision !== server.rev) {
        return {
          status: 409,
          ok: false,
          async json() { return { ok: false, error: '家里有人刚保存过，请再试一次', revision: server.rev }; },
        };
      }
      server.rev += 1;
      server.state = structuredClone(body.state);
      return {
        status: 200,
        ok: true,
        async json() { return { ok: true, revision: server.rev }; },
      };
    },
  };
  vm.createContext(box);
  vm.runInContext(script, box);
  box.__server = server;
  box.__toasts = toasts;
  box.__armHold = () => {
    let release;
    hold = new Promise((resolve) => { release = resolve; });
    return release;
  };
  return box;
}

function practiceState(sec, note) {
  return {
    note: note,
    kids: {
      older: {
        points: 0, xp: 0, pointLogs: [],
        practice: {
          instrument: '钢琴', targetMin: 30, todaySec: sec, date: '2026-12-06', goalDate: '',
          history: { '2026-12-06': sec }, bpm: 116, beatsPerBar: 4,
        },
      },
    },
    playtime: {},
  };
}

(async () => {
  {
    const box = harness();
    const server = box.__server;
    server.rev = 7;
    server.state = practiceState(100, '原来的菜谱');
    box.__h.setRev(7);
    box.__h.setState(practiceState(120, '原来的菜谱'));
    box.__h.save({ quiet: true });
    await box.__h.flushSave();
    check(server.puts.length === 1 && server.puts[0] === 7 && server.rev === 8, '一个人安静地保存，版本对得上就直接成功');
    check(box.__h.toasts.length === 0, '安静保存成功时不提示');
    check(server.state.kids.older.practice.todaySec === 120, '保存后服务器上是新的练习秒数');
  }

  {
    const box = harness();
    const server = box.__server;
    server.rev = 4;
    server.state = practiceState(100, '原来的菜谱');
    box.__h.setRev(4);
    box.__h.setState(practiceState(130, '原来的菜谱'));
    const release = box.__armHold();
    box.__h.save({ quiet: true });
    const pending = box.__h.flushSave();
    await new Promise((resolve) => setImmediate(resolve));
    box.__h.setState(practiceState(135, '原来的菜谱'));
    box.__h.save({ quiet: true });
    box.__h.flushSave();
    release();
    await pending;
    check(server.puts.join(',') === '4,5', '上一次还没回来时，下一次要用新版本号，而不是刚才抄下来的旧号');
    check(box.__h.toasts.length === 0, '同一次练习自己跟上一次保存撞车时，不弹出红条');
    check(server.state.kids.older.practice.todaySec === 135, '后一次安静保存把更新的秒数写上了');
  }

  {
    const box = harness();
    const server = box.__server;
    server.rev = 9;
    server.state = practiceState(100, '妈妈刚写的菜谱');
    box.__h.setRev(8);
    box.__h.setState(practiceState(160, '旧菜谱'));
    box.practiceTimer.running = true;
    box.practiceTimer.kidId = 'older';
    box.practiceTimer.baseSec = 160;
    box.practiceTimer.startedAt = Date.now();
    box.__h.save({ quiet: true });
    await box.__h.flushSave();
    check(box.__h.toasts.length === 0, '后台计时撞上别人的新版本时不弹出「家里有人刚保存过」');
    check(server.state.note === '妈妈刚写的菜谱', '重试不能用旧页面盖掉别人刚保存的内容');
    check(server.state.kids.older.practice.todaySec === 160, '本机正在走的练习秒数会补回去再存');
    check(server.puts[0] === 8 && server.puts[server.puts.length - 1] === 9, '第一次 409 之后用服务器的新版本号再存一次');
  }

  {
    const box = harness();
    const server = box.__server;
    server.rev = 9;
    server.state = practiceState(160, '妈妈刚写的菜谱');
    box.__h.setRev(8);
    box.__h.setState(practiceState(160, '旧菜谱'));
    box.practiceTimer.running = true;
    box.practiceTimer.kidId = 'older';
    box.practiceTimer.baseSec = 160;
    box.practiceTimer.startedAt = Date.now();
    box.__h.save({ quiet: true });
    await box.__h.flushSave();
    check(box.__h.toasts.length === 0, '其实是自己上一次已经存成的版本时，也不弹红条');
    check(server.puts.length === 1 && server.puts[0] === 8, '秒数已经在服务器上时不再写第二次');
    check(server.state.note === '妈妈刚写的菜谱', '放弃这次旧页面，留下服务器上的新内容');
    check(box.__h.rev() === 9, '本地版本号改成服务器上的');
  }

  {
    const box = harness();
    const server = box.__server;
    server.rev = 9;
    server.state = practiceState(100, '妈妈刚写的菜谱');
    box.__h.setRev(8);
    box.__h.setState(practiceState(160, '旧菜谱'));
    box.practiceTimer.running = true;
    box.practiceTimer.kidId = 'older';
    box.practiceTimer.baseSec = 160;
    box.practiceTimer.startedAt = Date.now();
    const release = box.__armHold();
    box.__h.save({ quiet: true });
    const pending = box.__h.flushSave();
    await new Promise((resolve) => setImmediate(resolve));
    box.practiceTimer.running = false;
    box.__h.setState(practiceState(175, '旧菜谱'));
    release();
    await pending;
    check(box.__h.toasts.length === 0, '暂停时撞上新版本也不弹红条');
    check(server.state.note === '妈妈刚写的菜谱', '暂停后的安静合并仍留下别人刚写的内容');
    check(server.state.kids.older.practice.todaySec === 175, '暂停当时已经记下的秒数不会被换页丢掉');
  }

  {
    const box = harness();
    const server = box.__server;
    server.rev = 3;
    server.state = practiceState(50, '妈妈刚写的菜谱');
    box.__h.setRev(2);
    box.__h.setState(practiceState(50, '我想改的菜谱'));
    box.practiceTimer.running = false;
    box.__h.save();
    await box.__h.flushSave();
    check(box.__h.toasts.some((t) => t.msg === '家里有人刚保存过，请再试一次' && t.type === 'err'), '人点保存并且版本对不上时，仍然显示红条');
    check(server.state.note === '妈妈刚写的菜谱', '人点的冲突保存不能静默覆盖');
    check(box.__h.read().note === '妈妈刚写的菜谱', '冲突后页面换成服务器上的内容');
  }

  if (failed) {
    console.error(failed + ' failed');
    process.exit(1);
  }
  console.log('quiet save selftest ok');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
