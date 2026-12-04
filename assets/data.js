'use strict';

// 改静态文件时和 sw.js 的 CACHE、index.html 里的 ?v= 一起加 1。
const ASSET_V = '10';
const LOGO_W = 336;
const LOGO_H = 237;

// 旧版把整份家庭数据存在这个键里。现在只在设置里点「上传以前的数据」时读一次，成功后删掉。
const LEGACY_STORAGE_KEY = 'FAMILY_HUB_PRO_V1';
const USERS = {
  dad: { id: 'dad', name: '爸爸', role: 'parent', avatar: '👨🏻', color: '#dbeafe', tagline: '科技 & AI 爱好者 · 家庭大厨', theme: 'tech', defaultTab: 'news' },
  mom: { id: 'mom', name: '妈妈', role: 'parent', avatar: '👩🏻', color: '#fce7f3', tagline: 'AI 产品创业者 · 家庭总管', theme: 'tech', defaultTab: 'startup' },
  older: { id: 'older', name: '姐姐', role: 'kid', grade: 3, avatar: '👧🏻', color: '#fef3c7', tagline: '三年级 · 钢琴 & 啦啦操', theme: 'kid-older', instrument: '钢琴', instrumentIcon: '🎹', cheer: true, defaultTab: 'practice' },
  younger: { id: 'younger', name: '妹妹', role: 'kid', grade: 1, avatar: '🧒🏻', color: '#dcfce7', tagline: '一年级 · 架子鼓小鼓手', theme: 'kid-younger', instrument: '架子鼓', instrumentIcon: '🥁', cheer: false, defaultTab: 'practice' },
};
const USER_ORDER = ['older', 'younger', 'mom', 'dad'];
// 设置里可选的头像。第一个是原来的默认头像。
const AVATAR_CHOICES = {
  older: ['👧🏻', '👸🏻', '🧚🏻‍♀️', '💃🏻', '🦄', '🐱', '🐰', '🦋', '🌸', '🎹', '🌈', '⭐'],
  younger: ['🧒🏻', '👦🏻', '🐼', '🐯', '🦖', '🐶', '🐸', '🐧', '🚀', '🥁', '⚽', '🍓'],
  mom: ['👩🏻', '👩🏻‍💼', '👩🏻‍💻', '👩🏻‍🍳', '🧘🏻‍♀️', '👩🏻‍🎨', '🦊', '🐨', '🌷', '☕', '🌙', '💐'],
  dad: ['👨🏻', '👨🏻‍💻', '👨🏻‍🍳', '🧔🏻', '👨🏻‍🔬', '🚴🏻‍♂️', '🦁', '🐻', '🤖', '🎸', '⛰️', '🏀'],
};
const AVATAR_PHOTO_SIZE = 256;
const KID_IDS = ['older', 'younger'];

const MATH_LEVELS = [
  { key: 'add10', name: '10 以内加减', desc: '一年级入门', max: 10, carry: 'any' },
  { key: 'add20_no', name: '20 以内不进退位', desc: '如 12+5、17−4', max: 20, carry: 'no' },
  { key: 'add20_yes', name: '20 以内进退位', desc: '如 8+7、15−9', max: 20, carry: 'yes' },
  { key: 'add50', name: '50 以内加减', desc: '综合练习', max: 50, carry: 'any' },
  { key: 'add100_no', name: '100 以内不进退位', desc: '如 43+25、68−32', max: 100, carry: 'no' },
  { key: 'add100_yes', name: '100 以内进退位', desc: '如 47+38、72−29', max: 100, carry: 'yes' },
];
const MATH_QUESTION_COUNT = 10;
const ORAL_COUNT_PRESETS = [10, 20, 30, 50, 100];
const ORAL_COUNT_MIN = 5;
const ORAL_COUNT_MAX = 200;
const ORAL_DAILY_AWARDS = 3;
const THINK_QUESTION_COUNT = 5;
const THINK_PASS_MAX_WRONG = 1;
const VOCAB_NEW_PER_DAY = 3;
const VOCAB_REVIEW_PER_DAY = 7;
const PUZZLE_LIMIT_SEC = 20 * 60;
const TRIP_FILE_MAX_BYTES = 8 * 1024 * 1024;

const PACK_CATS = ['证件钱物', '姐妹衣物', '电子设备', '常用药品', '其他'];
const NEWS_CHANNELS = [
  { key: 'all', name: '全部' },
  { key: 'agent', name: '智能体' },
  { key: 'tech', name: '科技' },
  { key: 'opensource', name: '开源' },
  { key: 'business', name: '商业' },
];
const LEVEL_TITLES = ['小萌新', '小能手', '小达人', '小学霸', '小明星', '超级明星'];
const XP_PER_LEVEL = 100;

