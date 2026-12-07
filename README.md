# Klaps — premiery seriali i filmów w polskich serwisach VOD

PWA hostowana na GitHub Pages. Dane z TMDB (aktualizowane raz dziennie przez GitHub Actions), powiadomienia push przez OneSignal. Bez własnego serwera.

## Jak to działa

- `scripts/fetch-data.mjs` — codziennie pobiera z TMDB seriale i filmy (polskie, z wybranych serwisów, z nadchodzącymi odcinkami) i zapisuje `data/catalog.json`.
- `scripts/notify.mjs` — w dniu premiery wysyła push przez OneSignal do osób, które obserwują dany tytuł (tag `s<ID>` / `m<ID>`).
- Aplikacja (`index.html`, `js/`, `css/`, `sw.js`) czyta `data/catalog.json`; obserwowane tytuły trzymasz w telefonie.

## Uruchomienie

1. Utwórz repozytorium na GitHubie i wrzuć wszystkie pliki.
2. **TMDB**: załóż konto na themoviedb.org → Settings → API → skopiuj klucz (v3) albo token (v4).
3. **OneSignal**: nowa aplikacja → platforma *Web* → *Custom Code*. Site URL: `https://TWOJ-LOGIN.github.io/NAZWA-REPO/`. Skopiuj App ID i REST API Key (Settings → Keys & IDs).
4. W repo: *Settings → Secrets and variables → Actions* dodaj sekrety `TMDB_API_KEY`, `ONESIGNAL_APP_ID`, `ONESIGNAL_REST_API_KEY`.
5. W `app-config.js` wklej `ONESIGNAL_APP_ID` (to publiczny identyfikator) i zrób commit.
6. *Settings → Pages → Source: GitHub Actions*.
7. *Actions → „Dane, powiadomienia i wdrożenie" → Run workflow*. Po minucie strona działa pod adresem z kroku 3.
8. Na telefonie otwórz stronę i dodaj do ekranu głównego (iPhone: Udostępnij → Do ekranu początkowego — push na iOS działa tylko w ten sposób).

## Kino / VOD

Na liście premier przełącznik „Wszystko / VOD / Kino” (zapamiętywany w telefonie). VOD obejmuje odcinki seriali i cyfrowe premiery filmów, Kino — premiery kinowe w Polsce. Wybór „Kino” ukrywa filtry serwisów.

## Wyszukiwanie

Zakładka „Szukaj” ma filtry: rodzaj (filmy/seriale), kraj produkcji, rok, gatunek i serwisy (kilka naraz), połączone z wyszukiwaniem po tytule. Kombinację można zapisać jako widok (np. „Seriale, Polska, 2026, HBO Max + SkyShowtime”). Rok dla serialu to rok pierwszej premiery.

## Dopasowanie

- `config/settings.json` — serwisy (`providerIds`), nazwy serwisów, okno dat, kiedy wysyłać push (`notify.daysBefore`: `[0]` = w dniu, `[1, 0]` = dzień wcześniej i w dniu). ID serwisów w PL sprawdzisz: `TMDB_API_KEY=... npm run providers`.
- `config/watchlist.json` — tytuły, które mają być w katalogu zawsze (po ID z TMDB albo po nazwie).
- `config/overrides.json` — ręczne poprawki dat odcinków i serwisów, gdy TMDB się myli.
- Nazwa aplikacji: `app-config.js`, `manifest.webmanifest`, `index.html`.

## Rozwój lokalny

```
npm run sample   # fikcyjne dane do pracy nad UI
npm run serve    # http://localhost:8080
```

## Ograniczenia

- TMDB nie zna dat odcinków per serwis i kraj. Dla produkcji HBO Max/SkyShowtime zwykle zgadzają się z datą światową, ale polskie premiery bywają opóźnione lub niepełne — do tego służy `overrides.json`.
- Katalog jest ograniczony (`maxItems`); brakujący tytuł dodaj w `watchlist.json`.
- OneSignal: obserwowane tytuły to tagi użytkownika — sprawdź limit tagów w swoim planie.
- Dane: TMDB, dostępność w serwisach: JustWatch (przez TMDB) — zostaw atrybucję w ustawieniach aplikacji.
