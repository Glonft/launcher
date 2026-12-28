// Przy budowaniu: nazwa i ikona launchera z panelu (Wygląd launchera). Nazwa trafia wszędzie, gdzie widzi ją gracz:
//  - config.json → okno launchera, folder ustawień i domyślny folder gry (przenosi je src-tauri/src/folders.rs),
//  - tauri.conf.json → instalator, skróty, plik .exe, wpis w „Zainstalowanych aplikacjach”,
//  - build/slug.txt → nazwy plików wydania (scripts/release-files.js).
// Ikona → build/icon.png (plik .exe, skrót, instalator) i renderer/app-icon.png (okno, zanim wczyta się ikona z panelu).
// Identyfikator pl.glonft.launcher się nie zmienia, więc instalator podmienia starą wersję zamiast instalować drugą obok.
// Do testów: BRANDING_NAME="Inna Nazwa" node scripts/fetch-branding.js (bez pytania panelu).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config.json'), 'utf8'));

/** Wszystkie nazwy z jednej nazwy z panelu; null, gdy panel nie ma własnej. */
function names(raw) {
  const name = typeof raw === 'string' ? raw.replace(/[^\p{L}\p{N} ._'!-]/gu, '').trim().slice(0, 40).trim() : '';
  // folder w Windows nie może kończyć się kropką ani nazywać się np. „con”
  let dataDirName = name.replace(/^[. ]+|[. ]+$/g, '');
  if (!dataDirName) return null;
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(dataDirName)) dataDirName = `Launcher ${dataDirName}`;
  const appName = dataDirName.replace(/[ _-]+launcher$/i, '');
  const ascii = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'Launcher';
  let game = ascii(appName).toLowerCase();
  if (game === 'minecraft') game = 'minecraft-launcher'; // .minecraft to folder oficjalnego launchera
  return { launcherName: name, appName, dataDirName, gameDirName: `.${game}`, slug: ascii(dataDirName) };
}

function applyName(raw) {
  const n = names(raw);
  if (!n) { console.log('Panel nie ma własnej nazwy – zostaje „MelinaSMP Launcher”.'); return; }
  const { slug, ...conf } = n;
  const edit = (f, change) => {
    const file = path.join(__dirname, '..', f);
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    change(j);
    fs.writeFileSync(file, JSON.stringify(j, null, 2) + '\n');
  };
  edit('config.json', (c) => Object.assign(c, conf));
  edit('src-tauri/tauri.conf.json', (t) => {
    t.productName = n.launcherName;
    t.mainBinaryName = slug;
    t.bundle.shortDescription = n.launcherName;
  });
  fs.writeFileSync(path.join(__dirname, '..', 'build', 'slug.txt'), slug);
  console.log(`Nazwa z panelu: „${n.launcherName}” (pliki: ${slug}-…, foldery: ${n.dataDirName}, ${n.gameDirName})`);
}

module.exports = { names };
if (require.main === module) (async () => {
  if (process.env.BRANDING_NAME) return applyName(process.env.BRANDING_NAME);
  const res = await fetch(config.manifestUrl, { headers: { 'Cache-Control': 'no-cache' } });
  if (!res.ok) throw new Error(`manifest: HTTP ${res.status}`);
  const m = await res.json();
  applyName(m.appearance && m.appearance.appName);
  const icon = m.appearance && m.appearance.icon;
  if (!icon || !/^https:\/\//.test(icon.url || '') || !/^[0-9a-f]{40}$/i.test(icon.sha1 || '')) {
    console.log('Panel nie ma własnej ikony – zostaje domyślna.');
    return;
  }
  const r = await fetch(icon.url);
  if (!r.ok) throw new Error(`ikona: HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (crypto.createHash('sha1').update(buf).digest('hex') !== icon.sha1.toLowerCase()) throw new Error('ikona nie zgadza się z sumą kontrolną');
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('ikona nie jest plikiem PNG');
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  if (w !== h || w < 256) throw new Error(`ikona musi być kwadratem co najmniej 256×256 (jest ${w}×${h})`);
  for (const f of ['build/icon.png', 'renderer/app-icon.png']) fs.writeFileSync(path.join(__dirname, '..', f), buf);
  console.log(`Ikona z panelu: ${w}×${h}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
