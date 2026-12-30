const $ = (id) => document.getElementById(id);
const L = window.launcher;
const cleanErr = (e) => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const el = (tag, props = {}, ...children) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'style' && typeof v === 'string') n.style.cssText = v;
    else if (k.includes('-')) n.setAttribute(k, v); // aria-*, data-*
    else n[k] = v;
  }
  for (const c of children.flat()) if (c != null) n.append(c);
  return n;
};
const headUrl = (name, size = 36) => `https://mc-heads.net/avatar/${encodeURIComponent(name)}/${size}`;

// Główki kont z tego komputera: wycinane ze skina ustawionego w launcherze (mc-heads zna tylko skiny premium).
const HEADS_KEY = 'melina.heads';
let steveFresh = false;
let heads = {};
try { heads = JSON.parse(localStorage.getItem(HEADS_KEY)) || {}; } catch { /* zostaje puste */ }
const headKey = (a) => `${a.type === 'microsoft' ? 'ms' : 'np'}:${a.name}`;
/** Adres główki konta; konto non-premium bez własnego skina ma główkę Steve'a. */
const accountHead = (a) => heads[headKey(a)] || (a.type === 'microsoft' ? headUrl(a.name) : heads.steve || '');
function cutHead(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = reject;
    img.onload = () => {
      const c = el('canvas', { width: 8, height: 8 });
      const g = c.getContext('2d');
      const k = img.width / 64;
      g.imageSmoothingEnabled = false;
      g.drawImage(img, 8 * k, 8 * k, 8 * k, 8 * k, 0, 0, 8, 8);
      // czapka; w dawnych skinach 64×32 bywa zamalowana w całości i gra jej wtedy nie pokazuje
      const hat = el('canvas', { width: 8, height: 8 }).getContext('2d');
      hat.imageSmoothingEnabled = false;
      hat.drawImage(img, 40 * k, 8 * k, 8 * k, 8 * k, 0, 0, 8, 8);
      const solid = img.height * 2 === img.width && hat.getImageData(0, 0, 8, 8).data.every((v, i) => i % 4 !== 3 || v > 127);
      if (!solid) g.drawImage(hat.canvas, 0, 0);
      resolve(c.toDataURL('image/png'));
    };
    img.src = url;
  });
}
function paintHeads() {
  const { active } = accountsState;
  if (active) $('rail-head').style.backgroundImage = `url("${accountHead(active)}")`;
  showRemembered(accountsState);
}
/** Zapamiętuje główkę z aktualnego skina konta (dataUrl = null: brak własnego skina). */
async function updateHead(a, dataUrl) {
  if (!a) return;
  try {
    if (dataUrl) heads[headKey(a)] = await cutHead(dataUrl); else delete heads[headKey(a)];
    if (!steveFresh) { heads.steve = await cutHead('steve.png'); steveFresh = true; } // raz na uruchomienie, bo plik mógł się zmienić w nowej wersji
    localStorage.setItem(HEADS_KEY, JSON.stringify(heads));
  } catch { /* zostaje poprzednia główka */ }
  paintHeads();
}

let appState = 'idle';
let accountsState = { active: null, list: [] };
let currentServer = null;

// ---------- log / postęp ----------
let logText = '';
let logTimer = null;
/** Gra potrafi wypisać setki linii na sekundę, więc okienko logu odświeża się najwyżej co 100 ms. */
function addLog(msg) {
  // linie launchera w języku interfejsu; logi samej gry (wiele linii naraz albo „[…”) bez zmian
  if (!/^\[|\n/.test(msg)) msg = I18N.tr(msg);
  logText += msg + '\n';
  if (logText.length > 40000) logText = logText.slice(-30000);
  logTimer = logTimer || setTimeout(() => {
    logTimer = null;
    const log = $('log');
    log.textContent = logText;
    log.scrollTop = log.scrollHeight;
  }, 100);
}
/** Log na ekranie Start – wysuwa się przed kafelki (Wydarzenia i Graj chowają się za nim). */
function setLog(show) {
  $('log-wrap').classList.toggle('open', show);
  $('page-home').classList.toggle('log-open', show);
  $('btn-log').title = show ? 'Ukryj log' : 'Pokaż log';
  $('btn-log').classList.toggle('active', show);
  if (show) { const log = $('log'); log.scrollTop = log.scrollHeight; }
}
$('btn-log').onclick = (e) => { e.preventDefault(); setLog(!$('log-wrap').classList.contains('open')); };
// klik poza konsolą ją zamyka
document.addEventListener('mousedown', (e) => {
  if ($('log-wrap').classList.contains('open') && !e.target.closest('#log-wrap, #btn-log')) setLog(false);
});
$('btn-log-close').onclick = () => setLog(false);

// ---------- informacje z paczki (serwer, newsy) ----------
function showInfo(info) {
  if (!info) return;
  const srv = info.server;
  if (srv) {
    currentServer = srv;
  }
  if ('announcement' in info) {
    const a = info.announcement;
    const box = $('announcement');
    box.classList.toggle('hidden', !(a && a.text));
    box.classList.toggle('warn', !!(a && a.level === 'warn'));
    box.textContent = (a && a.text) || '';
  }
  if ('discord' in info) {
    discordLink = info.discord || null;
    $('btn-discord').href = discordLink || '#';
    applyDiscord();
  }
  if ('appearance' in info) applyAppearance(info.appearance);
  if (Array.isArray(info.serverChangelog)) { serverChangelog = info.serverChangelog; if (page === 'changelog') renderChangelog(); }
  if ('requiredLauncher' in info) {
    const box = $('launcher-outdated');
    box.classList.toggle('hidden', !info.requiredLauncher);
    box.textContent = info.requiredLauncher
      ? `Ten serwer wymaga launchera ${info.requiredLauncher} lub nowszego. Zaktualizuj launcher, żeby zagrać.`
      : '';
    if (info.requiredLauncher) L.getUpdate().then(showUpdate).catch(() => {});
  }
  if (info.server && info.server.name) { $('login-server').textContent = info.server.name; }
  if (!Array.isArray(info.news)) return;
  renderNews(info.news);
}

// bez przeciągania obrazków i tekstu z okna launchera (pliki .jar/.zip przeciąga się do niego, nie z niego)
document.addEventListener('dragstart', (e) => { if (!(e.target.closest && e.target.closest('input, textarea'))) e.preventDefault(); });
document.addEventListener('contextmenu', (e) => { if (!(e.target.closest && e.target.closest('input, textarea, #log'))) e.preventDefault(); });

// ---------- wygląd od serwera (kolory, tło, układ) ----------
let currentBg = null;
let launcherName = 'Launcher'; // nazwa z tego wydania – z getApp()
function applyAppearance(a) {
  const name = (a && a.appName) || launcherName;
  document.title = name;
  $('brand-name').textContent = name;
  // ikona z panelu: w górnym pasku i w oknie logowania
  const setIcon = (u) => { $('brand-icon').src = u; for (const i of document.querySelectorAll('.login-logo')) i.src = u; };
  let icon = null;
  if (a && a.icon) icon = L.image(a.icon).then((u) => { if (u) setIcon(u); }).catch(() => {}); else setIcon('app-icon.png');
  try { localStorage.setItem('melina.appearance', JSON.stringify({ colors: (a && a.colors) || null })); } catch { /* bez znaczenia */ }
  const l = (a && a.layout) || {};
  applyRail(l);
  lastTiles = (a && a.tiles) || null;
  lastAppearance = a || null;
  lookReady = Promise.all([icon, applyLook()]);
  renderThemes();
}
let lookReady = null; // gotowy wygląd z panelu (ikona i tło) – czeka na to zasłona startowa

// ---------- okno potwierdzenia (zamiast systemowego confirm() – po nim pola tekstowe w Electronie potrafią przestać działać) ----------
function askConfirm(text, { ok = 'Tak', cancel = 'Anuluj', danger = false } = {}) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const yes = el('button', { type: 'button', className: danger ? 'primary-sm danger-btn' : 'primary-sm', textContent: ok });
    const no = el('button', { type: 'button', className: 'ghost-sm', textContent: cancel });
    const box = el('div', { className: 'ask-box', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': text },
      el('p', { textContent: text }), el('div', { className: 'row end ask-btns' }, no, yes));
    const ov = el('div', { className: 'ask-overlay' }, box);
    const done = (v) => {
      document.removeEventListener('keydown', key, true);
      ov.classList.remove('show');
      setTimeout(() => ov.remove(), animOn ? 200 : 0);
      try { if (prevFocus && prevFocus.focus) prevFocus.focus(); } catch { /* nic */ }
      resolve(v);
    };
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); done(false); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); done(true); }
    };
    yes.onclick = () => done(true);
    no.onclick = () => done(false);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) done(false); });
    document.addEventListener('keydown', key, true);
    document.body.append(ov);
    requestAnimationFrame(() => { ov.classList.add('show'); yes.focus(); });
  });
}

// ---------- motywy launchera ----------
// Motyw gracza ('server' = wygląd z panelu, id gotowego motywu albo 'custom:<id>') ma pierwszeństwo przed wyglądem z panelu.
let lastAppearance = null;
// kafelki z ostatniego uruchomienia – rozmycie i przezroczystość od razu, zanim przyjdą ustawienia z panelu
let lastTiles = (() => { try { return JSON.parse(localStorage.getItem('melina.look') || 'null').tiles || null; } catch { return null; } })();
let themeSel = 'server';
let customThemes = [];
let previewTheme = null; // podgląd na żywo z edytora motywu
let lookToken = 0;
let serverBgUrl = null;
const PRESETS = () => window.MelinaThemes || [];
const serverThemes = () => (lastAppearance && lastAppearance.themes) || [];
const hiddenPresets = () => (lastAppearance && lastAppearance.hiddenThemes) || [];
const presetById = (id) => PRESETS().find((t) => t.id === ((window.MelinaThemeAlias || {})[id] || id)) || null;
const FX0 = { gradient: false, angle: 135, glow: 0, glowColor: null, shadow: 40, anim: 'none', emoji: { a: '', b: '', count: 0, speed: 4 } };
const withFx = (t) => ({ cardAlpha: 0, vignette: 0, ...t, fx: { ...FX0, ...(t.fx || {}), emoji: { ...FX0.emoji, ...((t.fx || {}).emoji || {}) } } });

/** Motyw do nałożenia: { colors, image, dim, blur, cardAlpha, vignette, fx } albo null (= wygląd z panelu). */
function effectiveTheme() {
  if (previewTheme) return withFx(previewTheme);
  if (themeSel.startsWith('custom:')) { const c = customThemes.find((t) => `custom:${t.id}` === themeSel); return c ? withFx(c) : null; }
  if (themeSel.startsWith('srv:')) { const t = serverThemes().find((x) => `srv:${x.id}` === themeSel); return t ? withFx({ colors: t.colors, image: t.image ? `srv:${t.id}` : null, dim: t.dim, blur: t.blur }) : null; }
  if (hiddenPresets().includes((presetById(themeSel) || {}).id)) return null;
  const p = presetById(themeSel);
  return p ? withFx({ colors: p.colors, image: `preset:${p.id}`, dim: p.dim, blur: p.blur }) : null;
}

/** Adres obrazka motywu: gotowe tło z launchera albo obrazek gracza z dysku (null, gdy pliku już nie ma). */
async function themeImageUrl(image) {
  if (!image) return null;
  if (image.startsWith('preset:')) { const p = presetById(image.slice(7)); return p ? p.bg : null; }
  if (image.startsWith('srv:')) { const t = serverThemes().find((x) => x.id === image.slice(4)); return t && t.image ? L.serverThemeImage(t.image).catch(() => null) : null; }
  return L.themeImage(image).catch(() => null);
}

function themeMsg(text) {
  const m = $('theme-msg');
  if (!m) return;
  m.textContent = text || '';
  m.classList.toggle('hidden', !text);
}

const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgbaOf = (h, a) => `rgba(${hexRgb(h).join(', ')}, ${a})`;

/** Efekty motywu (gradient, poświata, cień kart, winieta, animacja, latające emoji) – zmienne CSS i klasy na <body>. */
function applyFx(t) {
  const root = document.documentElement;
  const b = document.body;
  const fx = t ? t.fx : FX0;
  const c = t ? t.colors : null;
  const accent = getComputedStyle(root).getPropertyValue('--accent').trim() || '#ffae1a';
  const second = getComputedStyle(root).getPropertyValue('--second').trim() || '#a98bff';
  b.classList.toggle('fx-grad', !!fx.gradient);
  root.style.setProperty('--fx-grad', `linear-gradient(${fx.angle}deg, ${accent}, ${second})`);
  b.classList.toggle('fx-glow', fx.glow > 0);
  root.style.setProperty('--fx-glow', fx.glow > 0 ? `0 0 ${Math.round(6 + fx.glow * 0.34)}px ${rgbaOf(fx.glowColor || (c && c.accent) || accent, (0.25 + fx.glow / 160).toFixed(2))}` : 'none');
  b.classList.toggle('fx-shadow', !!t);
  root.style.setProperty('--fx-card-shadow', `0 ${Math.round(4 + fx.shadow / 6)}px ${Math.round(10 + fx.shadow / 2.5)}px rgba(0, 0, 0, ${(fx.shadow / 110).toFixed(2)})`);
  $('bg-vignette').style.opacity = String(((t && t.vignette) || 0) / 100);
  renderEmoji(animOn ? fx.emoji : null);
}

/** Latające emoji w tle (wyłączone razem z animacjami launchera). */
function renderEmoji(e) {
  const box = $('fx-emoji');
  const list = e ? [e.a, e.b].filter(Boolean) : [];
  const n = list.length ? e.count : 0;
  const key = `${list.join('|')}:${n}:${e ? e.speed : 0}`;
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.replaceChildren();
  for (let i = 0; i < n; i++) {
    const s = el('span', { className: 'fx-em', textContent: list[i % list.length] });
    const dur = (26 - e.speed * 2) * (0.75 + Math.random() * 0.5);
    s.style.left = `${Math.random() * 100}%`;
    s.style.fontSize = `${14 + Math.random() * 18}px`;
    s.style.animationDuration = `${dur.toFixed(1)}s`;
    s.style.animationDelay = `-${(Math.random() * dur).toFixed(1)}s`;
    s.style.setProperty('--sway', `${(Math.random() * 60 - 30).toFixed(0)}px`);
    box.append(s);
  }
}

/** Nakłada kolory, tło i efekty (motyw gracza albo wygląd z panelu). Z płynnym przejściem, gdy animacje są włączone. */
async function applyLook({ animate = false } = {}) {
  const my = ++lookToken;
  const T = window.MelinaTheme;
  const t = effectiveTheme();
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const anim = animate && animOn && !reduce;
  if (anim) {
    document.documentElement.classList.add('theme-anim');
    clearTimeout(applyLook.t);
    applyLook.t = setTimeout(() => document.documentElement.classList.remove('theme-anim'), 420);
  }
  const colors = t ? t.colors : (lastAppearance && lastAppearance.colors);
  if (colors && T) T.apply(colors);
  else if (T) for (const k of Object.keys(T.vars({}))) document.documentElement.style.removeProperty(k);
  // przezroczystość kafelków liczona z kolorów AKTUALNEGO motywu (wcześniej zostawał kolor sprzed zmiany do restartu)
  applyTiles(t && t.cardAlpha ? { opacity: t.cardAlpha, blur: lastTiles ? lastTiles.blur : true } : lastTiles);
  applyFx(t);
  try { localStorage.setItem('melina.look', JSON.stringify({ colors: colors || null, tiles: lastTiles })); } catch { /* bez znaczenia */ }
  let url = null;
  let dim = 0;
  let blur = 0;
  if (t) {
    dim = t.dim || 0; blur = t.blur || 0;
    url = await themeImageUrl(t.image);
    if (my !== lookToken) return;
    if (t.image && !url) themeMsg('Nie znaleziono pliku tła tego motywu. Launcher używa samego koloru tła. Wybierz obrazek jeszcze raz w edycji motywu.');
    else themeMsg('');
  } else {
    themeMsg('');
    const bg = lastAppearance && lastAppearance.background;
    if (bg) {
      dim = bg.dim || 0; blur = bg.blur || 0;
      if (currentBg !== bg.sha1 || !serverBgUrl) {
        currentBg = bg.sha1;
        serverBgUrl = await L.backgroundImage(bg).catch(() => null);
        if (my !== lookToken) return;
      }
      url = serverBgUrl;
    } else { currentBg = null; serverBgUrl = null; }
  }
  if (url && document.body.classList.contains('booting')) { // tło ma być od razu, gdy zniknie zasłona
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {});
    if (my !== lookToken) return;
  }
  const layer = $('bg-layer');
  const css = url ? `url("${url}")` : '';
  const paint = (target) => {
    target.style.filter = blur ? `blur(${blur}px)` : '';
    target.style.backgroundImage = css;
  };
  $('bg-dim').style.opacity = String(dim / 100);
  if (layer.style.backgroundImage === css) { paint(layer); document.body.classList.toggle('has-bg', !!url); preBlur(); return; }
  if (anim && url && document.body.classList.contains('has-bg')) {
    // płynne przejście tła: nowa warstwa zanika nad starą
    const next = $('bg-layer-next');
    paint(next);
    next.classList.add('show');
    setTimeout(() => {
      if (my !== lookToken) return;
      paint(layer);
      preBlur();
      next.classList.remove('show');
    }, 420);
  } else { paint(layer); preBlur(); }
  document.body.classList.toggle('has-bg', !!url);
}

