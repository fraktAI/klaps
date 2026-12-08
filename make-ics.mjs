// Generuje kalendarze .ics z data/catalog.json do katalogu wyjściowego (domyślnie _site/ics).
//   <klucz>.ics   — jeden tytuł (np. s1399.ics) — do subskrypcji z szuflady szczegółów
//   moje.ics      — tytuły z config/watchlist.json (lista kluczy w data/watch-keys.json)
//   polskie.ics   — wszystkie polskie produkcje z nadchodzącymi premierami
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { buildIcs } from '../js/ics.js';
import { todayISO, addDays } from '../js/util.js';

const out = process.argv[2] || '_site/ics';
const readJson = async (p, fb) => { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return fb; } };
const catalog = await readJson('data/catalog.json', null);
if (!catalog?.items) { console.log('Brak data/catalog.json — pomijam kalendarze.'); process.exit(0); }
const watch = await readJson('data/watch-keys.json', { keys: [] });

const siteUrl = process.env.SITE_URL
  || (process.env.GITHUB_REPOSITORY
    ? `https://${process.env.GITHUB_REPOSITORY.split('/')[0]}.github.io/${process.env.GITHUB_REPOSITORY.split('/')[1]}/`
    : undefined);
const from = addDays(todayISO(), -7);
const stamp = catalog.generatedAt;
const hasEvents = (it) => (it.events || []).some((e) => e.date >= from);

await mkdir(out, { recursive: true });
let n = 0;
for (const it of catalog.items.filter(hasEvents)) {
  await writeFile(`${out}/${it.key}.ics`, buildIcs({ name: it.title, items: [it], from, siteUrl, stamp }));
  n++;
}
const mine = catalog.items.filter((i) => watch.keys.includes(i.key) && hasEvents(i));
await writeFile(`${out}/moje.ics`, buildIcs({ name: 'Klaps — moje', items: mine, from, siteUrl, stamp }));
const pl = catalog.items.filter((i) => i.countries?.includes('PL') && hasEvents(i));
await writeFile(`${out}/polskie.ics`, buildIcs({ name: 'Klaps — polskie premiery', items: pl, from, siteUrl, stamp, alarm: false }));
console.log(`Kalendarze: ${n} tytułów, moje: ${mine.length}, polskie: ${pl.length} → ${out}`);
