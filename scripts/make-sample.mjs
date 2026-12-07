// Generuje FIKCYJNY katalog do pracy nad UI bez klucza TMDB: node scripts/make-sample.mjs
// Prawdziwe dane zastąpią go po pierwszym uruchomieniu Action.
import { writeFile, mkdir } from 'node:fs/promises';
import { todayISO, addDays } from '../js/util.js';

const t = todayISO();
const tv = (id, title, providers, genres, eps, extra = {}) => ({
  key: `s${id}`, kind: 'tv', id, title, year: '2026', genres, countries: ['PL'], status: 'Returning Series',
  overview: 'Przykładowy opis serialu. Prawdziwe opisy pojawią się po pobraniu danych z TMDB.',
  providers,
  events: eps.map(([off, season, from, to, total, name]) => ({
    date: addDays(t, off), season, from, to, count: to - from + 1, total, ...(name && { name }),
  })),
  ...extra,
});
const movie = (id, title, providers, genres, evs) => ({
  key: `m${id}`, kind: 'movie', id, title, year: '2026', genres, countries: ['PL'], runtime: 108,
  overview: 'Przykładowy opis filmu.', providers,
  events: evs.map(([off, type]) => ({ date: addDays(t, off), type })),
});

const items = [
  tv(1, 'Nocny Dyżur', ['HBO Max'], ['Dramat', 'Kryminał'], [[0, 1, 4, 4, 8, 'Wizyta o świcie'], [7, 1, 5, 5, 8], [14, 1, 6, 6, 8]]),
  tv(2, 'Miasto Bez Snów', ['Netflix'], ['Thriller'], [[0, 2, 1, 8, 8], [1, 1, 1, 1, 6]].slice(0, 1)),
  tv(3, 'Ostatni Prom', ['SkyShowtime'], ['Dramat'], [[1, 1, 3, 3, 6, 'Przeprawa'], [8, 1, 4, 4, 6]], { countries: ['SE'], year: '2025' }),
  tv(4, 'Zimowa Rezydencja', ['Canal+'], ['Komedia', 'Dramat'], [[2, 3, 1, 1, 10], [9, 3, 2, 2, 10]]),
  tv(5, 'Cisza nad Bugiem', ['Player', 'Prime Video'], ['Kryminał'], [[3, 1, 1, 6, 6]]),
  tv(6, 'Agent Lato', ['Prime Video'], ['Akcja', 'Komedia'], [[3, 2, 7, 7, 8], [10, 2, 8, 8, 8]]),
  tv(7, 'Dom na Wydmie', ['Disney+'], ['Familijny'], [[5, 1, 1, 2, 10], [12, 1, 3, 3, 10]]),
  tv(8, 'Linia Brzegowa', ['HBO Max'], ['Dramat'], [[6, 1, 1, 1, 8], [13, 1, 2, 2, 8]]),
  tv(9, 'Kwiecień w Grudniu', ['Apple TV+'], ['Sci-Fi'], [[8, 1, 9, 9, 10]], { countries: ['US'] }),
  tv(10, 'Biuro Rzeczy Znalezionych', ['Netflix'], ['Komedia'], [[9, 4, 1, 8, 8]]),
  tv(11, 'Wieczny Student', [], ['Komedia'], [], { status: 'Ended' }),
  movie(101, 'Szklana Góra', [], ['Dramat'], [[4, 'kino']]),
  movie(102, 'Nad Ranem', ['Netflix'], ['Thriller'], [[6, 'cyfrowa']]),
  movie(103, 'Pożegnanie z Mazurami', [], ['Komedia'], [[11, 'kino']]),
];
await mkdir('data', { recursive: true });
await writeFile('data/catalog.json', JSON.stringify({ sample: true, generatedAt: new Date().toISOString(), region: 'PL', from: t, to: addDays(t, 120), items }));
console.log(`Zapisano ${items.length} pozycji przykładowych.`);
