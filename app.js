'use strict';
const TOTAL = DATA.days.length;

// Spotify albums by Rolling Stone rank (chart order, not the order of the days).
const SPOTIFY = [
  '6qX4eoPWGteMdJMqGOwPTs', '2CNEkSE8TADXRT2AzcEt1b', '1vz94WpXDVYIEGja8cjFNa', '6YUCc2RiXcEKS9ibuZxjt0', '0ETFjACtuP2ADo6LFhL6HN',
  '2guirTSEqLizK7j9i1MTTZ', '63k57x0qOkUWEMR0dkMivh', '7nXJ5k4XgRj5OLg9m8V3zc', '4WD4pslu83FF6oMa1e19mF', '3KfWAE3Y0JDa7CNo8ovJWu',
  '3PRoXYsngSwjEQWR5PsHWR', '1x6guHfwvOGsIQgRK5v5p1', '5WndWfzGwCkHzAbQXVkg2V', '1D0PTM0bg7skufClSUOxTP', '03Mx6yaV7k4bsEmcTH8J49',
  '5sToefz0yoJSOK9jxxUcgY', '20r762YmB5HeofjMCiPMLv', '6YabPKtZAjxwyWbuO9p4ZD', '7ycBtnsMtyVbbwTfJwRjSP', '6GjwtEZcfenmOf6l18N7T7',
  '2KwkK7CQpwprFOYh0t3aRw', '2HTbQ0RHwukKVXAlTmCZP2', '4xwx0x7k6c5VuThz5qVqmV', '6QaVfG1pHYl1z15ZxkvVDW', '12n11cgnpjXKLeqrnIERoS',
  '0OeuSeP8wp8n8OuTqYb61C', '3tQd5mwBtVyxCoEo4htGAV', '2lO9yuuIDgBpSJzxTh3ai8', '1klALx0u4AavZNEvC4LrTL', '7rSZXXHHvIhF4yUFdaOCy9',
  '1weenld61qoidwYuZ1GESA', '7dK54iZuOxXFarGhXwEXfF', '7pbHoj33gMJ1rTGFwtuDvB', '5jgI8Eminx9MmLBontDWq8', '50o7kf2wLwVmOTVYJOTplm',
  '2ZytN2cY4Zjrr9ukb2rqTP', '6vdFSyhPjL4dZFkgRtToXH', '4NP1rhnsPdYpnyJP0p0k0L', '1JvXxLsm0PxlGH4LXzqMGq', '48D1hRORqJq52qsnUYZX56',
  '4l4u9e9jSbotSXNjYfOugy', '6dVIqQ8qmQ5GBnJ9shOYGE', '1p12OAWwudgMqfMzjMvl2a', '3kEtdS2pH6hKcMU9Wioob1', '1XsXHctYSQNyAd9BANCk2B',
  '6WgGWYw6XXQyLTsWt7tXky', '4X44NrhroDDaWXheAhcvYY', '2mBbV0Ad6B4ydHMZlzAY7S', '5ceB3rxgXqIRpsOvVzTG28', '69CmkikTHkGKdkrUZTtyWl',
];
const $ = id => document.getElementById(id);
const dayStart = i => new Date(2027, 0, 1 + i); // local midnight of day i
const fmt = (d, o) => d.toLocaleDateString('de-DE', o);

// Number of days revealed so far: 0 before the start, at most TOTAL.
function revealedCount(now = new Date()) {
  let n = 0;
  while (n < TOTAL && now >= dayStart(n)) n++;
  return n;
}

const cache = new Map();
function album(i) {
  if (!cache.has(i)) cache.set(i, decrypt(i));
  return cache.get(i);
}
async function decrypt(i) {
  const d = dayStart(i), p = n => String(n).padStart(2, '0');
  const date = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  const utf8 = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', utf8.encode(date), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: utf8.encode(DATA.salt), iterations: DATA.iterations },
    base, { name: 'AES-CBC', length: 256 }, false, ['decrypt']);
  const raw = Uint8Array.from(atob(DATA.days[i]), c => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: raw.slice(0, 16) }, key, raw.slice(16));
  return JSON.parse(new TextDecoder().decode(plain));
}

function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}
function image(src, alt) {
  const img = el('img', { alt, crossOrigin: 'anonymous' });
  img.onerror = () => img.remove(); // placeholder underneath stays visible
  img.src = src;
  return img;
}
function cover(a) {
  const box = el('div', { className: 'cover' }, el('div', { className: 'vinyl' }));
  if (a && a.cover) box.append(image(a.cover, `Cover: ${a.title}`));
  return box;
}

let count = -1;      // revealed days currently shown
let selected = null; // day opened from the history, null = today
let renderId = 0;

