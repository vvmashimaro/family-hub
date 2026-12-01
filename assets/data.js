'use strict';

const STORAGE_KEY = 'FAMILY_HUB_PRO_V1';
const SESSION_KEY = 'FAMILY_HUB_PRO_V1_SESSION';
const LOCK_KEY = 'FAMILY_HUB_PRO_V1_LOCK';

// 角色的固定信息。显示名、简介、头像和 PIN 存在 state.profiles，可在设置里改。
// 初始 PIN 一律是 INITIAL_PIN。旧的演示 PIN 只在迁移里识别，不再作为默认值。
const INITIAL_PIN = '000000';
const RETIRED_DEMO_PINS = ['111111', '222222', '333333', '444444'];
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

function ts(date, time = '12:00') {
  return parseDemoDate(`${date}T${time}`).getTime();
}
function parseDemoDate(s) {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
}

function emptyMathRecords() {
  return { add10: [], add20_no: [], add20_yes: [], add50: [], add100_no: [], add100_yes: [] };
}

// 原版的口算纪录是全家共用的一份，这里给两个孩子各放一份相同的初始纪录。
function demoMathRecords() {
  return {
    ...emptyMathRecords(),
    add10: [68, 74, 82].map((sec) => ({ sec, date: '', mistakes: 0 })),
    add20_no: [95, 108].map((sec) => ({ sec, date: '', mistakes: 0 })),
  };
}

function kidDefaults(id) {
  const isOlder = id === 'older';
  return {
    points: isOlder ? 185 : 140,
    xp: isOlder ? 240 : 165,
    level: isOlder ? 3 : 2,
    pointLogs: [],
    piggy: {
      balance: isOlder ? 320 : 215,
      logs: isOlder
        ? [
            { id: 'pg2-older', amount: -30, note: '买手账贴纸', at: ts('2026-11-18'), by: 'dad' },
            { id: 'pg1-older', amount: 100, note: '期末数学进步奖励', at: ts('2026-11-10'), by: 'mom' },
          ]
        : [
            { id: 'pg1-younger', amount: 50, note: '架子鼓汇报演出表现超棒', at: ts('2026-11-12'), by: 'dad' },
          ],
    },
    practice: {
      instrument: isOlder ? '钢琴' : '架子鼓',
      targetMin: isOlder ? 30 : 20,
      todaySec: 0,
      date: '',
      goalDate: '',
      bpm: isOlder ? 90 : 100,
      beatsPerBar: 4,
      history: {},
      songs: isOlder
        ? [
            { id: 's1', name: '拜厄第 68 条', progress: 75 },
            { id: 's2', name: '菊次郎的夏天（简化版）', progress: 40 },
          ]
        : [
            { id: 's1', name: '基本功：单跳与复合跳', progress: 80 },
            { id: 's2', name: '孤勇者（儿童鼓谱）', progress: 50 },
          ],
      sheets: [],
    },
    cheer: isOlder
      ? {
          events: [
            { id: 'ev1', kind: 'performance', name: '冬季校园啦啦操展演', date: '2026-12-20T09:30', note: '学校礼堂' },
            { id: 'ev2', kind: 'competition', name: '区啦啦操锦标赛', date: '2027-03-15T14:00', note: '区体育馆' },
          ],
          sessions: 6,
          sessionLog: [],
          gear: [
            { id: 'g1', name: '啦啦操演出服（整套）', done: true },
            { id: 'g2', name: '双色花球一对', done: true },
            { id: 'g3', name: '蝴蝶结发饰 & 皮筋', done: false },
            { id: 'g4', name: '白色软底运动鞋 & 白袜', done: false },
          ],
          drills: [
            { id: 'dr1', name: '跳跃', count: 2 },
            { id: 'dr2', name: '转体', count: 1 },
            { id: 'dr3', name: '舞蹈动作', count: 3 },
            { id: 'dr4', name: '口号', count: 0 },
          ],
        }
      : null,
    mathRecords: demoMathRecords(),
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
    recite: isOlder
      ? [
          { id: 'r1', title: 'Unit 4 核心单词 15 个', type: '英语', count: 2, done: false },
          { id: 'r2', title: '古诗《望天门山》《饮湖上初晴后雨》', type: '语文', count: 1, done: false },
        ]
      : [
          { id: 'r1', title: '课文《江南》背诵', type: '语文', count: 3, done: false },
          { id: 'r2', title: '水果与动物单词 10 个', type: '英语', count: 1, done: false },
        ],
    games: { lightbotCleared: [], klotski: {}, klotskiAwards: { date: '', count: 0 } },
  };
}

