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

// ---------- zginanie: kolana, łokcie i plecy ----------
// Postać z Minecrafta składa się ze sztywnych klocków. Dzielimy je na cienkie plasterki
// i wyginamy wzdłuż płynnej krzywej, więc noga ma kolano, ręka łokieć, a plecy się zginają.

/** Krzywa kończyny: dla każdej wysokości y (−7…7, środek klocka = 0) położenie osi i kąt. */
class Curve {
  constructor() { this.n = 57; this.y = new Float32Array(this.n); this.z = new Float32Array(this.n); this.a = new Float32Array(this.n); }

  /** angle(y) = kąt plasterka; from = nieruchomy koniec (7 = góra, −7 = dół). */
  build(angle, from) {
    const up = from > 0 ? -1 : 1;
    let i = from > 0 ? this.n - 1 : 0;
    this.y[i] = from; this.z[i] = 0; this.a[i] = angle(from);
    for (let k = 1; k < this.n; k++) {
      const j = i + up;
      const yy = -7 + j * 0.25;
      const mid = angle(yy - up * 0.125);
      this.a[j] = angle(yy);
      this.y[j] = this.y[i] + up * 0.25 * Math.cos(mid);
      this.z[j] = this.z[i] + up * 0.25 * Math.sin(mid);
      i = j;
    }
    return this;
  }

  at(y) {
    const p = Math.min(this.n - 1.001, Math.max(0, (y + 7) * 4));
    const i = Math.floor(p);
    const f = p - i;
    const m = (t) => t[i] + (t[i + 1] - t[i]) * f;
    return { y: m(this.y), z: m(this.z), a: m(this.a) };
  }
}

/** Klocek podzielony na plasterki; wygląd (UV) bierze z oryginalnego klocka. */
class SoftBox {
  constructor(mesh) {
    this.mesh = mesh;
    this.src = mesh.geometry;
    const g = this.src.parameters;
    this.rows = 24;
    this.geo = new this.src.constructor(g.width, g.height, g.depth, 1, this.rows, 1);
    this.pos = this.geo.attributes.position.array.slice();
    this.nor = this.geo.attributes.normal.array.slice();
    mesh.geometry = this.geo;
    mesh.frustumCulled = false;
    this.syncUV();
  }

  syncUV() {
    const from = this.src.attributes.uv;
    const to = this.geo.attributes.uv;
    let o = 0;
    for (let face = 0; face < 6; face++) {
      const rows = face === 2 || face === 3 ? 1 : this.rows; // góra i dół klocka nie są dzielone
      for (let r = 0; r <= rows; r++) {
        for (let c = 0; c < 2; c++) {
          const t = r / rows;
          const [i, j] = [face * 4 + c, face * 4 + 2 + c];
          to.setXY(o++, from.getX(i) * (1 - t) + from.getX(j) * t, from.getY(i) * (1 - t) + from.getY(j) * t);
        }
      }
    }
    to.needsUpdate = true;
  }

  /** twist(y) = obrót plasterka wokół osi pionowej. */
  bend(curve, twist) {
    const { scale } = this.mesh;
    const P = this.geo.attributes.position;
    const N = this.geo.attributes.normal;
    for (let i = 0; i < P.count; i++) {
      const y = this.pos[i * 3 + 1] * scale.y;
      const c = curve.at(y);
      const [sin, cos] = [Math.sin(c.a), Math.cos(c.a)];
      let x = this.pos[i * 3] * scale.x;
      let z = this.pos[i * 3 + 2] * scale.z;
      const yy = c.y - z * sin;
      z = c.z + z * cos;
      let nx = this.nor[i * 3];
      const [ny0, nz0] = [this.nor[i * 3 + 1], this.nor[i * 3 + 2]];
      const ny = ny0 * cos - nz0 * sin;
      let nz = ny0 * sin + nz0 * cos;
      if (twist) {
        const w = twist(y);
        const [s, k] = [Math.sin(w), Math.cos(w)];
        [x, z] = [x * k + z * s, z * k - x * s];
        [nx, nz] = [nx * k + nz * s, nz * k - nx * s];
      }
      P.setXYZ(i, x / scale.x, yy / scale.y, z / scale.z);
      N.setXYZ(i, nx, ny, nz);
    }
    P.needsUpdate = true;
    N.needsUpdate = true;
  }
}

