// Pobiera dane z TMDB i zapisuje data/catalog.json.
// Uruchomienie: TMDB_API_KEY=... node scripts/fetch-data.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { todayISO, addDays } from '../js/util.js';

const KEY = process.env.TMDB_API_KEY;
if (!KEY) {
  console.error('Brak zmiennej TMDB_API_KEY (klucz API v3 albo token v4 z themoviedb.org).');
  process.exit(1);
}

const readJson = async (p, fallback) => {
  try { return JSON.parse(await readFile(p, 'utf8')); } catch { return fallback; }
};
const cfg = await readJson('config/settings.json', {});
const watch = await readJson('config/watchlist.json', {});
const overrides = (await readJson('config/overrides.json', [])).filter((o) => o && o.key);
const oldCatalog = await readJson('data/catalog.json', null);

const REGION = cfg.region || 'PL';
const today = todayISO();
const from = cfg.sinceDate || addDays(today, -1); // początek okna: zdarzenia od tej daty (także już po premierze)
const to = addDays(today, cfg.windowDays ?? 120);
const providerIds = (cfg.providerIds || []).join('|');
const aliases = cfg.providerAliases || {};
const pages = cfg.pages || {};

const BASE = 'https://api.themoviedb.org/3';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function tmdb(path, params = {}, tries = 4) {
  const url = new URL(BASE + path);
  const headers = { accept: 'application/json' };
  if (KEY.startsWith('eyJ')) headers.authorization = `Bearer ${KEY}`;
  else url.searchParams.set('api_key', KEY);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') url.searchParams.set(k, v);
  for (let i = 0; i < tries; i++) {
    const res = await fetch(url, { headers });
    if (res.ok) return res.json();
    if (res.status === 404) return null;
    if (res.status === 429 || res.status >= 500) { await sleep(1000 * (i + 1)); continue; }
    throw new Error(`TMDB ${res.status} ${path}`);
  }
  throw new Error(`TMDB: wyczerpano próby ${path}`);
}

async function pmap(list, fn, n = 8) {
  const out = new Array(list.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < list.length) {
      const k = i++;
      try { out[k] = await fn(list[k], k); } catch (e) { console.warn('!', e.message); out[k] = null; }
    }
  }));
  return out;
}

async function discover(kind, params, nPages = 1) {
  const ids = [];
  for (let p = 1; p <= nPages; p++) {
    const d = await tmdb(`/discover/${kind}`, { language: 'pl-PL', page: p, ...params });
    if (!d) break;
    ids.push(...d.results.map((r) => r.id));
    if (p >= d.total_pages) break;
  }
  return ids;
}

// ---------- zbieranie ID ----------
const tvIds = new Set();
const movieIds = new Set();

for (const id of watch.tv || []) tvIds.add(id);
for (const id of watch.movies || []) movieIds.add(id);
for (const s of watch.search || []) {
  const kind = s.kind === 'movie' ? 'movie' : 'tv';
  const r = await tmdb(`/search/${kind}`, { query: s.q, language: 'pl-PL' });
  const hit = r?.results?.[0];
  if (!hit) { console.warn(`Nie znaleziono: "${s.q}"`); continue; }
  console.log(`Wyszukano "${s.q}" → ${hit.name || hit.title} (${hit.id})`);
  (kind === 'tv' ? tvIds : movieIds).add(hit.id);
}

const base = { sort_by: 'popularity.desc', without_genres: cfg.withoutGenres };
const airing = { 'air_date.gte': from, 'air_date.lte': to };
// klucze tytułów z watchlist.json (po rozwiązaniu nazw) — używane do kalendarza „moje.ics”
const watchKeys = [...[...tvIds].map((i) => `s${i}`), ...[...movieIds].map((i) => `m${i}`)];

const provTv = { ...base, watch_region: REGION, with_watch_providers: providerIds, with_watch_monetization_types: 'flatrate' };
const add = (set) => (ids) => ids.forEach((i) => set.add(i));
const addTv = add(tvIds);
const addMovie = add(movieIds);

