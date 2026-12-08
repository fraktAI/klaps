// Wysyła powiadomienia OneSignal:
//   • premiery w dniu (i dzień wcześniej) dla obserwowanych tytułów (filtr po tagach s<ID> / m<ID>),
//   • zmiana daty odcinka lub zapowiedź nowego sezonu/filmu (porównanie z poprzednim katalogiem),
//   • niedzielne podsumowanie tygodnia dla tytułów z watchlist.json.
// Bez ONESIGNAL_APP_ID i ONESIGNAL_REST_API_KEY działa jako "dry run" (tylko wypisuje).
import { readFile, writeFile } from 'node:fs/promises';
import { eventLabel, todayISO, daysBetween, addDays } from '../js/util.js';

const APP_ID = process.env.ONESIGNAL_APP_ID;
const REST_KEY = process.env.ONESIGNAL_REST_API_KEY;
const DRY = !APP_ID || !REST_KEY || process.argv.includes('--dry-run');
const TZ = 'Europe/Warsaw';

const readJson = async (p, fb) => { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return fb; } };
const cfg = await readJson('config/settings.json', {});
const catalog = await readJson('data/catalog.json', null);
if (!catalog?.items) { console.log('Brak data/catalog.json — nic do wysłania.'); process.exit(0); }
if (catalog.sample) { console.log('Katalog przykładowy — pomijam wysyłkę.'); process.exit(0); }
const prev = process.env.PREV_CATALOG ? await readJson(process.env.PREV_CATALOG, null) : null;
const watch = await readJson('data/watch-keys.json', { keys: [] });
const state = await readJson('data/sent.json', { sent: {} });

const ncfg = cfg.notify || {};
const daysBefore = ncfg.daysBefore ?? [0];
const sendTime = ncfg.time || '08:00';
const today = todayISO();
const siteUrl = process.env.SITE_URL
  || (process.env.GITHUB_REPOSITORY
    ? `https://${process.env.GITHUB_REPOSITORY.split('/')[0]}.github.io/${process.env.GITHUB_REPOSITORY.split('/')[1]}/`
    : undefined);