function buildDefaultState() {
  return {
    version: 2,
    createdAt: Date.now(),
    profiles: {
      dad: { name: '爸爸', tagline: '科技 & AI 爱好者 · 家庭大厨', avatar: '👨🏻', nick: '', pin: INITIAL_PIN },
      mom: { name: '妈妈', tagline: 'AI 产品创业者 · 家庭总管', avatar: '👩🏻', nick: '', pin: INITIAL_PIN },
      older: { name: '姐姐', tagline: '三年级 · 钢琴 & 啦啦操', avatar: '👧🏻', nick: '', pin: INITIAL_PIN },
      younger: { name: '妹妹', tagline: '一年级 · 架子鼓小鼓手', avatar: '🧒🏻', nick: '', pin: INITIAL_PIN },
    },
    playtime: {},
    puzzleBest: {},
    ui: {
      gameMode: null,
      mapRegion: 'china',
      showArchivedTodos: false,
      newsChannel: 'all',
      startupSection: 'notes',
    },
    kids: { older: kidDefaults('older'), younger: kidDefaults('younger') },
    shop: [
      { id: 'sh1', name: '看 20 分钟视频', icon: '📺', cost: 40 },
      { id: 'sh2', name: '吃一顿烤肉', icon: '🥩', cost: 120 },
      { id: 'sh3', name: '吃一顿火锅', icon: '🍲', cost: 120 },
      { id: 'sh4', name: '约同学朋友出游', icon: '🎡', cost: 200 },
    ],
    vouchers: [
      { id: 'v101', kidId: 'older', itemId: 'sh1', name: '看 20 分钟视频', icon: '📺', cost: 40, status: 'pending', createdAt: ts('2026-11-28') },
    ],
    public: {
      trips: [
        {
          id: 'trip-srilanka',
          title: '斯里兰卡寒假亲子游',
          dest: '科伦坡 → 康提 → 锡吉里耶 → 加勒',
          start: '2027-01-26',
          days: 8,
          flight: '待确认',
          files: [],
          itinerary: [
            '第 1 天：抵达科伦坡，海边看日落',
            '第 2–3 天：康提佛牙寺、皇家植物园',
            '第 4 天：锡吉里耶狮子岩（早上爬，带水）',
            '第 5 天：平尼瓦拉大象孤儿院',
            '第 6–7 天：加勒古城、海边小镇看海龟',
            '第 8 天：返程',
          ],
        },
      ],
      tripIndex: 0,
      todos: [
        { id: 't1', text: '买妹妹 7A 架子鼓备用鼓棒', createdBy: '', createdAt: ts('2026-11-29', '12:04'), done: false, archived: false },
        { id: 't2', text: '周末补货：牛奶、草莓、牛肉卷', createdBy: '', createdAt: ts('2026-11-29', '12:03'), done: true, doneBy: 'dad', doneAt: ts('2026-11-29', '18:20'), archived: false },
        { id: 't3', text: '打印姐姐啦啦操报名回执单', createdBy: '', createdAt: ts('2026-11-29', '12:02'), done: false, archived: false },
        { id: 't4', text: '预约寒假出行签证材料', createdBy: '', createdAt: ts('2026-11-29', '12:01'), done: true, doneBy: 'mom', doneAt: ts('2026-11-25', '10:15'), archived: true },
      ],
      packing: [
        { id: 'p1', cat: '证件钱物', name: '全家人护照原件 + 复印件', done: true, doneBy: 'mom' },
        { id: 'p2', cat: '姐妹衣物', name: '泳衣、防晒服、沙滩鞋（2套）', done: false },
        { id: 'p3', cat: '电子设备', name: '充电宝、多口充电头、转换插头', done: true, doneBy: 'dad' },
        { id: 'p4', cat: '常用药品', name: '防蚊喷雾、创可贴、退烧贴', done: false },
      ],
      wheelOptions: ['海底捞火锅', '韩式炭火烤肉', '城市公园骑行', '自然博物馆', '家里自制披萨', '周边温泉酒店'],
      wheelHistory: [],
      recipes: [
        {
          id: 'rc1', name: '番茄牛腩煲', by: 'dad', icon: '🍲', time: '', tags: '热菜',
          ingredients: ['牛腩500g', '番茄3个', '土豆1个', '姜片', '冰糖'],
          steps: ['牛腩冷水下锅焯水去沫', '番茄去皮炒出沙，下牛腩翻炒', '加开水炖煮 50 分钟，最后放土豆炖 15 分钟收汁'],
          img: '', createdAt: ts('2026-11-03'),
        },
        {
          id: 'rc2', name: '蒜蓉黄油大虾', by: 'dad', icon: '🦐', time: '', tags: '海鲜',
          ingredients: ['黑虎虾12只', '黄油20g', '蒜末半碗', '欧芹碎'],
          steps: ['虾开背去虾线擦干水分', '小火融化黄油爆香蒜末', '放入大虾两面煎红，撒少许海盐和欧芹碎出锅'],
          img: '', createdAt: ts('2026-11-02'),
        },
        {
          id: 'rc3', name: '鸡蛋蔬菜厚蛋烧', by: 'mom', icon: '🍳', time: '', tags: '早餐',
          ingredients: ['鸡蛋3个', '胡萝卜丁', '葱花', '牛奶2勺'],
          steps: ['所有食材打散加少许盐', '玉子烧锅刷薄油，分三次倒入蛋液卷起切块'],
          img: '', createdAt: ts('2026-11-01'),
        },
      ],
      // 家的位置。旧存档若没有这一项，迁移时补成成都。
      home: { name: '成都（出发地）', lat: 30.67, lng: 104.066 },
      footprints: [
        { id: 'f2', region: 'china', name: '三亚市 · 海南', x: 58.6, y: 94.2, lat: 18.26, lng: 109.50, date: '2025-01', status: 'visited', note: '姐妹俩第一次挖沙看海', album: 'https://pan.baidu.com/', photos: [] },
        { id: 'f3', region: 'china', name: '北京市', x: 69.4, y: 38.7, lat: 39.907, lng: 116.416, date: '2025-10', status: 'visited', note: '故宫 + 自然博物馆深度游', album: '', photos: [] },
        { id: 'f4', region: 'world', name: '巴塞罗那 · 西班牙', x: 50.6, y: 30.0, lat: 41.40, lng: 2.16, date: '2026-08', status: 'visited', note: '高迪建筑、美术馆与地中海海滩', album: 'https://photos.google.com/', photos: [] },
        { id: 'f5', region: 'world', name: '清迈 · 泰国', x: 77.5, y: 45.9, lat: 18.822, lng: 99.0, date: '2026-07', status: 'visited', note: '姐妹俩的暑期夏令营时光', album: '', photos: [] },
        { id: 'f6', region: 'world', name: '阿德莱德 · 澳大利亚', x: 88.5, y: 83.8, lat: -34.996, lng: 138.6, date: '2026-02', status: 'visited', note: '南澳自驾、袋鼠岛与海边垂钓', album: '', photos: [] },
      ],
    },
    parents: {
      newsRead: [],
      newsStarred: [],
      // 爸爸和妈妈的创业记录完全分开。演示账本原本就是妈妈的小本本，所以放在 mom 名下。
      startupByUser: {
        dad: { notes: [], ledger: [], bookmarks: [] },
        mom: {
          notes: [
            { id: 'n1', text: 'AI 垂直产品 MVP 验证想法\n先做单点高频痛点，利用轻量化 Agent 工作流跑通付费闭环，不要一上来铺大平台。', at: ts('2026-11-29'), by: 'mom' },
            { id: 'n2', text: '用户访谈记录要点\n目标用户最在意输出结果的稳定性与一键导出格式，而不是花哨的对话界面。', at: ts('2026-11-27'), by: 'mom' },
          ],
          ledger: [
            { id: 'l1', type: 'out', amount: 145, cat: '', note: 'API Token 月度充值', date: '2026-11-26' },
            { id: 'l2', type: 'out', amount: 88, cat: '', note: '云服务器与域名续费', date: '2026-11-20' },
            { id: 'l3', type: 'in', amount: 1200, cat: '', note: '种子用户内测订阅收入', date: '2026-11-28' },
          ],
          bookmarks: [
            { id: 'b1', title: 'Linear', url: 'https://linear.app', note: '交互标杆 · 极简高效的任务流与快捷键设计' },
            { id: 'b2', title: 'Dify.ai', url: 'https://dify.ai', note: 'Agent 平台 · 可视化工作流编排参考' },
            { id: 'b3', title: 'Product Hunt', url: 'https://www.producthunt.com', note: '每日灵感 · 追踪最新海外 AI 独立产品' },
          ],
        },
      },
      vault: {
        sizes: [
          { id: 'z1', who: '姐姐', top: '135cm', bottom: '', shoe: '33码' },
          { id: 'z2', who: '妹妹', top: '120cm', bottom: '', shoe: '29码' },
        ],
        network: { ssid: '客厅主 Wi-Fi（示例）', password: 'demo-wifi-password' },
        passports: [
          { id: 'pp1', who: '爸爸', expire: '2031-01-01' },
          { id: 'pp2', who: '妈妈', expire: '2031-01-01' },
          { id: 'pp3', who: '姐姐', expire: '2031-01-01' },
          { id: 'pp4', who: '妹妹', expire: '2031-01-01' },
        ],
        phone: { label: '小区物业 24h 管家（示例）', number: '000-000-0000' },
        memo: '全家护照有效期：均在 2030 年后（安全）。\n这里只存放演示用的占位信息，请不要填写真实密码。',
      },
    },
  };
}

