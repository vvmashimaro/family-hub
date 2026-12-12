'use strict';

const $ = selector => document.querySelector(selector);
const icons = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1a7 5 0 0 1 14 0v1M16 5a3 3 0 0 1 0 6m2 3q4 1 4 6"/>',
  expand: '<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>',
  shrink: '<path d="M9 4v5H4m16 0h-5V4M4 15h5v5m6 0v-5h5"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  arrow: '<path d="M3 12h18m-7-7 7 7-7 7"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  map: '<path d="m3 5 6-3 6 3 6-3v17l-6 3-6-3-6 3zM9 2v17m6-14v17"/>',
  pin: '<path d="M20 10q0 5-8 12Q4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  bed: '<path d="M3 5v15m18 0v-8q0-2-2-2h-7v6m-9 0h18"/><circle cx="7.5" cy="11" r="2"/>',
  heart: '<path d="M12 21 4 13C-3 5 7 0 12 7c5-7 15-2 8 6Z"/>'
};
function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${icons[name]}</svg>`;
}
document.querySelectorAll('[data-icon]').forEach(el => {
  el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
});

const covers = ['印度洋日落', '海岸椰林', '加勒古堡'];
function showCover(index) {
  document.querySelectorAll('.scenery img').forEach((img, i) => img.classList.toggle('current', index === i));
  document.querySelectorAll('#slides button').forEach((button, i) => button.setAttribute('aria-pressed', index === i));
  $('#caption').innerHTML = `${icon('pin')} ${covers[index]} · Sri Lanka`;
}
document.querySelectorAll('#slides button').forEach((button, i) => button.onclick = () => showCover(i));
showCover(0);

const rail = $('.rail');
const dayLabel = i => `DAY ${String(i + 1).padStart(2, '0')}`;
rail.innerHTML = days.map((day, i) => `
  <button class="card" data-day="${i}">
    <img src="photos/${day.photo}.webp" alt="">
    <span class="day">${dayLabel(i)}</span>
    <strong>${day.title}</strong>
    <span class="date">${day.date} · 周${day.weekday}</span>
  </button>`).join('');

function updateArrows() {
  $('#back').disabled = rail.scrollLeft < 2;
  $('#forward').disabled = rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 2;
}
rail.onscroll = updateArrows;
window.addEventListener('resize', updateArrows);
updateArrows();
function moveRail(direction) {
  const step = rail.children[1].offsetLeft - rail.children[0].offsetLeft;
  rail.scrollBy({ left: direction * step * Math.max(1, Math.floor(rail.clientWidth / step) - 1) });
}
$('#back').onclick = () => moveRail(-1);
$('#forward').onclick = () => moveRail(1);

const dialog = $('dialog');
const sheet = $('.sheet');
const footer = $('footer');
let selected = 0;
let panel;
function reveal(name, html, actions = '') {
  panel = name;
  sheet.innerHTML = html;
  footer.innerHTML = actions;
  if (!dialog.open) dialog.showModal();
  else $('#close').focus({ preventScroll: true });
  sheet.scrollTop = 0;
}
function openDay(i) {
  if (!days[i]) return;
  selected = i;
  const day = days[i];
  const hotel = bookings.find(b => b.title === `${day.city}住宿`);
  reveal('day', `
    <div class="banner">
      <img src="photos/${day.photo}.webp" alt="">
      <small>${dayLabel(i)} &nbsp; / &nbsp; ${day.date} 周${day.weekday}</small>
      <h2 id="panel-title">${day.title}</h2>
    </div>
    <div class="content">
      <h3>${icon('pin')} ${day.route}</h3>
      <p>${day.travel}</p>
      <ol class="timeline">${day.plan.map(([time, text]) => `
        <li><b>${time}</b><div>${text}</div></li>`).join('')}
      </ol>
      ${hotel ? `<button class="hotel" data-open="bookings" data-hotel="${bookings.indexOf(hotel)}">${icon('bed')} ${hotel.hotel} ${icon('right')}</button>` : ''}
      <aside><h3>${icon('heart')} 亲子提醒</h3>${day.note}</aside>
      <p class="fine">时间为斯里兰卡当地时间，航班以订单为准，车程为估算。</p>
    </div>`,
    `<button class="pill" ${i ? `data-day="${i - 1}"` : 'disabled'}>${icon('left')} 上一天</button>
    <button data-open="map" class="circle" aria-label="路线地图">${icon('map')}</button>
    ${i < days.length - 1 ? `<button class="pill primary" data-day="${i + 1}">下一天 ${icon('right')}</button>`
      : '<button class="pill primary" data-open="home">回到首页</button>'}`);
}

function heading(en, title) {
  return `<div class="heading"><small>${en}</small><h2 id="panel-title">${title}</h2></div>`;
}
function openMap() {
  reveal('map', `${heading('ROUTE MAP', '路线地图')}
    <div class="content">
      <svg class="map" viewBox="0 0 390 310" role="group" aria-label="选择地点查看行程">
        <path class="island" d="M146 15l24 5 10 9 12 4 7 14 17 21 2 14 12 10-2 5 9 10 14 28 1 13 14 22 8 35-4 24-11 14-28 16-44 17-19 2-16-6-13-15-8-27-5-23-1-26-4-24-3-22 5-8-1-15 5-13-10-10 13 3 9-13 5-35 7-5 14-6-13-6-15 1z"/>
        <text class="ocean" x="204" y="140">Sri Lanka</text>
        <path class="trail" d="M130 194L124 178Q212 170 249 240Q198 277 156 274L138 250Q95 212 130 194"/>
        <g role="button" tabindex="0" data-day="0"><circle cx="124" cy="178" r="5"/><text x="93" y="167">尼甘布</text></g>
        <g role="button" tabindex="0" data-day="1"><circle cx="249" cy="240" r="5"/><text x="282" y="246">雅拉</text></g>
        <g role="button" tabindex="0" data-day="3"><circle cx="156" cy="274" r="5"/><text x="156" y="298">加勒</text></g>
        <g role="button" tabindex="0" data-day="6"><circle cx="138" cy="250" r="5"/><text x="92" y="256">希卡杜瓦</text></g>
        <g role="button" tabindex="0" data-day="8"><circle cx="130" cy="194" r="5"/><text x="65" y="200">科伦坡机场</text></g>
      </svg>
      <p class="fine">路线示意 · 2 位成人与 6 岁、8 岁的孩子同行</p>
      ${days.map((d, i) => `<button class="route" data-day="${i}"><small>${dayLabel(i)}</small>${d.route}${icon('right')}</button>`).join('')}
    </div>`);
}

// Store only local changes; the spreadsheet remains the default on another device.
function openList(name, hotelIndex) {
  const prep = name === 'checklist';
  const list = prep ? checklist : bookings;
  const key = `ceylon-2027:${name}`;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(key)) || {}; } catch { /* storage may be disabled */ }
  const status = done => prep ? (done ? '已完成' : '未开始') : (done ? '已确认' : '待预订');
  reveal(name, `${prep ? heading('TRAVEL CHECKLIST', '行前清单') : heading('RESERVATIONS', '预订确认')}
    <div class="content">
      <div class="progress"><span aria-live="polite"></span><progress max="${list.length}"></progress></div>
      <p class="fine" id="save-note">勾选可更新${prep ? '准备进度' : '确认状态'}，仅保存在本机浏览器。</p>
      ${list.map((item, i) => `
        <div class="item">
          <label><input type="checkbox" ${saved[i] ?? item.done ? 'checked' : ''}>${item.title}<em></em></label>
          <small>${prep ? '出发前 ' : ''}${item.when}</small>
          ${item.hotel ? `<strong>${item.hotel}</strong>` : ''}
          <p>${item.detail}</p>
        </div>`).join('')}
    </div>`, hotelIndex ? `<button class="pill" data-day="${selected}">${icon('left')} 返回当日行程</button>` : '');
  if (hotelIndex) {
    const hotel = sheet.querySelectorAll('.item')[hotelIndex];
    hotel.tabIndex = -1;
    hotel.focus();
    hotel.scrollIntoView({ block: 'center' });
  }
  const boxes = Array.from(sheet.querySelectorAll('input'));
  function progress() {
    const count = boxes.filter(box => box.checked).length;
    $('progress').value = count;
    $('.progress span').textContent = `${status(true)} ${count} / ${list.length}`;
  }
  boxes.forEach((box, i) => {
    const text = box.parentNode.querySelector('em');
    text.textContent = status(box.checked);
    box.onchange = () => {
      text.textContent = status(box.checked);
      saved[i] = box.checked;
      progress();
      try { localStorage.setItem(key, JSON.stringify(saved)); }
      catch { $('#save-note').textContent = '浏览器未允许保存，关闭清单后更改将丢失。'; }
    };
  });
  progress();
}

function openTips() {
  reveal('tips', `${heading('TRAVEL NOTES', '旅途贴士')}
    <div class="content">
      <p>安全判断以当天海况、天气、官方公告和现场管理要求为准。</p>
      ${tips.map(([title, text], i) => `<details ${i === 0 ? 'open' : ''}>
        <summary>${title}</summary><p>${text}</p></details>`).join('')}
      <button class="route" data-open="credits">摄影与素材来源 ${icon('right')}</button>
    </div>`);
}
function openCredits() {
  const photos = [
    ['印度洋日落', 'yellow Huang', 29512125], ['海岸椰林', 'Inna Rabotyagina', 7955122],
    ['加勒古堡', 'Shainee Fernando', 2933943], ['尼甘布帆船', 'Amod S Pallemulla', 33929221],
    ['南部公路', 'Eslam Mohammed Abdelmaksoud', 32326685], ['雅拉象群', 'Buwaneka Boralessa', 17281950],
    ['加勒街头', 'Eslam Mohammed Abdelmaksoud', 32326662], ['加勒灯塔', 'Ceylon Frames', 38143956],
    ['乌纳瓦图纳海滩', 'Atlantic Ambience', 11398745], ['希卡杜瓦海岸', 'Pradeep K Liyanage', 10256408],
    ['海龟观察示意', 'Nathan J Hilton', 17976451], ['返程示意', 'Tural Sadigli', 1212060]
  ];
  reveal('credits', `${heading('PHOTO CREDITS', '摄影与素材来源')}
    <div class="content">
      <p>照片来自 <a href="https://www.pexels.com/license/" target="_blank" rel="noopener noreferrer">Pexels</a>，经裁剪、调色和压缩。活动配图不代表实际航班、酒店或必然遇见的动物。</p>
      ${photos.map(([label, author, id]) => `<a class="route" href="https://www.pexels.com/photo/${id}/" target="_blank" rel="noopener noreferrer">${label}<small>${author} ↗</small></a>`).join('')}
      <p>字体：Bodoni Moda、Oooh Baby、DM Sans（SIL OFL）。</p>
    </div>`);
}

function toggleMenu(open) {
  $('#nav').classList.toggle('show', open);
  $('#menu').setAttribute('aria-expanded', open);
  $('#menu').innerHTML = icon(open ? 'close' : 'menu');
}
$('#close').onclick = () => dialog.close();
document.addEventListener('click', event => {
  const menuOpen = $('#nav').classList.contains('show');
  if (event.target.closest('#menu')) {
    toggleMenu(!menuOpen);
    if (!menuOpen) $('#nav button').focus();
    return;
  }
  if (menuOpen) toggleMenu(false);
  if (event.target === dialog && event.clientX < dialog.getBoundingClientRect().left) dialog.close();
  const button = event.target.closest('button, .map [data-day]');
  if (!button) return;
  const { open, day } = button.dataset;
  if (day !== undefined) openDay(Number(day));
  if (open === 'home') {
    dialog.close();
    showCover(0);
    rail.scrollTo(0, 0);
    window.scrollTo(0, 0);
  }
  if (open === 'day') openDay(selected);
  if (open === 'map') openMap();
  if (open === 'tips') openTips();
  if (open === 'credits') openCredits();
  if (open === 'checklist' || open === 'bookings') openList(open, button.dataset.hotel);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') toggleMenu(false);
  if (event.target.matches('.map [data-day]') && ['Enter', ' '].includes(event.key)) {
    event.preventDefault();
    openDay(Number(event.target.dataset.day));
  }
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
  const delta = event.key === 'ArrowRight' ? 1 : -1;
  if (!dialog.open) {
    event.preventDefault();
    moveRail(delta);
  } else if (panel === 'day') openDay(selected + delta);
});

let swipe;
sheet.addEventListener('touchstart', event => {
  swipe = event.touches.length === 1 && panel === 'day' ? event.touches[0] : null;
}, { passive: true });
sheet.addEventListener('touchend', event => {
  if (!swipe || panel !== 'day') return;
  const end = event.changedTouches[0];
  const dx = end.clientX - swipe.clientX;
  const dy = end.clientY - swipe.clientY;
  if (Math.abs(dx) > Math.max(65, Math.abs(dy) * 2)) openDay(selected - Math.sign(dx));
  swipe = null;
});

const fullscreen = $('#fullscreen');
if (!document.fullscreenEnabled) fullscreen.hidden = true;
fullscreen.onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { fullscreen.hidden = true; }
};
document.addEventListener('fullscreenchange', () => {
  fullscreen.innerHTML = icon(document.fullscreenElement ? 'shrink' : 'expand');
  fullscreen.ariaLabel = fullscreen.title = document.fullscreenElement ? '退出全屏' : '全屏';
});

// Filtered noise with a slow swell, started only on request.
const sound = $('#sound');
let audio;
if (!window.AudioContext) sound.hidden = true;
sound.onclick = () => {
  if (audio) {
    audio.close();
    audio = null;
  } else {
    audio = new AudioContext();
    const source = audio.createBufferSource();
    source.buffer = audio.createBuffer(1, audio.sampleRate * 8, audio.sampleRate);
    const samples = source.buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    const filter = audio.createBiquadFilter();
    filter.frequency.value = 740;
    const volume = audio.createGain();
    volume.gain.value = 0.18;
    const tide = audio.createOscillator();
    tide.frequency.value = 0.12;
    const swell = audio.createGain();
    swell.gain.value = 0.12;
    tide.connect(swell).connect(volume.gain);
    source.connect(filter).connect(volume).connect(audio.destination);
    source.loop = true;
    source.start();
    tide.start();
  }
  sound.setAttribute('aria-pressed', Boolean(audio));
};
