// Czyste funkcje współdzielone przez aplikację (przeglądarka) i skrypty (Node).

export const tagKey = (item) => `${item.kind === 'movie' ? 'm' : 's'}${item.id}`;

const pad = (n) => String(n).padStart(2, '0');

/** Etykieta wydarzenia: "S02 E05", "S01 E01–E08", "Cały sezon 1", "Kino", "VOD". */
export function eventLabel(e) {
  if (e.type) return e.type === 'kino' ? 'Premiera w kinach' : 'Premiera cyfrowa';
  const s = `S${pad(e.season)}`;
  if (e.total && e.count === e.total && e.from === 1 && e.count > 1) return `Cały sezon ${e.season}`;
  if (e.from === e.to) return `${s} E${pad(e.from)}`;
  return `${s} E${pad(e.from)}–E${pad(e.to)}`;
}

/** Dzisiejsza data (YYYY-MM-DD) w strefie Europe/Warsaw. */
export const todayISO = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date());

export const daysBetween = (a, b) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "1 dzień", "2 dni", "5 dni". */
export const plDays = (n) => (n === 1 ? '1 dzień' : `${n} dni`);