// ---------- rozmyte tło kafelków graczy ----------
// backdrop-filter na wielu kafelkach migał na Windows: przy dymku paska bocznego odświeżała się tylko część kafelka
// i rozmycie wychodziło w niej inne. Tło stoi w miejscu, więc rozmywamy je raz, a kafelki pokazują swój wycinek.
const TILE_BLUR = 14; // tyle samo co backdrop-filter w body.tiles-blur
let preBlurToken = 0;
function preBlurOff() {
  document.body.classList.remove('tiles-pre');
  document.documentElement.style.removeProperty('--pre-blur');
}
async function preBlur() {
  const my = ++preBlurToken;
  const src = ($('bg-layer').style.backgroundImage.match(/^url\("(.*)"\)$/) || [])[1];
  const c = document.createElement('canvas');
  const x = c.getContext('2d');
  // latające emoji ruszają się za kafelkami, a WebKit (Linux) nie rozmywa w canvas – tam zostaje backdrop-filter
  if (!src || !document.body.classList.contains('tiles-blur') || $('fx-emoji').childElementCount || !('filter' in x)) { preBlurOff(); return; }
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    if (my !== preBlurToken) return;
    const W = window.innerWidth, H = window.innerHeight, k = 0.5;
    c.width = Math.ceil(W * k); c.height = Math.ceil(H * k);
    x.scale(c.width / W, c.height / H);
    // jak #bg-layer: 30 px poza oknem, „cover”
    const z = Math.max((W + 60) / img.naturalWidth, (H + 60) / img.naturalHeight);
    const w = img.naturalWidth * z, h = img.naturalHeight * z;
    x.filter = `blur(${Math.hypot(TILE_BLUR, parseFloat(($('bg-layer').style.filter.match(/[\d.]+/) || [0])[0])) * k}px)`;
    x.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
    x.filter = 'none';
    x.fillStyle = `rgba(0, 0, 0, ${Number($('bg-dim').style.opacity) || 0})`;
    x.fillRect(0, 0, W, H);
    const vig = Number($('bg-vignette').style.opacity) || 0;
    if (vig) {
      x.translate(W / 2, H / 2); x.scale(W / Math.SQRT2, H / Math.SQRT2);
      const g = x.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0.45, 'rgba(0, 0, 0, 0)'); g.addColorStop(1, `rgba(0, 0, 0, ${0.85 * vig})`);
      x.fillStyle = g; x.fillRect(-1, -1, 2, 2);
    }
    document.documentElement.style.setProperty('--pre-blur', `url("${c.toDataURL('image/jpeg', 0.92)}")`);
    document.body.classList.add('tiles-pre');
    placePreBlur();
  } catch { if (my === preBlurToken) preBlurOff(); }
}
/** Każdy kafelek dostaje wycinek tła spod siebie (miejsce liczone względem strony, więc animacja zmiany strony nie przeszkadza). */
function placePreBlur() {
  if (!document.body.classList.contains('tiles-pre')) return;
  const at = $('pages').getBoundingClientRect();
  const scroll = $('players-full').parentElement.scrollTop;
  // offset* zamiast getBoundingClientRect kafelka: bez przesunięcia z animacji wjazdu
  const pos = [...$('players-full').querySelectorAll('.player-card')].map((c) => [c, -(at.left + c.offsetLeft), -(at.top + c.offsetTop - scroll)]);
  for (const [c, l, t] of pos) { c.style.setProperty('--pre-x', `${l}px`); c.style.setProperty('--pre-y', `${t}px`); }
}
let preBlurTimer = null;
window.addEventListener('resize', () => { placePreBlur(); clearTimeout(preBlurTimer); preBlurTimer = setTimeout(preBlur, 150); });
document.querySelector('.players-page').addEventListener('scroll', placePreBlur, { passive: true });
new ResizeObserver(placePreBlur).observe($('pages')); // pasek z ogłoszeniem przesuwa stronę

async function saveTheme(patch) {
  try {
    const s = await L.saveSettings(patch);
    if (s && s.settings) { themeSel = s.settings.theme; customThemes = s.settings.customThemes || []; }
  } catch (e) { themeMsg(cleanErr(e)); }
}

/** Wszystkie motywy: wygląd z panelu, gotowe i własne. */
function themeEntries() {
  const srv = (lastAppearance && lastAppearance.colors) || window.MelinaTheme.normalize(null);
  return [
    { key: 'server', kind: 'server', name: 'Motyw serwera', colors: srv },
    ...serverThemes().map((t) => ({ key: `srv:${t.id}`, kind: 'server-theme', name: t.name, colors: t.colors })),
    ...PRESETS().filter((p) => !hiddenPresets().includes(p.id)).map((p) => ({ key: p.id, kind: 'preset', name: p.name, colors: p.colors })),
    ...customThemes.map((c) => ({ key: `custom:${c.id}`, kind: 'custom', name: c.name, colors: c.colors, custom: c })),
  ];
}
const selKey = () => (presetById(themeSel) ? presetById(themeSel).id : themeSel);

