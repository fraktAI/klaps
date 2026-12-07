// Wypisuje serwisy VOD dostępne w Polsce (ID do config/settings.json → providerIds).
const KEY = process.env.TMDB_API_KEY;
if (!KEY) { console.error('Brak TMDB_API_KEY'); process.exit(1); }
const url = new URL('https://api.themoviedb.org/3/watch/providers/tv');
url.searchParams.set('watch_region', 'PL');
const headers = {};
if (KEY.startsWith('eyJ')) headers.authorization = `Bearer ${KEY}`; else url.searchParams.set('api_key', KEY);
const { results = [] } = await (await fetch(url, { headers })).json();
for (const p of results.sort((a, b) => a.display_priorities?.PL - b.display_priorities?.PL)) {
  console.log(String(p.provider_id).padStart(5), p.provider_name);
}
