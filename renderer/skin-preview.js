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
      };
    },
  },
  /** Dłuższe oglądanie prawej ręki, potem lewa lekko się wychyla i dostaje tylko krótkie zerknięcie. */
  rightHand: {
    time: 7.6,
    pose(t) {
      const right = hold(t, 0.1, 1.5, 4.3, 5.7);
      const lookR = hold(t, 0.35, 1.4, 3.9, 4.8);
      const turn = hold(t, 1.4, 2.2, 2.5, 3.3); // obraca dłoń i z powrotem
      const closer = hold(t, 2.9, 3.5, 3.7, 4.4); // przybliża ją do oczu
      const left = hold(t, 4.2, 5.2, 5.9, 7.2);
      const lookL = hold(t, 4.5, 5.2, 5.7, 6.6);
      return {
        head: [0.42 * lookR + 0.05 * closer + 0.3 * lookL, -0.36 * lookR + 0.42 * lookL, 0.06 * lookR - 0.03 * lookL],
        right: [-1.28 * right - 0.14 * closer, 1.5 * turn, 0.2 * right],
        left: [-0.55 * left, -0.35 * left, 0.16 * left],
        pitch: 0.04 * lookR + 0.015 * lookL,
      };
    },
  },
  /** Złączone rączki i nieśmiałe kołysanie się z pięt na palce, z przechyloną główką. */
  shy: {
    time: 7.8,
    pose(t, side) {
      const clasp = hold(t, 0.1, 1.4, 6.2, 7.6);
      const rock = Math.sin((t - 1.1) * 3.9) * hold(t, 1.0, 2.2, 5.4, 6.7);
      const tiltHead = hold(t, 1.0, 2.0, 5.6, 6.9);
      const swap = 1 - 2 * ease(t, 3.4, 4.4); // w połowie główka przechyla się na drugą stronę
      return {
        head: [0.1 * tiltHead - 0.07 * rock, 0.1 * side * swap * tiltHead, 0.15 * side * swap * tiltHead],
        right: [-0.72 * clasp - 0.05 * rock, 0, 0.47 * clasp],
        left: [-0.72 * clasp - 0.05 * rock, 0, -0.47 * clasp],
        pitch: 0.05 * rock,
        rock: 0.12 * rock,
      };
    },
  },
};

const BREATH = 4.4; // sekundy na jeden oddech
const BREATH_DEPTH = 0.45; // głębokość oddechu: 0 = wcale, 1 = bardzo głęboki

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
        this.gesture = null;
        this.next = this.time + 7 + Math.random() * 8;
      }
    } else if (this.time >= this.next) {
      // za każdym razem inny gest niż ostatnio
      const names = Object.keys(GESTURES).filter((n) => n !== this.last);
      this.last = names[Math.floor(Math.random() * names.length)];
      this.play(this.last);
    }
    this.apply(player);
  }

  apply(player) {
    const { skin, cape } = player;
    // spokojny, płytki oddech bez zatrzymywania; ręce reagują odrobinę później niż klatka piersiowa
    const breathe = (time) => BREATH_DEPTH * (0.5 - 0.5 * Math.cos((time / BREATH) * Math.PI * 2));
    const b = breathe(this.time);
    const arms = breathe(this.time - 0.18);
    // powolne, nierówne kołysanie, żeby postać nie stała jak posąg
    const sway = Math.sin(this.time * 0.55) * 0.6 + Math.sin(this.time * 0.93 + 1.3) * 0.4;
    const p = this.gesture ? GESTURES[this.gesture].pose(this.t, this.side)
      : { head: [0, 0, 0], right: [0, 0, 0], left: [0, 0, 0], pitch: 0 };
    skin.head.rotation.set(p.head[0] - 0.045 * b + 0.015, p.head[1] + 0.07 * sway, p.head[2]);
    skin.body.rotation.set(0, 0, 0);
    skin.rightArm.rotation.set(p.right[0], p.right[1], p.right[2] - 0.05 - 0.06 * arms);
    skin.leftArm.rotation.set(p.left[0], p.left[1], p.left[2] + 0.05 + 0.06 * arms);
    cape.rotation.set(0.18 + 0.035 * arms, Math.PI, 0);
    skin.body.scale.set(1 + 0.02 * b, 1 + 0.035 * b, 1 + 0.09 * b); // klatka piersiowa się unosi i rozszerza

    // kołysanie całej postaci: w przód opiera się na palcach, w tył na piętach
    const rock = p.rock || 0;
    const [c, n, foot] = [Math.cos(rock), Math.sin(rock), 2 * Math.max(-1, Math.min(1, rock / 0.12))];
    player.rotation.x = rock;
    player.position.set(0, -16 + 16 * c + foot * n, foot + 16 * n - foot * c);

    // pochylenie tułowia: wszystko nad biodrami obraca się razem wokół bioder, nogi stoją
    const bend = skin.body.quaternion.clone().setFromEuler(skin.body.rotation.clone().set(p.pitch - 0.012 * b, 0, 0.012 * sway));
    const tilt = (part, x, y, z, hip) => {
      part.position.set(x, y - hip, z).applyQuaternion(bend);
      part.position.y += hip;
      part.quaternion.premultiply(bend);
    };
    const rise = 0.42 * b; // o tyle wyżej są barki i głowa na wdechu
    tilt(skin.head, 0, rise, 0, -12);
    tilt(skin.body, 0, -6 + rise / 2, 0, -12);
    tilt(skin.rightArm, -5 - 0.08 * b, -2 + rise, 0, -12);
    tilt(skin.leftArm, 5 + 0.08 * b, -2 + rise, 0, -12);
    tilt(cape, 0, 8 + rise, -2 - 0.18 * b, -4);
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
        this.viewer = new lib.SkinViewer({ canvas, width: 280, height: 330 });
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
        this.viewer.playerWrapper.rotation.y = 0.42; // postać stoi lekko obrócona w prawo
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