/** Zmniejszony obrazek na kafelek: pełne tła (1920×1080) wczytywane naraz przycinały wejście w Motywy. */
async function shrinkImage(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  if (img.naturalWidth <= 640) return url;
  const c = el('canvas', { width: 640, height: Math.max(1, Math.round(img.naturalHeight * 640 / img.naturalWidth)) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}
const miniCache = new Map(); // klucz obrazka → miniatura
function mini(key, load) {
  if (!miniCache.has(key)) {
    const p = Promise.resolve(load()).then((u) => u && shrinkImage(u).catch(() => u));
    miniCache.set(key, p);
    const drop = () => miniCache.delete(key); // nie udało się – następnym razem spróbujemy jeszcze raz
    p.then((u) => { if (!u) drop(); }, drop);
  }
  return miniCache.get(key);
}
/** Obrazek na kafelek motywu (null = brak, wtedy przejście koloru głównego w dodatkowy). */
function tileImage(t) {
  const presetMini = (id) => { const p = presetById(id); return p ? p.bg.replace('themes/', 'themes/mini/') : null; };
  if (t.kind === 'preset') return Promise.resolve(presetMini(t.key));
  if (t.kind === 'custom' && !t.custom.image) return Promise.resolve(null);
  if (t.kind === 'custom' && t.custom.image.startsWith('preset:')) return Promise.resolve(presetMini(t.custom.image.slice(7)));
  if (t.kind === 'custom') return mini(t.custom.image, () => themeImageUrl(t.custom.image));
  if (t.kind === 'server-theme') {
    const s = serverThemes().find((x) => x.id === t.key.slice(4));
    return s && s.image ? mini(JSON.stringify(s.image), () => themeImageUrl(t.key)) : Promise.resolve(null);
  }
  const bg = lastAppearance && lastAppearance.background;
  if (!bg) return Promise.resolve(null);
  return mini(bg.sha1, () => (serverBgUrl && currentBg === bg.sha1 ? serverBgUrl : L.backgroundImage(bg)));
}
/** Kafelek motywu: cały wypełniony tłem motywu + pasek z kółkiem wyboru i nazwą na dole. */
function themeTile(t, active) {
  const prev = el('span', { className: 'tt-prev' });
  prev.style.backgroundImage = `linear-gradient(135deg, ${t.colors.accent}, ${t.colors.second})`;
  tileImage(t).then((u) => { if (u) prev.style.backgroundImage = `url("${u}")`; }).catch(() => {});
  const tile = el('div', { className: `theme-tile${active ? ' active' : ''}` });
  const pick = el('button', { type: 'button', className: 'tt-pick', role: 'radio', 'aria-checked': String(active), 'aria-label': t.name },
    prev, el('span', { className: 'tt-bar' }, el('span', { className: 'tt-radio' }), el('span', { className: 'tt-name', textContent: t.name })));
  pick.onclick = async () => {
    if (themeSel === t.key) return;
    themeSel = t.key;
    renderThemes();
    applyLook({ animate: true });
    await saveTheme({ theme: t.key });
  };
  tile.append(pick);
  if (t.kind === 'custom') {
    const del = el('button', { type: 'button', className: 'tt-act danger', title: 'Usuń', 'aria-label': `Usuń motyw ${t.name}`, innerHTML: '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>' });
    del.onclick = async () => {
      if (!await askConfirm(`Usunąć motyw „${t.name}”?`, { ok: 'Usuń', danger: true })) return;
      customThemes = [];
      const patch = { customThemes };
      if (themeSel === t.key) { themeSel = 'server'; patch.theme = 'server'; applyLook({ animate: true }); }
      await saveTheme(patch);
      renderThemes();
    };
    tile.append(el('span', { className: 'tt-acts' }, del));
  }
  return tile;
}
function renderThemes() {
  const grid = $('theme-grid');
  if (!grid) return;
  const cur = selKey();
  const mine = customThemes[0] || null;
  // „Własny motyw”: tworzy jedyny własny motyw albo otwiera jego edytor
  const add = el('button', { type: 'button', className: 'theme-tile tt-add' },
    el('span', { className: 'tt-plus', innerHTML: mine
      ? '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>'
      : '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>' }),
    el('b', { textContent: 'Własny motyw' }), el('small', { textContent: mine ? 'Zmień kolory i tło' : 'Ustaw własne kolory i tło' }));
  add.onclick = () => openThemeEditor(mine);
  grid.replaceChildren(...themeEntries().map((t) => themeTile(t, t.key === cur)), add);
}

// ---- edytor motywu (panel z prawej, zakładki Palety / Tła / Efekty / Ogólne) ----
let teDraft = null;
let teStart = '';
let teEditing = null; // id edytowanego motywu albo null (nowy)
let teTab = 'palette';
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function hexHsl(h) {
  let [r, g, b] = hexRgb(h).map((v) => v / 255);
  const max = Math.max(r, g, b); const min = Math.min(r, g, b);
  let hh = 0; let ss = 0; const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    ss = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    hh = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hh /= 6;
  }
  return [hh, ss, l];
}
function hslHex(hh, ss, l) {
  const f = (n) => { const k = (n + hh * 12) % 12; const a = ss * Math.min(l, 1 - l); return Math.round((l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255); };
  return `#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Nowy motyw zaczyna się od kopii aktualnie wybranego. */
function teFromCurrent() {
  const t = effectiveTheme() || withFx({ colors: (lastAppearance && lastAppearance.colors) || window.MelinaTheme.normalize(null), image: null, dim: 30, blur: 0 });
  const fx = { ...t.fx, gradient: true, anim: 'none' };
  return JSON.parse(JSON.stringify({ name: 'Własny motyw', colors: t.colors, image: t.image || null, dim: t.dim || 0, blur: 0, cardAlpha: t.cardAlpha || 0, vignette: t.vignette || 0, fx }));
}
function openThemeEditor(existing) {
  teEditing = existing ? existing.id : null;
  teDraft = existing ? withFx(JSON.parse(JSON.stringify(existing))) : withFx(teFromCurrent());
  teDraft.blur = 0;
  teDraft.fx.anim = 'none';
  teStart = JSON.stringify(teDraft);
  $('te-error').textContent = '';
  teTab = 'palette';
  renderThemeEditor();
  previewTheme = teDraft;
  applyLook({ animate: true });
  teLayers(true);
}
/** Pokazuje / chowa edytor z płynnym przejściem; schowany znika z okna (nie blokuje przeciągania launchera). */
function teLayers(show) {
  const els = [$('theme-editor'), $('te-scrim')];
  clearTimeout(teLayers.t);
  $('theme-editor').setAttribute('aria-hidden', String(!show));
  if (show) {
    for (const e of els) e.classList.add('closing'); // już w oknie, ale jeszcze niewidoczny
    void els[0].offsetWidth;
    for (const e of els) { e.classList.add('open'); e.classList.remove('closing'); }
    return;
  }
  for (const e of els) { e.classList.add('closing'); e.classList.remove('open'); }
  teLayers.t = setTimeout(() => { for (const e of els) e.classList.remove('closing'); }, animOn ? 320 : 0);
}
function closeThemeEditor() {
  const ed = $('theme-editor');
  if (!ed.classList.contains('open')) return false;
  teLayers(false);
  previewTheme = null;
  teDraft = null;
  applyLook({ animate: true });
  return true;
}
function teChanged() {
  $('te-save').disabled = !!teEditing && JSON.stringify(teDraft) === teStart; // nowy motyw (kopia wybranego) można zapisać od razu
  previewTheme = { ...teDraft };
  paintTePreview();
  applyLook();
}
/** Mały podgląd launchera na górze edytora (kafelek, przycisk Graj, pole, suwak, tło). */
function paintTePreview() {
  const box = $('te-preview-box');
  window.MelinaTheme.apply(teDraft.colors, box);
  box.classList.toggle('grad', !!teDraft.fx.gradient);
  box.style.setProperty('--tp-grad', `linear-gradient(${teDraft.fx.angle}deg, ${teDraft.colors.accent}, ${teDraft.colors.second})`);
  box.style.setProperty('--tp-glow', teDraft.fx.glow ? `0 0 ${Math.round(6 + teDraft.fx.glow * 0.3)}px ${rgbaOf(teDraft.fx.glowColor || teDraft.colors.accent, 0.6)}` : 'none');
  box.style.setProperty('--tp-card', rgbaOf(teDraft.colors.card, (1 - teDraft.cardAlpha / 100).toFixed(2)));
  const bg = $('tp-bg');
  bg.style.backgroundColor = teDraft.colors.bg;
  bg.style.filter = teDraft.blur ? `blur(${Math.round(teDraft.blur / 3)}px)` : '';
  bg.style.setProperty('--tp-dim', String(teDraft.dim / 100));
  themeImageUrl(teDraft.image).then((u) => { bg.style.backgroundImage = u ? `url("${u}")` : ''; });
}

// elementy edytora
function teSlider({ value, min, max, step = 1, onInput, label }) {
  const r = el('input', { type: 'range', min, max, step, value, className: 'te-range', 'aria-label': label });
  r.oninput = () => onInput(Number(r.value));
  return r;
}
/** Rząd z kolorem: próbka (klik otwiera pełną paletę) · suwak · HEX albo wartość. */
function teColorRow(label, get, set, { slider = 'light', sliderLabel, hex = true } = {}) {
  const picker = el('input', { type: 'color', className: 'te-picker', value: get(), 'aria-label': label });
  const sw = el('button', { type: 'button', className: 'te-swatch', 'aria-label': `${label}: paleta` }, el('i'));
  const paintSw = () => { sw.firstChild.style.background = get(); };
  sw.onclick = () => picker.click();
  const hexIn = el('input', { className: 'te-hex', value: get(), maxLength: 7, 'aria-label': `${label} (HEX)` });
  let rng;
  if (slider === 'light') {
    rng = teSlider({ value: Math.round(hexHsl(get())[2] * 100), min: 4, max: 96, label: sliderLabel || `${label}: jasność`, onInput: (v) => { const [hh, ss] = hexHsl(get()); set(hslHex(hh, ss, v / 100)); sync(false); } });
  } else rng = slider;
  const sync = (light = true) => { picker.value = get(); hexIn.value = get(); paintSw(); if (light && slider === 'light') rng.value = Math.round(hexHsl(get())[2] * 100); teChanged(); };
  picker.oninput = () => { set(picker.value); sync(); };
  hexIn.oninput = () => { const v = hexIn.value.trim(); if (/^#[0-9a-f]{6}$/i.test(v)) { set(v.toLowerCase()); picker.value = v; paintSw(); if (slider === 'light') rng.value = Math.round(hexHsl(v)[2] * 100); teChanged(); } };
  paintSw();
  return el('div', { className: 'te-row' }, el('span', { className: 'te-label', textContent: label }),
    el('div', { className: 'te-ctl' }, sw, picker, rng, hex ? hexIn : el('b', { className: 'te-val' })));
}
function teValRow(label, { value, min, max, unit = '%', onInput }) {
  const val = el('b', { className: 'te-val', textContent: `${value}${unit}` });
  const r = teSlider({ value, min, max, label, onInput: (v) => { val.textContent = `${v}${unit}`; onInput(v); teChanged(); } });
  return el('div', { className: 'te-row' }, el('span', { className: 'te-label', textContent: label }), el('div', { className: 'te-ctl' }, r, val));
}
function teToggle(label, on, onChange) {
  const b = el('input', { type: 'checkbox', className: 'switch', checked: on, 'aria-label': label });
  b.onchange = () => { onChange(b.checked); teChanged(); };
  return el('label', { className: 'te-row te-inline' }, el('span', { className: 'te-label', textContent: label }), b);
}
function teUseFile(file) {
  $('te-error').textContent = '';
  if (!file) return;
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { $('te-error').textContent = 'Wybierz obrazek PNG, JPG albo WEBP.'; return; }
  if (file.size > 10 * 1024 * 1024) { $('te-error').textContent = 'Obrazek jest za duży (maksymalnie 10 MB).'; return; }
  file.arrayBuffer().then((buf) => L.themeSaveImage(new Uint8Array(buf))).then((r) => {
    teDraft.image = r.file;
    renderThemeEditor();
    teChanged();
  }).catch((e) => { $('te-error').textContent = cleanErr(e); });
}

function renderThemeEditor() {
  const d = teDraft;
  for (const b of document.querySelectorAll('.te-tabs button')) b.classList.toggle('active', b.dataset.tab === teTab);
  const body = $('te-body');
  const C = d.colors;
  let rows = [];
  if (teTab === 'palette') {
    rows = [
      teColorRow('Kolor wiodący (Primary)', () => C.accent, (v) => { C.accent = v; }),
      teColorRow('Kolor dodatkowy', () => C.second, (v) => { C.second = v; }),
    ];
  } else if (teTab === 'bg') {
    const alphaVal = el('b', { className: 'te-val', textContent: `${d.cardAlpha}%` });
    const alphaR = teSlider({ value: d.cardAlpha, min: 0, max: 90, label: 'Przezroczystość kart', onInput: (v) => { d.cardAlpha = v; alphaVal.textContent = `${v}%`; teChanged(); } });
    const mainRow = teColorRow('Tło ciemniejsze (Główne)', () => C.bg, (v) => { C.bg = v; });
    const cardRow = teColorRow('Tło karty (Przezroczyste)', () => C.card, (v) => { C.card = v; }, { slider: alphaR, hex: false });
    cardRow.querySelector('.te-val').replaceWith(alphaVal);
    const prev = el('div', { className: 'te-drop' }, el('span', { className: 'muted', textContent: 'Bez obrazka, sam kolor tła' }));
    themeImageUrl(d.image).then((u) => { if (u) prev.replaceChildren(el('img', { src: u, alt: '' })); });
    prev.addEventListener('dragover', (e) => { e.preventDefault(); prev.classList.add('over'); });
    prev.addEventListener('dragleave', () => prev.classList.remove('over'));
    prev.addEventListener('drop', (e) => { e.preventDefault(); prev.classList.remove('over'); teUseFile(e.dataTransfer.files[0]); });
    const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', className: 'hidden' });
    file.onchange = () => { teUseFile(file.files[0]); file.value = ''; };
    const pickB = el('button', { type: 'button', textContent: 'Zmień obrazek…' });
    pickB.onclick = () => file.click();
    const noB = el('button', { type: 'button', className: 'ghost-sm', textContent: 'Usuń obrazek' });
    noB.onclick = () => { d.image = null; renderThemeEditor(); teChanged(); };
    rows = [
      mainRow, cardRow,
      teValRow('Winieta', { value: d.vignette, min: 0, max: 100, onInput: (v) => { d.vignette = v; } }),
      el('h3', { textContent: 'Obrazek tła' }),
      teValRow('Przyciemnienie', { value: d.dim, min: 0, max: 80, onInput: (v) => { d.dim = v; } }),
      prev,
      el('div', { className: 'row te-bg-btns' }, pickB, noB, file),
      el('p', { className: 'hint', textContent: 'PNG, JPG lub WEBP, do 10 MB. Możesz też przeciągnąć plik na podgląd.' }),
    ];
  } else if (teTab === 'fx') {
    const F = d.fx;
    const glowRow = teColorRow('Cień glow', () => F.glowColor || C.accent, (v) => { F.glowColor = v; }, { slider: null, hex: false });
    const glowVal = el('b', { className: 'te-val', textContent: `${F.glow}%` });
    glowRow.querySelector('.te-ctl').replaceChildren(...[...glowRow.querySelector('.te-ctl').children].slice(0, 2),
      teSlider({ value: F.glow, min: 0, max: 100, label: 'Natężenie poświaty', onInput: (v) => { F.glow = v; glowVal.textContent = `${v}%`; teChanged(); } }), glowVal);
    const emo = (k, label) => { const i = el('input', { className: 'te-emoji', value: F.emoji[k], maxLength: 4, placeholder: '🌸', 'aria-label': label }); i.oninput = () => { F.emoji[k] = Array.from(i.value).slice(0, 2).join(''); teChanged(); }; return i; };
    rows = [
      teToggle('Gradient główny', F.gradient, (v) => { F.gradient = v; }),
      teValRow('Kąt gradientu', { value: F.angle, min: 0, max: 360, unit: '°', onInput: (v) => { F.angle = v; } }),
      glowRow,
      teValRow('Cień karty', { value: F.shadow, min: 0, max: 100, onInput: (v) => { F.shadow = v; } }),
      el('h3', { textContent: 'Latające emoji' }),
      el('div', { className: 'row te-emojis' }, emo('a', 'Emoji 1'), emo('b', 'Emoji 2')),
      teValRow('Ilość', { value: F.emoji.count, min: 0, max: 40, unit: '', onInput: (v) => { F.emoji.count = v; } }),
      teValRow('Prędkość', { value: F.emoji.speed, min: 1, max: 10, unit: '', onInput: (v) => { F.emoji.speed = v; } }),
    ];
  } else {
    const name = el('input', { value: d.name || '', maxLength: 40, placeholder: 'Mój motyw', 'aria-label': 'Nazwa motywu' });
    name.oninput = () => { d.name = name.value; teChanged(); };
    rows = [el('label', { className: 'field' }, el('span', { textContent: 'Nazwa motywu' }), name)];
  }
  body.replaceChildren(...rows);
  paintTePreview();
  $('te-save').disabled = !!teEditing && JSON.stringify(teDraft) === teStart; // nowy motyw (kopia wybranego) można zapisać od razu
}
for (const b of document.querySelectorAll('.te-tabs button')) b.onclick = () => { teTab = b.dataset.tab; renderThemeEditor(); };
$('te-close').onclick = closeThemeEditor;
$('te-scrim').addEventListener('mousedown', closeThemeEditor);
$('te-save').onclick = async () => {
  const name = (teDraft.name || '').trim() || 'Własny motyw';
  const t = { ...teDraft, name, id: teEditing || `c${Date.now().toString(36)}` };
  customThemes = [t];
  themeSel = `custom:${t.id}`;
  teLayers(false);
  previewTheme = null;
  teDraft = null;
  await saveTheme({ customThemes, theme: themeSel });
  renderThemes();
  applyLook();
};
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && closeThemeEditor()) e.stopImmediatePropagation(); }, true);
L.getSettings().then(({ settings: s }) => {
  themeSel = s.theme || 'server';
  customThemes = s.customThemes || [];
  if (customThemes.length > 1) {
    // limit: jeden własny motyw – zostaje włączony albo pierwszy
    const keep = customThemes.find((t) => `custom:${t.id}` === themeSel) || customThemes[0];
    customThemes = [keep];
    const patch = { customThemes };
    if (themeSel.startsWith('custom:') && themeSel !== `custom:${keep.id}`) { themeSel = `custom:${keep.id}`; patch.theme = themeSel; }
    saveTheme(patch);
  }
  renderThemes();
  applyLook();
}).catch(() => {});

// ---------- układ „Scena” ----------
const imageCache = new Map();
/** Obrazek z panelu (przez launcher – pobrany raz i sprawdzony) do <img>. */
function newsImage(img, target) {
  if (!img) return;
  if (!imageCache.has(img.sha1)) imageCache.set(img.sha1, L.image(img).catch(() => null));
  imageCache.get(img.sha1).then((url) => {
    if (!url) { target.remove(); return; }
    if (target.tagName === 'IMG') target.src = url; else target.style.backgroundImage = `url("${url}")`;
  });
}
/** Pasek boczny: kolejność górnych ikon i ukryte ikony (z panelu). Skin, Graj, Ustawienia i Wyloguj są zawsze. */
const RAIL_IDS = { players: 'btn-players', news: 'nav-news', addons: 'btn-addons', changelog: 'btn-changelog', mymods: 'btn-mymods' };
const RAIL_DEFAULT = ['players', 'news', 'addons', 'changelog', 'mymods'];
let discordLink = null;
let newsOff = false;
let discordPlace = 'card'; // gdzie Discord: 'card' (kafelek na Start), 'top' (ikona obok zmiany języka) albo 'both'
function applyRail(l) {
  const order = (Array.isArray(l.railOrder) ? l.railOrder : []).filter((k) => RAIL_IDS[k]);
  for (const k of RAIL_DEFAULT) if (!order.includes(k)) order.splice(RAIL_DEFAULT.indexOf(k), 0, k);
  const hidden = new Set(Array.isArray(l.railHidden) ? l.railHidden : []);
  const space = document.querySelector('.rail-space');
  for (const k of order) space.before($(RAIL_IDS[k]));
  for (const [k, id] of Object.entries(RAIL_IDS)) $(id).classList.toggle('rail-off', hidden.has(k));
  // wydarzenia wyłączone w panelu → bez „Ostatnich nowości” na ekranie Start
  newsOff = hidden.has('news');
  $('home-news').classList.toggle('hidden', newsOff || !$('home-news-row').childElementCount);
  discordPlace = l.discord === 'rail' ? 'top' : ['card', 'top', 'both'].includes(l.discord) ? l.discord : 'card';
  applyDiscord();
}
/** Discord: ikona na pasku albo kafelek na ekranie Start (albo oba – jeśli tak ustawiono w panelu). */
let discordCountAsked = false;
function applyDiscord() {
  const on = !!discordLink;
  $('btn-discord').classList.toggle('hidden', !on || discordPlace === 'card');
  const card = on && discordPlace !== 'top';
  $('scene-discord').classList.toggle('hidden', !card);
  if (!card) return;
  $('scene-discord').href = discordLink;
  if (discordCountAsked) return;
  discordCountAsked = true;
  L.discordCounts().then((c) => {
    $('scene-discord-count').textContent = c && c.members ? `Dołącz do ${c.members} osób na naszym Discordzie!` : 'Kliknij, żeby dołączyć!';
  }).catch(() => { $('scene-discord-count').textContent = 'Kliknij, żeby dołączyć!'; });
}

/** Przezroczyste kafelki (z panelu): kolor kafelka z kanałem alfa + opcjonalne rozmycie tła za nim. */
function applyTiles(t) {
  const root = document.documentElement;
  const on = !!(t && t.opacity > 0);
  document.body.classList.toggle('tiles-custom', on);
  document.body.classList.toggle('tiles-blur', !!(t && t.blur));
  if (!on) { root.style.removeProperty('--tile-bg'); return; }
  const raw = getComputedStyle(root).getPropertyValue('--card').trim();
  let r = 26, g = 23, b = 31;
  const hex = raw.match(/^#([0-9a-f]{6})$/i);
  const rgb = raw.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (hex) { r = parseInt(hex[1].slice(0, 2), 16); g = parseInt(hex[1].slice(2, 4), 16); b = parseInt(hex[1].slice(4, 6), 16); } else if (rgb) { [r, g, b] = rgb.slice(1, 4).map(Number); }
  root.style.setProperty('--tile-bg', `rgba(${r}, ${g}, ${b}, ${(1 - t.opacity / 100).toFixed(2)})`);
}

// ---------- Ostatnie nowości (Start), strona Wydarzenia i okienko szczegółów ----------
const CAL_SVG = '<svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M7 2.5a1 1 0 0 1 1 1V4h8v-.5a1 1 0 1 1 2 0V4h.5A2.5 2.5 0 0 1 21 6.5V8H3V6.5A2.5 2.5 0 0 1 5.5 4H6v-.5a1 1 0 0 1 1-1zM3 9.5h18v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5z"/></svg>';
/** „25.11.2026” → liczba do sortowania (bez daty: na koniec, w kolejności z panelu). */
function newsTime(d) {
  const m = String(d || '').match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1]).getTime() : -Infinity;
}
const plainText = (t) => String(t || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^- /gm, '• ');
function dateRow(n, big = false) {
  const row = el('div', { className: big ? 'ev-meta' : 'nw-meta' });
  if (n.date) { const d = el('span', { className: 'ev-date' }); if (big) d.innerHTML = CAL_SVG; d.append(el('span', { textContent: n.date })); row.append(d); }
  if (n.tag) row.append(el('span', { className: 'ev-tag', textContent: n.tag }));
  return row;
}
function renderNews(list) {
  const news = list.map((n, i) => ({ ...n, _i: i })).sort((a, b) => (newsTime(b.date) - newsTime(a.date)) || (a._i - b._i));
  // Start: maks. 3 najnowsze, kafelki tej samej wielkości od lewej; bez wpisów – nic
  $('home-news').classList.toggle('hidden', newsOff || !news.length);
  $('home-news-row').replaceChildren(...news.slice(0, 3).map((n) => {
    const tile = el('article', { className: `nw-tile${n.image ? ' has-img' : ''}`, tabIndex: 0, onclick: () => openEvent(n) },
      el('div', { className: 'nw-img' }),
      el('div', { className: 'nw-body' }, dateRow(n), el('h4', { textContent: n.title || '' }), el('p', { textContent: plainText(n.body) })));
    tile.onkeydown = (e) => { if (e.key === 'Enter') openEvent(n); };
    if (n.image) newsImage(n.image, tile.querySelector('.nw-img'));
    return tile;
  }));
  // Wydarzenia: poziome kafelki jeden pod drugim
  const box = $('ev-list');
  if (!news.length) { box.replaceChildren(el('p', { className: 'ev-empty', textContent: 'Brak wydarzeń' })); return; }
  box.replaceChildren(...news.map((n) => {
    const card = el('article', { className: `ev-card${n.image ? ' has-img' : ''}`, tabIndex: 0, onclick: () => openEvent(n) },
      el('div', { className: 'ev-card-img' }),
      el('div', { className: 'ev-card-body' }, dateRow(n, true), el('h3', { textContent: n.title || '' }), el('p', { textContent: plainText(n.body) })));
    card.onkeydown = (e) => { if (e.key === 'Enter') openEvent(n); };
    if (n.image) newsImage(n.image, card.querySelector('.ev-card-img'));
    return card;
  }));
}
function openEvent(n) {
  const ov = $('ev-modal');
  const img = $('ev-img');
  img.style.backgroundImage = '';
  img.classList.toggle('hidden', !n.image);
  if (n.image) newsImage(n.image, img);
  $('ev-date').textContent = n.date || '';
  $('ev-date').parentElement.classList.toggle('hidden', !n.date);
  $('ev-tag').textContent = n.tag || '';
  $('ev-tag').classList.toggle('hidden', !n.tag);
  $('ev-title').textContent = n.title || '';
  $('ev-body').textContent = plainText(n.body);
  ov.querySelector('.ev-content').scrollTop = 0;
  ov.classList.remove('hidden', 'ev-out');
}
function closeEvent() {
  const ov = $('ev-modal');
  if (ov.classList.contains('hidden')) return;
  ov.classList.add('ev-out');
  setTimeout(() => { ov.classList.add('hidden'); ov.classList.remove('ev-out'); }, 160);
}

// ---------- przyciski okna (prawy górny róg) ----------
$('btn-lang').onclick = async () => {
  const next = I18N.get() === 'pl' ? 'en' : 'pl';
  I18N.set(next);
  renderCosmetics(); // nazwy kosmetyków są w dwóch językach
  try { await L.saveSettings({ lang: next }); } catch { /* zostanie do zamknięcia */ }
};
$('tb-min').onclick = () => L.winMinimize();
$('tb-max').onclick = () => L.winToggleMax();
$('tb-close').onclick = () => L.winClose();
L.on('winstate', (st) => {
  const max = !!(st && st.maximized);
  document.body.classList.toggle('maximized', max);
  $('tb-max').title = max ? 'Przywróć' : 'Maksymalizuj';
  $('tb-max-icon').innerHTML = max
    ? '<path d="M5 2v3H2M9 2v3h3M12 9H9v3M2 9h3v3"/>'
    : '<path d="M2 5V2h3M9 2h3v3M12 9v3H9M5 12H2V9"/>';
});

// ---------- status serwera ----------
const plGraczy = (n) => (n === 1 ? 'gracz' : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? 'gracze' : 'graczy');
async function refreshStatus() {
  const st = $('pb-status');
  const ping = $('pb-ping');
  try {
    const r = await L.pingServer();
    if (r.server) showInfo({ server: r.server, news: null });
    $('players-badge').textContent = r.online && r.players.online ? String(r.players.online) : '';
    st.classList.toggle('on', !!r.online);
    st.classList.toggle('off', !r.online);
    st.title = r.online ? `Online${r.version ? ' · ' + r.version : ''}` : (r.error || 'Offline');
    $('status-text').textContent = r.online ? 'Online' : 'Offline';
    $('players-count').textContent = r.online ? String(r.players.online) : '–';
    $('ping-ms').textContent = r.online ? `${r.latency} ms` : '–';
    // ikona zasięgu: im mniejszy ping, tym więcej kresek
    const bars = !r.online ? 0 : r.latency < 60 ? 4 : r.latency < 120 ? 3 : r.latency < 220 ? 2 : 1;
    ping.dataset.bars = String(bars);
  } catch {
    st.classList.remove('on'); st.classList.add('off');
    $('status-text').textContent = 'Offline';
    $('players-count').textContent = '–';
    $('ping-ms').textContent = '–';
    ping.dataset.bars = '0';
    $('players-badge').textContent = '';
  }
}
/** Przydzielona pamięć na dolnym pasku (z ustawień). */
async function refreshRam() {
  try {
    const { settings: s } = await L.getSettings();
    $('pb-ram').textContent = `${String(Number(s.maxRamGB)).replace('.', ',')} GB`;
  } catch { /* zostaje „–” */ }
}
$('btn-bar-repair').onclick = () => $('btn-repair').click();

// ---------- konta ----------
function renderAccounts(state) {
  accountsState = state;
  const a = state.active;
  const changed = skinOwner !== (a ? a.id : null);
  if (changed) { forgetSkin(a); forgetCosmetics(); }
  updatePlayButton();
  showRemembered(state);
  if (!a) { hideNews(); openAddAccount(true); return; }
  closeAddAccount();
  showNews();
  paintHeads();
  if (changed && page === 'skin') openSkin(); // logowanie na otwartej stronie skina
  // skin non-premium jest na dysku, więc główka jest dobra od razu; premium odświeży się razem ze skinem
  if (a.type !== 'microsoft') L.getSkin({ cached: true }).then((d) => { if (d && accountsState.active && accountsState.active.id === a.id) updateHead(a, d.dataUrl); }).catch(() => {});
  if (page === 'settings') loadAccountEmail(); // zmiana konta przy otwartych ustawieniach
}

/** Okno logowania: wymagane, gdy nikt nie jest zalogowany (po „Wyloguj” albo przy pierwszym uruchomieniu). */
function openAddAccount(required = false) {
  const ov = $('add-account');
  document.body.classList.toggle('login-only', required);
  if (!ov.classList.contains('hidden') && ov.classList.contains('required') === required) return;
  for (const id of ['login-error', 'forgot-error', 'reg-error']) $(id).textContent = '';
  // zapamiętane konta mają kafelki, więc pola czekają puste na inne konto, a kursor stoi w nicku
  $('nick').value = '';
  $('login-pass').value = '';
  ov.classList.toggle('required', required);
  ov.classList.remove('hidden');
  loginView('login', true);
}
/** Dwa ostatnio używane konta po wylogowaniu: kafelki z główką i nickiem nad polem nicku. X zapomina konto, a na jego miejsce wchodzi następne. */
function showRemembered({ active, remembered: last, list }) {
  const saved = active ? [] : [...list].reverse().sort((a, b) => (last ? (b.id === last.id) - (a.id === last.id) : 0)).slice(0, 2);
  $('login-remembered').classList.toggle('hidden', !saved.length);
  $('rem-divider').classList.toggle('hidden', !saved.length);
  const pickLabel = 'Zaloguj na zapamiętane konto';
  const forgetLabel = 'Zapomnij to konto';
  $('login-remembered').replaceChildren(...saved.map((r) => {
    const img = el('span', { className: 'rem-img' });
    img.style.backgroundImage = `url("${accountHead(r)}")`;
    const pick = el('button', { type: 'button', className: 'rem-pick', 'aria-label': pickLabel }, img, el('b', { textContent: r.name }));
    pick.onclick = () => quickLogin(r, pick);
    const x = el('button', { type: 'button', className: 'rem-x', title: forgetLabel, 'aria-label': forgetLabel }, svgIcon('M6 6l12 12M18 6L6 18', 10));
    x.onclick = async () => {
      accountsState = await L.removeAccount(r.id);
      if ($('nick').value === r.name) $('nick').value = '';
      showRemembered(accountsState);
    };
    return el('div', { className: 'rem-item' }, pick, x);
  }));
}
/** Logowanie jednym kliknięciem; na czas sprawdzania sesji pozostałe kafelki są zablokowane. */
function quickLogin(r, pick) {
  const box = $('login-remembered');
  if (box.inert) return;
  box.inert = true;
  busy(pick, async () => {
    $('login-error').textContent = ''; // np. po zamkniętym oknie Microsoftu
    try { renderAccounts(await L.selectAccount(r.id)); } catch (e) {
      $('login-error').textContent = cleanErr(e);
      if (r.type === 'microsoft') return;
      // sesja wygasła: nick jest już wpisany, wystarczy hasło
      $('nick').value = r.name;
      $('login-pass').focus();
    }
  }).finally(() => { box.inert = false; });
}
/** Przełączanie widoków okna logowania (z krótkim przejściem). Reset hasła to osobny kafelek nad rozmytym oknem logowania. */
function loginView(v, instant = false) {
  const forgot = v === 'forgot';
  const layer = $('forgot-layer');
  layer.classList.toggle('hidden', !forgot);
  if (forgot && !instant) { layer.classList.remove('fl-in'); void layer.offsetWidth; layer.classList.add('fl-in'); }
  const base = forgot ? (layerBase || 'login') : v;
  if (!forgot) layerBase = v;
  for (const [k, id] of Object.entries({ login: 'lv-login', register: 'lv-register', confirm: 'lv-confirm' })) {
    const f = $(id);
    const on = k === base;
    const was = !f.classList.contains('hidden');
    f.classList.toggle('hidden', !on);
    if (on && !was && !instant) { f.classList.remove('lv-in'); void f.offsetWidth; f.classList.add('lv-in'); }
  }
  const focus = { login: $('nick').value ? 'login-pass' : 'nick', forgot: 'forgot-who', register: 'reg-nick', confirm: 'confirm-code' }[v];
  setTimeout(() => $(focus).focus(), 30);
}
let layerBase = 'login';
const syncForgotBtn = () => { $('btn-forgot').disabled = !$('forgot-who').value.trim(); };
$('forgot-who').addEventListener('input', syncForgotBtn);
$('go-forgot').onclick = (e) => { e.preventDefault(); $('forgot-who').value = $('nick').value; syncForgotBtn(); $('forgot-ok').classList.add('hidden'); $('forgot-error').textContent = ''; loginView('forgot'); };
$('go-register').onclick = (e) => { e.preventDefault(); $('reg-error').textContent = ''; loginView('register'); };
for (const id of ['go-login', 'register-back']) $(id).onclick = (e) => { e.preventDefault(); $('login-error').textContent = ''; loginView('login'); };
$('forgot-back').onclick = (e) => { e.preventDefault(); loginView(layerBase || 'login'); };
$('forgot-layer').addEventListener('mousedown', (e) => { if (e.target === $('forgot-layer')) loginView(layerBase || 'login'); });
// oko w polach hasła (bez zabierania fokusu z pola – inaczej obramówka migała)
for (const b of document.querySelectorAll('.pw .eye')) {
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.onclick = () => {
    const inp = b.parentElement.querySelector('input');
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    b.classList.toggle('on', show);
    b.title = show ? 'Ukryj hasło' : 'Pokaż hasło';
    b.setAttribute('aria-label', b.title);
  };
}
/** Przycisk w trakcie zapytania: zablokowany i z kręciołkiem. */
async function busy(btn, fn) {
  if (btn.disabled) return;
  btn.disabled = true;
  btn.classList.add('loading');
  try { await fn(); } finally { btn.disabled = false; btn.classList.remove('loading'); }
}
$('lv-login').onsubmit = (e) => {
  e.preventDefault();
  const err = $('login-error');
  err.textContent = '';
  const nick = $('nick').value.trim();
  const pass = $('login-pass').value;
  if (!nick || !pass) { err.textContent = 'Uzupełnij wszystkie pola'; return; }
  busy($('btn-login'), async () => {
    try { renderAccounts(await L.loginServer(nick, pass, true)); $('login-pass').value = ''; } catch (x) { err.textContent = cleanErr(x); }
  });
};
$('lv-forgot').onsubmit = (e) => {
  e.preventDefault();
  const err = $('forgot-error');
  err.textContent = '';
  $('forgot-ok').classList.add('hidden');
  const who = $('forgot-who').value.trim();
  if (!who) { err.textContent = 'Uzupełnij wszystkie pola'; return; }
  busy($('btn-forgot'), async () => {
    try {
      const r = await L.forgotPassword(who);
      $('forgot-ok').textContent = (r && r.message) || 'Jeśli konto istnieje, wysłaliśmy link na podany adres';
      $('forgot-ok').classList.remove('hidden');
    } catch (x) { err.textContent = cleanErr(x); }
  });
};
$('lv-register').onsubmit = (e) => {
  e.preventDefault();
  const err = $('reg-error');
  err.textContent = '';
  const nick = $('reg-nick').value.trim();
  const email = $('reg-email').value.trim();
  const p1 = $('reg-pass').value;
  const p2 = $('reg-pass2').value;
  if (!nick || !email || !p1 || !p2) { err.textContent = 'Uzupełnij wszystkie pola'; return; }
  if (!/^[A-Za-z0-9_]{3,16}$/.test(nick)) { err.textContent = 'Nick: 3–16 znaków, tylko litery, cyfry i _'; return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { err.textContent = 'Niepoprawny adres e-mail'; return; }
  if (p1.length < 8) { err.textContent = 'Hasło musi mieć co najmniej 8 znaków'; return; }
  if (p1 !== p2) { err.textContent = 'Hasła nie są takie same'; return; }
  busy($('btn-register'), async () => {
    try {
      const r = await L.registerServer(nick, email, p1, true);
      if (r.pending) { showConfirm(r, () => L.registerServer(nick, email, p1, true)); return; } // konto powstanie po wpisaniu kodu z maila
      registered(r);
    } catch (x) { err.textContent = cleanErr(x); }
  });
};
function registered(st) {
  renderAccounts(st);
  confirming = null;
  for (const id of ['reg-pass', 'reg-pass2', 'confirm-code']) $(id).value = '';
}

// ---------- rejestracja: kod z maila ----------
let confirming = null; // { pending, resend }
let resendTimer = null;
const syncConfirmBtn = () => { $('btn-confirm').disabled = $('confirm-code').value.length !== 6; };
function showConfirm(r, resend) {
  confirming = { pending: r.pending, resend };
  $('confirm-info').textContent = `Wysłaliśmy 6-cyfrowy kod na adres ${r.email}. Wpisz go w ciągu ${r.minutes} minut.`;
  $('confirm-code').value = '';
  $('confirm-error').textContent = '';
  $('confirm-ok').classList.add('hidden');
  syncConfirmBtn();
  waitResend();
  loginView('confirm');
}
/** Kolejny kod można wysłać po minucie. */
function waitResend() {
  const until = Date.now() + 60000;
  clearInterval(resendTimer);
  const tick = () => {
    const s = Math.ceil((until - Date.now()) / 1000);
    $('btn-resend').disabled = s > 0;
    $('btn-resend').textContent = s > 0 ? `Wyślij kod ponownie (${s} s)` : 'Wyślij kod ponownie';
    if (s <= 0) clearInterval(resendTimer);
  };
  tick();
  resendTimer = setInterval(tick, 1000);
}
$('confirm-code').oninput = () => { const v = $('confirm-code').value.replace(/\D/g, '').slice(0, 6); if (v !== $('confirm-code').value) $('confirm-code').value = v; syncConfirmBtn(); };
$('confirm-back').onclick = () => loginView('register');
$('lv-confirm').onsubmit = (e) => {
  e.preventDefault();
  const c = confirming;
  if (!c || $('confirm-code').value.length !== 6) return;
  $('confirm-error').textContent = '';
  $('confirm-ok').classList.add('hidden');
  busy($('btn-confirm'), async () => {
    try { registered(await L.confirmServer(c.pending, $('confirm-code').value, true)); } catch (x) { $('confirm-error').textContent = cleanErr(x); }
  }).then(syncConfirmBtn);
};
$('btn-resend').onclick = async () => {
  const c = confirming;
  if (!c || $('btn-resend').disabled) return;
  $('btn-resend').disabled = true;
  $('confirm-error').textContent = '';
  $('confirm-ok').classList.add('hidden');
  try {
    const r = await c.resend();
    if (confirming !== c) return; // w międzyczasie zaczęto rejestrację od nowa
    if (!r.pending) { registered(r); return; }
    c.pending = r.pending;
    $('confirm-code').value = '';
    syncConfirmBtn();
    $('confirm-ok').classList.remove('hidden');
    waitResend();
  } catch (x) { $('confirm-error').textContent = cleanErr(x); $('btn-resend').disabled = false; }
};
const closeAddAccount = () => { $('add-account').classList.add('hidden'); $('add-account').classList.remove('required'); document.body.classList.remove('login-only'); };
$('btn-logout').onclick = async () => {
  if (appState !== 'idle') return;
  renderAccounts(await L.logout());
};
L.on('accounts', (st) => renderAccounts(st));
/** Okno bana. Launcher wylogowuje gracza, a okno logowania czeka ukryte (style.css) i wraca po „OK”. */
L.on('ban', (b) => {
  $('ban-info').textContent = b.ip ? 'Ten ban obejmuje Twój adres IP. Nie możesz logować się ani grać na tym serwerze.' : 'Nie możesz logować się ani grać na tym serwerze.';
  $('ban-reason').textContent = b.reason || '';
  $('ban-reason-row').classList.toggle('hidden', !b.reason);
  $('ban-until').textContent = b.until ? new Date(b.until).toLocaleString(I18N.get() === 'en' ? 'en-GB' : 'pl-PL', { dateStyle: 'long', timeStyle: 'short' }) : 'Ban na stałe';
  $('ban').classList.remove('hidden');
  $('btn-ban-close').focus();
});
$('btn-ban-close').onclick = () => { $('ban').classList.add('hidden'); $('nick').focus(); };
$('btn-ms').onclick = () => busy($('btn-ms'), async () => {
  $('login-error').textContent = '';
  try { renderAccounts(await L.addMicrosoft()); } catch (e) { $('login-error').textContent = 'Logowanie nieudane: ' + cleanErr(e); }
});

// ---------- skin i peleryna ----------
function showCommand(cmd, justSaved) {
  const box = $('skin-cmd');
  if (!cmd) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  $('skin-cmd-text').textContent = cmd;
  const info = $('skin-cmd-info');
  info.replaceChildren();
  info.append(justSaved ? '✔ Skin gotowy, komenda jest już w schowku. W grze na serwerze:' : 'Ostatnia komenda skina. Żeby ustawić go na serwerze:');
  info.append(el('ol', {}, el('li', { textContent: 'naciśnij T (czat)' }), el('li', { textContent: 'Ctrl+V' }), el('li', { textContent: 'Enter' })));
}

let skinData = null;   // stan z serwera
let pickedSkin = null; // wybrany z zapisanych, jeszcze nie założony: { id, variant, dataUrl }
let pickedCape;        // undefined = bez zmian, null = bez peleryny, id = peleryna
let preview = null;

let model = 'classic'; // model postaci na podglądzie: classic = szeroki, slim = smukły
const variant = () => model;
function setVariant(v) { model = v; }
const currentCapeId = () => { const c = skinData && skinData.capes.find((x) => x.active); return c ? c.id : null; };
const effectiveCapeId = () => (pickedCape === undefined ? currentCapeId() : pickedCape);

function hasChanges() {
  if (!skinData) return false;
  // bez żadnego skina sama zmiana modelu to tylko podgląd – zapisze się razem z wybranym plikiem
  return !!pickedSkin || (!!skinData.dataUrl && variant() !== skinData.variant) || effectiveCapeId() !== currentCapeId();
}

function refreshPreview() {
  if (!preview || !skinData) return;
  const capeId = effectiveCapeId();
  const cape = capeId && skinData.capes.find((c) => c.id === capeId);
  // konto bez własnego skina: Steve zamiast pustego miejsca
  const steve = variant() === 'slim' ? 'steve-slim.png' : 'steve.png';
  preview.show(pickedSkin ? pickedSkin.dataUrl : skinData.dataUrl || steve, variant() === 'slim', cape ? cape.dataUrl : null, shownCosmetics());
  const worn = pickedSkin ? pickedSkin.id : skinData.savedId;
  for (const t of $('saved-skins').querySelectorAll('.saved-skin')) t.classList.toggle('selected', t.dataset.id === worn);
}

/** Własna peleryna zapisanego skina; null = bez peleryny (także, gdy nie ma jej na tym koncie). */
const skinCape = (s) => (s.cape && skinData.capes.some((c) => c.id === s.cape) ? s.cape : null);
/** Zakłada zapisanego skina razem z jego modelem i peleryną; nic nie zostaje z poprzedniego. */
function wearSkin(s) {
  $('skin-error').textContent = '';
  // w trakcie zapisywania nie wiadomo jeszcze, co będzie założone, więc wybór zawsze czeka na swoją kolej
  pickedSkin = s.id === skinData.savedId && !skinSaving ? null : s;
  setVariant(s.variant);
  pickedCape = skinData.offline ? undefined : skinCape(s);
  renderCosmetics();
  scheduleSkinSave();
}
async function deleteSkin(s) {
  if (!await askConfirm('Usunąć tego skina z zapisanych?', { ok: 'Usuń', danger: true })) return;
  try {
    await L.removeSkin(s.id);
    ++skinSeq; // trwające sprawdzanie mogło jeszcze widzieć usuniętego skina
    if (!skinData) return;
    skinData.saved = skinData.saved.filter((x) => x.id !== s.id);
    renderSaved();
    refreshPreview();
  } catch (e) { $('skin-error').textContent = cleanErr(e); }
}
const svgIcon = (path, size) => { const s = el('span', { className: 'ico' }); s.innerHTML = `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`; return s; };
function renderSaved() {
  if (skinDrag) { skinDrag.render = true; return; } // odświeży się po upuszczeniu kafelka
  $('btn-skin-pick').disabled = !skinData;
  const saved = (skinData && skinData.saved) || [];
  $('saved-skins').replaceChildren(...saved.map((s) => {
    const wear = el('button', { className: 'wear', title: 'Załóż skina' });
    wear.setAttribute('aria-label', 'Załóż skina');
    wear.onclick = () => { if (!isWorn(s)) wearSkin(s); };
    // peleryna, z którą skin byłby noszony (tak samo jak w okienku edycji)
    const cape = isWorn(s) ? effectiveCapeId() : skinCape(s);
    showSkinThumb(wear, s, (cape && skinData.capes.find((c) => c.id === cape)) || null);
    const edit = el('button', { className: 'accent-btn' }, svgIcon('M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6M18.4 2.9a2 2 0 0 1 2.8 2.8L12.5 14.4 9 15l.6-3.5z', 14), el('span', { textContent: 'Edytuj' }));
    edit.onclick = () => openSkinEdit(s);
    const del = el('button', { className: 'del danger-btn', title: 'Usuń skina' }, svgIcon('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3', 14));
    del.setAttribute('aria-label', 'Usuń skina');
    del.onclick = () => deleteSkin(s);
    const tick = svgIcon('m6 12.5 4 4 8-9', 14);
    tick.className = 'tick';
    const t = el('div', { className: 'saved-skin' }, wear, tick, el('div', { className: 'acts' }, edit, del));
    t.dataset.id = s.id;
    return t;
  }));
  if (skinData && !saved.length) $('saved-skins').append(el('p', { className: 'hint', textContent: 'Nie masz jeszcze zapisanych skinów.' }));
}

// ---------- okienko edycji zapisanego skina ----------
let editing = null; // { skin, texture, cape, capeSet } – texture: nowy plik, cape: id albo null, capeSet: kliknięta w okienku
let editPreview = null;
const editVariant = () => document.querySelector('input[name=se-variant]:checked').value;
function setEditVariant(v) { document.querySelector(`input[name=se-variant][value=${v}]`).checked = true; }
const isWorn = (s) => (pickedSkin ? pickedSkin.id : skinData.savedId) === s.id;
function refreshEdit() {
  const id = editing.cape;
  const cape = id && skinData.capes.find((c) => c.id === id);
  editPreview.show((editing.texture || editing.skin).dataUrl, editVariant() === 'slim', cape ? cape.dataUrl : null);
  for (const t of $('se-capes').children) t.classList.toggle('selected', (t.dataset.id || null) === (id || null));
}
function openSkinEdit(s) {
  // noszony skin ma teraz tę pelerynę, którą widać na postaci
  editing = { skin: s, texture: null, cape: isWorn(s) ? effectiveCapeId() : skinCape(s), capeSet: false };
  $('se-error').textContent = '';
  $('se-save').disabled = false;
  setEditVariant(isWorn(s) ? variant() : s.variant);
  $('se-capes-section').classList.toggle('hidden', !!skinData.offline);
  $('se-capes').replaceChildren(...(skinData.capes.length ? capeTiles((id) => { editing.cape = id; editing.capeSet = true; refreshEdit(); })
    : [el('p', { className: 'hint', textContent: 'To konto nie ma żadnej oficjalnej peleryny.' })]));
  $('skin-edit').classList.remove('hidden');
  if (!editPreview) {
    editPreview = new SkinPreview($('se-viewer'));
    if (!editPreview.is3d) $('se-hint').textContent = 'Podgląd 2D (3D niedostępne)';
  }
  syncPreview();
  refreshEdit();
  $('se-texture').focus({ focusVisible: false });
}
function closeSkinEdit() {
  if (!editing) return;
  editing = null;
  $('skin-edit').classList.add('hidden');
  syncPreview();
}
for (const id of ['se-x', 'se-cancel']) $(id).onclick = closeSkinEdit;
$('skin-edit').addEventListener('mousedown', (e) => { if (e.target === $('skin-edit')) closeSkinEdit(); });
for (const r of document.querySelectorAll('input[name=se-variant]')) r.onchange = refreshEdit;
$('se-texture').onclick = async () => {
  const mine = editing;
  $('se-error').textContent = '';
  try {
    const t = await L.pickTexture();
    if (!t || editing !== mine) return;
    editing.texture = t;
    setEditVariant(t.variant);
    refreshEdit();
  } catch (e) { if (editing === mine) $('se-error').textContent = cleanErr(e); }
};
$('se-save').onclick = async () => {
  const mine = editing;
  const { skin, texture } = mine;
  $('se-save').disabled = true;
  try {
    // nietknięta peleryna, której nie ma na tym koncie (inne konto, non-premium), zostaje zapamiętana
    const foreign = skinData.offline || (skin.cape && !skinCape(skin));
    const cape = foreign && !mine.capeSet ? skin.cape : mine.cape || '';
    const s = await L.editSkin(skin.id, { variant: editVariant(), cape, dataUrl: texture ? texture.dataUrl : null });
    if (editing !== mine) return; // w międzyczasie zamknięte albo inne konto; zmiana i tak jest zapisana
    ++skinSeq; // trwające sprawdzanie mogło jeszcze widzieć skina sprzed zmiany
    const worn = isWorn(skin);
    skinData.saved = skinData.saved.filter((x) => x.id === skin.id || x.id !== s.id).map((x) => (x.id === skin.id ? s : x));
    closeSkinEdit();
    renderSaved();
    if (worn) wearSkin(s); else { refreshPreview(); toast('Zapisano skina'); }
  } catch (e) {
    if (editing === mine) { $('se-error').textContent = cleanErr(e); $('se-save').disabled = false; }
  }
};

/** Zwijanie listy przyciskiem nad nią (skiny i kategorie kosmetyków). Stan zapamiętujemy pod `key`. */
function setupFold(toggle, box, key) {
  let timer = null;
  const fold = (on) => {
    toggle.setAttribute('aria-expanded', String(!on));
    if (box.classList.contains('folded') === on) return;
    box.classList.add('moving');
    box.classList.toggle('folded', on);
    clearTimeout(timer);
    timer = setTimeout(() => box.classList.remove('moving'), 300);
  };
  fold(localStorage.getItem(key) === '1');
  toggle.onclick = () => {
    const on = toggle.getAttribute('aria-expanded') === 'true';
    localStorage.setItem(key, on ? '1' : '0');
    fold(on);
  };
}

// ---------- przeciąganie zapisanych skinów ----------
// Za kursorem idzie półprzezroczysta kopia kafelka, a on sam, przygaszony, pokazuje, gdzie wyląduje.
// Pozostałe płynnie robią mu miejsce. Zwykłe kliknięcie nadal zakłada skina.
let skinDrag = null; // { tile, id, x, y, dx, dy, ghost, render } – ghost: kopia pod kursorem, powstaje, gdy kursor się ruszy
const SKIN_MOVE = { duration: 250, easing: 'cubic-bezier(.2, 0, .2, 1)' };
const savedTiles = () => [...$('saved-skins').querySelectorAll('.saved-skin')];
/** Przestawia kafelki funkcją `move`, a każdy płynnie dojeżdża na nowe miejsce. */
function shiftTiles(move) {
  const tiles = savedTiles();
  const from = tiles.map((t) => t.getBoundingClientRect());
  move();
  if (!animOn) return;
  tiles.forEach((t, i) => {
    for (const a of t.getAnimations()) if (!(a instanceof CSSTransition)) a.cancel();
    const to = t.getBoundingClientRect();
    const [x, y] = [from[i].left - to.left, from[i].top - to.top];
    if (x || y) t.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], SKIN_MOVE);
  });
}
function followPointer() {
  const d = skinDrag;
  const box = $('saved-skins');
  const r = box.getBoundingClientRect();
  // nad czyim miejscem jest kursor (offset* nie zmienia się w trakcie animacji)
  const [px, py] = [d.x - r.left, d.y - r.top];
  const over = savedTiles().find((t) => t !== d.tile && px >= t.offsetLeft && px < t.offsetLeft + t.offsetWidth && py >= t.offsetTop && py < t.offsetTop + t.offsetHeight);
  if (over) {
    const after = d.tile.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING;
    shiftTiles(() => (after ? over.after(d.tile) : over.before(d.tile)));
  }
  d.ghost.style.transform = `translate(${d.x - d.dx}px, ${d.y - d.dy}px)`;
}
$('saved-skins').addEventListener('dragstart', (e) => e.preventDefault());
$('saved-skins').addEventListener('pointerdown', (e) => {
  const tile = e.target.closest('.saved-skin');
  if (!tile || e.button !== 0 || skinDrag || e.target.closest('.acts button')) return;
  const r = tile.getBoundingClientRect();
  skinDrag = { tile, id: e.pointerId, x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, ghost: null, render: false };
});
window.addEventListener('pointermove', (e) => {
  const d = skinDrag;
  if (!d || e.pointerId !== d.id) return;
  if (!d.ghost) {
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
    d.ghost = d.tile.cloneNode(true);
    d.ghost.classList.add('skin-copy');
    d.ghost.style.width = `${d.tile.offsetWidth}px`;
    d.ghost.style.height = `${d.tile.offsetHeight}px`;
    document.body.append(d.ghost);
    $('saved-skins').setPointerCapture(d.id); // kursor może wyjść poza listę, a klik nie trafi już w kafelek
    $('saved-skins').classList.add('dragging');
    d.tile.classList.add('drag');
  }
  [d.x, d.y] = [e.clientX, e.clientY];
  followPointer();
});
document.addEventListener('scroll', () => { if (skinDrag && skinDrag.ghost) followPointer(); }, true);
function dropSkin(e) {
  const d = skinDrag;
  if (!d || (e && e.pointerId !== d.id)) return;
  skinDrag = null;
  if (d.ghost) {
    d.ghost.remove();
    d.tile.classList.remove('drag');
    $('saved-skins').classList.remove('dragging');
    const ids = savedTiles().map((t) => t.dataset.id);
    if (skinData && ids.join() !== skinData.saved.map((s) => s.id).join()) {
      ++skinSeq; // trwające sprawdzanie zna jeszcze starą kolejność
      const place = (s) => ids.indexOf(s.id);
      skinData.saved.sort((a, b) => place(a) - place(b));
      L.orderSkins(skinData.saved.map((s) => s.id)).catch((err) => { $('skin-error').textContent = cleanErr(err); });
    }
  }
  if (d.render) { renderSaved(); if (skinData) refreshPreview(); }
}
window.addEventListener('pointerup', dropSkin);
window.addEventListener('pointercancel', dropSkin);
window.addEventListener('blur', () => dropSkin());
setupFold($('saved-toggle'), $('saved-fold'), 'melina.skinsFolded');

/** Kafelki peleryn; klik oddaje id (null = bez peleryny). */
function capeTiles(onPick) {
  const tile = (id, label, dataUrl) => {
    const t = el('div', { className: 'cape', title: label });
    if (id) t.dataset.id = id;
    if (dataUrl) { const c = el('canvas', { width: 10, height: 16 }); drawCapeThumb(c, dataUrl); t.append(c); }
    else t.append(el('div', { className: 'none', textContent: '✕' }));
    t.append(label);
    t.onclick = () => onPick(id);
    return t;
  };
  return [tile(null, 'Bez peleryny'), ...skinData.capes.map((c) => tile(c.id, c.name, c.dataUrl))];
}

function applySkinData(data) {
  skinData = data;
  $('skin-name').textContent = data.name;
  if (accountsState.active && accountsState.active.name === data.name) updateHead(accountsState.active, data.dataUrl);
  setVariant(data.variant);
  renderSaved();
  renderCosmetics(); // razem z podglądem i pelerynami z konta
  showCommand(data.offline ? data.command : null);
}
function ensurePreview() {
  if (preview) return;
  preview = new SkinPreview($('skin-viewer'));
  if (!preview.is3d) $('viewer-hint').textContent = 'Podgląd 2D (3D niedostępne)';
}
/** Podgląd 3D działa tylko na otwartej stronie skina i w widocznym oknie. */
function syncPreview() {
  if (preview) preview.setActive(page === 'skin' && !document.hidden && !editing);
  if (editPreview) editPreview.setActive(!!editing && !document.hidden);
}
document.addEventListener('visibilitychange', syncPreview);
let skinSeq = 0;
let skinOwner = null; // konto, którego skin jest na stronie
/** Wylogowanie albo inne konto: nic z poprzedniego gracza nie może zostać ani zapisać się na nowym koncie. */
function forgetSkin(a) {
  closeSkinEdit();
  skinOwner = a ? a.id : null;
  ++skinSeq;
  clearTimeout(skinSaveTimer);
  skinWait = 0;
  skinThrottled = 0;
  pickedSkin = null;
  pickedCape = undefined;
  skinData = null;
  $('skin-name').textContent = a ? a.name : '';
  for (const id of ['skin-error', 'skin-status']) $(id).textContent = '';
  renderSaved();
  showCommand(null);
  renderCosmetics();
  if (preview) preview.show(null, false, null);
}
async function openSkin() {
  ensurePreview();
  // ten sam gracz co ostatnio: zostawiamy to, co widać, i tylko po cichu sprawdzamy zmiany (nic nie przeskakuje)
  if (skinData && accountsState.active && skinData.name === accountsState.active.name) {
    if (skinSaving || hasChanges()) return; // zmiany właśnie się zapisują
    const seq = ++skinSeq;
    L.getSkin().then((fresh) => {
      if (seq !== skinSeq || page !== 'skin' || hasChanges()) return;
      if (JSON.stringify(fresh) !== JSON.stringify(skinData)) applySkinData(fresh);
    }).catch(() => {});
    return;
  }
  const seq = ++skinSeq;
  clearTimeout(skinSaveTimer);
  pickedSkin = null;
  pickedCape = undefined;
  skinData = null;
  $('skin-error').textContent = '';
  $('skin-status').textContent = 'Wczytywanie…';
  renderSaved();
  $('skin-name').textContent = accountsState.active ? accountsState.active.name : '';
  try {
    // 1) od razu ostatnio znany wygląd (konta premium), 2) świeży z serwerów Mojang w tle
    const cached = await L.getSkin({ cached: true }).catch(() => null);
    if (seq !== skinSeq) return;
    if (cached) {
      applySkinData(cached);
      if (!cached.cached) { $('skin-status').textContent = ''; return; } // konto non-premium – to już jest aktualne
      $('skin-status').textContent = 'Sprawdzam, czy coś się zmieniło…';
    }
    const fresh = await L.getSkin();
    if (seq !== skinSeq || page !== 'skin') return;
    // nie nadpisujemy, jeśli w międzyczasie wybrałeś inny skin albo pelerynę
    if (!cached || !hasChanges()) applySkinData(fresh);
    $('skin-status').textContent = '';
  } catch (e) {
    $('skin-status').textContent = '';
    if (!skinData) $('skin-error').textContent = cleanErr(e);
  }
}
$('btn-skin-copy').onclick = async () => {
  try { await L.copySkinCommand(); $('btn-skin-copy').textContent = '✔ Skopiowano'; setTimeout(() => { $('btn-skin-copy').textContent = '📋 Kopiuj komendę'; }, 1500); }
  catch (e) { $('skin-error').textContent = cleanErr(e); }
};

$('btn-skin-pick').onclick = async () => {
  $('skin-error').textContent = '';
  try {
    const owner = skinOwner;
    const s = await L.pickSkin();
    if (!s || !skinData || skinOwner !== owner) return;
    const known = skinData.saved.some((x) => x.id === s.id);
    if (!known) skinData.saved.unshift(s);
    ++skinSeq; // trwające sprawdzanie mogło jeszcze nie widzieć nowego skina
    renderSaved();
    refreshPreview();
    foldSaved(false);
    toast(known ? 'Ten skin jest już zapisany' : 'Dodano skina. Kliknij go, żeby założyć');
  } catch (e) { $('skin-error').textContent = cleanErr(e); }
};

/** Skin i peleryna zapisują się same chwilę po zmianie, tak jak ustawienia. */
let skinSaveTimer = null;
let skinSaving = false;
let skinWait = 0;      // do kiedy czekamy po przekroczeniu limitu Mojang
let skinThrottled = 0; // ile razy z rzędu Mojang odrzucił zapis przez limit
function scheduleSkinSave() { clearTimeout(skinSaveTimer); skinSaveTimer = setTimeout(saveSkin, Math.max(600, skinWait - Date.now())); }
async function saveSkin() {
  if (skinSaving || !hasChanges()) return; // zmiany z czasu zapisywania zapiszą się zaraz po nim
  skinSaving = true;
  ++skinSeq; // odpowiedź na wcześniejsze sprawdzanie nie może nadpisać tego zapisu
  const owner = accountsState.active && accountsState.active.id;
  const sameAccount = () => !!accountsState.active && accountsState.active.id === owner;
  const status = (t) => { if (sameAccount()) $('skin-status').textContent = t; };
  $('skin-error').textContent = '';
  // co zapisujemy – w trakcie można już wybrać coś nowego
  const [file, model, cape] = [pickedSkin, variant(), effectiveCapeId()];
  const capeChanged = cape !== currentCapeId();
  const skinChanged = !!file || (!!skinData.dataUrl && model !== skinData.variant);
  let failed = false;
  try {
    if (skinChanged) {
      if (skinData.offline) status('Zapisywanie skina…');
      const d = await L.setSkin(file ? file.id : null, model); // zmiana samego modelu wysyła ponownie obecnego skina
      if (!sameAccount()) return;
      skinData = { ...d, variant: model };
      if (pickedSkin && file && pickedSkin.id === file.id) pickedSkin = null;
      updateHead(accountsState.active, skinData.dataUrl);
    }
    if (capeChanged) {
      const d = await L.setCape(cape);
      if (!sameAccount()) return;
      skinData = { ...d, variant: skinData.variant, capes: d.capes.map((c) => ({ ...c, active: c.id === cape })) };
      if (pickedCape === (cape || null)) pickedCape = undefined;
    }
    skinThrottled = 0;
    toast(skinChanged && capeChanged ? 'Zapisano skina i pelerynę' : capeChanged ? 'Zapisano pelerynę' : 'Zapisano skina');
    showCommand(skinData.offline ? skinData.command : null, skinChanged);
  } catch (e) {
    if (!sameAccount()) return;
    // limit zmian Mojang: wybór zostaje i zapisze się sam (ostatni wygrywa)
    if (!skinData.offline && cleanErr(e).includes('Za dużo zmian naraz') && skinThrottled < 5) {
      if (!skinThrottled) toast('Mojang ogranicza częste zmiany. Zapiszę to za chwilę');
      skinWait = Date.now() + Math.min(60, 10 * 2 ** skinThrottled++) * 1000;
      return; // finally zaplanuje kolejną próbę
    }
    skinThrottled = 0;
    // nie udało się: wracamy do tego, co jest naprawdę ustawione
    failed = true;
    pickedSkin = null;
    pickedCape = undefined;
    setVariant(skinData.variant);
    $('skin-error').textContent = cleanErr(e);
    // nie udało się założyć noszonego skina z nową teksturą: poprzedni wraca na listę
    if (skinData.savedId && !skinData.saved.some((s) => s.id === skinData.savedId)) L.getSkin().then((d) => { if (sameAccount() && !hasChanges()) applySkinData(d); }).catch(() => {});
  } finally {
    skinSaving = false;
    if (sameAccount()) {
      status('');
      renderSaved();
      renderCosmetics();
    }
    if (!failed && hasChanges()) scheduleSkinSave();
  }
}

// ---------- granie ----------
function updatePlayButton() {
  const b = $('btn-play');
  const labels = { idle: 'Uruchom grę', preparing: 'Anuluj', running: 'Gra uruchomiona', busy: 'Proszę czekać…' };
  $('play-label').textContent = labels[appState] || 'Uruchom grę';
  b.classList.toggle('cancel', appState === 'preparing');
  b.disabled = !(appState === 'preparing' || (appState === 'idle' && accountsState.active));
  $('btn-repair').disabled = appState !== 'idle';
  $('btn-bar-repair').disabled = appState !== 'idle';
}
$('btn-play').onclick = () => {
  if (appState === 'preparing') { L.cancelPlay(); $('btn-play').disabled = true; return; } // „Anuluj”
  appState = 'preparing'; updatePlayButton(); L.play();
};

// Pasek „Uruchamianie gry…” znika, gdy gra otworzy swoje okno (wtedy wypisuje w logu wersję LWJGL), najpóźniej po minucie.
let gameOpenTimer = null;
function gameOpened() { clearTimeout(gameOpenTimer); gameOpenTimer = null; $('page-home').classList.remove('busy'); }
L.on('log', (line) => {
  addLog(line);
  if (gameOpenTimer && /Backend library: LWJGL/.test(line)) gameOpened();
});
L.on('info', showInfo);
L.on('progress', ({ label, value }) => {
  $('progress-label').textContent = label;
  $('bar-fill').style.width = `${Math.round((value || 0) * 100)}%`;
});
L.on('state', (s) => {
  appState = s;
  updatePlayButton();
  $('page-home').classList.toggle('busy', s !== 'idle');
  clearTimeout(gameOpenTimer);
  gameOpenTimer = s === 'running' ? setTimeout(gameOpened, 60 * 1000) : null;
  if (s === 'idle') { $('progress-label').textContent = 'Gotowy'; $('bar-fill').style.width = '0'; refreshStatus(); }
});
L.on('error', (msg) => {
  addLog('BŁĄD: ' + msg);
  $('progress-label').textContent = 'Błąd: ' + msg;
  setLog(true);
});

// ---------- aktualizacje launchera ----------
let updKnown = null; // wersja, o której wiemy, że jest dostępna (błąd pokazujemy tylko wtedy)
let updState = null;
/** Okrągły przycisk aktualizacji w górnym pasku (obok PL). Niewidoczny, gdy launcher jest aktualny. */
function showUpdateButton(u) {
  const b = $('btn-upd');
  if (['available', 'downloading', 'ready', 'manual'].includes(u.state) && u.version) updKnown = u.version;
  if (u.state === 'latest') updKnown = null;
  const st = { available: 'available', downloading: 'downloading', ready: 'ready', manual: 'ready', error: updKnown ? 'error' : null, checking: updKnown && updState ? updState : null }[u.state] || null;
  updState = st;
  b.classList.toggle('hidden', !st);
  if (!st) return;
  b.dataset.state = st;
  const pct = Math.max(0, Math.min(100, Number(u.percent) || 0));
  $('upd-ring-fill').setAttribute('stroke-dasharray', `${((st === 'downloading' ? pct : 0) / 100) * 78.54} 78.54`);
  const tip = {
    available: `Dostępna nowa wersja ${u.version || updKnown}. Kliknij, aby pobrać`,
    downloading: `Pobieranie aktualizacji… ${pct}%`,
    ready: u.state === 'manual' ? `Wersja ${u.version} pobrana do folderu Pobrane. Kliknij, aby pokazać plik` : 'Kliknij, aby uruchomić ponownie i zainstalować najnowszą wersję',
    error: 'Nie udało się pobrać aktualizacji. Kliknij, aby spróbować ponownie',
  }[st];
  $('upd-tip').textContent = tip;
  b.setAttribute('aria-label', tip);
  b.dataset.manual = u.state === 'manual' ? '1' : '';
}
$('btn-upd').onclick = async () => {
  const st = $('btn-upd').dataset.state;
  try {
    if (st === 'available' || st === 'error') await L.startUpdate({ install: false });
    else if (st === 'ready') { if ($('btn-upd').dataset.manual) await L.showUpdateFile(); else await L.installUpdate(); }
  } catch (e) { $('upd-tip').textContent = cleanErr(e); addLog('BŁĄD: ' + cleanErr(e)); }
};

function showUpdate(u) {
  showUpdateButton(u);
  const bar = $('update-bar');
  const txt = $('update-text');
  const show = (id, on) => $(id).classList.toggle('hidden', !on);
  ['btn-update-start', 'btn-update-later', 'btn-update-install', 'btn-update-show'].forEach((id) => show(id, false));
  // pasek na górze zostaje tylko dla aktualizacji wymaganej przez serwer (bez niej nie da się grać)
  bar.classList.toggle('hidden', !u.forced);
  bar.classList.toggle('forced', !!u.forced);
  switch (u.forced ? u.state : 'none') {
    case 'available':
      txt.textContent = `Wymagana aktualizacja do wersji ${u.version}`;
      show('btn-update-start', true);
      break;
    case 'downloading': txt.textContent = `Pobieranie aktualizacji ${u.version || ''}… ${u.percent || 0}%`; break;
    case 'ready': txt.textContent = `Wersja ${u.version} gotowa`; show('btn-update-install', true); break;
    case 'manual': txt.textContent = `Wersja ${u.version} pobrana do folderu Pobrane`; show('btn-update-show', true); break;
    default: bar.classList.add('hidden');
  }
  const info = {
    checking: 'Sprawdzanie aktualizacji…', latest: 'Masz najnowszą wersję launchera.',
    available: `Dostępna wersja ${u.version}. Kliknij ikonę obok PL w górnym pasku.`,
    downloading: `Pobieranie wersji ${u.version || ''}…`, ready: `Wersja ${u.version} pobrana. Kliknij zieloną ikonę obok PL w górnym pasku.`,
    manual: `Wersja ${u.version} pobrana do folderu Pobrane. Ten folder nie pozwala na automatyczną podmianę, uruchom nowy plik ręcznie.`,
    error: `Błąd aktualizacji: ${u.error || ''}`, dev: 'Tryb deweloperski, aktualizacje wyłączone.',
  }[u.state];
  if (info) $('version-info').dataset.update = info;
  renderVersionInfo();
}
function renderVersionInfo() {
  const v = $('version-info');
  v.textContent = `Launcher v${v.dataset.version || '?'}${v.dataset.portable ? ' (portable)' : ''}${v.dataset.update ? ' · ' + v.dataset.update : ''}`;
}
L.on('update', showUpdate);
L.on('seed', (st) => {
  const box = $('seed-status');
  box.classList.toggle('hidden', !st);
  if (st) box.textContent = `W tle: ${st.name}, ${st.total ? Math.floor((st.done / st.total) * 100) : 0}% (${fmtBytes(st.done)}${st.total ? ` z ${fmtBytes(st.total)}` : ''})`;
  $('addons-seed').classList.toggle('hidden', !st);
  $('addons-dot').classList.toggle('hidden', !st);
  if (st) $('addons-seed').textContent = `Pobieranie w tle: ${st.name}, ${st.total ? Math.floor((st.done / st.total) * 100) : 0}% (${fmtBytes(st.done)}${st.total ? ` z ${fmtBytes(st.total)}` : ''}). Możesz w tym czasie grać.`;
});
$('btn-update-start').onclick = async () => {
  try { await L.startUpdate(); } catch (e) { addLog('BŁĄD: ' + cleanErr(e)); }
};
$('btn-update-later').onclick = async () => {
  try { await L.laterUpdate(); } catch (e) { addLog('BŁĄD: ' + cleanErr(e)); }
};
$('btn-update-install').onclick = async () => {
  try { await L.installUpdate(); } catch (e) { addLog('BŁĄD: ' + cleanErr(e)); }
};
$('btn-update-show').onclick = () => L.showUpdateFile();

// ---------- ustawienia ----------

function updateRamLabels() {
  const r = $('ram-max');
  const max = Number(r.value);
  $('ram-max-val').textContent = `${String(max).replace('.', ',')} GB`;
  $('ram-min-lbl').textContent = `${String(r.min).replace('.', ',')} GB`;
  $('ram-max-lbl').textContent = `${String(Math.floor(Number(r.max) * 2) / 2).replace('.', ',')} GB`;
  const pct = ((max - Number(r.min)) / (Number(r.max) - Number(r.min) || 1)) * 100;
  r.style.setProperty('--pct', `${pct}%`);
}

/** Komunikat wysuwany z prawego górnego rogu. */
function toast(text, kind = 'ok') {
  const t = el('div', { className: `toast ${kind}`, textContent: text });
  $('toasts').append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 350); }, 2400);
}

function fmtBytes(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace('.', ',')} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  return `${Math.max(1, Math.round(n / 1e3))} KB`;
}

// ---------- dodatki (osobne okno z paska bocznego) ----------
function renderAddons(optional, choices) {
  const box = $('addons-list');
  box.replaceChildren();
  if (!optional.length) {
    box.append(el('p', { className: 'hint', textContent: 'Paczka nie ma jeszcze dodatków do wyboru.' }));
    return;
  }
  for (const g of optional) {
    const on = g.id in choices ? !!choices[g.id] : g.default;
    const sw = el('input', { type: 'checkbox', className: 'switch', checked: on });
    const info = el('div', { className: 'addon-info' },
      el('div', { className: 'addon-name' }, g.name, g.size ? el('span', { className: 'mm-tag', textContent: fmtBytes(g.size) }) : ''),
      el('div', { className: 'desc', textContent: g.description || '' }));
    if (g.replacesData) {
      info.append(el('div', { className: 'desc warn-text', textContent:
        'Zastąpi Twoje obecne dane tego dodatku (kopia zostanie zachowana jako plik .kopia). Pobiera się w tle, możesz grać w trakcie.' }));
    }
    sw.onchange = async () => {
      $('addons-error').textContent = '';
      sw.disabled = true;
      try {
        const { settings: cur } = await L.getSettings();
        await L.saveSettings({ addons: { ...(cur.addons || {}), [g.id]: sw.checked } });
        installedCache = null;
      } catch (e) { sw.checked = !sw.checked; $('addons-error').textContent = cleanErr(e); }
      finally { sw.disabled = false; }
    };
    box.append(el('label', { className: `addon-card${on ? ' on' : ''}` }, info, sw));
    sw.addEventListener('change', () => sw.closest('.addon-card').classList.toggle('on', sw.checked));
  }
}
async function openAddons() {
  $('addons-error').textContent = '';
  const { settings: s, optional } = await L.getSettings();
  renderAddons(optional, s.addons || {});
}

// ---------- gracze online ----------
let playersTimer = null;
let lastPlayers = null;
function playerCard(name) {
  const img = el('img', { alt: '' });
  img.onload = () => img.classList.add('loaded');
  img.onerror = () => { img.replaceWith(el('div', { className: 'player-noface' })); };
  if (img.complete && img.naturalWidth) img.classList.add('loaded');
  playerFace(name).then((src) => { img.src = src; }, () => img.onerror());
  return el('div', { className: 'player-card' }, img, el('span', { textContent: name }));
}
/** Główka z tego samego skina, który widać w grze. Po samym nicku tylko u gracza, którego panel nie zna (gra bez launchera). */
async function playerFace(name) {
  const s = await L.playerSkin(name);
  return s.head ? headUrl(s.head, 96) : cutHead(s.dataUrl || 'steve.png');
}
/** Po ponownym otwarciu listy: ktoś mógł w międzyczasie zmienić skina. */
function refreshFaces() {
  for (const c of document.querySelectorAll('#players-full .player-card[data-name]')) {
    const img = c.querySelector('img');
    if (img) playerFace(c.dataset.name).then((src) => { if (img.src !== src) img.src = src; }, () => {});
  }
}
async function loadPlayers() {
  const box = $('players-full');
  try {
    const r = await L.getPlayers();
    if (lastPlayers && JSON.stringify(lastPlayers) === JSON.stringify(r)) return; // nic się nie zmieniło – nic nie przerysowujemy
    lastPlayers = r;
    if (!r.online) {
      box.replaceChildren(el('p', { className: 'hint', textContent: r.error ? `(${r.error})` : 'Serwer jest offline.' }));
      $('players-note').textContent = '';
      return;
    }
    const p = r.players;
    $('players-badge').textContent = p.online ? String(p.online) : '';
    if (!p.online) {
      box.replaceChildren(el('p', { className: 'hint players-empty', textContent: 'Nikogo nie ma, bądź pierwszy!' }));
    } else {
      // każdy gracz to osobny kafelek: istniejące zostają, nowi wjeżdżają z animacją, ci co wyszli znikają
      const names = [...p.names].sort((a, b) => a.localeCompare(b, 'pl', { sensitivity: 'base' }));
      const old = new Map([...box.querySelectorAll('.player-card[data-name]')].map((c) => [c.dataset.name, c]));
      const first = !old.size;
      const cards = names.map((n) => {
        const c = old.get(n) || playerCard(n);
        c.dataset.name = n;
        if (!old.has(n) && !first) c.classList.add('joined');
        return c;
      });
      const hidden = p.online - p.names.length;
      if (hidden > 0) cards.push(el('div', { className: 'player-card more', textContent: `i ${hidden} ${hidden === 1 ? 'inny' : 'innych'}` }));
      box.replaceChildren(...cards);
      placePreBlur();
    }
    $('players-note').textContent = '';
  } catch (e) {
    box.replaceChildren(el('p', { className: 'error', textContent: cleanErr(e) }));
  }
}
async function openPlayers() {
  // od razu ostatnia znana lista (bez migających zarysów), świeża podmienia się po cichu
  if (!lastPlayers) {
    $('players-full').replaceChildren(el('p', { className: 'hint', textContent: 'Wczytuję listę graczy…' }));
  } else refreshFaces();
  await loadPlayers();
  clearInterval(playersTimer);
  playersTimer = setInterval(loadPlayers, 15 * 1000);
}
function closePlayers() {
  clearInterval(playersTimer);
}

async function openSettings() {
  const { settings: s, system } = await L.getSettings();
  $('ram-max').max = system.maxAllowedRamGB;
  $('ram-max').value = s.maxRamGB;
  updateRamLabels();
  winSize = { width: s.width, height: s.height };
  setDisplayMode(!!s.fullscreen);
  $('ui-anim').checked = s.uiAnim !== false;
  $('after-launch').value = s.afterLaunch;
  $('game-dir').value = s.gameDir;
  $('discord-rpc').checked = s.discordRpc !== false;
  $('discord-rpc-button').checked = !!s.discordRpcButton;
  $('discord-rpc-button').disabled = !$('discord-rpc').checked;
  $('settings-error').textContent = '';
  defaultDir = (await L.getSettings()).defaultGameDir;
  $('btn-dir-default').classList.toggle('hidden', !defaultDir || s.gameDir === defaultDir);
  loadAccountEmail();
  settingsSnapshot = JSON.stringify(collectSettings());
}

let settingsSnapshot = null;
let winSize = { width: 1280, height: 720 };
function collectSettings() {
  return {
    maxRamGB: Number($('ram-max').value),
    width: winSize.width,
    height: winSize.height,
    fullscreen: $('fullscreen').checked,
    afterLaunch: $('after-launch').value,
    discordRpc: $('discord-rpc').checked,
    discordRpcButton: $('discord-rpc-button').checked,
    uiAnim: $('ui-anim').checked,
  };
}
/** Tryb wyświetlania gry: dwa przyciski Okno / Pełny ekran. */
function setDisplayMode(full) {
  $('fullscreen').checked = full;
  for (const b of $('display-mode').children) b.classList.toggle('active', (b.dataset.mode === 'fullscreen') === full);
}
for (const b of $('display-mode').children) b.onclick = () => setDisplayMode(b.dataset.mode === 'fullscreen');

let defaultDir = null;
let dirBusy = false;
/** Zmiana folderu gry: od razu przenosi pliki (pasek postępu), bez dodatkowego potwierdzenia. */
async function moveGameDir(dir) {
  if (!dir || dir === $('game-dir').value || dirBusy) return;
  $('settings-error').textContent = '';
  dirBusy = true;
  for (const id of ['btn-pick', 'btn-dir-default']) $(id).disabled = true;
  $('dir-pct').textContent = '0%';
  $('dir-bar').style.width = '0%';
  $('dir-progress').classList.remove('hidden');
  try {
    const s = await L.changeGameDir(dir, true);
    $('game-dir').value = s.gameDir;
    $('btn-dir-default').classList.toggle('hidden', s.gameDir === defaultDir);
    addLog(`Folder gry: ${s.gameDir}`);
    toast('Przenoszenie zakończone sukcesem');
  } catch (e) {
    $('settings-error').textContent = cleanErr(e);
  } finally {
    dirBusy = false;
    for (const id of ['btn-pick', 'btn-dir-default']) $(id).disabled = false;
    setTimeout(() => $('dir-progress').classList.add('hidden'), 400);
  }
}
L.on('dir:progress', (pct) => { $('dir-pct').textContent = `${pct}%`; $('dir-bar').style.width = `${pct}%`; });

$('discord-rpc').onchange = () => { $('discord-rpc-button').disabled = !$('discord-rpc').checked; };

$('ram-max').oninput = updateRamLabels;
$('btn-folder').onclick = (e) => { e.preventDefault(); L.openFolder(); };
$('btn-pick').onclick = async () => moveGameDir(await L.pickFolder());
$('btn-dir-default').onclick = () => moveGameDir(defaultDir);

// e-mail konta serwera
async function loadAccountEmail() {
  $('acc-email-msg').textContent = '';
  $('acc-email').value = '';
  $('btn-email').disabled = true;
  $('acc-email-cur').textContent = '';
  // kafelek konta dotyczy tylko konta serwera – na koncie premium nie ma w nim nic do ustawienia
  const a = accountsState && accountsState.active;
  const server = !!a && a.type === 'melina';
  $('set-account-card').classList.toggle('hidden', !server);
  if (!server) return;
  let text = '';
  try { const email = await L.myEmail(); if (email) text = `Obecny: ${email}`; } catch (e) { text = cleanErr(e); }
  if (accountsState.active && accountsState.active.id === a.id) $('acc-email-cur').textContent = text;
}
$('acc-email').oninput = () => { $('btn-email').disabled = !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test($('acc-email').value.trim()); };
$('btn-email').onclick = async () => {
  $('btn-email').disabled = true;
  $('acc-email-msg').textContent = '';
  try {
    const e = await L.changeEmail($('acc-email').value.trim());
    $('acc-email-cur').textContent = `Obecny: ${e}`;
    $('acc-email').value = '';
    toast('Zmieniono e-mail');
  } catch (e) {
    $('acc-email-msg').textContent = cleanErr(e);
    $('btn-email').disabled = false;
  }
};

$('btn-repair').onclick = async () => {
  go('home');
  setLog(true);
  try { await L.repair(); } catch { /* błąd już w logu */ }
};

/** Ustawienia zapisują się same chwilę po każdej zmianie (bez przycisku „Zapisz”). Folder gry ma osobne „Zastosuj”. */
let saveTimer = null;
let savedTimer = null;
async function autoSave() {
  const c = collectSettings();
  const snap = JSON.stringify(c);
  if (snap === settingsSnapshot) return;
  $('settings-error').textContent = '';
  try {
    await L.saveSettings(c);
    settingsSnapshot = snap;
    animOn = c.uiAnim !== false; document.body.classList.toggle('no-anim', !animOn);
    refreshRam();
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => toast('Zapisano ustawienia'), 250);
  } catch (e) {
    $('settings-error').textContent = cleanErr(e);
  }
}
function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(autoSave, 350); }
for (const ev of ['input', 'change']) {
  $('settings').addEventListener(ev, (e) => {
    if (e.target.closest && e.target.closest('#game-dir, #acc-email-box, .theme-card')) return; // folder, e-mail i motywy zapisują się osobno
    scheduleSave();
  });
}
$('display-mode').addEventListener('click', scheduleSave);

// ---------- co nowego / lista zmian ----------
function showChanges(title, entries) {
  if (!entries || !entries.length) return;
  $('changes-title').textContent = title;
  const box = $('changes-list');
  box.replaceChildren();
  for (const e of entries) {
    const h = el('h4', { className: 'change-ver', textContent: `Wersja ${e.version}` });
    if (e.date) h.append(el('span', { className: 'date', textContent: e.date }));
    box.append(h, el('ul', {}, ...e.items.map((i) => el('li', { textContent: i }))));
  }
  $('changes').classList.remove('hidden');
}
$('btn-changes-close').onclick = () => { whatsNew = null; $('changes').classList.add('hidden'); };

// „Co nowego” po aktualizacji: nigdy pod oknem logowania – czeka, aż ktoś się zaloguje.
let whatsNew = null; // { title, entries }
function showNews() {
  if (!whatsNew || !$('changes').classList.contains('hidden')) return;
  showChanges(whatsNew.title, whatsNew.entries);
  if (L.changesSeen) L.changesSeen().catch(() => {}); // dopiero teraz: zamknięcie launchera przed zalogowaniem nie gubi zmian
}
function hideNews() { $('changes').classList.add('hidden'); }

// ---------- start ----------
/** Zdejmuje zasłonę startową, gdy ikona i tło są już na ekranie (najpóźniej po 3 s). */
async function uncover() {
  if (!document.body.classList.contains('booting')) return;
  await Promise.race([lookReady, new Promise((r) => setTimeout(r, 3000))]).catch(() => {});
  requestAnimationFrame(() => requestAnimationFrame(() => {
    document.body.classList.remove('booting');
    setTimeout(() => $('boot').classList.add('hidden'), 300);
  }));
}
async function init() {
  const a = await L.getApp();
  launcherName = a.launcherName;
  document.title = $('brand-name').textContent = launcherName;
  $('login-server').textContent = a.appName;
  launcherChangelog = a.changelog || null;
  I18N.set(a.lang);
  animOn = a.uiAnim !== false; document.body.classList.toggle('no-anim', !animOn);
  $('version-info').dataset.version = a.version;
  if (a.portable) $('version-info').dataset.portable = '1';
  renderVersionInfo();
  showInfo(a.info);
  // Pierwszy start: wygląd serwera dopiero się pobiera, więc zamiast domyślnego pokazujemy zasłonę.
  const known = !!(a.info && a.info.appearance);
  if (known) uncover();
  if (a.whatsNew && a.whatsNew.length) whatsNew = { title: `Co nowego w wersji ${a.version}`, entries: a.whatsNew }; // pokaże je renderAccounts
  renderAccounts(await L.getAccounts());
  showUpdate(await L.getUpdate());
  const slow = setTimeout(uncover, 8000); // wolny internet – nie czekamy w nieskończoność
  showInfo(await L.refreshInfo().catch(() => null)); // świeże newsy/adres z sieci
  clearTimeout(slow);
  uncover();
  refreshStatus();
  setInterval(refreshStatus, 30 * 1000);
  refreshRam();
  // podgląd 3D skina przygotowujemy w wolnej chwili, żeby pierwsze otwarcie okna było szybkie
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
  idle(() => {
    try { ensurePreview(); } catch { /* spróbujemy przy otwarciu okna */ }
    // dane skina też wcześniej – pierwsze wejście w Skin od razu pokazuje gotową stronę
    if (accountsState.active && !skinData) L.getSkin({ cached: true }).then((d) => { if (d && !skinData && page !== 'skin' && accountsState.active && accountsState.active.name === d.name) applySkinData(d); }).catch(() => {});
  });
}
init().catch((e) => { document.body.classList.remove('booting'); addLog(`Błąd startu: ${cleanErr(e)}`); });

// ---------- Moje mody ----------

const fmtDl = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} mln` : n >= 1e3 ? `${Math.round(n / 1e3)} tys.` : String(n));
let myMods = [];

function mmItem(icon, title, sub, actions, cls = '', href = null) {
  const pic = icon ? el('img', { src: icon, alt: '', loading: 'lazy' }) : el('div', { className: 'mm-noicon' });
  if (icon) pic.onerror = () => pic.replaceWith(el('div', { className: 'mm-noicon' }));
  return el('div', { className: `mm-item ${cls}` },
    href ? el('a', { href, target: '_blank', title: 'Otwórz stronę na Modrinth' }, pic) : pic,
    el('div', { className: 'mm-text' }, title, el('div', { className: 'mm-sub', textContent: sub, title: sub })),
    el('div', { className: 'mm-actions' }, ...actions));
}
/** Szare „zarysy” kafelków na czas ładowania – lista nie zmienia wysokości. */
const mmSkeleton = (n = 6) => Array.from({ length: n }, () => el('div', { className: 'mm-item skel' },
  el('div', { className: 'mm-noicon' }), el('div', { className: 'mm-text' }, el('div', { className: 'skel-line w60' }), el('div', { className: 'skel-line w90' })), el('div', {})));
function mmBtn(text, cls, fn) {
  const b = el('button', { className: cls, textContent: text });
  b.onclick = async () => {
    b.disabled = true;
    const old = b.textContent;
    b.textContent = '…';
    try { await fn(); } catch (e) { $('mymods-msg').textContent = cleanErr(e); }
    finally { b.disabled = false; b.textContent = old; }
  };
  return b;
}

async function refreshMyMods() {
  const d = await L.myMods();
  myMods = d.list;
  const on = myMods.filter((m) => m.enabled && !m.blocked).length;
  $('mymods-count').textContent = on ? String(on) : '';
  const box = $('mymods-list');
  if (mm.kind === 'installed') return renderInstalled(box);
  const mine = myMods.filter((m) => (m.kind || 'mod') === mm.kind);
  $('mymods-list-title').textContent = `${MM_TEXT[mm.kind].list} (${mine.length})`;
  $('btn-mymods-updates').classList.toggle('hidden', !mine.length);
  if (!mine.length) { box.replaceChildren(el('p', { className: 'hint mm-empty', textContent: MM_TEXT[mm.kind].empty })); return; }
  const LIMIT = 4;
  const shown = mm.showAll || mine.length <= LIMIT ? mine : mine.slice(0, LIMIT);
  const items = shown.map(playerModItem);
  if (shown.length < mine.length) {
    const more = el('button', { className: 'link-btn mm-showall', textContent: `Pokaż wszystkie (${mine.length})` });
    more.onclick = () => { mm.showAll = true; refreshMyMods(); };
    items.push(more);
  }
  box.replaceChildren(...items);
}

function playerModItem(m) {
    const title = el('div', { className: 'mm-title' }, m.projectId ? mrLink(m.projectId, m.name) : m.name);
    if (m.source === 'dysk') title.append(el('span', { className: 'mm-tag disk', textContent: 'z dysku' }));
    if (m.needsServer) title.append(el('span', { className: 'mm-tag disk', textContent: 'wymaga serwera' }));
    if (m.blocked) title.append(el('span', { className: 'mm-tag blocked', textContent: `zablokowany przez administrację${m.blocked !== 'zablokowany' ? `: ${m.blocked}` : ''}` }));
    else if (!m.enabled) title.append(el('span', { className: 'mm-tag', textContent: 'wyłączony' }));
    const sub = [m.version, (m.requiredBy || []).length ? `wymagany przez: ${m.requiredBy.map((r) => (myMods.find((x) => x.id === r) || {}).name || r).join(', ')}` : ''].filter(Boolean).join(' · ');
    return mmItem(m.icon, title, sub, [
      m.blocked ? null : mmBtn(m.enabled ? 'Wyłącz' : 'Włącz', 'small-btn', async () => { await L.myModsToggle(m.id, !m.enabled); await refreshMyMods(); }),
      mmBtn('Odinstaluj', 'small-btn danger', async () => {
        await L.myModsRemove(m.id);
        $('mymods-msg').textContent = `Odinstalowano: ${m.name || m.file}`;
        await refreshMyMods();
        refreshResultActions(); // przycisk przy wyniku wraca od razu do „Zainstaluj”
        installedCache = null;
      }),
    ].filter(Boolean), m.enabled && !m.blocked ? '' : 'off', m.projectId ? `https://modrinth.com/project/${encodeURIComponent(m.projectId)}` : null);
}

async function openMyMods() {
  $('mymods-msg').textContent = '';
  $('mymods-updates').replaceChildren();
  await refreshMyMods().catch((e) => { $('mymods-msg').textContent = cleanErr(e); });
  loadPackIds().then(() => refreshResultActions());
  setMmKind(mm.kind);
  $('mymods-q').focus();
}

let installedCache = null;
let installedLoading = null;
/** Lista zainstalowanych: od razu z pamięci, a świeża dociąga się w tle. */
async function renderInstalled(box, refresh = false) {
  const q = ($('mymods-installed-q').value || '').toLowerCase();
  if (!installedCache || refresh) {
    if (!installedCache) box.replaceChildren(...mmSkeleton(8));
    installedLoading = installedLoading || L.myModsInstalled().finally(() => { installedLoading = null; });
    const fresh = await installedLoading;
    if (mm.kind !== 'installed') { installedCache = fresh; return; }
    installedCache = fresh;
  }
  const mine = myMods.filter((m) => (m.kind || 'mod') === 'mod');
  const match = (name) => !q || String(name || '').toLowerCase().includes(q);
  const lock = (text) => el('span', { className: 'mm-tag lock', textContent: text });
  const packItems = installedCache.pack.filter((p) => match(p.name) || match(p.file)).map((p) => {
    const t = el('div', { className: 'mm-title', textContent: `🔒 ${p.name || p.file.replace(/\.jar$/i, '')}` });
    t.append(lock('z paczki serwera'));
    return mmItem(p.icon || null, t, [p.version, p.file].filter(Boolean).join(' · '), []);
  });
  const addonItems = installedCache.addons.filter((a) => match(a.file)).map((a) => {
    const t = el('div', { className: 'mm-title', textContent: `🔒 ${a.file.replace(/\.jar$/i, '')}` });
    t.append(lock(`dodatek: ${a.addon}`));
    return mmItem(a.icon || null, t, 'Włączasz i wyłączasz w oknie Dodatki (pasek boczny)', []);
  });
  const myItems = mine.filter((m) => match(m.name)).map(playerModItem);
  $('mymods-list-title').textContent = `Zainstalowane mody (${installedCache.pack.length + installedCache.addons.length + mine.length})`;
  $('btn-mymods-updates').classList.toggle('hidden', !mine.length);
  const sec = (txt) => el('div', { className: 'mm-section', textContent: txt });
  if (!installedCache.pack.length && !mine.length) { box.replaceChildren(el('p', { className: 'hint', textContent: MM_TEXT.installed.empty })); return; }
  box.replaceChildren(
    ...(myItems.length ? [sec(`Twoje mody (${myItems.length})`), ...myItems] : []),
    ...(addonItems.length ? [sec(`Z dodatków (${addonItems.length})`), ...addonItems] : []),
    sec(`Z paczki serwera (${packItems.length})`), ...packItems,
  );
}

const MM_CATS = {
  mod: [
    ['', 'Wszystkie'], ['optimization', 'Wydajność'], ['utility', 'Przydatne'], ['decoration', 'Dekoracje'],
    ['equipment', 'Wyposażenie'], ['technology', 'Technologia'], ['magic', 'Magia'], ['adventure', 'Przygoda'],
    ['worldgen', 'Świat'], ['mobs', 'Moby'], ['food', 'Jedzenie'], ['storage', 'Przechowywanie'],
  ],
  shader: [
    ['', 'Wszystkie'], ['vanilla-like', 'Jak w grze'], ['semi-realistic', 'Półrealistyczne'], ['realistic', 'Realistyczne'],
    ['fantasy', 'Fantasy'], ['cartoon', 'Kreskówkowe'], ['potato', 'Bardzo słaby PC'], ['low', 'Słaby PC'],
    ['medium', 'Średni PC'], ['high', 'Mocny PC'],
  ],
  resourcepack: [
    ['', 'Wszystkie'], ['16x', '16x'], ['32x', '32x'], ['64x', '64x+'], ['vanilla-like', 'Jak w grze'], ['simplistic', 'Proste'],
    ['realistic', 'Realistyczne'], ['themed', 'Tematyczne'], ['gui', 'Interfejs'], ['audio', 'Dźwięki'], ['fonts', 'Czcionki'],
  ],
};
const MM_TEXT = {
  mod: { hint: 'Mody tylko dla Ciebie, np. minimapa, zoom albo lepsze dźwięki. Mody oznaczone „wymaga serwera” muszą być też na serwerze. Bez tego możesz nie wejść do gry.', list: 'Twoje mody', q: 'Szukaj w Modrinth, np. minimap, zoom, sound…', empty: 'Nie masz jeszcze własnych modów.' },
  shader: { hint: 'Shadery zmieniają oświetlenie, cienie i wodę. Potrzebują moda Iris. Launcher zaproponuje go przy pierwszym shaderze. Włączasz je w grze: Opcje → Ustawienia grafiki → Paczki shaderów.', list: 'Twoje shadery', q: 'Szukaj shaderów, np. Complementary, BSL…', empty: 'Nie masz jeszcze shaderów.' },
  installed: { hint: 'Wszystkie mody, które masz w grze. Mody z kłódką dodała administracja serwera. Są potrzebne do gry i nie da się ich usunąć. Swoje mody możesz wyłączać i usuwać.', list: 'Zainstalowane mody', q: '', empty: 'Brak informacji o modach. Uruchom grę przynajmniej raz.' },
  resourcepack: { hint: 'Paczki tekstur zmieniają wygląd bloków, przedmiotów i interfejsu. Włączasz je w grze: Opcje → Paczki zasobów.', list: 'Twoje paczki tekstur', q: 'Szukaj paczek tekstur, np. Faithful, Fresh Animations…', empty: 'Nie masz jeszcze paczek tekstur.' },
};
const mm = { kind: 'mod', cat: '', offset: 0, total: 0, seq: 0, showAll: false, state: {} };
/** Stan każdej zakładki: kategoria, wpisane wyszukiwanie i ostatnie wyniki – po powrocie wszystko jest od razu. */
const mmState = (kind) => (mm.state[kind] = mm.state[kind] || { cat: '', q: '', hits: null, total: 0, offset: 0, at: 0, key: '' });

function renderCats() {
  $('mymods-cats').replaceChildren(...MM_CATS[mm.kind].map(([id, label]) => {
    const b = el('button', { className: `mm-cat${mm.cat === id ? ' active' : ''}`, textContent: label });
    b.onclick = () => { mm.cat = id; mmState(mm.kind).cat = id; renderCats(); searchMyMods(); };
    return b;
  }));
}

const mrLink = (id, text) => el('a', { href: `https://modrinth.com/project/${encodeURIComponent(id)}`, target: '_blank', className: 'mm-link', textContent: text, title: 'Otwórz stronę na Modrinth' });

// projekty z paczki serwera – w wynikach jako „W paczce 🔒” (bez możliwości dodania)
let packIds = { projects: new Set(), modIds: new Set() };
async function loadPackIds() {
  try {
    const r = await L.myModsPackIds();
    packIds = { projects: new Set(r.projects || []), modIds: new Set((r.modIds || []).map((x) => String(x).toLowerCase())) };
  } catch { /* bez tego tylko nie oznaczymy modów z paczki */ }
}
const inPack = (h) => packIds.projects.has(h.id) || (h.kind === 'mod' && h.slug && packIds.modIds.has(String(h.slug).toLowerCase().replace(/-/g, '_')))
  || (h.kind === 'mod' && h.slug && packIds.modIds.has(String(h.slug).toLowerCase()));

/** Przycisk przy wyniku: Zainstaluj / Odinstaluj / W paczce 🔒. */
function resultAction(h) {
  if (inPack(h)) return el('span', { className: 'mm-tag lock', title: 'Ten mod jest już w paczce serwera', textContent: 'W paczce 🔒' });
  const mine = myMods.find((m) => m.projectId === h.id);
  if (mine) {
    return mmBtn('Odinstaluj', 'ghost-sm danger', async () => {
      if (mine.requiredBy && mine.requiredBy.length && !await askConfirm(`${mine.name || h.title} jest potrzebny dla: ${mine.requiredBy.join(', ')}. Odinstalować mimo to?`)) return;
      await L.myModsRemove(mine.id);
      $('mymods-msg').textContent = `Odinstalowano: ${mine.name || h.title}`;
      await refreshMyMods();
      refreshResultActions();
    });
  }
  return mmBtn('Zainstaluj', 'primary-sm', async () => {
    if (h.kind === 'shader' && await L.myModsNeedIris()) {
      if (!await askConfirm('Shadery działają tylko z modem Iris. Zainstalować też Iris?')) return;
      await L.myModsAddModrinth('iris', 'mod');
    }
    if ((h.needsServer || h.serverOnly) && !await askConfirm(h.serverOnly
      ? `${h.title} działa tylko na serwerze. U Ciebie nic nie zmieni. Zainstalować mimo to?`
      : `${h.title} musi być też na serwerze. Bez tego możesz nie wejść na serwer (wtedy użyj „Uruchom bez moich modów”). Zainstalować mimo to?`)) return;
    const added = (await L.myModsAddModrinth(h.id, h.kind)).map((x) => I18N.tr(x));
    $('mymods-msg').textContent = added.length > 1 ? `Zainstalowano: ${added.join(', ')}` : `Zainstalowano: ${added[0] || h.title}`;
    await refreshMyMods();
    refreshResultActions();
  });
}
/** Odświeża przyciski przy wynikach (np. po (od)instalowaniu) – bez ponownego wyszukiwania. */
function refreshResultActions() {
  const st = mmState(mm.kind);
  const byId = new Map((st.hits || []).map((h) => [h.id, h]));
  for (const item of $('mymods-results').querySelectorAll('.mm-item')) {
    const h = byId.get(item.dataset.id);
    if (h) item.querySelector('.mm-actions').replaceChildren(resultAction(h));
  }
}

function modResult(h) {
  const t = el('div', { className: 'mm-title' }, mrLink(h.id, h.title), el('span', { className: 'mm-tag', textContent: `⬇ ${fmtDl(h.downloads)}` }));
  if (h.needsServer || h.serverOnly) t.append(el('span', { className: 'mm-tag disk', textContent: h.serverOnly ? 'tylko serwer' : 'wymaga serwera' }));
  return mmItem(h.icon, t, h.description || '', [resultAction(h)], inPack(h) ? 'in-pack' : '', `https://modrinth.com/project/${encodeURIComponent(h.id)}`);
}

function renderResults(hits, append = false) {
  const box = $('mymods-results');
  const items = hits.map((h) => { const it = modResult(h); it.dataset.id = h.id; return it; });
  if (!append) {
    if (!items.length) { box.replaceChildren(el('p', { className: 'hint mm-empty', textContent: 'Nic nie znaleziono. Spróbuj innej nazwy (najlepiej po angielsku) albo innej kategorii.' })); return; }
    box.replaceChildren(...items);
  } else box.append(...items);
}
function resultsTitle(q) {
  const cat = (MM_CATS[mm.kind] || []).find(([id]) => id === mm.cat);
  const where = { mod: 'mody', shader: 'shadery', resourcepack: 'paczki tekstur' }[mm.kind] || '';
  $('mymods-results-title').textContent = q ? `Wyniki dla „${q}”` : `Popularne ${where} w Modrinth${cat && cat[0] ? ` · ${cat[1]}` : ''}`;
}

/** Szukanie / przeglądanie; more = dociągnij kolejną stronę. Wyniki zapamiętujemy dla każdej zakładki. */
async function searchMyMods(more = false, { quiet = false } = {}) {
  const q = $('mymods-q').value.trim();
  const box = $('mymods-results');
  const st = mmState(mm.kind);
  const seq = ++mm.seq;
  $('mymods-msg').textContent = '';
  st.q = q;
  resultsTitle(q);
  const sort = q ? 'relevance' : 'downloads';
  const key = `${q}|${mm.cat}|${sort}`;
  if (!more) {
    mm.offset = 0;
    if (!quiet) box.replaceChildren(...mmSkeleton(6));
  }
  $('btn-mymods-more').classList.add('hidden');
  try {
    const r = await L.myModsSearch(q, { kind: mm.kind, category: mm.cat, sort, offset: more ? mm.offset : 0 });
    if (seq !== mm.seq) return; // w międzyczasie kliknięto coś innego
    mm.total = r.total;
    if (more) { st.hits = [...(st.hits || []), ...r.hits]; mm.offset += r.hits.length; } else { st.hits = r.hits; mm.offset = r.hits.length; }
    Object.assign(st, { total: r.total, offset: mm.offset, at: Date.now(), key });
    renderResults(r.hits, more);
    $('btn-mymods-more').classList.toggle('hidden', mm.offset >= mm.total || !r.hits.length);
  } catch (e) { if (!more && !quiet) box.replaceChildren(); $('mymods-msg').textContent = cleanErr(e); }
}

async function addMyModFiles(paths) {
  $('mymods-msg').textContent = 'Dodaję…';
  try {
    const results = paths ? (await Promise.all(paths.map((p) => L.myModsAddFile(p)))).flat() : await L.myModsAddFile(null);
    if (!results.length) { $('mymods-msg').textContent = ''; return; }
    const ok = results.filter((r) => r.ok).map((r) => r.ok);
    const bad = results.filter((r) => r.error).map((r) => r.error.replace(/^(.+?\.\w+): ([\s\S]+)$/, (m, f, e) => `${f}: ${I18N.tr(e)}`));
    $('mymods-msg').textContent = [ok.length ? I18N.tr(`Dodano: ${ok.join(', ')}. Uwaga: mody spoza Modrinth nie są sprawdzane. Jeśli gra się wysypie, wyłącz je.`) : '', ...bad].filter(Boolean).join(' ');
    await refreshMyMods();
  } catch (e) { $('mymods-msg').textContent = cleanErr(e); }
}

function setMmKind(kind) {
  if (mm.kind !== kind) mm.showAll = false;
  mm.kind = kind;
  const st = mmState(kind);
  mm.cat = st.cat;
  for (const b of $('mymods-tabs').querySelectorAll('button')) b.classList.toggle('active', b.dataset.kind === kind);
  const installed = kind === 'installed';
  $('mymods-dialog').classList.toggle('mm-installed', installed);
  for (const e of document.querySelectorAll('.mm-browse')) e.classList.toggle('hidden', installed);
  for (const e of document.querySelectorAll('.mm-installed-only')) e.classList.toggle('hidden', !installed);
  $('mymods-updates').replaceChildren();
  $('mm-scroll').scrollTop = 0;
  if (installed) {
    $('mymods-installed-q').value = '';
    const had = !!installedCache;
    refreshMyMods().then(() => had && renderInstalled($('mymods-list'), true)).catch((e) => { $('mymods-msg').textContent = cleanErr(e); });
    return;
  }
  $('mymods-q').placeholder = MM_TEXT[kind].q;
  $('mymods-q').value = st.q;
  renderCats();
  refreshMyMods().catch(() => {});
  if (st.hits) {
    // od razu pokazujemy zapamiętane wyniki; po 3 minutach odświeżamy je po cichu w tle
    mm.offset = st.offset;
    mm.total = st.total;
    resultsTitle(st.q);
    renderResults(st.hits);
    $('btn-mymods-more').classList.toggle('hidden', mm.offset >= mm.total);
    if (Date.now() - st.at > 3 * 60 * 1000) searchMyMods(false, { quiet: true });
  } else searchMyMods();
}
$('mymods-installed-q').addEventListener('input', () => renderInstalled($('mymods-list')));
for (const b of $('mymods-tabs').querySelectorAll('button')) b.onclick = () => setMmKind(b.dataset.kind);
$('btn-mymods-search').onclick = () => searchMyMods();
$('mymods-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') searchMyMods(); });
$('btn-mymods-more').onclick = () => searchMyMods(true);
$('btn-mymods-file').onclick = (e) => { e.preventDefault(); addMyModFiles(null); };
const drop = $('mymods-drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  const paths = [...e.dataTransfer.files].map((f) => L.pathForFile(f)).filter(Boolean);
  if (paths.length) addMyModFiles(paths);
});
$('btn-mymods-updates').onclick = async () => {
  const box = $('mymods-updates');
  box.replaceChildren(el('p', { className: 'hint', textContent: 'Sprawdzam…' }));
  try {
    const ups = await L.myModsUpdates();
    if (!ups.length) { box.replaceChildren(el('p', { className: 'hint', textContent: 'Wszystko aktualne (sprawdzane przez Modrinth).' })); return; }
    box.replaceChildren(...ups.map((u) => mmItem(null, el('div', { className: 'mm-title', textContent: u.name }), `${u.from} → ${u.to}`,
      [mmBtn('Aktualizuj', 'primary-sm', async () => { await L.myModsUpdate(u); await refreshMyMods(); $('btn-mymods-updates').click(); })])));
  } catch (e) { box.replaceChildren(); $('mymods-msg').textContent = cleanErr(e); }
};
refreshMyMods().catch(() => {});

