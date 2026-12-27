// Nowe wydanie na życzenie (przycisk w panelu): node scripts/bump-release.js
// RELEASE_NOTES – punkty changeloga (po jednym w linii), RELEASED – "true", gdy obecna wersja ma już wydanie.
// Gdy ma: podbija ostatnią liczbę wersji. Gdy nie ma (np. poprzednie budowanie padło): zostaje ta sama wersja.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const file = (f) => path.join(root, f);
const items = String(process.env.RELEASE_NOTES || '')
  .split(/\r?\n/)
  .map((l) => l.replace(/<!--|-->/g, '').replace(/^\s*[-•*]\s*/, '').trim().slice(0, 200))
  .filter(Boolean)
  .slice(0, 10);
if (!items.length) { console.error('BŁĄD: brak treści changeloga.'); process.exit(1); }

const pkg = JSON.parse(fs.readFileSync(file('package.json'), 'utf8'));
let version = pkg.version;
if (process.env.RELEASED === 'true') {
  const [a, b, c] = version.split('.').map(Number);
  version = `${a}.${b}.${c + 1}`;
  pkg.version = version;
  fs.writeFileSync(file('package.json'), JSON.stringify(pkg, null, 2) + '\n');
  if (fs.existsSync(file('package-lock.json'))) {
    const lock = JSON.parse(fs.readFileSync(file('package-lock.json'), 'utf8'));
    lock.version = version;
    if (lock.packages && lock.packages['']) lock.packages[''].version = version;
    fs.writeFileSync(file('package-lock.json'), JSON.stringify(lock, null, 2) + '\n');
  }
}

const lines = fs.readFileSync(file('CHANGELOG.md'), 'utf8').split('\n');
const comment = lines.findIndex((l) => l.includes('-->')); // przykład w komentarzu na górze pomijamy
const isHead = (l, i) => i > comment && l.startsWith('## ');
const own = lines.findIndex((l, i) => isHead(l, i) && l.split(/\s+/)[1] === version);
const bullets = items.map((i) => `- ${i}`);
if (own >= 0) {
  let end = lines.findIndex((l, i) => i > own && l.startsWith('## '));
  if (end < 0) end = lines.length;
  while (end > own + 1 && !lines[end - 1].trim()) end -= 1;
  const have = new Set(lines.slice(own, end));
  lines.splice(end, 0, ...bullets.filter((b) => !have.has(b)));
} else {
  const date = new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date());
  let at = lines.findIndex(isHead);
  if (at < 0) at = lines.length;
  lines.splice(at, 0, `## ${version} – ${date}`, ...bullets, '');
}
fs.writeFileSync(file('CHANGELOG.md'), lines.join('\n'));
console.log(`Wersja ${version}\n${bullets.join('\n')}`);