/* ---------- czas (Europe/Warsaw) ---------- */
function tzOffsetMinutes(ts) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ts));
  const g = (t) => Number(parts.find((p) => p.type === t).value);
  return (Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - ts) / 60000;
}
export function warsawInstant(iso, hhmm) {
  const [y, mo, d] = iso.split('-').map(Number);
  const [h, m] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, m);
  return new Date(guess - tzOffsetMinutes(guess) * 60000);
}
const nowHourWarsaw = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
const weekdayWarsaw = () => new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'long' }).format(new Date()).toLowerCase();
const plWd = new Intl.DateTimeFormat('pl-PL', { timeZone: 'UTC', weekday: 'short' });
const plDm = new Intl.DateTimeFormat('pl-PL', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const at = (iso) => new Date(`${iso}T12:00:00Z`);

/** Zwraca {at: Date|null} (null = wyślij od razu) albo null, gdy pominąć. */
function slot(dayISO, time, mode) {
  const t = warsawInstant(dayISO, time);
  const diff = t - Date.now();
  if (diff > 60_000) return { at: t };
  if (mode === 'strict') return -diff <= 3 * 3600e3 ? { at: null } : null;
  const hr = nowHourWarsaw();
  return hr >= 8 && hr < 21 ? { at: null } : { at: warsawInstant(addDays(today, 1), time) };
}
const gmt = (d) => `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 19)} GMT+0000`;

/* ---------- wiadomości ---------- */
const messages = [];
const tagFilter = (key) => [{ field: 'tag', key, relation: '=', value: '1' }];
const orFilters = (keys) => keys.flatMap((k, i) => (i ? [{ operator: 'OR' }, ...tagFilter(k)] : tagFilter(k)));
const icon = (it) => (it.poster ? `https://image.tmdb.org/t/p/w185${it.poster}` : undefined);
const itemUrl = (key) => (siteUrl ? `${siteUrl}#/item/${key}` : undefined);

// 1) premiery w dniu / dzień wcześniej
const when = (n) => (n === 0 ? 'Dziś' : n === 1 ? 'Jutro' : `Za ${n} dni`);
for (const it of catalog.items) {
  for (const ev of it.events || []) {
    const n = daysBetween(today, ev.date);
    if (!daysBefore.includes(n)) continue;
    const sl = slot(addDays(ev.date, -n), sendTime, 'strict');
    if (!sl) continue;
    const where = ev.type === 'kino' ? 'w kinach' : it.providers?.length ? `na ${it.providers.join(', ')}` : '';
    messages.push({
      id: `${it.key}|${ev.date}|${ev.season ?? ''}|${ev.from ?? ev.type}|${n}`,
      filters: tagFilter(it.key), title: it.title,
      body: `${when(n)}: ${eventLabel(ev)}${ev.name ? ` — ${ev.name}` : ''}${where ? ` ${where}` : ''}`,
      topic: `${it.key}-${ev.date}-${n}`, url: itemUrl(it.key), icon: icon(it), at: sl.at,
    });
  }
}

// 2) zmiana daty / zapowiedź nowego sezonu lub premiery
if (prev?.items && !prev.sample) {
  const pm = new Map(prev.items.map((i) => [i.key, i]));
  const idOf = (e) => (e.type ? `t:${e.type}` : `${e.season}|${e.from}`);
  for (const it of catalog.items) {
    const p = pm.get(it.key);
    if (!p) continue;
    const up = (it.events || []).filter((e) => e.date >= today);
    const pEvents = new Map((p.events || []).map((e) => [idOf(e), e]));

    if (ncfg.dateChanges !== false) {
      const moved = up.map((e) => ({ e, old: pEvents.get(idOf(e)) })).filter((x) => x.old && x.old.date !== x.e.date);
      if (moved.length) {
        const first = moved[0];
        const body = moved.length === 1
          ? `${eventLabel(first.e)}: było ${plDm.format(at(first.old.date))}, jest ${plDm.format(at(first.e.date))}`
          : `Przesunięto ${moved.length} premier. Najbliższa: ${eventLabel(first.e)} — ${plDm.format(at(first.e.date))}`;
        const sl = slot(today, sendTime, 'flex');
        if (sl) messages.push({ id: `chg|${it.key}|${moved.map((x) => `${idOf(x.e)}:${x.old.date}>${x.e.date}`).join(',')}`, filters: tagFilter(it.key), title: `Zmiana daty: ${it.title}`, body, topic: `${it.key}-chg`, url: itemUrl(it.key), icon: icon(it), at: sl.at });
      }
    }

    if (ncfg.newSeasons !== false) {
      const prevSeasons = new Set((p.events || []).filter((e) => e.season != null).map((e) => e.season));
      const maxPrev = prevSeasons.size ? Math.max(...prevSeasons) : 0;
      const fresh = up.filter((e) => (e.season != null ? e.season > maxPrev : !pEvents.has(idOf(e)) && !(p.events || []).length));
      if (fresh.length) {
        const e = fresh[0];
        const title = e.type ? `Zapowiedź: ${it.title}` : `Nowy sezon: ${it.title}`;
        const body = e.type ? `${eventLabel(e)} — ${plDm.format(at(e.date))}` : `Sezon ${e.season} od ${plDm.format(at(e.date))} (${eventLabel(e)})`;
        const sl = slot(today, sendTime, 'flex');
        if (sl) messages.push({ id: `new|${it.key}|${e.season ?? e.type}|${e.date}`, filters: tagFilter(it.key), title, body, topic: `${it.key}-new`, url: itemUrl(it.key), icon: icon(it), at: sl.at });
      }
    }
  }
}

// 3) podsumowanie tygodnia (dla tytułów z watchlist.json)
const dg = ncfg.weeklyDigest;
if (dg?.enabled && weekdayWarsaw() === (dg.day || 'sunday') && watch.keys.length) {
  const keys = watch.keys.slice(0, 100);
  const rows = [];
  for (const it of catalog.items.filter((i) => keys.includes(i.key))) {
    for (const ev of it.events || []) {
      const n = daysBetween(today, ev.date);
      if (n >= 1 && n <= 7) rows.push({ it, ev });
    }
  }
  rows.sort((a, b) => a.ev.date.localeCompare(b.ev.date));
  const sl = slot(today, dg.time || '19:00', 'strict');
  if (rows.length && sl) {
    const lines = rows.slice(0, 5).map((r) => `${plWd.format(at(r.ev.date)).replace('.', '')}: ${r.it.title} ${eventLabel(r.ev)}`);
    if (rows.length > 5) lines.push(`+${rows.length - 5} więcej`);
    messages.push({ id: `digest|${today}`, filters: orFilters(keys), title: `Premiery w tym tygodniu (${rows.length})`, body: lines.join('\n'), topic: `digest-${today}`, url: siteUrl, at: sl.at });
  }
}

/* ---------- wysyłka ---------- */
const todo = messages.filter((m) => !state.sent[m.id]);
console.log(`Powiadomienia do wysłania: ${todo.length}${DRY ? ' (dry run)' : ''}`);

for (const m of todo) {
  const when_ = m.at ? ` @ ${m.at.toISOString()}` : ' (od razu)';
  if (DRY) { console.log(`  [dry] ${m.title} — ${m.body.replace(/\n/g, ' | ')}${when_}`); continue; }
  const payload = {
    app_id: APP_ID,
    target_channel: 'push',
    filters: m.filters,
    headings: { en: m.title, pl: m.title },
    contents: { en: m.body, pl: m.body },
    web_push_topic: m.topic,
    ...(m.url && { url: m.url }),
    ...(m.icon && { chrome_web_icon: m.icon }),
    ...(m.at && { send_after: gmt(m.at) }),
  };
  const res = await fetch('https://api.onesignal.com/notifications?c=push', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Key ${REST_KEY}` },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  if (!res.ok) { console.warn(`  ✗ ${m.title}: ${res.status} ${text.slice(0, 200)}`); continue; }
  console.log(`  ✓ ${m.title}${when_}: ${text.slice(0, 100)}`);
  state.sent[m.id] = today; // też gdy nikt nie obserwuje — nie ponawiamy
}

for (const [k, d] of Object.entries(state.sent)) if (daysBetween(d, today) > 21) delete state.sent[k];
if (!DRY) await writeFile('data/sent.json', JSON.stringify(state, null, 1));
