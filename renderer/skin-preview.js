// Podgląd postaci: 3D przez skinview3d (dołączany przy budowaniu do renderer/vendor),
// a jeśli biblioteki nie ma albo WebGL nie działa – prosty podgląd 2D od przodu.

/** Rysuje postać od przodu z pliku skina (64×64 lub stary 64×32) na canvasie 16×32. */
function drawSkin2D(canvas, dataUrl, slim) {
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!dataUrl) return;
  const img = new Image();
  img.onload = () => {
    const legacy = img.height === 32;
    const aw = slim ? 3 : 4;
    const part = (sx, sy, w, h, dx, dy, mirror = false) => {
      if (!mirror) return ctx.drawImage(img, sx, sy, w, h, dx, dy, w, h);
      ctx.save();
      ctx.scale(-1, 1);
      ctx.drawImage(img, sx, sy, w, h, -dx - w, dy, w, h);
      ctx.restore();
    };
    ctx.clearRect(0, 0, 16, 32);
    part(8, 8, 8, 8, 4, 0);
    part(20, 20, 8, 12, 4, 8);
    part(44, 20, aw, 12, 4 - aw, 8);
    if (legacy) part(44, 20, aw, 12, 12, 8, true); else part(36, 52, aw, 12, 12, 8);
    part(4, 20, 4, 12, 4, 20);
    if (legacy) part(4, 20, 4, 12, 8, 20, true); else part(20, 52, 4, 12, 8, 20);
    part(40, 8, 8, 8, 4, 0);
    if (!legacy) {
      part(20, 36, 8, 12, 4, 8);
      part(44, 36, aw, 12, 4 - aw, 8);
      part(52, 52, aw, 12, 12, 8);
      part(4, 36, 4, 12, 4, 20);
      part(4, 52, 4, 12, 8, 20);
    }
  };
  img.src = dataUrl;
}

/** Miniatura peleryny (przód, 10×16 z tekstury 64×32) na canvasie. */
function drawCapeThumb(canvas, dataUrl) {
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!dataUrl) return;
  const img = new Image();
  img.onload = () => {
    const k = img.width / 64; // peleryny HD mają większą rozdzielczość
    ctx.drawImage(img, 1 * k, 1 * k, 10 * k, 16 * k, 0, 0, canvas.width, canvas.height);
  };
  img.src = dataUrl;
}

// ---------- animacje postaci ----------
const clamp01 = (x) => Math.min(1, Math.max(0, x));
/** Płynne przejście 0→1 między a i b (bez szarpnięcia na początku i na końcu). */
const ease = (x, a, b) => { const t = clamp01((x - a) / (b - a)); return t * t * t * (t * (t * 6 - 15) + 10); };
/** Wejście a→b, trwanie, wyjście c→d. */
const hold = (x, a, b, c, d) => ease(x, a, b) * (1 - ease(x, c, d));

// Każdy gest zwraca odchylenie od zwykłego stania; na początku i na końcu wszystko jest zerem,
// więc postać zawsze płynnie wchodzi w gest i wraca do stania. side = 1 albo -1 (od której strony zaczyna).
const GESTURES = {
  /** Przeciąganie się: ręce bokiem nad głowę, odchylenie w tył, skłon w jedną i drugą stronę. */
  stretch: {
    time: 6.6,
    pose(t, side) {
      const up = hold(t, 0.1, 1.7, 4.7, 6.4);
      const top = hold(t, 1.2, 2.1, 4.3, 5.3);
      const lean = hold(t, 1.7, 2.6, 2.9, 3.7) - hold(t, 2.9, 3.8, 4.1, 5.1);
      const shake = Math.sin(t * 19) * 0.012 * top; // lekkie napięcie mięśni
      const mid = Math.sin(Math.PI * up); // w połowie drogi ręce idą trochę przodem
      return {
        head: [-0.3 * top, 0.12 * side * lean, 0.1 * side * lean],
        right: [-0.55 * mid, 0, -3.0 * up + shake],
        left: [-0.55 * mid, 0, 3.0 * up + shake],
        pitch: -0.09 * top,
        lean: 0.13 * side * lean,
      };
    },
  },
  /** Patrzenie na ręce: obie w górę przed siebie, najpierw jedna, potem druga obraca się przed oczami. */
  hands: {
    time: 7.4,
    pose(t, side) {
      const up = hold(t, 0.1, 1.4, 5.9, 7.2);
      const look = hold(t, 0.4, 1.5, 5.7, 6.9);
      const first = hold(t, 1.2, 1.9, 3.0, 3.8);
      const second = hold(t, 3.1, 3.9, 5.0, 5.8);
      const turnA = hold(t, 1.5, 2.3, 2.6, 3.4);
      const turnB = hold(t, 3.5, 4.3, 4.6, 5.4);
      const r = side > 0 ? [first, turnA] : [second, turnB];
      const l = side > 0 ? [second, turnB] : [first, turnA];
      const sway = Math.sin(t * 2.4) * 0.025 * up;
      return {
        head: [0.42 * look, 0.34 * (l[0] - r[0]), 0.05 * (r[0] - l[0])],
        right: [-1.12 * up - 0.2 * r[0] + sway, 1.5 * r[1], 0.16 * up],
        left: [-1.12 * up - 0.2 * l[0] - sway, -1.5 * l[1], -0.16 * up],
        pitch: 0.05 * look,
        lean: 0,
      };
    },
  },
};

/** Zwykłe stanie z oddychaniem, a co jakiś czas (losowo) jeden z gestów. */
class IdleWithGestures {
  constructor() {
    this.time = 0;
    this.gesture = null;
    this.t = 0;
    this.side = 1;
    this.next = 3 + Math.random() * 3;
  }