// 1) polskie seriale (najpierw, żeby nigdy nie wypadły przez limit)
addTv(await discover('tv', { ...base, with_origin_country: 'PL', 'first_air_date.gte': from }, pages.polishTvNew ?? 15));
addTv(await discover('tv', { ...base, with_origin_country: 'PL', ...airing }, pages.polishTvAiring ?? 30));
addTv(await discover('tv', { ...base, with_origin_country: 'PL' }, pages.polishTv ?? 15));
// 2) polskie filmy
const movieWindow = { region: REGION, 'release_date.gte': from, 'release_date.lte': to, with_release_type: '2|3|4|5', sort_by: 'popularity.desc' };
addMovie(await discover('movie', { ...movieWindow, with_original_language: 'pl' }, pages.moviesPolish ?? 25));
addMovie(await discover('movie', { ...movieWindow, with_origin_country: 'PL' }, pages.moviesPolishCountry ?? 15));
// 3) reszta świata w serwisach z listy
if (providerIds) {
  addTv(await discover('tv', { ...provTv, ...airing }, pages.providersTvAiring ?? 10));
  addTv(await discover('tv', provTv, pages.providersTv ?? 10));
}
addMovie(await discover('movie', movieWindow, pages.moviesPremieres ?? 10));

const max = cfg.maxItems ?? 500;
const tvList = [...tvIds].slice(0, Math.round(max * (cfg.tvShare ?? 0.7)));
const movieList = [...movieIds].slice(0, max - tvList.length);
console.log(`Do pobrania: ${tvList.length} seriali, ${movieList.length} filmów (okno ${from} → ${to})`);

// ---------- pomocnicze ----------
const provNames = (r) => [...new Set((r?.flatrate || []).map((p) => aliases[p.provider_name] || p.provider_name))];
const trunc = (s = '', n = 300) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const inWindow = (d) => d && d >= from && d <= to;

// Ogranicza liczbę zdarzeń na tytuł (np. seriale codzienne): najnowsze z przeszłości + najbliższe przyszłe.
function capEvents(evs) {
  const past = evs.filter((e) => e.date < today);
  const up = evs.filter((e) => e.date >= today);
  return [...past.slice(-(cfg.maxPastEvents ?? 60)), ...up.slice(0, cfg.maxUpcomingEvents ?? 40)];
}

function groupEpisodes(raw) {
  // raw: [{date, season, ep, name, total}] → wydarzenia zgrupowane po (sezon, data)
  const map = new Map();
  for (const e of raw) {
    const k = `${e.season}|${e.date}`;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(e);
  }
  return [...map.values()].map((list) => {
    list.sort((a, b) => a.ep - b.ep);
    const ev = {
      date: list[0].date,
      season: list[0].season,
      from: list[0].ep,
      to: list[list.length - 1].ep,
      count: list.length,
      total: list[0].total || undefined,
    };
    if (list.length === 1 && list[0].name && !/^(odcinek|episode)\s*\d+$/i.test(list[0].name)) ev.name = list[0].name;
    return ev;
  }).sort((a, b) => a.date.localeCompare(b.date) || a.season - b.season || a.from - b.from);
}

function applyTvOverrides(key, raw) {
  for (const o of overrides.filter((x) => x.key === key && x.season != null && x.episode != null)) {
    const idx = raw.findIndex((r) => r.season === o.season && r.ep === o.episode);
    if (o.remove) { if (idx >= 0) raw.splice(idx, 1); continue; }
    if (!o.date) continue;
    if (idx >= 0) raw[idx].date = o.date;
    else raw.push({ date: o.date, season: o.season, ep: o.episode, name: o.name });
  }
  return raw.filter((r) => inWindow(r.date));
}