/** Ustawia całą postać z kątów w stawach; stopy zostają na ziemi. */
class Rig {
  constructor(skin) {
    this.skin = skin;
    this.parts = {};
    for (const k of ['body', 'rightArm', 'leftArm', 'rightLeg', 'leftLeg']) {
      this.parts[k] = [skin[k].innerLayer, skin[k].outerLayer].map((m) => new SoftBox(m));
    }
    this.curves = { spine: new Curve(), rightArm: new Curve(), leftArm: new Curve(), leg: new Curve() };
    this.slim = skin.modelType;
  }

  apply(player, p) {
    const { skin, parts, curves } = this;
    if (skin.modelType !== this.slim) { // zmiana Szeroki/Smukły podmienia układ tekstury rąk
      this.slim = skin.modelType;
      for (const k of ['rightArm', 'leftArm']) parts[k].forEach((b) => b.syncUV());
    }
    // nogi: ugięte kolana, a stopa wyrównana do podłogi
    const [q, f] = [p.crouch, p.hips];
    curves.leg.build((y) => 2 * q * (1 - ease(y, -1.8, 1.8)) - (q + f) * (1 - ease(y, -5, -3.2)), 7);
    const foot = curves.leg.at(-6);
    const hip = curves.leg.at(6);
    const thigh = f - q;
    const [dy, dz] = [foot.y - hip.y, foot.z - hip.z];
    const side = -Math.asin(p.side / 12);
    for (const k of ['rightLeg', 'leftLeg']) {
      parts[k].forEach((b) => b.bend(curves.leg));
      skin[k].rotation.set(thigh, 0, side);
    }
    const down = dy * Math.cos(thigh) - dz * Math.sin(thigh);
    player.position.set(p.side, -12 - down * Math.cos(side), -(dy * Math.sin(thigh) + dz * Math.cos(thigh)));
    player.rotation.set(0, 0, 0);

    // plecy: płynny łuk od bioder w górę i skręt barków
    curves.spine.build((y) => p.spine * ease(y, -8, 7), -7);
    const root = curves.spine.at(-6);
    const twist = (y) => p.twist * clamp01((y + 6) / 12);
    parts.body.forEach((b) => b.bend(curves.spine, twist));
    skin.body.position.set(0, -12 - root.y * skin.body.scale.y, -root.z);
    skin.body.rotation.set(0, 0, 0);

    const { quaternion } = skin.body;
    const euler = skin.body.rotation.clone();
    /** Przypina część ciała do pleców na wysokości y (0 = szyja, −12 = biodra). */
    const attach = (part, x, y, z, drop = 0) => {
      const c = curves.spine.at(6 + Math.min(0, y));
      const turn = quaternion.clone().setFromEuler(euler.set(0, p.twist, 0));
      turn.multiply(quaternion.clone().setFromEuler(euler.set(c.a, 0, 0)));
      part.position.set(x, 0, z).applyQuaternion(turn);
      const axis = quaternion.clone().setFromEuler(euler.set(0, twist(6 + Math.min(0, y)), 0));
      const centre = part.position.clone().set(0, (c.y - root.y) * skin.body.scale.y + Math.max(0, y), c.z - root.z).applyQuaternion(axis);
      part.position.add(centre);
      part.position.y += -12 + drop;
      part.quaternion.premultiply(turn);
    };
    skin.head.rotation.set(...p.head);
    attach(skin.head, 0, 0, 0);
    for (const [k, s] of [['rightArm', -1], ['leftArm', 1]]) {
      const arm = p[k];
      skin[k].rotation.set(arm[0], arm[1], arm[2]);
      const elbow = arm[3];
      curves[k].build((y) => elbow * (1 - ease(y, -1.6, 2)), 7);
      parts[k].forEach((b) => b.bend(curves[k]));
      attach(skin[k], 5 * s, -2, 0, p.shrug);
    }
    player.cape.rotation.set(p.cape, Math.PI, 0);
    attach(player.cape, 0, 0, -2, 8);
  }
}