async function renderStage() {
  const id = ++renderId;
  const nodes = [];
  Notes.clear();
  const i = selected ?? (count > 0 && !finished() ? count - 1 : null);
  if (i === null) {
    const done = count > 0;
    nodes.push(cover(null),
      el('p', { className: 'title', textContent: done ? 'Alle 50 gehört' : 'Bald geht es los' }),
      el('p', { className: 'artist', textContent: done
        ? 'Das war das letzte Album. Unten findet ihr alle zum Nachhören.'
        : 'Das erste Album erscheint am 1. Januar 2027 um Mitternacht.' }));
  } else {
    let a;
    try { a = await album(i); } catch (e) {
      console.error(e);
      if (id === renderId) $('stage').replaceChildren(el('p', { textContent: 'Das Album konnte nicht geladen werden. Bitte öffne die App über den https-Link neu.' }));
      return;
    }
    if (id !== renderId) return;
    if (selected !== null) {
      nodes.push(el('button', { className: 'back', textContent: finished() ? 'Zurück zur Übersicht' : 'Zurück zum heutigen Album', onclick: () => select(null) }));
    }
    const q = encodeURIComponent(`${a.artist} ${a.title.replace(/["☮()]/g, ' ').replace(/\s+/g, ' ')}`.trim());
    const link = (label, href) => el('a', { textContent: label, href, target: '_blank', rel: 'noopener' });
    nodes.push(cover(a),
      el('p', { className: 'title', textContent: a.title }),
      el('p', { className: 'artist', textContent: a.artist }),
      el('p', { className: 'meta', textContent: `${a.year}, Platz ${a.rank} bei Rolling Stone` }),
      el('p', { className: 'meta', textContent: `Tag ${i + 1}, ${fmt(dayStart(i), { weekday: 'long', day: 'numeric', month: 'long' })}` }),
      el('nav', { className: 'links', ariaLabel: 'Album suchen bei' },
        link('Spotify', `https://open.spotify.com/album/${SPOTIFY[a.rank - 1]}`),
        link('Apple Music', `https://music.apple.com/de/search?term=${q}`),
        link('YouTube Music', `https://music.youtube.com/search?q=${q}`)),
      Notes.panel(i));
  }
  if (id === renderId) $('stage').replaceChildren(...nodes);
}

function renderGrid() {
  $('history-hint').textContent = count ? 'Tippe auf einen Tag, um das Album noch einmal zu öffnen.' : 'Hier sammeln sich die Alben, sobald sie enthüllt sind.';
  $('grid').replaceChildren(...DATA.days.map((_, i) => {
    if (i >= count) return el('li', {}, el('span', { className: 'locked', textContent: i + 1, ariaLabel: `Tag ${i + 1}, noch gesperrt`, role: 'img' }));
    const b = el('button', { type: 'button', textContent: i + 1, ariaLabel: `Tag ${i + 1}`, onclick: () => select(i) });
    if (i === selected) b.setAttribute('aria-current', 'true');
    album(i).then(a => {
      b.ariaLabel = `Tag ${i + 1}: ${a.title}, ${a.artist}`;
      if (a.cover) b.append(image(a.cover.replace('600x600', '200x200'), ''));
    }).catch(console.error);
    return el('li', {}, b);
  }));
}

function select(i) {
  selected = i;
  renderStage();
  [...$('grid').querySelectorAll('button')].forEach((b, k) => k === i ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'));
  scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

const finished = () => new Date() >= dayStart(TOTAL);
let wasFinished = false;

function tick() {
  const now = new Date(), n = revealedCount(now), f = finished();
  if (n !== count || f !== wasFinished) {
    // Do not pull the day away from somebody who is writing a note at midnight.
    const typing = document.activeElement?.tagName === 'TEXTAREA' && count > 0;
    const keep = typing ? selected ?? count - 1 : null;
    count = n; wasFinished = f; selected = keep;
    $('progress').textContent = n ? `Tag ${n} von ${TOTAL}` : `${TOTAL} Tage, ${TOTAL} Alben`;
    renderStage().then(() => {
      const note = typing && $('stage').querySelector('textarea');
      if (note) { note.focus({ preventScroll: true }); note.selectionStart = note.selectionEnd = note.value.length; }
    });
    renderGrid();
  }
  $('next').hidden = n === TOTAL;
  if (n < TOTAL) {
    const s = Math.max(0, Math.ceil((dayStart(n) - now) / 1000)), p = x => String(x).padStart(2, '0');
    const d = Math.floor(s / 86400);
    $('next-label').textContent = n ? 'Nächstes Album in' : 'Start in';
    $('countdown').textContent = (d ? `${d} ${d === 1 ? 'Tag' : 'Tage'} ` : '') + `${p(Math.floor(s / 3600) % 24)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
  }
}
tick();
Notes.start();
setInterval(tick, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });

if ('serviceWorker' in navigator) {
  // On the very first visit covers load before the worker is active: request them again so they are kept offline.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    document.querySelectorAll('img').forEach(i => fetch(i.src).catch(() => {}));
  }, { once: true });
  navigator.serviceWorker.register('sw.js').catch(console.error);
}
