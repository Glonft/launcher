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
// więc postać zawsze płynnie wchodzi w gest i wraca do stania. Obroty: [w przód/w tył, wokół osi, na bok].
// body = tułów (obraca się w biodrach razem z głową i rękami), rightFront/leftFront = bark wysunięty w przód.
const GESTURES = {
  /** Ręce skrzyżowane na piersi, spojrzenie w jedną stronę, a potem z uniesioną brodą w drugą. */
  crossed: {
    time: 3.8,
    pose(t) {
      const cross = hold(t, 0.05, 0.6, 3.0, 3.7);
      const first = hold(t, 0.15, 0.7, 1.5, 2.1);
      const nod = hold(t, 1.1, 1.6, 1.7, 2.3);
      const second = hold(t, 1.7, 2.3, 2.8, 3.5);
      return {
        head: [0.02 * first + 0.12 * nod - 0.16 * second, -0.3 * first + 0.12 * second, -0.05 * first + 0.07 * second],
        body: [-0.05 * cross + 0.05 * nod, -0.05 * first + 0.05 * second, 0],
        right: [-0.62 * cross, 0, 0.7 * cross],
        left: [-0.8 * cross, 0, -0.52 * cross],
        rightFront: 1.2 * cross,
        leftFront: 2 * cross,
      };
    },
  },
  /** Rozglądanie się: najpierw w prawo, potem w lewo, z małym przestąpieniem z nogi na nogę. */
  lookAround: {
    time: 3.8,
    pose(t) {
      const right = hold(t, 0.1, 0.8, 1.2, 1.9);
      const left = hold(t, 1.5, 2.2, 2.7, 3.6);
      const step = hold(t, 0.2, 0.7, 2.9, 3.5);
      return {
        head: [0.03 * right - 0.04 * left, -0.5 * right + 0.5 * left, 0],
        body: [0, -0.08 * right + 0.08 * left, 0],
        right: [0.05 * left, 0, -0.06 * step],
        left: [0.05 * right, 0, 0.06 * step],
        rightLeg: [-0.05 * step, 0, -0.08 * step],
      };
    },
  },
  /** Oglądanie siebie: unosi prawą rękę i pochyla nad nią głowę, a potem zerka na lewy bok. */
  inspect: {
    time: 4.4,
    pose(t) {
      const right = hold(t, 0.1, 0.8, 2.1, 2.8);
      const tilt = hold(t, 0.8, 1.4, 2.0, 2.7);
      const left = hold(t, 2.1, 2.8, 3.3, 4.2);
      const step = hold(t, 0.1, 0.7, 3.4, 4.2);
      return {
        head: [0.3 * right + 0.36 * left, -0.42 * right + 0.44 * left, -0.2 * tilt - 0.06 * left],
        body: [0.05 * right + 0.05 * left, -0.06 * right + 0.12 * left, -0.03 * right],
        right: [-0.45 * right - 0.25 * tilt, 0, 0.12 * right + 0.3 * tilt],
        left: [-0.32 * left, 0, 0.1 * left],
        rightFront: 0.4 * tilt,
        leftLeg: [-0.05 * step, 0, 0.09 * step],
      };
    },
  },
};

const BREATH = 4; // sekundy na jeden oddech
const PAUSE = [5, 9]; // sekundy zwykłego stania między gestami (losowo z tego zakresu)

/** Zwykłe stanie z oddychaniem, a co jakiś czas (losowo) jeden z gestów. */
class IdleWithGestures {
  constructor() {
    this.time = 0;
    this.gesture = null;
    this.t = 0;
    this.next = 3 + Math.random() * 2;
  }

  play(name) {
    this.gesture = name;
    this.t = 0;
  }