// Każdy gest zwraca odchylenie od zwykłego stania; na początku i na końcu wszystko jest zerem,
// więc postać zawsze płynnie wchodzi w gest i wraca do stania. side = 1 albo -1 (od której strony zaczyna).
// Ręce: [w przód, do środka, na bok, łokieć]. spine = zgięcie pleców, twist = skręt barków,
// hips = biodra w przód, shift = biodra na bok, crouch = ugięcie kolan, shrug = uniesienie barków.
const GESTURES = {
  /** Patrzenie na ręce: obie w górę przed siebie, najpierw jedna, potem druga przed oczami. */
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
        head: [0.4 * look, 0.34 * (l[0] - r[0]), 0.05 * (r[0] - l[0])],
        right: [-0.62 * up - 0.2 * r[0] + sway, 0.1 * up + 0.3 * r[1], 0.05 * up, -0.68 * up],
        left: [-0.62 * up - 0.2 * l[0] - sway, -0.1 * up - 0.3 * l[1], -0.05 * up, -0.68 * up],
        spine: 0.1 * look,
        twist: 0.08 * (l[0] - r[0]),
        shift: 0.35 * (r[0] - l[0]),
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
        head: [0.4 * lookR + 0.05 * closer + 0.3 * lookL, -0.34 * lookR + 0.42 * lookL, 0.06 * lookR - 0.03 * lookL],
        right: [-0.76 * right + 0.06 * closer, 0.12 * right + 0.3 * turn, 0.05 * right, -0.68 * right - 0.26 * closer],
        left: [-0.3 * left, 0.1 * left, 0.14 * left, -0.5 * left],
        spine: 0.09 * lookR + 0.04 * lookL,
        twist: -0.1 * lookR + 0.12 * lookL,
        shift: 0.4 * lookR - 0.4 * lookL,
      };
    },
  },
  /** Złączone rączki i nieśmiałe, miękkie kołysanie: biodra, plecy i głowa ruszają się jedno za drugim. */
  shy: {
    time: 8.6,
    pose(t, side) {
      const clasp = hold(t, 0.1, 1.3, 7.0, 8.4);
      const on = hold(t, 0.9, 2.1, 6.2, 7.5);
      const wave = (late) => Math.sin((t - 0.9 - late) * 3.3) * on;
      const swing = Math.sin((t - 0.9) * 1.65) * on * side; // dwa razy wolniej, na boki
      const bob = (0.5 - 0.5 * Math.cos((t - 0.9) * 6.6)) * on; // kolana sprężynują przy każdym kołysnięciu
      return {
        head: [0.1 * on - 0.16 * wave(0.45), 0.14 * swing, 0.17 * swing],
        right: [-0.3 * clasp + 0.07 * wave(0.3), 0.84 * clasp, 0.03 * clasp, -1.08 * clasp],
        left: [-0.3 * clasp + 0.07 * wave(0.3), -0.84 * clasp, -0.03 * clasp, -1.08 * clasp],
        spine: 0.05 * on + 0.24 * wave(0.2),
        twist: 0.16 * swing,
        hips: -0.09 * wave(0),
        shift: -0.7 * swing,
        crouch: 0.1 * on + 0.16 * bob,
        shrug: 0.35 * on,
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
    const { skin } = player;
    if (!this.rig) this.rig = new Rig(skin);
    // spokojny, płytki oddech bez zatrzymywania; ręce reagują odrobinę później niż klatka piersiowa
    const breathe = (time) => BREATH_DEPTH * (0.5 - 0.5 * Math.cos((time / BREATH) * Math.PI * 2));
    const b = breathe(this.time);
    const arms = breathe(this.time - 0.18);
    // powolne, nierówne kołysanie, żeby postać nie stała jak posąg
    const sway = Math.sin(this.time * 0.55) * 0.6 + Math.sin(this.time * 0.93 + 1.3) * 0.4;
    const g = {
      head: [0, 0, 0], right: [0, 0, 0, 0], left: [0, 0, 0, 0], spine: 0, twist: 0, hips: 0, shift: 0, crouch: 0, shrug: 0,
      ...(this.gesture ? GESTURES[this.gesture].pose(this.t, this.side) : null),
    };
    skin.body.scale.set(1 + 0.02 * b, 1 + 0.035 * b, 1 + 0.09 * b); // klatka piersiowa się unosi i rozszerza
    this.rig.apply(player, {
      head: [g.head[0] - 0.045 * b + 0.015, g.head[1] + 0.07 * sway, g.head[2]],
      rightArm: [g.right[0], g.right[1], g.right[2] - 0.05 - 0.06 * arms, g.right[3] - 0.1],
      leftArm: [g.left[0], g.left[1], g.left[2] + 0.05 + 0.06 * arms, g.left[3] - 0.1],
      spine: g.spine - 0.02 * b,
      twist: g.twist + 0.02 * sway,
      hips: g.hips,
      side: g.shift + 0.22 * sway,
      crouch: g.crouch + 0.03,
      shrug: g.shrug,
      cape: 0.18 + 0.035 * arms + 0.5 * Math.max(0, g.spine),
    });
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
