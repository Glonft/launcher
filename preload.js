const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (ch, ...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('launcher', {
  getApp: () => invoke('app:get'),
  getChangelog: () => invoke('changelog:get'),
  refreshInfo: () => invoke('info:refresh'),
  pingServer: () => invoke('server:ping'),
  getPlayers: () => invoke('server:players'),
  backgroundImage: (bg) => invoke('appearance:background', bg),
  image: (img) => invoke('appearance:image', img),
  themeSaveImage: (bytes) => invoke('theme:saveImage', bytes),
  themeImage: (file) => invoke('theme:image', file),
  serverThemeImage: (img) => invoke('theme:serverImage', img),
  discordCounts: () => invoke('discord:counts'),
  winMinimize: () => invoke('win:minimize'),
  winToggleMax: () => invoke('win:toggleMax'),
  winClose: () => invoke('win:close'),

  getAccounts: () => invoke('accounts:get'),
  addOffline: (name) => invoke('accounts:addOffline', name),
  addMicrosoft: () => invoke('accounts:addMicrosoft'),
  selectAccount: (id) => invoke('accounts:select', id),
  removeAccount: (id) => invoke('accounts:remove', id),
  logout: () => invoke('accounts:logout'),
  loginServer: (nick, password, remember) => invoke('accounts:loginServer', nick, password, remember),
  registerServer: (nick, email, password, remember) => invoke('accounts:registerServer', nick, email, password, remember),
  forgotPassword: (who) => invoke('accounts:forgot', who),
  myEmail: () => invoke('accounts:myEmail'),
  changeEmail: (email) => invoke('accounts:changeEmail', email),

  getSkin: (opts) => invoke('skin:get', opts),
  pickSkin: () => invoke('skin:pick'),
  setSkin: (file, variant) => invoke('skin:set', file, variant),
  resetSkin: () => invoke('skin:reset'),
  setCape: (capeId) => invoke('skin:setCape', capeId),
  copySkinCommand: () => invoke('skin:copyCommand'),

  play: (opts) => invoke('game:play', opts),
  cancelPlay: () => invoke('game:cancel'),
  myMods: () => invoke('mymods:list'),
  myModsSearch: (q, opts) => invoke('mymods:search', q, opts),
  myModsPackIds: () => invoke('mymods:packIds'),
  myModsAddModrinth: (id, kind) => invoke('mymods:addModrinth', id, kind),
  myModsNeedIris: () => invoke('mymods:needIris'),
  myModsInstalled: () => invoke('mymods:installed'),
  myModsAddFile: (p) => invoke('mymods:addFile', p),
  myModsToggle: (id, on) => invoke('mymods:toggle', id, on),
  myModsRemove: (id) => invoke('mymods:remove', id),
  myModsUpdates: () => invoke('mymods:updates'),
  myModsUpdate: (u) => invoke('mymods:update', u),
  pathForFile: (f) => webUtils.getPathForFile(f),
  repair: () => invoke('game:repair'),
  openFolder: () => invoke('game:openFolder'),
  openExternal: (url) => invoke('open:external', url),

  getSettings: () => invoke('settings:get'),
  saveSettings: (s) => invoke('settings:set', s),
  pickFolder: () => invoke('settings:pickFolder'),
  changeGameDir: (dir, move) => invoke('settings:changeGameDir', dir, move),

  getUpdate: () => invoke('update:get'),
  checkUpdate: () => invoke('update:check'),
  installUpdate: () => invoke('update:install'),
  startUpdate: (o) => invoke('update:start', o),
  laterUpdate: () => invoke('update:later'),
  showUpdateFile: () => invoke('update:showFile'),

  on: (channel, cb) => {
    if (['log', 'progress', 'state', 'error', 'info', 'update', 'seed', 'zoom', 'winstate', 'accounts', 'dir:progress'].includes(channel)) {
      ipcRenderer.on(channel, (_e, data) => cb(data));
    }
  },
});
