// Szybki test przed budowaniem: błędy składni, brakujące pliki i tłumaczenia, które łatwo przeoczyć.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const exists = (f) => fs.existsSync(path.join(root, f));
const errors = [];

// 1. składnia wszystkich plików JS
const js = ['main.js', 'preload.js'];
for (const d of ['src', 'renderer', 'scripts']) {
  for (const f of fs.readdirSync(path.join(root, d))) if (f.endsWith('.js')) js.push(`${d}/${f}`);
}
for (const f of js) {
  try { new vm.Script(`(function (require, module, exports, __dirname, __filename) {${read(f)}\n})`, { filename: f }); } catch (e) { errors.push(`${f}: ${e.message}`); }
}

// 2. pliki wczytywane przez okno i tła motywów
const html = read('renderer/index.html');
for (const [, f] of html.matchAll(/<(?:script|link|img)[^>]+(?:src|href)="([^":]+)"/g)) {
  if (!exists(`renderer/${f}`)) errors.push(`index.html: brak pliku ${f}`);
}
const box = { window: {} };
vm.runInNewContext(read('renderer/themes.js'), box);
for (const t of box.window.MelinaThemes) {
  // mini/ = miniatura 640×360 na kafelek w Motywach
  for (const f of [t.bg, t.bg.replace('themes/', 'themes/mini/')]) if (!exists(`renderer/${f}`)) errors.push(`motyw ${t.id}: brak pliku ${f}`);
}

// 3. elementy, do których odwołuje się renderer.js, istnieją w index.html albo powstają w kodzie
const renderer = read('renderer/renderer.js');
for (const id of new Set([...renderer.matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]))) {
  if (!html.includes(`id="${id}"`) && !renderer.includes(`id: '${id}'`) && !renderer.includes(`id="${id}"`)) errors.push(`renderer.js: brak elementu #${id}`);
}

// 4. nazwa launchera pochodzi z panelu (scripts/fetch-branding.js) – w kodzie nie może być wpisana na stałe
const { names } = require('./fetch-branding');
const same = (raw, want) => { const got = JSON.stringify(names(raw)); if (got !== JSON.stringify(want)) errors.push(`nazwy dla „${raw}”: ${got}`); };
const all = (launcherName, appName, dataDirName, gameDirName, slug) => ({ launcherName, appName, dataDirName, gameDirName, slug });
same('ananasLauncher', all('ananasLauncher', 'ananasLauncher', 'ananasLauncher', '.ananaslauncher', 'ananasLauncher'));
same('MelinaSMP Launcher', all('MelinaSMP Launcher', 'MelinaSMP', 'MelinaSMP Launcher', '.melinasmp', 'MelinaSMP-Launcher'));
same('Żółw & Spółka!', all('Żółw  Spółka!', 'Żółw  Spółka!', 'Żółw  Spółka!', '.zolw-spolka', 'Zolw-Spolka'));
same('Minecraft.', all('Minecraft.', 'Minecraft', 'Minecraft', '.minecraft-launcher', 'Minecraft'));
same('con', all('con', 'Launcher con', 'Launcher con', '.launcher-con', 'Launcher-con'));
for (const raw of [null, '', ' .. ', '<>']) same(raw, null);
// wolno: nagłówki wysyłane do serwerów, komentarze i dawne nazwy, po których rozpoznajemy starsze instalacje
const allowed = /User-Agent|const UA:|LEGACY_|libraries\/pl\/melinasmp|^\s*(\/\/|\/\*|\*)/;
for (const d of ['renderer', 'src-tauri/src']) {
  for (const f of fs.readdirSync(path.join(root, d))) {
    if (!/\.(js|html|css|rs)$/.test(f)) continue;
    read(`${d}/${f}`).split(/#\[cfg\(test\)\]\s*mod tests/)[0].split('\n').forEach((l, i) => {
      if (/melinasmp/i.test(l) && !allowed.test(l)) errors.push(`${d}/${f}:${i + 1}: nazwa wpisana na stałe (użyj cfg_str("launcherName") albo "appName")`);
    });
  }
}

