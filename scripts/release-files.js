// Pliki wydania wersji Rust: node scripts/release-files.js <folder z plikami> [slug]
// Zmienia nazwy zbudowanych plików na <slug>-Setup.exe, <slug>-Portable.exe, <slug>.AppImage i tworzy:
//  - update.json – czyta go launcher w Ruście,
//  - latest.yml i latest-linux.yml – czytają je zainstalowane launchery Electron (electron-updater),
//    dzięki czemu same przechodzą na wersję Rust.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const dir = path.resolve(process.argv[2]);
const slug = process.argv[3] || 'MelinaSMP-Launcher';
const { version } = require('../package.json');
const all = fs.readdirSync(dir);

function take(match, name) {
  const found = all.filter((f) => match.test(f));
  if (found.length !== 1) throw new Error(`${match}: oczekiwano jednego pliku, jest ${found.length} (${all.join(', ')})`);
  const file = path.join(dir, name);
  fs.renameSync(path.join(dir, found[0]), file);
  const h = crypto.createHash('sha512').update(fs.readFileSync(file)).digest();
  return { name, sha512: h.toString('hex'), b64: h.toString('base64'), size: fs.statSync(file).size };
}
const setup = take(/setup\.exe$/i, `${slug}-Setup.exe`);
const portable = take(/^(melinasmp-launcher|.*-Portable)\.exe$/i, `${slug}-Portable.exe`);
const appimage = take(/\.AppImage$/, `${slug}.AppImage`);

const pub = ({ name, sha512, size }) => ({ name, sha512, size });
fs.writeFileSync(path.join(dir, 'update.json'), JSON.stringify({
  version, files: { 'windows-setup': pub(setup), 'windows-portable': pub(portable), 'linux-appimage': pub(appimage) },
}, null, 2));
const yml = (f) => `version: ${version}\nfiles:\n  - url: ${f.name}\n    sha512: ${f.b64}\n    size: ${f.size}\npath: ${f.name}\nsha512: ${f.b64}\nreleaseDate: '${new Date().toISOString()}'\n`;
fs.writeFileSync(path.join(dir, 'latest.yml'), yml(setup));
fs.writeFileSync(path.join(dir, 'latest-linux.yml'), yml(appimage));
console.log(fs.readdirSync(dir).map((f) => `${f} ${(fs.statSync(path.join(dir, f)).size / 1e6).toFixed(1)} MB`).join('\n'));
