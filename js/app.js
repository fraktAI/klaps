import { APP_NAME, DATA_URL } from '../app-config.js';
import * as push from './push.js';
import { buildIcs } from './ics.js';
import { tagKey, eventLabel, todayISO, daysBetween, plDays } from './util.js';

/* ---------- pomocnicze ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s = '') => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l');
const LS = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* brak miejsca / tryb prywatny */ } },
};

const dtf = (o) => new Intl.DateTimeFormat('pl-PL', { timeZone: 'UTC', ...o });
const F = {
  wd: dtf({ weekday: 'long' }), wds: dtf({ weekday: 'short' }), day: dtf({ day: 'numeric' }),
  month: dtf({ month: 'long', year: 'numeric' }), full: dtf({ day: 'numeric', month: 'long' }), dm: dtf({ day: 'numeric', month: 'short' }),
};
const at = (iso) => new Date(`${iso}T12:00:00Z`);
const IMG = 'https://image.tmdb.org/t/p/';

const PROVIDER_COLORS = {
  'Netflix': '#e50914', 'HBO Max': '#8b5cf6', 'Disney+': '#3b82f6', 'Prime Video': '#00a8e1', 'SkyShowtime': '#ffc247',
  'Apple TV+': '#b8c0c4', 'Canal+': '#f4f4f4', 'Player': '#ff4d2e', 'Polsat Box Go': '#ff9a1f', 'TVP VOD': '#4f8df0',
};
const hue = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const provColor = (p) => PROVIDER_COLORS[p] || `hsl(${hue(p)} 70% 60%)`;

const ICON = {
  cal: '<path d="M7 3v3M17 3v3M4.5 9.5h15M6 5h12a1.5 1.5 0 0 1 1.5 1.5v12A1.5 1.5 0 0 1 18 20H6a1.5 1.5 0 0 1-1.5-1.5v-12A1.5 1.5 0 0 1 6 5z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  bookmark: '<path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4.2L6 20V5a1 1 0 0 1 1-1z"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
  bell: '<path d="M6 17.5V11a6 6 0 1 1 12 0v6.5l1.5 1.5h-15L6 17.5zM10 21.5h4"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
};
const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;

/* ---------- stan ---------- */
const TABS = [
  { id: 'upcoming', label: 'Premiery', icon: 'cal' },
  { id: 'search', label: 'Szukaj', icon: 'search' },
  { id: 'mine', label: 'Moje', icon: 'bookmark' },
  { id: 'settings', label: 'Ustawienia', icon: 'sliders' },
];
const state = { country: LS.get('klaps.country', 'all'), mkind: 'all', when: LS.get('klaps.when', 'upcoming'), channel: LS.get('klaps.channel', 'all'), f: { kind: 'all', country: 'all', year: 'all', genre: 'all', providers: [] }, catalog: null, items: [], byKey: new Map(), tab: 'upcoming', provider: 'all', mine: false, q: '', error: false, openedInApp: false, rendered: false };
let follows = LS.get('klaps.follows', {});
const isCinema = (ev) => ev.type === 'kino';
const CHANNELS = [['all', 'Wszystko'], ['vod', 'VOD'], ['kino', 'Kino']];
let savedViews = LS.get('klaps.views', []);
let installPrompt = null;