// 5. tłumaczenia: każdy polski tekst dla gracza (okno, Rust, a gdy obok leży repo panelu, to też jego odpowiedzi) ma wersję
//    angielską w renderer/i18n.js i nie ma w nim myślnika „ – ” (piszemy osobne zdania albo przecinek).
const { jsTexts, rustTexts, htmlTexts } = require('./teksty');
const noDom = { documentElement: {}, body: { nodeType: 0 }, getElementById: () => null, addEventListener() {} };
const i18n = { window: {}, document: noDom, MutationObserver: class { observe() {} }, NodeFilter: {} };
vm.runInNewContext(read('renderer/i18n.js'), i18n);
i18n.window.I18N.set('en');
const tr = i18n.window.I18N.tr;
// po czym poznajemy polski: polskie litery albo słowo, które w słowniku stoi tylko po polskiej stronie
const words = (t) => t.toLowerCase().match(/\p{L}{4,}/gu) || [];
const dict = jsTexts(read('renderer/i18n.js')).map((x) => x.text);
const english = new Set(dict.map((t) => tr(t)).filter((t, i) => t !== dict[i]).flatMap(words));
const polish = new Set(dict.filter((t) => tr(t) !== t).flatMap(words).filter((w) => !english.has(w)));
const isPolish = (t) => /[ąćęłńóśźż„]/i.test(t) || words(t).some((w) => polish.has(w));
// nie dla gracza (konsola, porównania w kodzie) albo sklejane z części, które są w słowniku osobno
const skip = new Set(['Podgląd 3D niedostępny, używam 2D:', 'Błąd podglądu 3D:', 'Za dużo zmian naraz', 'wygasła', 'Logowanie nieudane:', 'BŁĄD:', 'Błąd:',
  'Język / Language', 'klient HTTP', 'server w config.json', 'adres logowania', 'zablokowany przez administrację{}', 'Popularne {} w Modrinth{}', '{} jest zablokowany przez administrację serwera{}.',
  // odpowiedzi panelu dla administratora, moda na serwerze i strony z nowym hasłem (ta ma własne tłumaczenia)
  'Zły klucz serwera.', 'Niepoprawny adres IP.', 'Limit: od 1 do 50 kont.', 'Link wygasł albo został już użyty. Poproś o nowy w launcherze.', 'Konto już nie istnieje.']);
const code = (t) => /^[a-z]+$|^[#.]|^\S*[./:-]\S*$/.test(t.replace(/[….]+$/, '')); // ścieżki, selektory i nazwy pól
let texts = 0;
const need = (where, raw) => {
  const t = raw.trim();
  if (!t || skip.has(t) || !isPolish(t) || code(t)) return;
  texts++;
  if (/ [–—] /.test(t)) errors.push(`${where}: myślnik w tekście „${t}”`);
  const sample = t.replaceAll('{}', '7');
  if (tr(sample) === sample) errors.push(`${where}: brak angielskiego tłumaczenia „${t}” (dopisz w renderer/i18n.js)`);
  else if (isPolish(tr(sample))) errors.push(`${where}: tłumaczenie „${t}” zostawia polski tekst: „${tr(sample)}”`);
};
for (const f of ['renderer.js', 'skin-preview.js', 'theme.js', 'themes.js']) for (const x of jsTexts(read(`renderer/${f}`))) need(`${f}:${x.line}`, x.text);
for (const t of htmlTexts(html)) need('index.html', t);
for (const f of fs.readdirSync(path.join(root, 'src-tauri/src')).filter((x) => x.endsWith('.rs'))) {
  // self.t("po polsku", "po angielsku") ma tłumaczenie na miejscu
  for (const x of rustTexts(read(`src-tauri/src/${f}`).replace(/self\.t\("[^"]*", "[^"]*"\)/g, 'x'))) need(`${f}:${x.line}`, x.text);
}
for (const f of ['player-accounts.js', 'player-skins.js']) {
  const file = path.join(root, '../panel/app/lib', f);
  if (!fs.existsSync(file)) continue;
  const src = fs.readFileSync(file, 'utf8').split('\n').map((l) => (/httpError\(|message:/.test(l) ? l : '')).join('\n');
  for (const x of jsTexts(src)) need(`panel ${f}:${x.line}`, x.text);
}

if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log(`OK: ${js.length} plików JS, ${box.window.MelinaThemes.length} motywów, ${texts} tekstów z tłumaczeniem`);