// ---------- zamykanie okien: klik obok, Esc, ✕ ----------

const OVERLAY_CLOSE = {
  'add-account': () => { if (!$('add-account').classList.contains('required')) closeAddAccount(); },
  changes: () => $('btn-changes-close').click(),
  'ev-modal': () => closeEvent(),
};
for (const [id, close] of Object.entries(OVERLAY_CLOSE)) {
  const ov = $(id);
  if (!ov) continue;
  let downOnOverlay = false;
  // tylko gdy kliknięcie zaczęło i skończyło się poza oknem (żeby zaznaczanie tekstu nie zamykało)
  ov.addEventListener('mousedown', (e) => { downOnOverlay = e.target === ov; });
  ov.addEventListener('click', (e) => { if (e.target === ov && downOnOverlay) close(); });
  const panel = ov.querySelector('.panel');
  if (panel) {
    const x = el('button', { className: 'panel-x', textContent: '✕', title: 'Zamknij (Esc)' });
    x.onclick = close;
    panel.prepend(x);
  }
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('ban').classList.contains('hidden')) { e.preventDefault(); $('btn-ban-close').click(); return; }
  if (editing) { e.preventDefault(); closeSkinEdit(); return; }
  if (!$('forgot-layer').classList.contains('hidden')) { e.preventDefault(); loginView(layerBase || 'login'); return; }
  if (!$('lv-confirm').classList.contains('hidden') && !$('add-account').classList.contains('hidden')) { e.preventDefault(); loginView('register'); return; }
  if (!$('lv-register').classList.contains('hidden') && !$('add-account').classList.contains('hidden')) { e.preventDefault(); loginView('login'); return; }
  const open = Object.keys(OVERLAY_CLOSE).map((id) => $(id)).filter((o) => o && !o.classList.contains('hidden'));
  const top = open[open.length - 1];
  if (top) { e.preventDefault(); OVERLAY_CLOSE[top.id](); }
});