  play(name) {
    this.gesture = name;
    this.t = 0;
    this.side = Math.random() < 0.5 ? 1 : -1;
  }

  /** Wywoływane przez skinview3d w każdej klatce. */
  update(player, dt) {
    dt = Math.min(dt, 0.1); // po powrocie do okna animacja nie przeskakuje
    this.time += dt;
    if (this.gesture) {
      this.t += dt;
      if (this.t >= GESTURES[this.gesture].time) {
        this.last = this.gesture;
        this.gesture = null;
        this.next = this.time + 7 + Math.random() * 8;
      }
    } else if (this.time >= this.next) {
      const names = Object.keys(GESTURES);
      // zwykle na zmianę, czasem ten sam gest dwa razy
      const other = names.filter((n) => n !== this.last);
      const pool = Math.random() < 0.8 ? other : names;
      this.play(pool[Math.floor(Math.random() * pool.length)]);
    }
    this.apply(player);
  }

  apply(player) {
    const { skin, cape } = player;
    const breath = Math.cos(this.time * 2) * 0.03;
    const p = this.gesture ? GESTURES[this.gesture].pose(this.t, this.side)
      : { head: [0, 0, 0], right: [0, 0, 0], left: [0, 0, 0], pitch: 0, lean: 0 };
    skin.head.rotation.set(p.head[0] + Math.sin(this.time) * 0.012, p.head[1], p.head[2]);
    skin.body.rotation.set(0, 0, 0);
    skin.rightArm.rotation.set(p.right[0], p.right[1], p.right[2] - breath - 0.063);
    skin.leftArm.rotation.set(p.left[0], p.left[1], p.left[2] + breath + 0.063);
    cape.rotation.set(0.19 + Math.sin(this.time * 2) * 0.01, Math.PI, 0);

    // pochylenie tułowia: wszystko nad biodrami obraca się razem wokół bioder, nogi stoją
    const bend = skin.body.quaternion.clone().setFromEuler(skin.body.rotation.clone().set(p.pitch, 0, p.lean));
    const tilt = (part, x, y, z, hip) => {
      part.position.set(x, y - hip, z).applyQuaternion(bend);
      part.position.y += hip;
      part.quaternion.premultiply(bend);
    };
    tilt(skin.head, 0, 0, 0, -12);
    tilt(skin.body, 0, -6, 0, -12);
    // im wyżej ręka, tym dalej bark od głowy – uniesione ręce nie wchodzą w głowę
    const out = (z) => 1.1 * (1 - Math.cos(z));
    tilt(skin.rightArm, -5 - out(p.right[2]), -2, 0, -12);
    tilt(skin.leftArm, 5 + out(p.left[2]), -2, 0, -12);
    tilt(cape, 0, 8, -2, -4);
  }
}

class SkinPreview {
  constructor(container) {
    this.box = container;
    this.is3d = false;
    this.lib = window.skinview3d;
    const lib = this.lib;
    if (lib && lib.SkinViewer) {
      try {
        const canvas = document.createElement('canvas');
        container.append(canvas);
        this.viewer = new lib.SkinViewer({ canvas, width: 280, height: 350 });
        this.viewer.autoRotate = false; // postać stoi w miejscu – obraca się tylko myszką
        this.viewer.autoRotateSpeed = 0.6;
        if (this.viewer.controls) {
          this.viewer.controls.enableZoom = true; // kółko myszy przybliża
          this.viewer.controls.enablePan = false;
        }
        if ('zoom' in this.viewer) this.viewer.zoom = 0.85;
        // trochę ładniejsze światło
        if (this.viewer.globalLight) this.viewer.globalLight.intensity = 3;
        if (this.viewer.cameraLight) this.viewer.cameraLight.intensity = 0.6;
        if ('fov' in this.viewer) this.viewer.fov = 45;
        this.viewer.playerWrapper.position.y = -3.5; // nick + postać razem na środku podglądu
        this.viewer.animation = new IdleWithGestures();
        this.is3d = true;
        const hint = document.getElementById('viewer-hint');
        if (hint) hint.textContent = 'Przeciągnij, żeby obrócić · kółko myszy przybliża';
        return;
      } catch (e) {
        console.warn('Podgląd 3D niedostępny, używam 2D:', e);
        container.replaceChildren();
      }
    }
    this.canvas = document.createElement('canvas');
    this.canvas.width = 16;
    this.canvas.height = 32;
    this.canvas.className = 'preview-2d';
    container.append(this.canvas);
  }

  /** Napis nad głową (nick). */
  setName(name) {
    if (!this.is3d || !('nameTag' in this.viewer)) return;
    try {
      const font = `600 44px ${getComputedStyle(document.body).fontFamily}`; // ta sama czcionka co w launcherze
      this.viewer.nameTag = name ? new this.lib.NameTagObject(name, { font, margin: [9, 16, 9, 16] }) : null;
      this.viewer.nameTagYOffset = 23.2; // tuż nad włosami, nie w nich
    } catch { /* starsza wersja biblioteki */ }
  }

  async show(skinDataUrl, slim, capeDataUrl) {
    if (!this.is3d) return drawSkin2D(this.canvas, skinDataUrl, slim);
    try {
      if (skinDataUrl) await this.viewer.loadSkin(skinDataUrl, { model: slim ? 'slim' : 'default' });
      else if (this.viewer.resetSkin) this.viewer.resetSkin();
      await this.viewer.loadCape(capeDataUrl || null);
    } catch (e) {
      console.warn('Błąd podglądu 3D:', e);
    }
  }
}

window.SkinPreview = SkinPreview;
window.drawCapeThumb = drawCapeThumb;