/* ---------- dane ---------- */
async function load(force = false) {
  state.error = false;
  try {
    const res = await fetch(DATA_URL, { cache: force ? 'reload' : 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    const cat = await res.json();
    state.catalog = cat;
    state.items = cat.items || [];
    state.byKey = new Map(state.items.map((i) => [i.key, i]));
    // odśwież migawki obserwowanych (tytuł/plakat mogły się zmienić)
    let changed = false;
    for (const [k, f] of Object.entries(follows)) {
      const it = state.byKey.get(k);
      if (it && (f.title !== it.title || f.poster !== (it.poster || null))) { follows[k] = { ...f, title: it.title, poster: it.poster || null }; changed = true; }
    }
    if (changed) LS.set('klaps.follows', follows);
  } catch (e) {
    console.warn('Dane:', e);
    state.error = true;
  }
}

function allRows(past = false) {
  const today = todayISO();
  const out = [];
  for (const it of state.items) for (const ev of it.events || []) if (past ? ev.date < today : ev.date >= today) out.push({ it, ev });
  const dir = past ? -1 : 1;
  out.sort((a, b) => dir * a.ev.date.localeCompare(b.ev.date) || a.it.title.localeCompare(b.it.title, 'pl'));
  return out;
}
const feedUrl = (name) => `webcal://${location.host}${new URL('./', location.href).pathname}ics/${name}.ics`;
const fmtDate = (d) => (d.slice(0, 4) === todayISO().slice(0, 4) ? F.dm.format(at(d)) : `${F.dm.format(at(d))} ${d.slice(0, 4)}`);
const snapItem = (key, f) => ({ key, kind: f.kind, id: f.id, title: f.title, poster: f.poster || undefined, providers: [], events: [], genres: [] });
const lastEvent = (it) => [...(it.events || [])].reverse().find((e) => e.date < todayISO());
const nextEvent = (it) => (it.events || []).find((e) => e.date >= todayISO());
const isFollowed = (key) => Boolean(follows[key]);

/* ---------- fragmenty UI ---------- */
function posterHtml(it, size = 'w342') {
  const title = it.title || '?';
  const ini = title.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return `<div class="poster" style="--h:${hue(title)}"><span>${esc(ini)}</span>${it.poster ? `<img src="${IMG}${size}${it.poster}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}</div>`;
}

function chipsHtml(it, ev) {
  if (ev?.type === 'kino') return '<span class="chip dim">Kino</span>';
  if (it.providers?.length) {
    return it.providers.slice(0, 3).map((p) => `<span class="chip"><i style="background:${provColor(p)}"></i>${esc(p)}</span>`).join('');
  }
  if (it.network) return `<span class="chip dim">${esc(it.network)}</span>`;
  return `<span class="chip dim">${it.kind === 'movie' ? 'Platforma nieznana' : 'Brak danych o serwisie'}</span>`;
}

const bellHtml = (key, title) => {
  const on = isFollowed(key);
  return `<button class="bell" data-follow="${key}" aria-pressed="${on}" aria-label="${on ? 'Przestań obserwować' : 'Obserwuj'}: ${esc(title)}">${svg('bell')}</button>`;
};

function epLine(ev) {
  const label = `<b>${esc(eventLabel(ev))}</b>`;
  return ev.name ? `${label} · ${esc(ev.name)}` : label;
}

function cardHtml({ it, ev }) {
  return `<article class="card">
    <button class="card-main" data-open="${it.key}">
      ${posterHtml(it)}
      <div class="meta"><h3>${esc(it.title)}</h3><p class="ep">${epLine(ev)}</p><div class="chips">${chipsHtml(it, ev)}</div></div>
    </button>
    ${bellHtml(it.key, it.title)}
  </article>`;
}

function tileHtml(it) {
  const ev = nextEvent(it);
  const le = ev ? null : lastEvent(it);
  const sub = ev ? `${F.dm.format(at(ev.date))} · ${eventLabel(ev)}` : le ? `Było ${F.dm.format(at(le.date))}` : it.year || '';
  return `<div class="tile">
    <button class="tile-main" data-open="${it.key}">${posterHtml(it, 'w342')}<h3>${esc(it.title)}</h3><p class="ep">${esc(sub)}</p></button>
    ${bellHtml(it.key, it.title)}
  </div>`;
}

function countdown(date) {
  const n = daysBetween(todayISO(), date);
  if (n <= 0) return { big: 'Dziś', small: '' };
  if (n === 1) return { big: 'Jutro', small: '' };
  return { big: String(n), small: 'dni' };
}

function heroHtml(row, mine) {
  const { it, ev } = row;
  const c = countdown(ev.date);
  const img = it.backdrop ? `<img src="${IMG}w780${it.backdrop}" alt="" decoding="async" onerror="this.remove()">` : (it.poster ? `<img src="${IMG}w500${it.poster}" alt="" decoding="async" onerror="this.remove()" style="object-position:top">` : '');
  return `<section class="next" style="--h:${hue(it.title)}">
    ${img}
    <div class="next-top"><span class="next-kicker">${mine ? 'Twoja następna premiera' : 'Najbliższa premiera'}</span>
      <div class="count"><b>${c.big}</b>${c.small ? `<span>${c.small}</span>` : ''}</div></div>
    <h2>${esc(it.title)}</h2>
    <p class="ep" style="color:rgba(255,255,255,.85)">${epLine(ev)}</p>
    <div class="chips">${chipsHtml(it, ev)}</div>
    <button class="open" data-open="${it.key}" aria-label="Szczegóły: ${esc(it.title)}"></button>
    ${bellHtml(it.key, it.title)}
  </section>`;
}

/* ---------- widoki ---------- */
function providerCounts() {
  const m = new Map();
  for (const it of state.items) if ((it.events || []).some((e) => e.date >= todayISO() && !isCinema(e))) for (const p of it.providers || []) m.set(p, (m.get(p) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 9).map(([p]) => p);
}

function viewUpcoming() {
  const today = todayISO();
  const past = state.when === 'past';
  let rows = allRows(past);
  if (state.mine) rows = rows.filter((r) => isFollowed(r.it.key));
  const countryOpts = (() => { const m = new Map(); for (const r of rows) for (const c of r.it.countries || []) m.set(c, (m.get(c) || 0) + 1); const rest = [...m.entries()].filter(([c]) => c !== 'PL').sort((a, b) => b[1] - a[1]).slice(0, 14).map(([c]) => c); return [...(m.has('PL') ? ['PL'] : []), ...rest]; })();
  if (state.country !== 'all') rows = rows.filter((r) => r.it.countries?.includes(state.country));
  if (state.channel === 'kino') rows = rows.filter((r) => isCinema(r.ev));
  else if (state.channel === 'vod') rows = rows.filter((r) => !isCinema(r.ev));
  if (state.provider !== 'all' && state.channel !== 'kino') rows = rows.filter((r) => r.it.providers?.includes(state.provider));

  const pills = providerCounts().map((p) => `<button class="pill" data-provider="${esc(p)}" aria-pressed="${state.provider === p}"><i style="background:${provColor(p)}"></i>${esc(p)}</button>`).join('');
  const head = `<header class="page-head"><div><h1>Premiery</h1><p class="sub">${esc(F.wd.format(at(today)))}, ${esc(F.full.format(at(today)))}</p></div></header>
    ${state.catalog.sample ? '<p class="banner">To dane przykładowe. Prawdziwe pojawią się po pierwszym uruchomieniu Action w repozytorium.</p>' : ''}
    <div class="seg seg-full" role="group" aria-label="Kiedy">${[['upcoming', 'Nadchodzące'], ['past', 'Już po premierze']].map(([id, l]) => `<button data-when="${id}" aria-pressed="${state.when === id}">${l}</button>`).join('')}</div>
    <div class="seg seg-full" role="group" aria-label="Gdzie premiera">${CHANNELS.map(([id, l]) => `<button data-channel="${id}" aria-pressed="${state.channel === id}">${l}</button>`).join('')}</div>
    <div class="filters" role="group" aria-label="Filtry">
      <button class="pill" data-mine aria-pressed="${state.mine}">Tylko obserwowane</button>
      <button class="pill" data-pl aria-pressed="${state.country === 'PL'}">Tylko polskie</button>
      <label class="pill pill-sel">Kraj <select data-ucountry aria-label="Kraj produkcji"><option value="all">Wszystkie</option>${[...new Set([...countryOpts, ...(state.country !== 'all' ? [state.country] : [])])].map((c) => `<option value="${esc(c)}" ${state.country === c ? 'selected' : ''}>${esc(countryName(c))}</option>`).join('')}</select></label>${state.channel === 'kino' ? '' : `<span class="pill-sep"></span>
      <button class="pill" data-provider="all" aria-pressed="${state.provider === 'all'}">Wszystkie serwisy</button>${pills}`}
    </div>`;

  if (!rows.length) {
    const msg = state.mine
      ? [past ? 'Brak premier z tego okresu' : 'Nic nie czeka na premierę', past ? 'Żaden z obserwowanych tytułów nie miał premiery od początku danych.' : 'Żaden z obserwowanych tytułów nie ma zapowiedzianego odcinka. Znajdź serial i włącz dzwonek.']
      : [state.channel === 'kino' ? 'Brak premier kinowych' : past ? 'Brak minionych premier w tym filtrze' : 'Brak premier w tym filtrze', 'Zmień filtry albo pokaż wszystkie tytuły.'];
    return `<section class="page enter">${head}<div class="empty"><h2>${msg[0]}</h2><p>${msg[1]}</p>${state.mine ? '<button class="btn" data-go="search">Szukaj seriali</button>' : '<button class="btn ghost" data-reset>Wyczyść filtry</button>'}</div></section>`;
  }

  const hero = rows.find((r) => isFollowed(r.it.key));
  const heroRow = hero || rows[0];
  const groups = new Map();
  for (const r of rows.slice(0, past ? 400 : 160)) { if (!groups.has(r.ev.date)) groups.set(r.ev.date, []); groups.get(r.ev.date).push(r); }

  let lastMonth = '';
  const days = [...groups.entries()].map(([date, list]) => {
    const n = daysBetween(today, date);
    const month = F.month.format(at(date));
    const mh = month !== lastMonth && (past || n > 0) ? `<p class="month">${esc(month)}</p>` : '';
    lastMonth = past || n > 0 ? month : F.month.format(at(today));
    const isToday = date === today;
    const wd = isToday ? 'dziś' : n === 1 ? 'jutro' : n === -1 ? 'wczoraj' : F.wds.format(at(date)).replace('.', '');
    return `${mh}<section class="day${isToday ? ' today' : ''}" aria-label="${esc(F.wd.format(at(date)))}, ${esc(F.full.format(at(date)))}">
      <div class="day-rail"><div><div class="day-num">${F.day.format(at(date))}</div><div class="day-wd">${esc(wd)}</div></div></div>
      <div class="day-list">${list.map(cardHtml).join('')}</div></section>`;
  }).join('');

  return `<section class="page enter">${head}${past ? '' : heroHtml(heroRow, Boolean(hero))}${days}</section>`;
}

function viewSearch() {
  return `<section class="page enter"><header class="page-head"><div><h1>Szukaj</h1><p class="sub">${state.items.length} tytułów w katalogu</p></div></header>
    <label class="search">${svg('search')}<input id="q" type="search" inputmode="search" enterkeyhint="search" placeholder="Tytuł serialu lub filmu" autocomplete="off" value="${esc(state.q)}" aria-label="Szukaj tytułu"></label>
    <div id="saved"></div><div id="filters"></div><div id="results"></div>
    <p class="hint">Nie ma tytułu? <a href="${esc(catalogEditUrl())}" target="_blank" rel="noopener">Dodaj go do katalogu</a> — po zapisie dane odświeżą się automatycznie.</p></section>`;
}

const regionNames = new Intl.DisplayNames('pl', { type: 'region' });
const countryName = (c) => { try { return regionNames.of(c) || c; } catch { return c; } };
const filtersActive = () => { const f = state.f; return f.kind !== 'all' || f.country !== 'all' || f.year !== 'all' || f.genre !== 'all' || f.providers.length > 0; };

function facets() {
  const rank = (arr) => { const m = new Map(); for (const x of arr) m.set(x, (m.get(x) || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]); };
  let countries = rank(state.items.flatMap((i) => i.countries || [])).slice(0, 15);
  if (!countries.includes('PL') && state.items.some((i) => i.countries?.includes('PL'))) countries.unshift('PL');
  countries = ['PL', ...countries.filter((c) => c !== 'PL')].filter((c, i) => c !== 'PL' || i === 0).filter((c) => c !== 'PL' || state.items.some((i) => i.countries?.includes('PL')));
  return {
    countries,
    years: [...new Set(state.items.map((i) => i.year).filter(Boolean))].sort().reverse().slice(0, 15),
    genres: rank(state.items.flatMap((i) => i.genres || [])).slice(0, 18),
    providers: rank(state.items.flatMap((i) => i.providers || [])).slice(0, 12),
  };
}

function matchFilters(it) {
  const f = state.f;
  if (f.kind !== 'all' && it.kind !== f.kind) return false;
  if (f.country !== 'all' && !(it.countries || []).includes(f.country)) return false;
  if (f.year !== 'all' && it.year !== f.year) return false;
  if (f.genre !== 'all' && !(it.genres || []).includes(f.genre)) return false;
  if (f.providers.length && !f.providers.some((p) => it.providers?.includes(p))) return false;
  return true;
}

function viewName(f) {
  const parts = [];
  if (f.kind !== 'all') parts.push(f.kind === 'movie' ? 'Filmy' : 'Seriale');
  if (f.country !== 'all') parts.push(countryName(f.country));
  if (f.year !== 'all') parts.push(f.year);
  if (f.genre !== 'all') parts.push(f.genre);
  if (f.providers.length) parts.push(f.providers.join(' + '));
  return parts.join(', ') || 'Wszystko';
}

function renderFilters() {
  const el = $('#filters');
  if (!el) return;
  const fa = facets();
  const f = state.f;
  const sel = (key, label, opts, fmt = (x) => x) => `<label class="sel"><span>${label}</span><select data-fsel="${key}"><option value="all">Wszystkie</option>${opts.map((o) => `<option value="${esc(o)}" ${f[key] === o ? 'selected' : ''}>${esc(fmt(o))}</option>`).join('')}</select></label>`;
  const kinds = [['all', 'Wszystko'], ['movie', 'Filmy'], ['tv', 'Seriale']];
  el.innerHTML = `<div class="fpanel">
    <div class="seg" role="group" aria-label="Rodzaj">${kinds.map(([id, l]) => `<button data-kind="${id}" aria-pressed="${f.kind === id}">${l}</button>`).join('')}</div>
    <div class="selrow">${sel('country', 'Kraj produkcji', fa.countries, countryName)}${sel('year', 'Rok', fa.years)}${sel('genre', 'Gatunek', fa.genres)}</div>
    <div class="filters" role="group" aria-label="Serwisy">${fa.providers.map((p) => `<button class="pill" data-fprov="${esc(p)}" aria-pressed="${f.providers.includes(p)}"><i style="background:${provColor(p)}"></i>${esc(p)}</button>`).join('')}</div>
    ${filtersActive() ? '<div class="frow"><button class="btn ghost sm" data-fclear>Wyczyść filtry</button><button class="btn ghost sm" data-fsave>Zapisz widok</button></div>' : ''}
  </div>`;
  const sv = $('#saved');
  if (sv) sv.innerHTML = savedViews.length
    ? `<h2 class="h2">Zapisane widoki</h2><div class="views">${savedViews.map((v, i) => `<span class="vchip"><button data-view="${i}">${esc(v.name)}</button><button data-viewdel="${i}" aria-label="Usuń widok ${esc(v.name)}">${svg('close')}</button></span>`).join('')}</div>`
    : '';
}

function renderResults() {
  const el = $('#results');
  if (!el) return;
  const q = norm(state.q.trim());
  const active = filtersActive();
  let list;
  let title;
  if (!q && !active) {
    list = state.items.filter((i) => nextEvent(i)).sort((a, b) => nextEvent(a).date.localeCompare(nextEvent(b).date)).slice(0, 30);
    title = 'Wkrótce w serwisach';
  } else {
    const parts = q ? q.split(/\s+/) : [];
    const all = state.items
      .filter(matchFilters)
      .filter((i) => { const h = norm(`${i.title} ${i.original || ''}`); return parts.every((p) => h.includes(p)); })
      .sort((a, b) => Number(Boolean(nextEvent(b))) - Number(Boolean(nextEvent(a))) || a.title.localeCompare(b.title, 'pl'));
    list = all.slice(0, 120);
    title = `Wyniki (${all.length})`;
  }
  el.innerHTML = list.length
    ? `<h2 class="h2">${title}</h2><div class="grid">${list.map(tileHtml).join('')}</div>`
    : `<div class="empty"><h2>Nic nie znaleziono</h2><p>${active ? 'Poluzuj filtry albo zmień frazę.' : 'Sprawdź pisownię albo dodaj ten tytuł do katalogu — link jest poniżej.'}</p>${active ? '<button class="btn ghost" data-fclear>Wyczyść filtry</button>' : ''}</div>`;
}

function viewMine() {
  const entries = Object.entries(follows).map(([key, f]) => ({ key, f, it: state.byKey.get(key) }));
  const head = `<header class="page-head"><div><h1>Moje</h1><p class="sub">${entries.length ? `Obserwujesz ${entries.length}` : 'Tytuły z włączonym dzwonkiem'}</p></div></header>`;
  if (!entries.length) {
    return `<section class="page enter">${head}<div class="empty"><h2>Jeszcze nic nie obserwujesz</h2><p>Włącz dzwonek przy serialu, a dostaniesz powiadomienie w dniu premiery odcinka.</p><button class="btn" data-go="search">Szukaj seriali</button></div></section>`;
  }
  const kinds = new Set(entries.map((e) => e.f.kind));
  const kindSeg = kinds.size > 1
    ? `<div class="seg seg-full" role="group" aria-label="Rodzaj">${[['all', 'Wszystko'], ['tv', 'Seriale'], ['movie', 'Filmy']].map(([id, l]) => `<button data-mkind="${id}" aria-pressed="${state.mkind === id}">${l}</button>`).join('')}</div>`
    : '';
  const rows = entries
    .filter((e) => state.mkind === 'all' || e.f.kind === state.mkind)
    .map(({ key, f, it }) => ({ key, item: it || snapItem(key, f), missing: !it, next: it && nextEvent(it), last: it && lastEvent(it) }));

  const byTitle = (a, b) => a.item.title.localeCompare(b.item.title, 'pl');
  const upcoming = rows.filter((r) => r.next).sort((a, b) => a.next.date.localeCompare(b.next.date) || byTitle(a, b));
  const done = rows.filter((r) => !r.next && r.last).sort((a, b) => b.last.date.localeCompare(a.last.date) || byTitle(a, b));
  const none = rows.filter((r) => !r.next && !r.last).sort(byTitle);

  const card = (r, line) => `<article class="card"><button class="card-main" data-open="${r.key}">${posterHtml(r.item)}
    <div class="meta"><h3>${esc(r.item.title)}</h3><p class="ep">${line}</p>${r.missing ? '' : `<div class="chips">${chipsHtml(r.item, r.next || r.last)}</div>`}</div></button>${bellHtml(r.key, r.item.title)}</article>`;
  const section = (title, list, line) => (list.length ? `<h2 class="h2">${title} (${list.length})</h2><div class="day-list" style="padding:0 0 26px">${list.map((r) => card(r, line(r))).join('')}</div>` : '');

  return `<section class="page enter">${head}${kindSeg}
    ${section('Nadchodzące', upcoming, (r) => `<b>${esc(fmtDate(r.next.date))}</b> · ${esc(eventLabel(r.next))}`)}
    ${section('Po premierze', done, (r) => `Ostatnio <b>${esc(fmtDate(r.last.date))}</b> · ${esc(eventLabel(r.last))}`)}
    ${section('Bez dat w katalogu', none, (r) => (r.missing ? 'Poza katalogiem — dotknij, by dodać' : 'Brak zapowiedzi ani minionych premier'))}
  </section>`;
}

function catalogEditUrl() {
  const m = location.hostname.match(/^([^.]+)\.github\.io$/);
  const repo = location.pathname.split('/')[1];
  return m && repo ? `https://github.com/${m[1]}/${repo}/edit/main/config/watchlist.json` : 'config/watchlist.json';
}

function viewSettings() {
  const theme = LS.get('klaps.theme', 'auto');
  const gen = state.catalog?.generatedAt ? new Date(state.catalog.generatedAt).toLocaleString('pl-PL', { dateStyle: 'long', timeStyle: 'short' }) : '—';
  const seg = (id, label) => `<button data-theme-set="${id}" aria-pressed="${theme === id}">${label}</button>`;
  return `<section class="page enter"><header class="page-head"><div><h1>Ustawienia</h1><p class="sub">${esc(APP_NAME)}</p></div></header>
    <div class="group"><h2>Powiadomienia</h2><div id="push-slot"><p>Sprawdzam…</p></div></div>
    <div class="group"><h2>Wygląd</h2><div class="seg" role="group" aria-label="Motyw">${seg('auto', 'Auto')}${seg('light', 'Jasny')}${seg('dark', 'Ciemny')}</div></div>
    <div class="group"><h2>Kalendarz</h2>
      <p>Subskrybuj kalendarz, a daty premier będą aktualizować się same. Kalendarz „Moje” zawiera tytuły z pliku <b>watchlist.json</b>.</p>
      <div class="row"><a class="btn ghost sm" href="${feedUrl('moje')}">Subskrybuj: Moje</a><a class="btn ghost sm" href="${feedUrl('polskie')}">Subskrybuj: Polskie premiery</a></div>
      <div class="row"><button class="btn ghost sm" data-ics-file>Plik .ics z obserwowanych</button><button class="btn ghost sm" data-copy-watch>Skopiuj do watchlist</button></div>
      <p class="legal">„Skopiuj do watchlist” kopiuje ID obserwowanych tytułów. Wklej je w <b>watchlist.json</b> (pola tv i movies) — trafią do kalendarza „Moje” i zawsze zostaną w katalogu.</p></div>
    <div class="group"><h2>Kopia obserwowanych</h2>
      <p>Obserwujesz ${Object.keys(follows).length}. Lista jest zapisana tylko w tej przeglądarce — kod pozwala przenieść ją na inny telefon albo odtworzyć po wyczyszczeniu danych.</p>
      <div class="row"><button class="btn ghost sm" data-export>Skopiuj kod</button><button class="btn ghost sm" data-import-open>Wczytaj kod</button></div>
      <div id="code-box" hidden><textarea id="code" rows="3" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="Wklej kod zaczynający się od klaps1:"></textarea><div class="row"><button class="btn sm" data-import-run>Wczytaj listę</button></div></div></div>
    <div class="group"><h2>Dane</h2>
      <p>Ostatnia aktualizacja: ${esc(gen)}. Dane odświeżają się raz dziennie.</p>
      <div class="row"><button class="btn ghost sm" data-refresh>Odśwież teraz</button><a class="btn ghost sm" href="${esc(catalogEditUrl())}" target="_blank" rel="noopener">Dodaj tytuł do katalogu</a></div></div>
    <div class="group" id="install-group" ${installPrompt ? '' : 'hidden'}><h2>Aplikacja</h2><p>Zainstaluj Klaps na ekranie głównym, żeby działał jak zwykła aplikacja.</p><div class="row"><button class="btn sm" data-install>Zainstaluj</button></div></div>
    <p class="legal"><a class="tmdb-link" href="https://www.themoviedb.org" target="_blank" rel="noopener"><img class="tmdb-logo" src="https://www.themoviedb.org/assets/v4/logos/v2/blue_square_2-d537fb228cf3ded904ef09b136fe3fec72548ebc1fea3fbbd1ad9e36364db38b.svg" alt="TMDB" onerror="this.replaceWith(document.createTextNode('TMDB'))"></a> Dane o serialach i filmach: TMDB. Informacje o dostępności w serwisach: <a href="https://www.justwatch.com" target="_blank" rel="noopener">JustWatch</a> (przez TMDB). Ta aplikacja korzysta z API TMDB, ale nie jest przez nie wspierana ani certyfikowana. Daty premier w Polsce mogą różnić się od zapowiedzi serwisów — sprawdzaj w aplikacji platformy.</p>
  </section>`;
}

async function renderPushSlot() {
  const el = $('#push-slot');
  if (!el) return;
  const st = await push.status();
  const btn = (act, label, cls = '') => `<div class="row"><button class="btn sm ${cls}" data-push="${act}">${label}</button></div>`;
  const map = {
    unconfigured: '<p>Powiadomienia nie są jeszcze podłączone. Wklej OneSignal App ID w pliku <b>app-config.js</b>.</p>',
    'unsupported-ios': '<p>Na iPhonie powiadomienia działają po dodaniu Klapsa do ekranu początkowego: Udostępnij → Do ekranu początkowego.</p>',
    unsupported: '<p>Ta przeglądarka nie obsługuje powiadomień push.</p>',
    error: '<p>Nie udało się połączyć z OneSignal. Sprawdź internet i spróbuj ponownie.</p>',
    denied: '<p>Powiadomienia są zablokowane. Odblokuj je w ustawieniach przeglądarki dla tej strony.</p>',
    default: `<p>Dostaniesz przypomnienie dzień wcześniej i w dniu premiery oraz informację o zmianie daty lub nowym sezonie.</p>${btn('on', 'Włącz powiadomienia')}`,
    off: `<p>Powiadomienia są wyłączone.</p>${btn('on', 'Włącz powiadomienia')}`,
    on: `<p>Włączone. Przypomnienia o premierach obserwowanych tytułów przychodzą rano, a w niedzielę wieczorem podsumowanie tygodnia.</p>${btn('off', 'Wyłącz', 'ghost')}`,
  };
  el.innerHTML = map[st] || map.error;
}

function skeleton() {
  return `<section class="page"><header class="page-head"><div><h1>Premiery</h1></div></header>
    <div class="sk" style="height:236px;border-radius:26px;margin-bottom:30px"></div>
    ${Array.from({ length: 4 }, () => '<div class="sk" style="height:96px;margin-bottom:10px"></div>').join('')}</section>`;
}

/* ---------- renderowanie ---------- */
function renderTabbar() {
  $('#tabbar').innerHTML = TABS.map((t) => `<a class="tab" href="#/${t.id}" ${t.id === state.tab ? 'aria-current="page"' : ''}>${svg(t.icon)}<span>${t.label}</span></a>`).join('');
}

function render() {
  renderTabbar();
  const v = $('#view');
  if (state.error && !state.catalog) {
    v.innerHTML = `<section class="page enter"><div class="empty"><h2>Nie udało się wczytać danych</h2><p>Sprawdź połączenie z internetem i spróbuj ponownie.</p><button class="btn" data-retry>Spróbuj ponownie</button></div></section>`;
    return;
  }
  if (!state.catalog) { v.innerHTML = skeleton(); return; }
  const views = { upcoming: viewUpcoming, search: viewSearch, mine: viewMine, settings: viewSettings };
  v.innerHTML = views[state.tab]();
  if (state.tab === 'search') { renderFilters(); renderResults(); }
  if (state.tab === 'settings') renderPushSlot();
  state.rendered = true;
}

/* ---------- szuflada ze szczegółami ---------- */
const sheet = $('#sheet');
function openSheet(key) {
  let it = state.byKey.get(key);
  const missing = !it && Boolean(follows[key]);
  if (missing) it = snapItem(key, follows[key]);
  if (!it) { toast('Tego tytułu nie ma już w katalogu'); history.replaceState(null, '', `#/${state.tab}`); return; }
  const today = todayISO();
  const evs = (it.events || []).filter((e) => e.date >= today);
  const meta = [it.kind === 'movie' ? 'Film' : 'Serial', it.year, ...(it.genres || []).slice(0, 2), it.runtime ? `${it.runtime} min` : ''].filter(Boolean).join(' · ');
  const img = it.backdrop ? `<img src="${IMG}w780${it.backdrop}" alt="" onerror="this.remove()">` : '';
  const list = evs.length
    ? `<h3>Nadchodzące</h3><ul class="evlist">${evs.map((e) => { const n = daysBetween(today, e.date); const rel = n === 0 ? 'dziś' : n === 1 ? 'jutro' : `za ${plDays(n)}`; return `<li><time datetime="${e.date}">${esc(F.dm.format(at(e.date)))}</time><span>${esc(eventLabel(e))}${e.name ? `<small>${esc(e.name)}</small>` : ''}<small>${esc(F.wd.format(at(e.date)))}, ${rel}</small></span></li>`; }).join('')}</ul>`
    : '<h3>Nadchodzące</h3><p class="lead" style="margin:0">Brak zapowiedzianych premier. Sprawdź ponownie po następnej aktualizacji danych.</p>';
  const pastEvs = (it.events || []).filter((e) => e.date < today).slice(-8).reverse();
  const pastList = pastEvs.length
    ? `<h3>Już po premierze</h3><ul class="evlist">${pastEvs.map((e) => `<li><time datetime="${e.date}">${esc(F.dm.format(at(e.date)))}</time><span>${esc(eventLabel(e))}${e.name ? `<small>${esc(e.name)}</small>` : ''}<small>${esc(F.wd.format(at(e.date)))}, ${esc(F.full.format(at(e.date)))} ${esc(at(e.date).getUTCFullYear())}</small></span></li>`).join('')}</ul>`
    : '';
  const on = isFollowed(key);
  sheet.innerHTML = `<div class="sheet-panel" role="dialog" aria-modal="true" aria-label="${esc(it.title)}">
    <div class="sheet-hero" style="--h:${hue(it.title)}">${img}<button class="close" data-close aria-label="Zamknij">${svg('close')}</button>
      <div><h2>${esc(it.title)}</h2><p class="sub">${esc(meta)}</p></div></div>
    <div class="sheet-body">${missing ? '' : `<div class="chips">${chipsHtml(it, evs[0])}</div>`}
      ${missing ? `<p class="lead">Tego tytułu nie ma teraz w katalogu danych. Dopisz go w <a href="${esc(catalogEditUrl())}" target="_blank" rel="noopener">config/watchlist.json</a> (ID TMDB: <b>${it.id}</b>, pole „${it.kind === 'movie' ? 'movies' : 'tv'}”) — po odświeżeniu danych wróci z datami.</p>` : ''}
      ${it.overview ? `<p class="lead">${esc(it.overview)}</p>` : ''}
      <button class="btn ${on ? 'ghost' : ''}" data-follow="${key}" data-sheet-btn>${on ? 'Obserwujesz — dotknij, by przestać' : 'Obserwuj i dostawaj powiadomienia'}</button>
      ${evs.length && !missing ? `<a class="btn ghost" href="${feedUrl(key)}">Dodaj do kalendarza</a>` : ''}
      ${missing ? '' : list}${pastList}</div></div>`;
  sheet.hidden = false;
  document.body.classList.add('lock');
  requestAnimationFrame(() => { sheet.classList.add('open'); $('.close', sheet)?.focus({ preventScroll: true }); });
}

function closeSheet() {
  if (sheet.hidden) return;
  sheet.classList.remove('open');
  document.body.classList.remove('lock');
  setTimeout(() => { if (!sheet.classList.contains('open')) { sheet.hidden = true; sheet.innerHTML = ''; } }, 260);
}

/* ---------- kopia obserwowanych ---------- */
const b64 = {
  enc: (str) => { let bin = ''; for (const b of new TextEncoder().encode(str)) bin += String.fromCharCode(b); return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
  dec: (x) => new TextDecoder().decode(Uint8Array.from(atob(x.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))),
};
const exportCode = () => `klaps1:${b64.enc(JSON.stringify(Object.entries(follows).map(([k, f]) => [k, f.title, f.poster || ''])))}`;

function importCode(text) {
  const m = text.trim().match(/klaps1:([A-Za-z0-9_-]+)/);
  if (!m) throw new Error('format');
  const arr = JSON.parse(b64.dec(m[1]));
  let added = 0;
  for (const [k, title, poster] of arr) {
    if (!/^[sm]\d+$/.test(k) || follows[k]) continue;
    const it = state.byKey.get(k);
    follows[k] = { kind: k[0] === 'm' ? 'movie' : 'tv', id: Number(k.slice(1)), title: it?.title || String(title || k), poster: it?.poster || poster || null, t: Date.now() };
    added++;
  }
  LS.set('klaps.follows', follows);
  push.syncTags(Object.keys(follows));
  return added;
}

/* ---------- akcje ---------- */
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

async function toggleFollow(key) {
  const it = state.byKey.get(key);
  const snap = it || follows[key];
  if (!snap) return;
  if (follows[key]) {
    delete follows[key];
    toast(`Nie obserwujesz: ${snap.title}`);
  } else {
    follows[key] = { kind: snap.kind, id: snap.id, title: snap.title, poster: snap.poster || null, t: Date.now() };
    toast(`Obserwujesz: ${snap.title}`);
    if (!LS.get('klaps.asked', false) && push.info.supported) {
      LS.set('klaps.asked', true);
      push.enable().then(() => { if (state.tab === 'settings') renderPushSlot(); });
    }
  }
  LS.set('klaps.follows', follows);
  push.syncTags(Object.keys(follows));

  if (state.tab === 'mine' || (state.tab === 'upcoming' && state.mine)) { const y = scrollY; render(); scrollTo(0, y); } else refreshFollowButtons(key);
}

function refreshFollowButtons(key) {
  const on = isFollowed(key);
  document.querySelectorAll(`[data-follow="${key}"]`).forEach((b) => {
    if (b.hasAttribute('data-sheet-btn')) {
      b.textContent = on ? 'Obserwujesz — dotknij, by przestać' : 'Obserwuj i dostawaj powiadomienia';
      b.classList.toggle('ghost', on);
      return;
    }
    b.setAttribute('aria-pressed', String(on));
    b.classList.remove('pop'); void b.offsetWidth; if (on) b.classList.add('pop');
  });
}

function applyTheme(t) {
  LS.set('klaps.theme', t);
  document.documentElement.dataset.theme = t;
  const light = t === 'light' || (t === 'auto' && matchMedia('(prefers-color-scheme: light)').matches);
  document.querySelector('meta[name="theme-color"]').setAttribute('content', light ? '#edf3f4' : '#0a1114');
}

function go(tab) { location.hash = `#/${tab}`; }

/* ---------- zdarzenia ---------- */
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-open],[data-follow],[data-close],[data-provider],[data-pl],[data-channel],[data-when],[data-mine],[data-go],[data-reset],[data-retry],[data-refresh],[data-theme-set],[data-push],[data-install],[data-mkind],[data-ics-file],[data-copy-watch],[data-export],[data-import-open],[data-import-run],[data-kind],[data-fprov],[data-fclear],[data-fsave],[data-view],[data-viewdel]');
  if (!t) { if (e.target === sheet) history.length > 1 && state.openedInApp ? history.back() : (location.hash = `#/${state.tab}`); return; }
  const d = t.dataset;
  if ('open' in d) { state.openedInApp = true; location.hash = `#/item/${d.open}`; }
  else if ('follow' in d) toggleFollow(d.follow);
  else if ('close' in d) { state.openedInApp ? history.back() : (location.hash = `#/${state.tab}`); }
  else if ('provider' in d) { state.provider = d.provider; render(); }
  else if ('when' in d) { state.when = d.when; LS.set('klaps.when', d.when); render(); }
  else if ('pl' in d) { state.country = state.country === 'PL' ? 'all' : 'PL'; LS.set('klaps.country', state.country); render(); }
  else if ('channel' in d) { state.channel = d.channel; LS.set('klaps.channel', d.channel); render(); }
  else if ('mine' in d) { state.mine = !state.mine; render(); }
  else if ('go' in d) go(d.go);
  else if ('reset' in d) { state.provider = 'all'; state.mine = false; state.channel = 'all'; state.country = 'all'; LS.set('klaps.channel', 'all'); LS.set('klaps.country', 'all'); render(); }
  else if ('retry' in d) { $('#view').innerHTML = skeleton(); await load(true); render(); }
  else if ('refresh' in d) { t.textContent = 'Odświeżam…'; await load(true); render(); toast(state.error ? 'Nie udało się odświeżyć' : 'Dane odświeżone'); }
  else if ('themeSet' in d) { applyTheme(d.themeSet); render(); }
  else if ('push' in d) { t.disabled = true; if (d.push === 'on') await push.enable(); else await push.disable(); renderPushSlot(); }
  else if ('mkind' in d) { state.mkind = d.mkind; render(); }
  else if ('icsFile' in d) {
    const items = Object.keys(follows).map((k) => state.byKey.get(k)).filter(Boolean);
    const from = todayISO();
    if (!items.some((i) => (i.events || []).some((ev) => ev.date >= from))) { toast('Brak nadchodzących premier obserwowanych'); return; }
    const ics = buildIcs({ name: 'Klaps — obserwowane', items, from, stamp: new Date().toISOString() });
    const file = new File([ics], 'klaps-obserwowane.ics', { type: 'text/calendar' });
    try { if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; } } catch (err) { if (err?.name === 'AbortError') return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  else if ('copyWatch' in d) {
    const ids = (kind) => Object.values(follows).filter((f) => f.kind === kind).map((f) => f.id).sort((a, b) => a - b);
    const text = `"tv": [${ids('tv').join(', ')}],\n"movies": [${ids('movie').join(', ')}],`;
    try { await navigator.clipboard.writeText(text); toast('Skopiowano — wklej do watchlist.json'); }
    catch { prompt('Skopiuj i wklej do watchlist.json', text); }
  }
  else if ('export' in d) {
    const code = exportCode();
    try { await navigator.clipboard.writeText(code); toast('Kod skopiowany'); }
    catch { const box = $('#code-box'); box.hidden = false; const ta = $('#code'); ta.value = code; ta.focus(); ta.select(); toast('Skopiuj kod z pola'); }
  }
  else if ('importOpen' in d) { const box = $('#code-box'); box.hidden = !box.hidden; if (!box.hidden) $('#code').focus(); }
  else if ('importRun' in d) {
    try { const n = importCode($('#code').value); toast(n ? `Dodano ${n} obserwowanych` : 'Nic nowego do dodania'); $('#code').value = ''; render(); }
    catch { toast('Nieprawidłowy kod'); }
  }
  else if ('kind' in d) { state.f.kind = d.kind; renderFilters(); renderResults(); }
  else if ('fprov' in d) { const i = state.f.providers.indexOf(d.fprov); if (i >= 0) state.f.providers.splice(i, 1); else state.f.providers.push(d.fprov); renderFilters(); renderResults(); }
  else if ('fclear' in d) { state.f = { kind: 'all', country: 'all', year: 'all', genre: 'all', providers: [] }; renderFilters(); renderResults(); }
  else if ('fsave' in d) {
    const name = (prompt('Nazwa widoku', viewName(state.f)) || '').trim();
    if (name) { savedViews.push({ name, f: JSON.parse(JSON.stringify(state.f)) }); LS.set('klaps.views', savedViews); renderFilters(); toast(`Zapisano widok: ${name}`); }
  }
  else if ('view' in d) { const v = savedViews[Number(d.view)]; if (v) { state.f = { kind: 'all', country: 'all', year: 'all', genre: 'all', providers: [], ...JSON.parse(JSON.stringify(v.f)) }; renderFilters(); renderResults(); } }
  else if ('viewdel' in d) { savedViews.splice(Number(d.viewdel), 1); LS.set('klaps.views', savedViews); renderFilters(); }
  else if ('install' in d && installPrompt) { installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; render(); }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'q') { state.q = e.target.value; renderResults(); }
});
document.addEventListener('change', (e) => {
  if (e.target.dataset?.ucountry !== undefined) { state.country = e.target.value; LS.set('klaps.country', state.country); render(); return; }
  const k = e.target.dataset?.fsel;
  if (k) { state.f[k] = e.target.value; renderFilters(); renderResults(); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) $('[data-close]', sheet)?.click(); });

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; if (state.tab === 'settings') render(); });

function route() {
  const [a, b] = location.hash.replace(/^#\/?/, '').split('/');
  if (a === 'item' && b) {
    if (!state.rendered) { state.tab = 'upcoming'; render(); }
    openSheet(b);
    return;
  }
  closeSheet();
  state.openedInApp = false;
  const tab = TABS.some((t) => t.id === a) ? a : 'upcoming';
  if (tab !== state.tab || !state.rendered) { state.tab = tab; render(); scrollTo(0, 0); }
}
window.addEventListener('hashchange', route);

/* ---------- start ---------- */
applyTheme(LS.get('klaps.theme', 'auto'));
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
render();
await load();
render();
route();
push.syncTags(Object.keys(follows));