// ---------- nowy układ: pasek, widoki, menu ⋯, „Moje mody” na ekranie Start ----------


// ---------- strony (zamiast okien): pasek boczny przełącza zawartość obok ----------
const PAGES = {
  skin: { el: 'skin-dialog', enter: () => { ensurePreview(); syncPreview(); loadCosmetics(); return openSkin(); }, leave: () => { closeSkinEdit(); preview.setActive(false); if (cosTry.size) { cosTry.clear(); renderCosmetics(); } } },
  home: { el: 'page-home' },
  players: { el: 'players-dialog', enter: () => openPlayers(), leave: () => closePlayers() },
  news: { el: 'page-news' },
  addons: { el: 'addons-dialog', enter: () => openAddons() },
  changelog: { el: 'page-changelog', enter: () => renderChangelog() },
  mymods: { el: 'mymods-dialog', enter: () => openMyMods() },
  themes: { el: 'page-themes', enter: () => renderThemes() },
  settings: { el: 'settings', enter: () => openSettings() },
};
let page = 'home';
const pageScroll = {};
let animOn = true;
let pageBusy = false;
let pageQueued = null;
const ANIM_MS = 300;
/** Kolejność stron = kolejność widocznych przycisków na pasku (od góry). */
function pageIndex(p) {
  const btns = [...document.querySelectorAll('.rail [data-page]')].filter((b) => !b.classList.contains('rail-off') && !b.classList.contains('hidden'));
  const i = btns.findIndex((b) => b.dataset.page === p);
  return i < 0 ? btns.length : i;
}
function markRail() {
  for (const b of document.querySelectorAll('.rail [data-page]')) b.classList.toggle('active', b.dataset.page === page);
}
function go(p) {
  if (!PAGES[p] || p === page) return;
  if (pageBusy) { pageQueued = p; return; }
  const from = $(PAGES[page].el);
  const to = $(PAGES[p].el);
  const down = pageIndex(p) > pageIndex(page); // przycisk niżej → nowa strona wjeżdża z dołu
  try { PAGES[page].leave && PAGES[page].leave(); } catch { /* nic */ }
  // zapamiętane miejsce przewinięcia (ukryta strona traci przewinięcie)
  const fb = from.querySelector('.page-body');
  if (fb) pageScroll[page] = fb.scrollTop;
  page = p;
  markRail();
  to.classList.remove('hidden');
  const tb = to.querySelector('.page-body');
  if (tb && p === 'settings' && pageScroll[p]) { tb.scrollTop = pageScroll[p]; requestAnimationFrame(() => { tb.scrollTop = pageScroll[p]; }); }
  try { const r = PAGES[p].enter && PAGES[p].enter(); if (r && r.catch) r.catch(() => {}); } catch { /* nic */ }
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!animOn || reduce) { from.classList.add('hidden'); return; }
  pageBusy = true;
  const box = $('pages');
  box.classList.add('animating');
  from.classList.add(down ? 'pg-out-up' : 'pg-out-down');
  to.classList.add(down ? 'pg-in-up' : 'pg-in-down');
  // koniec liczony od prawdziwego końca ruchu, żeby po opóźnionej klatce strona nie przeskakiwała
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    from.classList.add('hidden');
    from.classList.remove('pg-out-up', 'pg-out-down');
    to.classList.remove('pg-in-up', 'pg-in-down');
    box.classList.remove('animating');
    pageBusy = false;
    if (pageQueued) { const q = pageQueued; pageQueued = null; go(q); }
  };
  to.onanimationend = (e) => { if (e.target === to) finish(); };
  setTimeout(finish, ANIM_MS * 2);
}
for (const b of document.querySelectorAll('.rail [data-page]')) b.addEventListener('click', () => go(b.dataset.page));
markRail();

