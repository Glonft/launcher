# Launcher MelinaSMP – instrukcja dla agentów

Launcher serwera Minecraft MelinaSMP (Windows i Linux). Właściciel: Glonft. Rozmawiamy po polsku,
teksty i komentarze też są po polsku. **To repo jest publiczne.**

## Zasady pracy (obowiązują zawsze)

1. **Pomysł to jeszcze nie zlecenie.** Zapisz go i potwierdź. Nic nie zmieniaj.
2. **„zrób”** = zaimplementuj lokalnie i przetestuj. Nie wypychaj.
3. **„wydaj”** = wypchnij na GitHub (i wydaj wersję).
4. Przed każdym wydaniem pokaż proponowany changelog i poczekaj na zatwierdzenie.
5. Changelog zawiera tylko zmiany widoczne dla graczy. Rzeczy oznaczonych „bez changeloga” / „po cichu” nie wpisuj.
6. Nie commituj sekretów (`secrets.json`, klucze, tokeny, hasła) i nie wklejaj ich do czatu.
   Klucz MineSkin jest w sekrecie repo `MINESKIN_KEY`.

## Co gdzie leży

- `src-tauri/` – launcher w Rust (Tauri 2). To z tego buduje się wydania.
- `renderer/` – interfejs (HTML, CSS, JS). Teksty angielskie są w `renderer/i18n.js`.
  Każdy nowy tekst dla gracza (także błąd z Rusta albo z panelu) potrzebuje tam wersji angielskiej, bez niej `npm test` nie przejdzie.
  Wstawki zapisujemy jako `{}`. W tekstach dla gracza nie używamy myślnika „ – ”.
- `src-tauri/src/bridge.js` – most `window.launcher` między interfejsem a Rustem.
  Nowa funkcja = wpis w `bridge.js` i obsługa w `src-tauri/src/app.rs`.
- `agent/` – łatka skinów (Java): launcher podpina ją do gry przy starcie, a ona pobiera skiny graczy z panelu.
  Rysuje też kosmetyki z panelu (`src/gra/`, tylko 1.21.1 z NeoForge; `src/stubs/` to atrapy klas gry do kompilacji).
  Zwykłej peleryny warstwa nie rysuje: podmienia teksturę w `AbstractClientPlayer.getSkin()`, więc pelerynę rysuje sama gra i zawsze jest jedna.
  Bez moda, od Minecrafta 1.20.3. Po zmianie: `gradle -p agent jar` (podmienia `src-tauri/resources/skiny.jar`).
- `main.js`, `preload.js`, `src/` – dawna wersja Electron. Wydania z niej nie powstają, ale `npm test`
  i skrypty nadal korzystają z części tych plików. Nie usuwaj ich bez zgody właściciela.
- `config.json` – adres serwera i manifestu oraz domyślne nazwy. Przy wydaniu nazwy podmienia `scripts/fetch-branding.js`
  na tę z panelu, więc w kodzie nie wpisuj „MelinaSMP” na stałe (pilnuje tego `npm test`). Okno, program i foldery
  gracza mają nazwę launchera; foldery przenosi `src-tauri/src/folders.rs`.
- `scripts/` – testy, opis wydania, nazwa i ikona z panelu, pliki wydania.

## Testy

```sh
npm ci                                    # tworzy m.in. renderer/vendor/, bez tego test nie przejdzie
npm test                                  # składnia JS, brakujące pliki i elementy
cd src-tauri && cargo test --release --lib
```

Lokalne uruchomienie (Node 20+, Rust, wymagania Tauri): `npm install`, potem `npx tauri dev`.

## Wydanie

1. `git pull` – nad repo pracuje więcej niż jedna osoba. Bez `push --force`.
2. Dodaj na górze `CHANGELOG.md` sekcję `## <wersja> – DD.MM.RRRR` (bez niej build nie ruszy).
3. Podbij `version` w `package.json` i zrób push na `main`.

Drugi sposób: przycisk w panelu uruchamia ten sam workflow z polem `notes`. GitHub sam podbija wersję,
dopisuje changelog i commituje (`scripts/bump-release.js`), więc przed pracą zrób `git pull`.

Push ze zmianą `package.json` buduje wydanie, a **zainstalowane launchery graczy same się na nie zaktualizują**.
Po pushu sprawdź w Actions, czy build się udał.

Nie zmieniaj bez potrzeby: identyfikatora aplikacji, znacznika `.launcher.json` i dawnych nazw w `folders.rs` oraz formatu plików aktualizacji
(`scripts/release-files.js`, `src-tauri/src/updater.rs`) – starsze instalacje przestałyby się aktualizować.

## Powiązane repo

- `Glonft/modpack` – paczka modów i manifest, który czyta launcher (`src-tauri/src/manifest.rs`).
- Panel admina (prywatne repo) – zapisuje zmiany w paczce. Nowe pole zwykle wymaga zmian w panelu,
  w generatorze manifestu i w launcherze. Starsze launchery muszą dalej działać z nowym manifestem.