const DEFAULT_STATE = buildDefaultState();

// 示例资讯：用于演示筛选功能的虚构摘要，不代表真实新闻报道。
const DAILY_NEWS = [
  { id: 'n01', channel: 'agent', title: '多智能体协作从 Demo 走向生产：常见的五个工程坑', summary: '任务拆分粒度、工具调用超时、上下文膨胀、结果校验和成本监控，是团队落地时最常踩的坑。', source: '示例 · 技术周刊', mins: 6 },
  { id: 'n02', channel: 'agent', title: '让 AI 助手学会"先问清楚再动手"', summary: '在执行长任务前加入澄清步骤，可显著减少返工；但追问过多也会降低体验，需要平衡。', source: '示例 · 产品观察', mins: 4 },
  { id: 'n03', channel: 'agent', title: '家庭场景的智能体：日程、采购、作业提醒怎么做才不打扰', summary: '提醒频率、静默时段与家庭成员权限是设计关键。', source: '示例 · 设计笔记', mins: 5 },
  { id: 'n04', channel: 'tech', title: '端侧小模型在手机上的能耗实测思路', summary: '对比不同量化精度下的响应时间与电量消耗，给出测试方法而非结论。', source: '示例 · 评测实验室', mins: 7 },
  { id: 'n05', channel: 'tech', title: 'PWA 离线缓存：Service Worker 的三种缓存策略', summary: 'Cache First、Network First 与 Stale-While-Revalidate 的适用场景对比。', source: '示例 · 前端札记', mins: 5 },
  { id: 'n06', channel: 'tech', title: '浏览器本地存储容量与图片压缩实践', summary: 'localStorage 通常只有数 MB，存图片前先用 Canvas 压缩为 JPEG 更稳妥。', source: '示例 · 前端札记', mins: 4 },
  { id: 'n07', channel: 'opensource', title: '给开源项目写第一份贡献指南', summary: '从 Issue 模板、本地开发说明到行为准则，一份清晰的 CONTRIBUTING 能降低新人门槛。', source: '示例 · 开源社区', mins: 5 },
  { id: 'n08', channel: 'opensource', title: '如何挑选适合孩子学编程的开源工具', summary: '可视化积木、即时反馈和离线可用，是低年级孩子最需要的三个特点。', source: '示例 · 教育科技', mins: 6 },
  { id: 'n09', channel: 'opensource', title: '许可证速查：MIT、Apache-2.0、GPL 的主要区别', summary: '用一张表理解署名、专利授权与传染性条款的差异。', source: '示例 · 开源社区', mins: 3 },
  { id: 'n10', channel: 'business', title: '小团队的现金流表：每周 15 分钟就够', summary: '把收入、固定支出、可变支出分开记，每周复盘一次，比月底突击更有效。', source: '示例 · 创业手册', mins: 4 },
  { id: 'n11', channel: 'business', title: '社区型小生意的冷启动：先做 10 个真实用户', summary: '口碑与复购比投放更重要，先验证需求再扩大规模。', source: '示例 · 创业手册', mins: 5 },
  { id: 'n12', channel: 'business', title: '订阅制定价的三个常见误区', summary: '定价过低、档位过多、忽视年付折扣，都会影响长期收入。', source: '示例 · 商业观察', mins: 4 },
];

const LIGHTBOT_LEVELS = [
  { name: '第 1 关 · 向前走', rows: ['.....', '.....', '...*.', '.....', '.....'], start: { x: 0, y: 2, d: 1 } },
  { name: '第 2 关 · 学会转弯', rows: ['.....', '..*..', '.##..', '.##..', '.....'], start: { x: 0, y: 4, d: 0 } },
  { name: '第 3 关 · 两盏灯', rows: ['.....', '.*.*.', '.....', '.....', '.....'], start: { x: 1, y: 4, d: 0 } },
  { name: '第 4 关 · 小迷宫', rows: ['..#*.', '..#..', '.....', '.##..', '.....'], start: { x: 0, y: 0, d: 2 } },
  { name: '第 5 关 · 大挑战', rows: ['*...*', '.###.', '.....', '.###.', '*...*'], start: { x: 2, y: 2, d: 3 } },
];
const LIGHTBOT_MAX_STEPS = 30;