// ---------- Kosmetyki (na stronie ze skinami, pod zapisanymi skinami) ----------
// Panel mówi, co gracz ma. Modele służą tylko do podglądu: założyć można jedynie to, co panel uzna za posiadane.
const COS_FRAMES = 36;
const COS_COLUMNS = 6;
const COS_CHUNK = 20; // tyle modeli panel daje naraz
const NO_COSMETICS = { categories: [], list: [] };
let cosmetics = NO_COSMETICS;
let cosSeq = 0;
const cosImages = new Map(); // plik → obietnica obrazka (starszy panel)
const cosModels = new Map(); // nazwa modelu (look) → model
const cosTry = new Map(); // kategoria → id kosmetyku przymierzanego tylko w podglądzie
const cosBoxes = new Map(); // kategoria → { section, title, tiles }: zostają, żeby odświeżenie nie przerywało zwijania

function forgetCosmetics() {
  cosmetics = NO_COSMETICS;
  cosTry.clear();
  cosSeq++;
  $('cos-msg').textContent = '';
  renderCosmetics();
  if (accountsState.active) loadCosmetics();
}
async function loadCosmetics() {
  const seq = ++cosSeq;
  try {
    const r = await L.cosmetics();
    if (seq !== cosSeq) return;
    if (JSON.stringify(r || NO_COSMETICS) !== JSON.stringify(cosmetics)) { // bez zmian nic nie mignie
      cosmetics = r || NO_COSMETICS;
      $('cos-msg').textContent = '';
      renderCosmetics();
    }
    await loadCosModels();
  } catch { /* bez połączenia zostaje to, co widać; o błędzie mówi reszta strony */ }
}
/** Dociąga modele, których jeszcze nie ma; po każdej porcji uzupełnia kafelki i podgląd. */
async function loadCosModels() {
  const missing = cosmetics.list.filter((c) => c.look && !cosModels.has(c.look));
  for (let i = 0; i < missing.length; i += COS_CHUNK) {
    const part = missing.slice(i, i + COS_CHUNK);
    const r = await L.cosmeticLooks(part.map((c) => c.id));
    for (const c of part) if (r.models[c.id]) cosModels.set(c.look, r.models[c.id]);
    renderCosmetics();
  }
}
/** Modele na postaci: przymierzany kosmetyk zastępuje założony z tej samej kategorii. */
function shownCosmetics() {
  const list = cosmetics.list.filter((c) => (cosTry.has(c.category) ? cosTry.get(c.category) === c.id : c.worn));
  return list.map((c) => cosModels.get(c.look)).filter(Boolean);
}
/** Sam kosmetyk, bez postaci. Bez modelu (starszy panel) albo bez 3D: klatka z obrazka od panelu. */
function cosmeticFigure(c) {
  const fig = el('div', { className: 'cos-fig' });
  const flat = () => {
    if (!cosImages.has(c.preview)) cosImages.set(c.preview, L.cosmeticImage(c.id, c.preview));
    cosImages.get(c.preview).then((url) => { fig.classList.add('sheet'); fig.style.backgroundImage = `url("${url}")`; }, () => cosImages.delete(c.preview));
    const i = COS_BACK.has(c.category) ? 21 : 3;
    fig.style.backgroundPosition = `${((i % COS_COLUMNS) / (COS_COLUMNS - 1)) * 100}% ${(Math.floor(i / COS_COLUMNS) / (COS_FRAMES / COS_COLUMNS - 1)) * 100}%`;
  };
  const m = cosModels.get(c.look);
  if (m) cosmeticThumb(c.look, m, c.category).then((url) => { fig.style.backgroundImage = `url("${url}")`; }, flat);
  else if (!c.look) flat();
  return fig;
}
function cosmeticTile(c, en) {
  const name = (en ? c.nameEn : c.name) || c.name;
  const trying = cosTry.get(c.category) === c.id;
  const wear = el('button', { className: 'wear', title: c.owned ? (c.worn ? 'Zdejmij' : 'Załóż') : trying ? 'Zdejmij z podglądu' : 'Pokaż na postaci' });
  wear.setAttribute('aria-pressed', String(c.owned ? c.worn : trying));
  wear.onclick = () => (c.owned ? equipCosmetic(c) : tryCosmetic(c));
  wear.append(cosmeticFigure(c));
  const card = el('div', { className: `saved-skin${c.owned && c.worn ? ' selected' : ''}${trying ? ' trying' : ''}` }, wear);
  if (c.owned) {
    const got = svgIcon('m6 12.5 4 4 8-9', 16);
    got.className = 'cos-got';
    got.title = 'Zdobyty';
    card.append(got);
  } else if (c.sale) {
    // sklepu jeszcze nie ma, przycisk tylko o tym mówi
    card.append(el('button', { className: 'accent-btn cos-buy', textContent: 'Kup', onclick: () => toast('Sklep jeszcze nie działa', 'info') }));
  } else if (c.sale === false) card.append(el('span', { className: 'cos-event', textContent: 'Z eventu' }));
  return el('div', { className: 'cos-tile' }, card, el('span', { className: 'cos-name', textContent: name, title: name }));
}
const wornCape = () => cosmetics.list.find((c) => c.category === 'cape' && c.worn);
/** Oryginalna peleryna z konta Minecraft. Zaznaczona jest tylko wtedy, gdy nie zasłania jej peleryna z launchera. */
function mojangCapeTile(m) {
  const on = !wornCape() && effectiveCapeId() === m.id;
  const wear = el('button', { className: 'wear', title: on ? 'Zdejmij' : 'Załóż' });
  wear.setAttribute('aria-pressed', String(on));
  wear.onclick = () => wearMojangCape(m.id, !on);
  const fig = el('div', { className: 'cos-fig' });
  cosmeticThumb(`mojang:${m.id}`, { cape: 0, textures: [m.dataUrl.split(',')[1]] }, 'cape').then((url) => { fig.style.backgroundImage = `url("${url}")`; }, () => {
    const c = el('canvas', { width: 10, height: 16 });
    drawCapeThumb(c, m.dataUrl);
    fig.replaceWith(c);
  });
  wear.append(fig);
  const got = svgIcon('m6 12.5 4 4 8-9', 16);
  got.className = 'cos-got';
  got.title = 'Zdobyty';
  return el('div', { className: 'cos-tile' }, el('div', { className: `saved-skin${on ? ' selected' : ''}` }, wear, got), el('span', { className: 'cos-name', textContent: m.name, title: m.name }));
}
/** Zakłada albo zdejmuje pelerynę z konta Minecraft. Peleryna z launchera wtedy schodzi, bo naraz widać tylko jedną. */
function wearMojangCape(id, on) {
  $('skin-error').textContent = '';
  cosTry.delete('cape');
  pickedCape = on ? id : null;
  if (on && preview) preview.turn(true);
  renderSaved(); // noszony skin jest na liście razem z peleryną
  const mine = wornCape();
  if (mine) equipCosmetic(mine); else renderCosmetics();
  scheduleSkinSave();
}
/** Przymierza kosmetyk tylko na podglądzie; drugie kliknięcie go zdejmuje. Panel nic o tym nie wie. */
function tryCosmetic(c) {
  $('cos-msg').textContent = '';
  if (cosTry.get(c.category) === c.id) cosTry.delete(c.category);
  else {
    cosTry.set(c.category, c.id);
    if (preview) preview.turn(COS_BACK.has(c.category));
  }
  renderCosmetics();
}
/** Kategoria pojawia się dopiero wtedy, gdy coś w niej jest. Nazwy i kolejność podaje panel. */
function renderCosmetics() {
  const en = I18N.get() === 'en';
  const shown = [];
  const capes = (skinData && skinData.capes) || [];
  // bez panelu (albo bez jego kategorii) peleryny z konta i tak mają swoje miejsce
  const categories = cosmetics.categories.some((c) => c.id === 'cape') ? cosmetics.categories : [{ id: 'cape', name: 'Peleryny', nameEn: 'Capes' }, ...cosmetics.categories];
  for (const cat of categories) {
    const list = cosmetics.list.filter((c) => c.category === cat.id);
    const own = cat.id === 'cape' ? capes : [];
    if (!list.length && !own.length) continue;
    let b = cosBoxes.get(cat.id);
    if (!b) {
      const title = el('span', { className: 'cos-name' });
      const icon = svgIcon('m5 15 7-7 7 7', 18);
      const toggle = el('button', { className: 'saved-toggle' }, ...icon.childNodes, title);
      const tiles = el('div', { className: 'saved-skins' });
      const fold = el('div', { className: 'saved-fold' }, tiles);
      setupFold(toggle, fold, `melina.cosFolded.${cat.id}`);
      b = { section: el('section', {}, el('div', { className: 'saved-head' }, toggle), fold), title, tiles };
      cosBoxes.set(cat.id, b);
    }
    b.title.textContent = en ? cat.nameEn : cat.name;
    b.tiles.replaceChildren(...list.map((c) => cosmeticTile(c, en)), ...own.map(mojangCapeTile));
    shown.push(b.section);
  }
  $('cosmetics').replaceChildren(...shown);
  refreshPreview();
}
async function equipCosmetic(c) {
  $('cos-msg').textContent = '';
  const seq = ++cosSeq;
  const before = cosmetics;
  cosTry.delete(c.category);
  if (!c.worn && preview) preview.turn(COS_BACK.has(c.category));
  // zmiana widoczna od razu; ostatnie słowo ma panel
  cosmetics = { ...before, list: before.list.map((x) => (x.id === c.id ? { ...x, worn: !c.worn } : x.category === c.category ? { ...x, worn: false } : x)) };
  renderCosmetics();
  try {
    const r = await L.equipCosmetic(c.id, !c.worn);
    if (seq !== cosSeq) return;
    if (JSON.stringify(r) === JSON.stringify(cosmetics)) return;
    cosmetics = r;
  } catch (e) {
    if (seq !== cosSeq) return;
    cosmetics = before;
    $('cos-msg').textContent = cleanErr(e);
    renderCosmetics();
    const msg = $('cos-msg').textContent;
    await loadCosmetics(); // np. administrator właśnie odebrał kosmetyk
    if (!$('cos-msg').textContent) $('cos-msg').textContent = msg;
    return;
  }
  renderCosmetics();
}