  /** Wywoływane przez skinview3d w każdej klatce. */
  update(player, dt) {
    dt = Math.min(dt, 0.1); // po powrocie do okna animacja nie przeskakuje
    this.time += dt;
    if (this.gesture) {
      this.t += dt;
      if (this.t >= GESTURES[this.gesture].time) {
        this.gesture = null;
        this.next = this.time + PAUSE[0] + Math.random() * (PAUSE[1] - PAUSE[0]);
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
    const zero = [0, 0, 0];
    const g = {
      head: zero, body: zero, right: zero, left: zero, rightLeg: zero, leftLeg: zero, rightFront: 0, leftFront: 0,
      ...(this.gesture ? GESTURES[this.gesture].pose(this.t) : null),
    };
    // spokojny oddech: barki lekko się unoszą, ręce odchylają od ciała, głowa rusza się odrobinę później
    const breathe = (late) => 0.5 - 0.5 * Math.cos(((this.time - late) / BREATH) * Math.PI * 2);
    const [b, arms, nod] = [breathe(0), breathe(0.2), breathe(0.5)];
    const rise = 0.2 * b;

    skin.rightLeg.rotation.set(...g.rightLeg);
    skin.leftLeg.rotation.set(...g.leftLeg);
    skin.head.rotation.set(g.head[0] - 0.03 * nod, g.head[1] + 0.05 * Math.sin(this.time * 0.6), g.head[2]);
    skin.body.rotation.set(0, 0, 0);
    skin.rightArm.rotation.set(g.right[0], g.right[1], g.right[2] - 0.02 - 0.05 * arms);
    skin.leftArm.rotation.set(g.left[0], g.left[1], g.left[2] + 0.02 + 0.05 * arms);
    cape.rotation.set(0.18 + 0.03 * arms + 0.8 * Math.abs(g.body[0]), Math.PI, 0);

    // tułów, głowa, ręce i peleryna obracają się razem w biodrach, nogi stoją na ziemi
    const turn = skin.body.quaternion.clone().setFromEuler(skin.body.rotation.clone().set(...g.body));
    const attach = (part, x, y, z, hips) => {
      part.position.set(x, y - hips, z).applyQuaternion(turn);
      part.position.y += hips;
      part.quaternion.premultiply(turn);
    };
    skin.body.scale.y = 1 + rise / 12;
    attach(skin.head, 0, rise, 0, -12);
    attach(skin.body, 0, -6 + rise / 2, 0, -12);
    attach(skin.rightArm, -5, -2 + rise, g.rightFront, -12);
    attach(skin.leftArm, 5, -2 + rise, g.leftFront, -12);
    attach(cape, 0, 8 + rise, -2, -4);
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
          this.viewer.controls.enableZoom = false; // bez przybliżania kółkiem myszy
          this.viewer.controls.enablePan = false;
          this.viewer.controls.minPolarAngle = Math.PI / 2; // obracanie tylko w lewo i w prawo
          this.viewer.controls.maxPolarAngle = Math.PI / 2;
        }
        if ('zoom' in this.viewer) this.viewer.zoom = 0.85;
        // trochę ładniejsze światło
        if (this.viewer.globalLight) this.viewer.globalLight.intensity = 3;
        if (this.viewer.cameraLight) this.viewer.cameraLight.intensity = 0.6;
        if ('fov' in this.viewer) this.viewer.fov = 45;
        this.viewer.playerWrapper.rotation.y = 0.42; // postać stoi lekko obrócona w prawo
        this.viewer.animation = new IdleWithGestures();
        this.is3d = true;
        this.viewer.render(); // pierwsza klatka od razu (przygotowanie karty graficznej), potem czekamy na wejście na stronę
        this.setActive(false);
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

  /** Podgląd rysuje się tylko, gdy widać stronę skina – inaczej obciążałby kartę graficzną w tle. */
  setActive(on) {
    if (this.is3d) this.viewer.renderPaused = !on;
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

// ---------- miniatury zapisanych skinów ----------
// Wszystkie rysuje jeden ukryty podgląd 3D, który znika, gdy nie ma już nic do narysowania.
const thumbs = new Map(); // id skina i model → obrazek (Promise)
let thumbViewer = null;
let thumbQueue = Promise.resolve();
let thumbIdle = null;

async function renderThumb(dataUrl, slim, cape) {
  clearTimeout(thumbIdle);
  if (!thumbViewer) {
    thumbViewer = new window.skinview3d.SkinViewer({ canvas: document.createElement('canvas'), width: 267, height: 345, renderPaused: true });
    thumbViewer.fov = 30;
    thumbViewer.zoom = 1.12;
    thumbViewer.globalLight.intensity = 3;
    thumbViewer.cameraLight.intensity = 0.6;
    thumbViewer.playerWrapper.rotation.y = 0.55;
    thumbViewer.playerWrapper.position.y = -3.6; // od głowy do kolan
    thumbViewer.playerObject.skin.rightArm.rotation.z = -0.06;
    thumbViewer.playerObject.skin.leftArm.rotation.z = 0.06;
    thumbViewer.playerObject.cape.rotation.x = 0.36; // odchylona, żeby jej róg wystawał zza ręki
  }
  try {
    await thumbViewer.loadSkin(dataUrl, { model: slim ? 'slim' : 'default' });
    await thumbViewer.loadCape(cape ? cape.dataUrl : null);
    thumbViewer.render();
    return thumbViewer.canvas.toDataURL('image/png'); // od razu po narysowaniu, później WebGL czyści obraz
  } finally {
    thumbIdle = setTimeout(() => { thumbViewer.dispose(); thumbViewer = null; }, 3000);
  }
}

/** Wstawia do `box` miniaturę skina z peleryną ({ id, dataUrl } albo null); bez WebGL rysuje go płasko, od przodu. */
async function showSkinThumb(box, { id, dataUrl, variant }, cape) {
  const slim = variant === 'slim';
  const key = `${id}:${variant}:${cape ? cape.id : ''}`;
  if (!thumbs.has(key)) {
    const p = thumbQueue.then(() => renderThumb(dataUrl, slim, cape));
    thumbQueue = p.catch(() => {});
    thumbs.set(key, p);
  }
  try {
    const img = new Image();
    img.alt = '';
    img.src = await thumbs.get(key);
    box.replaceChildren(img);
  } catch {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 32;
    drawSkin2D(c, dataUrl, slim);
    box.replaceChildren(c);
  }
}

window.SkinPreview = SkinPreview;
window.showSkinThumb = showSkinThumb;
window.drawCapeThumb = drawCapeThumb;
