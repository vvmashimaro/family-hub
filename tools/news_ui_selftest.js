'use strict';

// 资讯页面：转义、原文链接、孩子看不到、已读和收藏。
// 不连服务器。例：node tools/news_ui_selftest.js

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'assets/parents.js'), 'utf8');
let failed = 0;

function expect(ok, label) {
  if (ok) {
    console.log('通过：' + label);
    return;
  }
  failed += 1;
  console.error('失败：' + label);
}

function boot(overrides) {
  const context = {
    console,
    URL,
    Date,
    Intl,
    Set,
    JSON,
    Math,
    String,
    Number,
    RegExp,
    Promise,
    Array,
    Object,
    session: { userId: 'dad' },
    view: { space: 'mine', tab: { mine: 'news', public: 'todos' } },
    state: {
      ui: { newsChannel: 'all' },
      parents: { newsRead: [], newsStarred: [] },
    },
    NEWS_CHANNELS: [
      { key: 'all', name: '全部' },
      { key: 'agent', name: '智能体' },
      { key: 'tech', name: '科技' },
      { key: 'opensource', name: '开源' },
      { key: 'business', name: '商业' },
    ],
    saves: 0,
    renders: 0,
    apiCalls: 0,
    apiPayload: { items: [], updatedAt: null },
    apiError: null,
  };
  context.isParent = () => context.session.userId === 'dad' || context.session.userId === 'mom';
  context.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  context.act = (name, ...args) => `data-act="${name}" data-args="${context.esc(JSON.stringify(args))}"`;
  context.save = () => { context.saves += 1; };
  context.render = () => { context.renders += 1; };
  context.toast = () => {};
  context.api = () => {
    context.apiCalls += 1;
    if (context.apiError) return Promise.reject(context.apiError);
    return Promise.resolve(context.apiPayload);
  };
  context.shanghaiToday = () => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  Object.assign(context, overrides || {});
  vm.createContext(context);
  vm.runInContext(source, context, { filename: 'parents.js' });
  return context;
}

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function sampleItem(over) {
  return Object.assign({
    id: 'ab'.repeat(16),
    channel: 'tech',
    source: '少数派',
    title: '标题"><img src=x onerror=alert(1)>',
    summary: '一段摘要',
    url: 'https://sspai.com/post/1',
    publishedAt: '2026-12-07T01:00:00Z',
  }, over || {});
}

(async () => {
  const kid = boot({ session: { userId: 'older' } });
  const kidHtml = kid.viewNews();
  expect(kidHtml.includes('只有爸爸妈妈可以看资讯'), '孩子看不到资讯');
  expect(kid.apiCalls === 0 && !kidHtml.includes('阅读原文'), '孩子的页面不会去取文章');

  const parent = boot({
    apiPayload: {
      updatedAt: '2026-12-07T00:05:00Z',
      items: [
        sampleItem(),
        sampleItem({
          id: 'cd'.repeat(16),
          channel: 'agent',
          source: 'OpenAI',
          title: '不该出现',
          url: 'javascript:alert(1)',
          publishedAt: '2026-12-06T01:00:00Z',
        }),
      ],
    },
  });
  let html = parent.viewNews();
  expect(html.includes('正在取这一个月的资讯'), '第一次打开会显示正在取');
  expect(parent.apiCalls === 1, '只向资讯接口要一次');
  await flush();
  html = parent.viewNews();
  expect(parent.apiCalls === 1, '取到之后不会反复请求');
  expect(html.includes('阅读原文') && html.includes('rel="noopener noreferrer"') && html.includes('target="_blank"'), '有阅读原文，并在新标签打开');
  expect(html.includes('href="https://sspai.com/post/1"'), '原文链接是 https');
  expect(!html.includes('<script') && !html.includes('<img') && !html.includes('javascript:'), '标题和坏链接不会变成代码');
  expect(html.includes('&lt;img') || html.includes('&quot;&gt;'), '尖括号和引号已转义');
  expect(html.includes('✓ 已读') && html.includes('☆ 收藏'), '保留已读和收藏');
  expect(html.includes('少数派') && !html.includes('不该出现'), '不安全的链接整条丢掉');
  expect(html.includes('最近更新：'), '有最近更新时间');
  expect(html.includes('智能体') && html.includes('科技'), '分类还在');

  parent.state.parents.newsRead = [sampleItem().id];
  parent.state.parents.newsStarred = [sampleItem().id];
  html = parent.viewNews();
  expect(html.includes('标为未读') && html.includes('已收藏'), '点过之后显示已读和已收藏');

  parent.setNewsChannel('agent');
  html = parent.viewNews();
  expect(html.includes('这个分类最近没有新内容'), '空分类有说明');
  expect(!html.includes('少数派'), '换分类后不显示别的文章');

  parent.setNewsChannel('all');
  html = parent.viewNews();
  expect(html.includes('全部日期') && html.includes('少数派'), '可以按日期浏览这一个月');

  const stale = boot({
    state: {
      ui: { newsChannel: 'all' },
      parents: { newsRead: ['ff'.repeat(16)], newsStarred: ['ee'.repeat(16)] },
    },
    apiPayload: { updatedAt: '2026-12-07T00:05:00Z', items: [sampleItem()] },
  });
  stale.viewNews();
  await flush();
  expect(stale.state.parents.newsRead.length === 0 && stale.state.parents.newsStarred.length === 0, '过期的已读和收藏编号会清掉');
  expect(stale.saves === 1, '清掉过期编号时才保存');

  const empty = boot({ apiPayload: { items: [], updatedAt: null } });
  empty.viewNews();
  await flush();
  html = empty.viewNews();
  expect(html.includes('还没有资讯') && html.includes('还没自动更新过'), '还没抓过时有空状态');

  const broken = boot({ apiError: new Error('暂时连不上') });
  broken.viewNews();
  await flush();
  html = broken.viewNews();
  expect(html.includes('资讯暂时没有取到') && html.includes('再试一次'), '取不到时可以再试');
  expect(broken.apiCalls === 1, '失败后不会自己不停重试');

  expect(parent.newsHref('javascript:alert(1)') === '', '页面拒绝 javascript 链接');
  expect(parent.newsHref('https://user:pass@example.com/a') === '', '页面拒绝带账号的链接');
  expect(parent.newsHref('http://[::1]/a') === '', '页面拒绝本机 IPv6');
  expect(parent.newsHref('http://127.0.0.1/a') === '', '页面拒绝本机地址');
  expect(parent.newsHref('https://example.com/a') === 'https://example.com/a', '正常的 https 链接可以打开');

  const loggedOut = boot();
  loggedOut.viewNews();
  await flush();
  loggedOut.resetNewsCache();
  expect(loggedOut.newsHref('https://example.com/a') === 'https://example.com/a', '清缓存后页面还在');
  const after = loggedOut.viewNews();
  expect(after.includes('正在取'), '退出后再进会重新取');

  if (failed > 0) {
    console.error('失败 ' + failed + ' 项');
    process.exit(1);
  }
  console.log('全部通过');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
