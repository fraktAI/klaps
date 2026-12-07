// Wysyła powiadomienia OneSignal o premierach z data/catalog.json.
// Każdy użytkownik ma w OneSignal tagi s<ID>=1 / m<ID>=1 dla obserwowanych tytułów.
// Bez ONESIGNAL_APP_ID i ONESIGNAL_REST_API_KEY działa jako "dry run".
import { readFile, writeFile } from 'node:fs/promises';
import { eventLabel, todayISO, daysBetween } from '../js/util.js';

const APP_ID = process.env.ONESIGNAL_APP_ID;
const REST_KEY = process.env.ONESIGNAL_REST_API_KEY;
const DRY = !APP_ID || !REST_KEY || process.argv.includes('--dry-run');

const readJson = async (p, fb) => { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return fb; } };
const cfg = await readJson('config/settings.json', {});
const catalog = await readJson('data/catalog.json', null);
if (!catalog?.items) { console.log('Brak data/catalog.json — nic do wysłania.'); process.exit(0); }
if (catalog.sample) { console.log('Katalog przykładowy — pomijam wysyłkę.'); process.exit(0); }

const state = await readJson('data/sent.json', { sent: {} });
const today = todayISO();
const daysBefore = cfg.notify?.daysBefore ?? [0];
const siteUrl = process.env.SITE_URL
  || (process.env.GITHUB_REPOSITORY
    ? `https://${process.env.GITHUB_REPOSITORY.split('/')[0]}.github.io/${process.env.GITHUB_REPOSITORY.split('/')[1]}/`
    : undefined);

const when = (n) => (n === 0 ? 'Dziś' : n === 1 ? 'Jutro' : `Za ${n} dni`);
const jobs = [];
for (const it of catalog.items) {
  for (const ev of it.events || []) {
    const n = daysBetween(today, ev.date);
    if (!daysBefore.includes(n)) continue;
    const id = `${it.key}|${ev.date}|${ev.season ?? ''}|${ev.from ?? ev.type}|${n}`;
    if (state.sent[id]) continue;
    const where = ev.type === 'kino' ? 'w kinach' : it.providers?.length ? `na ${it.providers.join(', ')}` : '';
    jobs.push({ id, it, ev, n, title: it.title, body: `${when(n)}: ${eventLabel(ev)}${ev.name ? ` — ${ev.name}` : ''}${where ? ` ${where}` : ''}` });
  }
}
console.log(`Powiadomienia do wysłania: ${jobs.length}${DRY ? ' (dry run)' : ''}`);

for (const j of jobs) {
  if (DRY) { console.log(`  [dry] ${j.it.key} · ${j.title} — ${j.body}`); continue; }
  const payload = {
    app_id: APP_ID,
    target_channel: 'push',
    filters: [{ field: 'tag', key: j.it.key, relation: '=', value: '1' }],
    headings: { en: j.title, pl: j.title },
    contents: { en: j.body, pl: j.body },
    web_push_topic: `${j.it.key}-${j.ev.date}`,
    ...(siteUrl && { url: siteUrl }),
    ...(j.it.poster && { chrome_web_icon: `https://image.tmdb.org/t/p/w185${j.it.poster}` }),
  };
  const res = await fetch('https://api.onesignal.com/notifications?c=push', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Key ${REST_KEY}` },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  if (!res.ok) { console.warn(`  ✗ ${j.title}: ${res.status} ${text.slice(0, 200)}`); continue; }
  console.log(`  ✓ ${j.title}: ${text.slice(0, 120)}`);
  state.sent[j.id] = today; // też gdy nikt nie obserwuje — nie ponawiamy
}

// czyszczenie starych wpisów (> 21 dni)
for (const [k, d] of Object.entries(state.sent)) if (daysBetween(d, today) > 21) delete state.sent[k];
if (!DRY) await writeFile('data/sent.json', JSON.stringify(state, null, 1));
