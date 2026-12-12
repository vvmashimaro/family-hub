'use strict';

const dayLabel = i => `DAY ${String(i + 1).padStart(2, '0')}`;
const routeList = document.getElementById('route-list');
const dayStack = document.getElementById('day-stack');
const checklistEl = document.getElementById('checklist');
const bookingEl = document.getElementById('booking-list');
const tipEl = document.getElementById('tip-list');
const progress = document.querySelector('.progress i');
const header = document.querySelector('.top');

routeList.innerHTML = days.map((day, i) => `
  <li>
    <a href="#day-${i + 1}">
      <em>${dayLabel(i)}</em>
      <div>
        <strong>${day.title}</strong>
        <span>${day.route}</span>
      </div>
    </a>
  </li>`).join('');

dayStack.innerHTML = days.map((day, i) => `
  <article class="day reveal" id="day-${i + 1}">
    <div class="day-media">
      <img src="../photos/${day.photo}.webp" alt="" loading="${i < 2 ? 'eager' : 'lazy'}">
      <span class="day-badge">${dayLabel(i)}</span>
    </div>
    <div class="day-copy">
      <div class="when">${day.date} · 周${day.weekday}${day.city ? ` · ${day.city}` : ''}</div>
      <h3>${day.title}</h3>
      <p class="path">${day.route}<br>${day.travel}</p>
      <ol class="timeline">${day.plan.map(([time, text]) => `
        <li><b>${time}</b><div>${text}</div></li>`).join('')}
      </ol>
      <div class="note"><strong>亲子提醒</strong>${day.note}</div>
    </div>
  </article>`).join('');

function fillList(target, list, key, prep) {
  const saved = (() => {
    try { return JSON.parse(localStorage.getItem(key)) || {}; }
    catch { return {}; }
  })();
  const status = done => prep ? (done ? '已完成' : '未开始') : (done ? '已确认' : '待预订');
  target.innerHTML = list.map((item, i) => `
    <div class="item reveal">
      <label>
        <input type="checkbox" data-key="${key}" data-index="${i}" ${saved[i] ?? item.done ? 'checked' : ''}>
        ${item.title}
        <em>${status(saved[i] ?? item.done)}</em>
      </label>
      <small>${prep ? '出发前 ' : ''}${item.when}</small>
      ${item.hotel ? `<strong class="hotel">${item.hotel}</strong>` : ''}
      <p>${item.detail}</p>
    </div>`).join('');
}

fillList(checklistEl, checklist, 'ceylon-2027-scroll:checklist', true);
fillList(bookingEl, bookings, 'ceylon-2027-scroll:bookings', false);

tipEl.innerHTML = tips.map(([title, text], i) => `
  <details class="reveal" ${i === 0 ? 'open' : ''}>
    <summary>${title}</summary>
    <p>${text}</p>
  </details>`).join('');

document.addEventListener('change', event => {
  const input = event.target.closest('input[type="checkbox"][data-key]');
  if (!input) return;
  const key = input.dataset.key;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(key)) || {}; } catch { /* ignore */ }
  saved[input.dataset.index] = input.checked;
  const prep = key.includes('checklist');
  input.parentNode.querySelector('em').textContent = prep
    ? (input.checked ? '已完成' : '未开始')
    : (input.checked ? '已确认' : '待预订');
  try { localStorage.setItem(key, JSON.stringify(saved)); }
  catch { /* storage may be disabled */ }
});

const observer = new IntersectionObserver(entries => {
  entries.forEach(entry => {
    if (entry.isIntersecting) entry.target.classList.add('inview');
  });
}, { threshold: .18, rootMargin: '0px 0px -8% 0px' });

document.querySelectorAll('.reveal, .day').forEach(el => observer.observe(el));

const sections = [...document.querySelectorAll('main section[id]')];
const navLinks = [...document.querySelectorAll('nav a')];
const sectionObserver = new IntersectionObserver(entries => {
  entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    const id = entry.target.id;
    navLinks.forEach(link => link.classList.toggle('active', link.getAttribute('href') === `#${id}`));
  });
}, { rootMargin: '-35% 0px -50% 0px', threshold: 0 });

sections.forEach(section => sectionObserver.observe(section));

function onScroll() {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const ratio = max > 0 ? window.scrollY / max : 0;
  progress.style.width = `${Math.min(100, ratio * 100)}%`;
  header.classList.toggle('scrolled', window.scrollY > 24);
}

window.addEventListener('scroll', onScroll, { passive: true });
onScroll();
