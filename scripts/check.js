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

if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log(`OK: ${js.length} plików JS, ${box.window.MelinaThemes.length} motywów`);
