const fs = require('fs');
const os = require('os');
const path = require('path');

const GB = 1024 ** 3;

/** Ustawienia gracza zapisywane w userData/settings.json. */
class SettingsStore {
  constructor(file, defaults) {
    this.file = file;
    this.defaults = defaults;
  }

  static systemInfo() {
    const totalGB = Math.floor((os.totalmem() / GB) * 2) / 2; // w krokach 0,5 GB
    return { totalRamGB: totalGB, maxAllowedRamGB: Math.max(2, totalGB - 1.5) };
  }

  get() {
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* brak pliku */ }
    const s = { ...this.defaults, ...saved };
    if (!['minimize', 'keep'].includes(s.afterLaunch)) s.afterLaunch = 'minimize'; // dawne „zamknij launcher”
    s.minRamGB = Math.min(2, Number(s.maxRamGB) || 2); // jeden suwak RAM
    return s;
  }

  /** Waliduje i zapisuje; zwraca zapisane ustawienia albo rzuca błąd z opisem. */
  set(input) {
    const cur = this.get();
    const s = { ...cur, ...input };
    const { maxAllowedRamGB } = SettingsStore.systemInfo();

    s.maxRamGB = Number(s.maxRamGB);
    s.minRamGB = Number(s.minRamGB);
    if (!(s.maxRamGB >= 2)) throw new Error('Maksymalny RAM musi wynosić co najmniej 2 GB.');
    if (s.maxRamGB > maxAllowedRamGB) throw new Error(`Maksymalny RAM może wynosić najwyżej ${maxAllowedRamGB} GB (zostaw trochę dla systemu).`);
    s.minRamGB = Math.min(2, s.maxRamGB); // jeden suwak – minimalna pamięć ustawiana sama

    s.width = Math.round(Number(s.width)) || 1280;
    s.height = Math.round(Number(s.height)) || 720;
    if (s.width < 640 || s.height < 480) throw new Error('Minimalna rozdzielczość okna to 640×480.');
    s.fullscreen = !!s.fullscreen;

    if (!['minimize', 'keep'].includes(s.afterLaunch)) s.afterLaunch = 'minimize'; // „zamknij” już nie ma
    // rozmiar interfejsu: 'auto' albo liczba 0.8–2
    if (s.uiScale !== 'auto') {
      const z = Number(s.uiScale);
      s.uiScale = z >= 0.8 && z <= 2 ? Math.round(z * 100) / 100 : 'auto';
    }
    s.jvmArgs = String(s.jvmArgs || '').trim();
    s.discordRpc = s.discordRpc !== false;
    s.discordRpcButton = !!s.discordRpcButton;
    s.uiAnim = s.uiAnim !== false;
    s.lang = s.lang === 'en' ? 'en' : 'pl';
    // motyw: 'server' (wygląd z panelu), id gotowego motywu albo 'custom:<id>'
    const HEX = /^#[0-9a-f]{6}$/i;
    s.customThemes = (Array.isArray(s.customThemes) ? s.customThemes : []).slice(0, 10).map((t) => {
      const c = (t && t.colors) || {};
      if (!t || !/^c[0-9a-z]{4,20}$/.test(String(t.id || '')) || !['bg', 'card', 'accent', 'second'].every((k) => HEX.test(c[k] || ''))) return null;
      const image = typeof t.image === 'string' && /^(preset:[a-z0-9_-]{1,30}|img-[0-9a-f]{40}\.(png|jpg|webp))$/.test(t.image) ? t.image : null;
      const num = (v, lo, hi, def = 0) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def; };
      const fx = t.fx || {};
      const em = fx.emoji || {};
      const emo = (v) => Array.from(String(v || '').replace(/[\u0000-\u001f<>]/g, '')).slice(0, 2).join('');
      return {
        id: t.id, name: String(t.name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40) || 'Własny motyw',
        colors: { bg: c.bg.toLowerCase(), card: c.card.toLowerCase(), accent: c.accent.toLowerCase(), second: c.second.toLowerCase() },
        image, dim: num(t.dim, 0, 80), blur: num(t.blur, 0, 20),
        cardAlpha: num(t.cardAlpha, 0, 90), vignette: num(t.vignette, 0, 100),
        fx: {
          gradient: !!fx.gradient, angle: num(fx.angle, 0, 360, 135),
          glow: num(fx.glow, 0, 100), glowColor: HEX.test(fx.glowColor || '') ? fx.glowColor.toLowerCase() : null,
          shadow: num(fx.shadow, 0, 100, 40),
          anim: ['none', 'flow', 'pulse', 'drift'].includes(fx.anim) ? fx.anim : 'none',
          emoji: { a: emo(em.a), b: emo(em.b), count: num(em.count, 0, 40), speed: num(em.speed, 1, 10, 4) },
        },
      };
    }).filter(Boolean);
    const th = String(s.theme || 'server');
    s.theme = th === 'server' || /^[a-z0-9_-]{1,30}$/.test(th) || /^srv:[a-z0-9-]{1,24}$/.test(th) || (th.startsWith('custom:') && s.customThemes.some((t) => `custom:${t.id}` === th)) ? th : 'server';

    const addons = {};
    for (const [k, v] of Object.entries(s.addons || {})) {
      if (/^[a-z0-9_-]{1,40}$/i.test(k)) addons[k] = !!v;
    }
    s.addons = addons;

    s.skippedUpdate = /^\d+\.\d+\.\d+$/.test(String(s.skippedUpdate || '')) ? String(s.skippedUpdate) : null;

    s.gameDir = path.resolve(String(s.gameDir || this.defaults.gameDir));

    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(s, null, 2));
    return s;
  }
}

/** Czy folder jest pusty (albo nie istnieje). */
function isEmptyDir(dir) {
  try { return fs.readdirSync(dir).length === 0; } catch { return true; }
}

/** Czy `child` leży wewnątrz `parent` (lub jest nim). */
function isInside(child, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

module.exports = { SettingsStore, isEmptyDir, isInside };