async function buildTv(id) {
  const d = await tmdb(`/tv/${id}`, { language: 'pl-PL', append_to_response: 'watch/providers' });
  if (!d) return null;
  const key = `s${id}`;
  const seasons = new Set();
  for (const e of [d.next_episode_to_air, d.last_episode_to_air]) {
    if (e?.season_number > 0 && e.air_date >= from) seasons.add(e.season_number);
  }
  for (const s of d.seasons || []) if (s.season_number > 0 && s.air_date && s.air_date >= from) seasons.add(s.season_number);

  let raw = [];
  for (const n of seasons) {
    const sd = await tmdb(`/tv/${id}/season/${n}`, { language: 'pl-PL' });
    const eps = sd?.episodes || [];
    const total = eps.length;
    for (const e of eps) if (e.air_date) raw.push({ date: e.air_date, season: n, ep: e.episode_number, name: e.name, total });
    if (!eps.length) {
      const s = d.seasons.find((x) => x.season_number === n);
      if (s?.air_date) raw.push({ date: s.air_date, season: n, ep: 1, total: 0 });
    }
  }
  raw = applyTvOverrides(key, raw); // także dodaje odcinki, których TMDB jeszcze nie zna

  return {
    key, kind: 'tv', id,
    title: d.name,
    original: d.original_name !== d.name ? d.original_name : undefined,
    year: d.first_air_date?.slice(0, 4),
    poster: d.poster_path || undefined,
    backdrop: d.backdrop_path || undefined,
    overview: trunc(d.overview),
    genres: (d.genres || []).map((g) => g.name).slice(0, 3),
    countries: d.origin_country || [],
    status: d.status,
    network: d.networks?.[0]?.name,
    providers: provNames(d['watch/providers']?.results?.[REGION]),
    events: capEvents(groupEpisodes(raw)),
  };
}

async function buildMovie(id) {
  const d = await tmdb(`/movie/${id}`, { language: 'pl-PL', append_to_response: 'release_dates,watch/providers' });
  if (!d) return null;
  const key = `m${id}`;
  const pl = d.release_dates?.results?.find((r) => r.iso_3166_1 === REGION)?.release_dates || [];
  const seen = new Set();
  let events = [];
  for (const r of pl) {
    const type = r.type === 3 || r.type === 2 ? 'kino' : r.type === 4 || r.type === 5 ? 'cyfrowa' : null;
    const date = r.release_date?.slice(0, 10);
    if (!type || !inWindow(date) || seen.has(`${type}${date}`)) continue;
    seen.add(`${type}${date}`);
    events.push({ date, type });
  }
  for (const o of overrides.filter((x) => x.key === key && x.type && x.date)) {
    events = events.filter((e) => e.type !== o.type);
    if (inWindow(o.date)) events.push({ date: o.date, type: o.type });
  }
  events.sort((a, b) => a.date.localeCompare(b.date));
  return {
    key, kind: 'movie', id,
    title: d.title,
    original: d.original_title !== d.title ? d.original_title : undefined,
    year: d.release_date?.slice(0, 4),
    poster: d.poster_path || undefined,
    backdrop: d.backdrop_path || undefined,
    overview: trunc(d.overview),
    genres: (d.genres || []).map((g) => g.name).slice(0, 3),
    countries: (d.production_countries || []).map((c) => c.iso_3166_1),
    runtime: d.runtime || undefined,
    providers: provNames(d['watch/providers']?.results?.[REGION]),
    events,
  };
}

// ---------- budowa katalogu ----------
const conc = cfg.concurrency ?? 6;
const tvItems = await pmap(tvList, buildTv, conc);
const movieItems = await pmap(movieList, buildMovie, conc);
let items = [...tvItems, ...movieItems].filter(Boolean);

// override'y dostawców
for (const o of overrides.filter((x) => x.providers)) {
  const it = items.find((i) => i.key === o.key);
  if (it) it.providers = o.providers;
}
for (const o of overrides) if (!items.some((i) => i.key === o.key) && o.key !== 's0') console.warn(`Override dla nieznanego klucza: ${o.key}`);

items.sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }));
const withEvents = items.filter((i) => i.events.length).length;
console.log(`Gotowe: ${items.length} pozycji, w tym ${withEvents} z nadchodzącymi premierami.`);

// generatedAt zmieniamy tylko, gdy dane się zmieniły (mniej commitów)
const same = oldCatalog && JSON.stringify(oldCatalog.items) === JSON.stringify(items) && !oldCatalog.sample;
const catalog = {
  generatedAt: same ? oldCatalog.generatedAt : new Date().toISOString(),
  region: REGION,
  from, to,
  items,
};
await mkdir('data', { recursive: true });
await writeFile('data/catalog.json', JSON.stringify(catalog));
await writeFile('data/watch-keys.json', JSON.stringify({ keys: watchKeys }));