// ---------- Changelog: Launcher / Server ----------
let launcherChangelog = null;
let serverChangelog = [];
let clTab = 'launcher';
let clShown = []; // co jest już na ekranie – bez zmian nie budujemy listy od nowa
function renderChangelog() {
  $('cl-launcher').classList.toggle('active', clTab === 'launcher');
  $('cl-server').classList.toggle('active', clTab === 'server');
  const list = $('cl-list');
  const now = [clTab, launcherChangelog, serverChangelog];
  if (now.every((x, i) => x === clShown[i])) { list.scrollTop = 0; return; }
  clShown = now;
  const entries = clTab === 'launcher'
    ? (launcherChangelog || []).map((e) => ({ title: `Wersja ${e.version}`, date: e.date, items: e.items }))
    : serverChangelog.map((e) => ({ title: e.title, date: e.date, items: e.items, text: e.text }));
  if (!entries.length) {
    list.replaceChildren(el('p', { className: 'hint cl-empty', textContent: clTab === 'server' ? 'Administracja nie dodała jeszcze żadnych zmian serwera.' : 'Brak wpisów.' }));
    return;
  }
  list.replaceChildren(...entries.map((e) => el('article', { className: 'cl-card' },
    el('div', { className: 'cl-card-head' }, el('h4', { textContent: e.title || '' }), e.date ? el('span', { className: 'cl-date', innerHTML: '<svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>' }, el('span', { textContent: e.date })) : ''),
    e.items && e.items.length ? el('ul', {}, ...e.items.map((t) => el('li', { textContent: t }))) : '',
    e.text ? el('p', { textContent: e.text }) : '')));
  list.scrollTop = 0;
}
$('cl-launcher').onclick = () => { if (clTab !== 'launcher') { clTab = 'launcher'; renderChangelog(); } };
$('cl-server').onclick = () => { if (clTab !== 'server') { clTab = 'server'; renderChangelog(); } };



