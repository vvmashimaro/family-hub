'use strict';

const STORAGE_KEY = 'FAMILY_HUB_PRO_V1';
const SESSION_KEY = 'FAMILY_HUB_PRO_V1_SESSION';
const LOCK_KEY = 'FAMILY_HUB_PRO_V1_LOCK';

// 演示用测试 PIN：只写在代码里，不写入 localStorage。纯前端校验，不是真正的安全措施。
const USERS = {
  dad: { id: 'dad', name: '爸爸', role: 'parent', avatar: '👨🏻', color: '#dbeafe', pin: '123456', defaultTab: 'news' },
  mom: { id: 'mom', name: '妈妈', role: 'parent', avatar: '👩🏻', color: '#fce7f3', pin: '654321', defaultTab: 'startup' },
  jiejie: { id: 'jiejie', name: '姐姐', nick: '小满', role: 'kid', grade: 3, avatar: '👧🏻', color: '#fef3c7', pin: '111111', instrument: '钢琴', instrumentIcon: '🎹', cheer: true, defaultTab: 'practice' },
  meimei: { id: 'meimei', name: '妹妹', nick: '小禾', role: 'kid', grade: 1, avatar: '🧒🏻', color: '#dcfce7', pin: '222222', instrument: '架子鼓', instrumentIcon: '🥁', cheer: false, defaultTab: 'practice' },
};
const USER_ORDER = ['dad', 'mom', 'jiejie', 'meimei'];
const KID_IDS = ['jiejie', 'meimei'];

const MATH_LEVELS = [
  { key: 'add10', name: '10 以内加减', desc: '一年级入门', max: 10, carry: 'any' },
  { key: 'add20_no', name: '20 以内不进退位', desc: '如 12+5、17−4', max: 20, carry: 'no' },
  { key: 'add20_yes', name: '20 以内进退位', desc: '如 8+7、15−9', max: 20, carry: 'yes' },
  { key: 'add50', name: '50 以内加减', desc: '综合练习', max: 50, carry: 'any' },
  { key: 'add100_no', name: '100 以内不进退位', desc: '如 43+25、68−32', max: 100, carry: 'no' },
  { key: 'add100_yes', name: '100 以内进退位', desc: '如 47+38、72−29', max: 100, carry: 'yes' },
];
const MATH_QUESTION_COUNT = 10;

const PACK_CATS = ['证件', '衣物', '洗漱', '电子', '药品', '孩子用品', '其他'];
const NEWS_CHANNELS = [
  { key: 'all', name: '全部' },
  { key: 'agent', name: '智能体' },
  { key: 'tech', name: '科技' },
  { key: 'opensource', name: '开源' },
  { key: 'business', name: '商业' },
];
const LEVEL_TITLES = ['小萌新', '小能手', '小达人', '小学霸', '小明星', '超级明星'];
const XP_PER_LEVEL = 100;