function emptyMathRecords() {
  return { add10: [], add20_no: [], add20_yes: [], add50: [], add100_no: [], add100_yes: [] };
}

function kidDefaults(id) {
  const isOlder = id === 'older';
  return {
    points: 0,
    xp: 0,
    level: 1,
    pointLogs: [],
    piggy: { balance: 0, logs: [] },
    practice: {
      instrument: isOlder ? '钢琴' : '架子鼓',
      targetMin: isOlder ? 30 : 20,
      todaySec: 0,
      date: '',
      goalDate: '',
      bpm: isOlder ? 90 : 100,
      beatsPerBar: 4,
      history: {},
      songs: [],
      sheets: [],
    },
    cheer: isOlder
      ? { events: [], sessions: 0, sessionLog: [], gear: [], drills: [] }
      : null,
    mathRecords: emptyMathRecords(),
    oralAwards: { date: '', count: 0 },
    thinking: {
      cleared: { g1: 0, g2: 0, g3: 0, g4: 0, g5: 0, g6: 0 },
      wordGrade: isOlder ? 3 : 1,
      gradeRange: 6,
      words: { date: '', assigned: [], answered: {}, seen: [] },
    },
    vocab: {
      learned: [],
      weak: [],
      retry: [],
      date: '',
      queue: null,
      pos: 0,
      done: {},
      rewardDate: '',
    },
    recite: [],
    games: { lightbotCleared: [], klotski: {}, klotskiAwards: { date: '', count: 0 } },
  };
}

function buildDefaultState() {
  return {
    version: 3,
    createdAt: Date.now(),
    profiles: {
      dad: { name: '爸爸', tagline: '科技 & AI 爱好者 · 家庭大厨', avatar: '👨🏻', nick: '', photo: '' },
      mom: { name: '妈妈', tagline: 'AI 产品创业者 · 家庭总管', avatar: '👩🏻', nick: '', photo: '' },
      older: { name: '姐姐', tagline: '三年级 · 钢琴 & 啦啦操', avatar: '👧🏻', nick: '', photo: '' },
      younger: { name: '妹妹', tagline: '一年级 · 架子鼓小鼓手', avatar: '🧒🏻', nick: '', photo: '' },
    },
    playtime: {},
    puzzleBest: {},
    ui: {
      gameMode: null,
      mapRegion: 'china',
      showArchivedTodos: false,
      newsChannel: 'all',
      startupSection: 'notes',
      startupSectionByUser: {},
    },
    kids: { older: kidDefaults('older'), younger: kidDefaults('younger') },
    shop: [],
    vouchers: [],
    public: {
      trips: [],
      tripIndex: 0,
      todos: [],
      packing: [],
      wheelOptions: [],
      wheelHistory: [],
      recipes: [],
      home: { name: '成都（出发地）', lat: 30.67, lng: 104.066 },
      footprints: [],
    },
    parents: {
      newsRead: [],
      newsStarred: [],
      startupByUser: {
        dad: { notes: [], ledger: [], bookmarks: [] },
        mom: { notes: [], ledger: [], bookmarks: [] },
      },
      vault: {
        sizes: [
          { id: 'z-older', who: '姐姐', top: '', bottom: '', shoe: '' },
          { id: 'z-younger', who: '妹妹', top: '', bottom: '', shoe: '' },
        ],
        network: { ssid: '', password: '' },
        passports: [
          { id: 'pp-dad', who: '爸爸', expire: '' },
          { id: 'pp-mom', who: '妈妈', expire: '' },
          { id: 'pp-older', who: '姐姐', expire: '' },
          { id: 'pp-younger', who: '妹妹', expire: '' },
        ],
        phone: { label: '', number: '' },
        memo: '',
      },
    },
  };
}

const DEFAULT_STATE = buildDefaultState();

// 资讯列表。家里如果想放固定文章，可以在这里加条目；新安装默认是空的。
const DAILY_NEWS = [];

const LIGHTBOT_LEVELS = [
  { name: '第 1 关 · 向前走', rows: ['.....', '.....', '...*.', '.....', '.....'], start: { x: 0, y: 2, d: 1 } },
  { name: '第 2 关 · 学会转弯', rows: ['.....', '..*..', '.##..', '.##..', '.....'], start: { x: 0, y: 4, d: 0 } },
  { name: '第 3 关 · 两盏灯', rows: ['.....', '.*.*.', '.....', '.....', '.....'], start: { x: 1, y: 4, d: 0 } },
  { name: '第 4 关 · 小迷宫', rows: ['..#*.', '..#..', '.....', '.##..', '.....'], start: { x: 0, y: 0, d: 2 } },
  { name: '第 5 关 · 大挑战', rows: ['*...*', '.###.', '.....', '.###.', '*...*'], start: { x: 2, y: 2, d: 3 } },
];
const LIGHTBOT_MAX_STEPS = 30;
