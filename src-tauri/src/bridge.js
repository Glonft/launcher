// Most między oknem (renderer/) a Rustem: to samo window.launcher, które w wersji Electron daje preload.js.
// Dzięki temu renderer/ jest wspólny dla obu wersji. Nowa funkcja w preload.js = nowy wpis tutaj i w app.rs.
(() => {
  // okno logowania Microsoft i ramki nie dostają mostu
  if (window.top !== window || !/(^|\.)localhost$/.test(location.hostname)) return;
  const T = window.__TAURI__;
  const call = (ch, ...args) => T.core.invoke('call', { ch, args: args.map((a) => (a === undefined ? null : a)) }).catch((e) => { throw new Error(String((e && e.message) || e)); });
  const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
  const paths = new WeakMap(); // upuszczony plik → ścieżka na dysku

  const api = { pathForFile: (f) => paths.get(f) || '', themeSaveImage: (bytes) => call('theme:saveImage', b64(bytes)) };
  const names = {
    getApp: 'app:get', getChangelog: 'changelog:get', changesSeen: 'changelog:seen', refreshInfo: 'info:refresh', pingServer: 'server:ping', getPlayers: 'server:players', playerSkin: 'server:playerSkin',
    backgroundImage: 'appearance:background', image: 'appearance:image', themeImage: 'theme:image', serverThemeImage: 'theme:serverImage',
    discordCounts: 'discord:counts', winMinimize: 'win:minimize', winToggleMax: 'win:toggleMax', winClose: 'win:close',
    getAccounts: 'accounts:get', addOffline: 'accounts:addOffline', addMicrosoft: 'accounts:addMicrosoft', selectAccount: 'accounts:select',
    removeAccount: 'accounts:remove', logout: 'accounts:logout', loginServer: 'accounts:loginServer', registerServer: 'accounts:registerServer', confirmServer: 'accounts:confirmServer',
    forgotPassword: 'accounts:forgot', myEmail: 'accounts:myEmail', changeEmail: 'accounts:changeEmail',
    getSkin: 'skin:get', pickSkin: 'skin:pick', removeSkin: 'skin:remove', editSkin: 'skin:edit', orderSkins: 'skin:order', pickTexture: 'skin:pickTexture', setSkin: 'skin:set', resetSkin: 'skin:reset', setCape: 'skin:setCape', copySkinCommand: 'skin:copyCommand',
    cosmetics: 'cosmetics:get', equipCosmetic: 'cosmetics:equip', cosmeticLooks: 'cosmetics:looks', cosmeticImage: 'cosmetics:image',
    play: 'game:play', cancelPlay: 'game:cancel', repair: 'game:repair', openFolder: 'game:openFolder', openExternal: 'open:external',
    myMods: 'mymods:list', myModsSearch: 'mymods:search', myModsPackIds: 'mymods:packIds', myModsAddModrinth: 'mymods:addModrinth',
    myModsNeedIris: 'mymods:needIris', myModsInstalled: 'mymods:installed', myModsAddFile: 'mymods:addFile', myModsToggle: 'mymods:toggle',
    myModsRemove: 'mymods:remove', myModsUpdates: 'mymods:updates', myModsUpdate: 'mymods:update',
    getSettings: 'settings:get', saveSettings: 'settings:set', pickFolder: 'settings:pickFolder', changeGameDir: 'settings:changeGameDir',
    getUpdate: 'update:get', checkUpdate: 'update:check', installUpdate: 'update:install', startUpdate: 'update:start', laterUpdate: 'update:later', showUpdateFile: 'update:showFile',
  };
  for (const [k, ch] of Object.entries(names)) api[k] = (...a) => call(ch, ...a);
  const EVENTS = ['log', 'progress', 'state', 'error', 'info', 'update', 'seed', 'zoom', 'winstate', 'accounts', 'ban', 'dir:progress'];
  api.on = (ch, cb) => { if (EVENTS.includes(ch)) T.event.listen(ch, (e) => cb(e.payload)); };
  Object.defineProperty(window, 'launcher', { value: Object.freeze(api) });

  document.addEventListener('DOMContentLoaded', () => {
    if (/Linux/.test(navigator.userAgent)) document.documentElement.classList.add('webkitgtk');
    // przeciąganie okna: Electron robi to przez -webkit-app-region w CSS
    document.querySelector('.drag-strip')?.setAttribute('data-tauri-drag-region', '');
  });
  // linki otwierają się w przeglądarce, nigdy w oknie launchera
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[target="_blank"], a[href^="http"]');
    if (!a) return;
    e.preventDefault();
    if (/^https:\/\//.test(a.href)) api.openExternal(a.href);
  });
  window.open = (url) => { if (/^https:\/\//.test(String(url))) api.openExternal(String(url)); return null; };
  // skróty przeglądarki (odświeżanie, drukowanie, szukanie) nie mają sensu w launcherze; Ctrl +/-/0 zmienia rozmiar interfejsu
  window.addEventListener('keydown', (e) => {
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
    if (mod && ['+', '=', '-', '_', '0'].includes(e.key)) { e.preventDefault(); call('zoom:key', e.key); return; }
    if (['F3', 'F5', 'F7'].includes(e.key) || (mod && ['r', 'p', 'f', 'g', 'j', 'u', 's', 'o'].includes(e.key.toLowerCase())) || (e.altKey && ['ArrowLeft', 'ArrowRight'].includes(e.key))) e.preventDefault();
  }, true);

  // Pliki upuszczone na okno: system oddaje ścieżki Rustowi, a my odtwarzamy z nich zwykłe zdarzenia strony.
  let over = null;
  const fire = (target, type, files = []) => {
    const ev = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'dataTransfer', { value: { files, types: ['Files'], dropEffect: 'copy' } });
    target.dispatchEvent(ev);
  };
  const at = (p) => document.elementFromPoint(p.x / devicePixelRatio, p.y / devicePixelRatio);
  const leave = () => { if (over && over.isConnected) fire(over, 'dragleave'); over = null; };
  const move = ({ payload }) => {
    const t = at(payload.position);
    if (t !== over) { leave(); over = t; }
    if (t) fire(t, 'dragover');
  };
  T.event.listen('tauri://drag-enter', move);
  T.event.listen('tauri://drag-over', move);
  T.event.listen('tauri://drag-leave', leave);
  T.event.listen('tauri://drag-drop', async ({ payload }) => {
    const t = at(payload.position);
    leave();
    if (!t) return;
    const image = !!t.closest('.te-drop'); // tylko tło motywu potrzebuje zawartości pliku
    const files = await Promise.all(payload.paths.map(async (p) => {
      const name = p.split(/[\\/]/).pop();
      const type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }[name.split('.').pop().toLowerCase()] || '';
      const bytes = image && type ? await call('drop:read', p).catch(() => null) : null;
      const f = new File(bytes ? [Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))] : [], name, { type });
      paths.set(f, p);
      return f;
    }));
    fire(t, 'drop', files);
  });
})();