function isoDaysFromNow(days, hour = 9) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return toLocalISO(d);
}
function dateDaysFromNow(days) {
  return isoDaysFromNow(days).slice(0, 10);
}
function toLocalISO(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function emptyMathRecords() {
  return { add10: [], add20_no: [], add20_yes: [], add50: [], add100_no: [], add100_yes: [] };
}

function kidDefaults(id) {
  const isJie = id === 'jiejie';
  const now = Date.now();
  return {
    points: isJie ? 120 : 80,
    xp: isJie ? 260 : 140,
    pointLogs: [
      { id: 'pl1-' + id, delta: 20, reason: '完成一周练习打卡', at: now - 86400000 * 2, by: 'mom' },
      { id: 'pl2-' + id, delta: 10, reason: '主动整理书包', at: now - 86400000, by: 'dad' },
    ],
    piggy: {
      balance: isJie ? 86 : 52,
      logs: [
        { id: 'pg1-' + id, amount: isJie ? 50 : 30, note: '压岁钱存入', at: now - 86400000 * 20, by: 'mom' },
        { id: 'pg2-' + id, amount: isJie ? 36 : 22, note: '零花钱结余', at: now - 86400000 * 5, by: 'dad' },
      ],
    },
    practice: {
      instrument: isJie ? '钢琴' : '架子鼓',
      targetMin: isJie ? 30 : 20,
      todaySec: 0,
      date: '',
      goalDate: '',
      bpm: isJie ? 72 : 90,
      beatsPerBar: 4,
      history: {},
      songs: isJie
        ? [
            { id: 's1', name: '小步舞曲（巴赫）', progress: 80 },
            { id: 's2', name: '致爱丽丝（片段）', progress: 45 },
            { id: 's3', name: '哈农练指法 第1条', progress: 100 },
          ]
        : [
            { id: 's1', name: '基础四分音符节奏', progress: 90 },
            { id: 's2', name: '八分音符 + 底鼓', progress: 50 },
            { id: 's3', name: '《小星星》伴奏', progress: 20 },
          ],
      sheets: [],
    },
    cheer: isJie
      ? {
          eventName: '市少儿啦啦操锦标赛',
          eventDate: isoDaysFromNow(21, 9),
          sessions: 6,
          sessionLog: [],
          gear: [
            { id: 'g1', name: '队服（上衣 + 短裙）', done: true },
            { id: 'g2', name: '白色啦啦操鞋', done: true },
            { id: 'g3', name: '花球 ×2', done: false },
            { id: 'g4', name: '发带 / 蝴蝶结', done: false },
            { id: 'g5', name: '水壶', done: false },
          ],
        }
      : null,
    mathRecords: isJie
      ? { ...emptyMathRecords(), add20_yes: [{ sec: 58, date: dateDaysFromNow(-3), mistakes: 1 }], add100_no: [{ sec: 95, date: dateDaysFromNow(-1), mistakes: 0 }] }
      : { ...emptyMathRecords(), add10: [{ sec: 72, date: dateDaysFromNow(-2), mistakes: 2 }] },
    recite: isJie
      ? [
          { id: 'r1', title: '《静夜思》李白', type: '古诗', count: 6, done: true },
          { id: 'r2', title: '《望庐山瀑布》李白', type: '古诗', count: 3, done: true },
          { id: 'r3', title: '《山行》杜牧', type: '古诗', count: 1, done: false },
          { id: 'r4', title: '三年级上册《花的学校》片段', type: '课文', count: 0, done: false },
        ]
      : [
          { id: 'r1', title: '《咏鹅》骆宾王', type: '古诗', count: 8, done: true },
          { id: 'r2', title: '《画》', type: '古诗', count: 2, done: false },
          { id: 'r3', title: '拼音字母表', type: '其他', count: 4, done: false },
        ],
    games: { lightbotCleared: [], klotski: {}, klotskiAwards: { date: '', count: 0 } },
  };
}

function buildDefaultState() {
  const now = Date.now();
  return {
    version: 1,
    createdAt: now,
    ui: {
      gameMode: null,
      mapRegion: 'china',
      showArchivedTodos: false,
      newsChannel: 'all',
      startupSection: 'notes',
    },
    kids: { jiejie: kidDefaults('jiejie'), meimei: kidDefaults('meimei') },
    shop: [
      { id: 'sh1', name: '看 30 分钟动画片', icon: '📺', cost: 30 },
      { id: 'sh2', name: '周末吃冰淇淋', icon: '🍦', cost: 40 },
      { id: 'sh3', name: '晚睡 20 分钟', icon: '🌙', cost: 50 },
      { id: 'sh4', name: '选一本新绘本', icon: '📚', cost: 80 },
      { id: 'sh5', name: '公园野餐日', icon: '🧺', cost: 150 },
      { id: 'sh6', name: '乐高小套装', icon: '🧱', cost: 300 },
    ],
    vouchers: [
      { id: 'v1', kidId: 'meimei', itemId: 'sh2', name: '周末吃冰淇淋', icon: '🍦', cost: 40, status: 'pending', createdAt: now - 3600000 * 5 },
    ],
    public: {
      trip: {
        title: '斯里兰卡寒假亲子游',
        dest: '科伦坡 → 康提 → 锡吉里耶 → 加勒',
        start: isoDaysFromNow(56, 8),
        days: 8,
        flight: '示例航班（待确认）',
        itinerary: [
          '第 1 天：抵达科伦坡，海边看日落',
          '第 2–3 天：康提佛牙寺、皇家植物园',
          '第 4 天：锡吉里耶狮子岩（早上爬，带水）',
          '第 5 天：平尼瓦拉大象孤儿院',
          '第 6–7 天：加勒古城、海边小镇看海龟',
          '第 8 天：返程',
        ],
      },
      todos: [
        { id: 't1', text: '确认斯里兰卡电子签证（ETA）', createdBy: 'dad', createdAt: now - 86400000 * 3, done: false, archived: false },
        { id: 't2', text: '预约姐姐钢琴课调课', createdBy: 'mom', createdAt: now - 86400000 * 2, done: true, doneBy: 'mom', doneAt: now - 86400000, archived: false },
        { id: 't3', text: '周六大扫除：每人负责一个房间', createdBy: 'mom', createdAt: now - 86400000, done: false, archived: false },
        { id: 't4', text: '给妹妹买新架子鼓鼓棒', createdBy: 'meimei', createdAt: now - 3600000 * 6, done: false, archived: false },
        { id: 't5', text: '交物业费', createdBy: 'dad', createdAt: now - 86400000 * 10, done: true, doneBy: 'dad', doneAt: now - 86400000 * 9, archived: true },
      ],
      packing: [
        { id: 'p1', cat: '证件', name: '护照 ×4', done: false },
        { id: 'p2', cat: '证件', name: 'ETA 电子签打印件', done: false },
        { id: 'p3', cat: '衣物', name: '短袖 / 短裤（每人 5 套）', done: false },
        { id: 'p4', cat: '衣物', name: '寺庙参观用长裤 / 披肩', done: false },
        { id: 'p5', cat: '洗漱', name: '儿童防晒霜 SPF50', done: true },
        { id: 'p6', cat: '电子', name: '英标转换插头（G 型 / D 型）', done: false },
        { id: 'p7', cat: '药品', name: '驱蚊液 + 止痒膏', done: false },
        { id: 'p8', cat: '药品', name: '晕车贴 / 退烧药', done: false },
        { id: 'p9', cat: '孩子用品', name: '绘本 + 画笔（飞机上用）', done: true },
      ],
      wheelOptions: ['火锅', '寿司', '饺子', '披萨', '妈妈做饭', '爸爸做饭'],
      wheelHistory: [],
      recipes: [
        {
          id: 'rc1', name: '番茄炒蛋', by: 'mom', icon: '🍅', time: '15 分钟', tags: '家常 · 快手',
          ingredients: ['番茄 2 个', '鸡蛋 3 个', '葱花少许', '糖 1 小勺', '盐适量'],
          steps: ['番茄切块，鸡蛋打散加少许盐', '热油炒蛋至凝固盛出', '炒番茄出汁，加糖', '倒回鸡蛋翻匀，撒葱花'],
          img: '', createdAt: now - 86400000 * 30,
        },
        {
          id: 'rc2', name: '爸爸牌可乐鸡翅', by: 'dad', icon: '🍗', time: '35 分钟', tags: '孩子最爱',
          ingredients: ['鸡翅中 10 个', '可乐 330ml', '姜片 3 片', '生抽 2 勺', '老抽 1 勺'],
          steps: ['鸡翅两面划刀，冷水下锅焯水', '煎至两面金黄', '加姜片、生抽、老抽、可乐', '中火收汁约 15 分钟'],
          img: '', createdAt: now - 86400000 * 12,
        },
        {
          id: 'rc3', name: '姐姐的水果酸奶杯', by: 'jiejie', icon: '🍓', time: '5 分钟', tags: '小厨师',
          ingredients: ['原味酸奶 1 杯', '草莓 / 蓝莓', '燕麦片'],
          steps: ['杯底铺燕麦', '倒入酸奶', '摆上水果，完成！'],
          img: '', createdAt: now - 86400000 * 4,
        },
      ],
      footprints: [
        { id: 'f1', region: 'china', name: '北京', x: 69.4, y: 38.7, date: dateDaysFromNow(-400), status: 'visited', note: '爬长城，妹妹走了一大段！', album: '', photos: [] },
        { id: 'f2', region: 'china', name: '成都', x: 50.1, y: 62.4, date: dateDaysFromNow(-300), status: 'visited', note: '看大熊猫，吃了好多兔头（爸爸吃的）。', album: '', photos: [] },
        { id: 'f3', region: 'china', name: '三亚', x: 58.6, y: 94.2, date: dateDaysFromNow(-200), status: 'visited', note: '第一次浮潜。', album: 'https://example.com/album/sanya', photos: [] },
        { id: 'f4', region: 'china', name: '西安', x: 57.7, y: 53.0, date: dateDaysFromNow(120), status: 'plan', note: '暑假计划：兵马俑 + 城墙骑车', album: '', photos: [] },
        { id: 'f5', region: 'world', name: '东京', x: 88.8, y: 34.0, date: dateDaysFromNow(-500), status: 'visited', note: '迪士尼两日。', album: '', photos: [] },
        { id: 'f6', region: 'world', name: '新加坡', x: 78.8, y: 58.2, date: dateDaysFromNow(-150), status: 'visited', note: '夜间动物园超好玩。', album: '', photos: [] },
        { id: 'f7', region: 'world', name: '斯里兰卡', x: 72.2, y: 54.3, date: dateDaysFromNow(56), status: 'plan', note: '寒假亲子游：狮子岩、大象、海龟。', album: '', photos: [] },
      ],
    },
    parents: {
      newsRead: [],
      newsStarred: [],
      startup: {
        notes: [
          { id: 'n1', text: '社区亲子烘焙课的想法：先做 3 场小规模试营，收集反馈。', at: now - 86400000 * 2, by: 'mom' },
          { id: 'n2', text: '本周目标：完成落地页 + 问卷，联系 10 位家长访谈。', at: now - 3600000 * 20, by: 'mom' },
        ],
        ledger: [
          { id: 'l1', type: 'out', amount: 299, cat: '工具订阅', note: '设计工具年费（示例）', date: dateDaysFromNow(-6) },
          { id: 'l2', type: 'in', amount: 1200, cat: '试营收入', note: '第 1 场烘焙课 8 组家庭', date: dateDaysFromNow(-3) },
          { id: 'l3', type: 'out', amount: 380, cat: '物料', note: '面粉、模具、围裙', date: dateDaysFromNow(-4) },
        ],
        bookmarks: [
          { id: 'b1', title: '示例：竞品调研表', url: 'https://example.com/research', note: '' },
          { id: 'b2', title: '示例：活动报名表', url: 'https://example.com/signup', note: '试营报名' },
        ],
      },
      vault: {
        sizes: [
          { id: 'z1', who: '爸爸', top: 'XL', bottom: '33', shoe: '43' },
          { id: 'z2', who: '妈妈', top: 'M', bottom: '27', shoe: '37' },
          { id: 'z3', who: '姐姐', top: '140', bottom: '140', shoe: '33' },
          { id: 'z4', who: '妹妹', top: '120', bottom: '120', shoe: '29' },
        ],
        network: { ssid: 'Demo-Home-WiFi', password: 'demo-wifi-password' },
        passports: [
          { id: 'pp1', who: '爸爸', expire: dateDaysFromNow(1500) },
          { id: 'pp2', who: '妈妈', expire: dateDaysFromNow(900) },
          { id: 'pp3', who: '姐姐', expire: dateDaysFromNow(150) },
          { id: 'pp4', who: '妹妹', expire: dateDaysFromNow(1200) },
        ],
        phone: { label: '物业服务电话（示例）', number: '000-000-0000' },
        memo: '这里只存放演示用的占位信息，请不要填写真实密码。',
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
