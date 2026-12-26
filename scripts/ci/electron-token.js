// Test zgodności zapisanych logowań (tylko CI, Windows): electron scripts/ci/electron-token.js <zapisz|sprawdz> <folder>
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

const [mode, dir] = process.argv.slice(-2);
fs.mkdirSync(dir, { recursive: true });
app.setPath('userData', path.resolve(dir)); // tak jak main.js
app.whenReady().then(() => {
  if (mode === 'zapisz') {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('safeStorage niedostępny');
    const token = safeStorage.encryptString('token-z-electrona').toString('base64');
    fs.writeFileSync(path.join(dir, 'accounts.json'), JSON.stringify({ active: 'melina:ci', list: [{ id: 'melina:ci', type: 'melina', name: 'ci', remember: true, token, tokenEnc: true }] }));
  } else {
    const got = safeStorage.decryptString(Buffer.from(fs.readFileSync(path.join(dir, 'z-rusta.txt'), 'utf8'), 'base64'));
    if (got !== 'token-z-rusta') throw new Error(`Electron odczytał: ${got}`);
    fs.writeFileSync(path.join(dir, 'ok.txt'), 'ok');
  }
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
