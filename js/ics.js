// Generator kalendarza iCalendar (.ics). Czysty moduł: działa w przeglądarce i w Node.
import { eventLabel, addDays } from './util.js';

const esc = (s = '') => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const enc = new TextEncoder();

// RFC 5545: linie maks. 75 bajtów, kontynuacja zaczyna się spacją.
function fold(line) {
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74;
    if (bytes + b > limit) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const ymd = (d) => d.replace(/-/g, '');

/**
 * @param {{name:string, items:Array, from:string, siteUrl?:string, stamp?:string, alarm?:boolean}} o
 * Zdarzenia całodniowe od daty `from` (YYYY-MM-DD).
 */
export function buildIcs({ name, items, from, siteUrl, stamp, alarm = true }) {
  const dtstamp = (stamp || new Date().toISOString()).replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Klaps//PL', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(name)}`, 'X-WR-TIMEZONE:Europe/Warsaw',
    'REFRESH-INTERVAL;VALUE=DURATION:PT12H', 'X-PUBLISHED-TTL:PT12H',
  ];
  for (const it of items) {
    for (const ev of it.events || []) {
      if (ev.date < from) continue;
      const where = ev.type === 'kino' ? 'kino' : (it.providers || []).join(', ');
      const summary = `${it.title} — ${eventLabel(ev)}${where ? ` (${where})` : ''}`;
      const desc = [ev.name, where && `Gdzie: ${where}`, siteUrl].filter(Boolean).join('\n');
      lines.push(
        'BEGIN:VEVENT',
        `UID:${it.key}-${ev.date}-${ev.season ?? ''}-${ev.from ?? ev.type}@klaps`,
        `DTSTAMP:${dtstamp}`,
        `DTSTART;VALUE=DATE:${ymd(ev.date)}`,
        `DTEND;VALUE=DATE:${ymd(addDays(ev.date, 1))}`,
        `SUMMARY:${esc(summary)}`,
        `DESCRIPTION:${esc(desc)}`,
        'TRANSP:TRANSPARENT',
      );
      if (siteUrl) lines.push(`URL:${siteUrl}`);
      if (alarm) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(summary)}`, 'TRIGGER;RELATED=START:PT9H', 'END:VALARM');
      lines.push('END:VEVENT');
    }
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
