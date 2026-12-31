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
    if (this.onFrame) this.onFrame(player, dt);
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

// ---------- kosmetyki na postaci ----------
// Model z panelu (lib/bbmodel.js) jest w układzie Blockbencha: 1 = piksel, y w górę, postać patrzy na -z. Tu patrzy na +z,
// więc kosmetyk obracamy o pół obrotu i zaczepiamy w osi części ciała, z którą się rusza.
const PART_AT = { head: [0, 0, 0], body: [0, -6, 0], rightArm: [-5, -2, 0], leftArm: [5, -2, 0], rightLeg: [-1.9, -12, -0.1], leftLeg: [1.9, -12, -0.1] };

/** Obrazek tekstury zwykłej peleryny albo null, gdy to inny model. */
const capeImage = (m) => (m && m.cape >= 0 ? `data:image/png;base64,${m.textures[m.cape]}` : null);

/** Model kosmetyku dołożony do postaci z skinview3d. */
class CosmeticMesh {
  constructor(player, model, images) {
    // biblioteka nie udostępnia klas three.js, więc bierzemy je z jej własnych obiektów
    const { skin } = player;
    const cube = skin.body.innerLayer;
    const [Mesh, Material, Group] = [cube.constructor, cube.material.constructor, Object.getPrototypeOf(skin.body.constructor)];
    const Geometry = Object.getPrototypeOf(cube.geometry.constructor);
    const Attribute = cube.geometry.attributes.position.constructor;
    const Texture = cube.material.map.constructor;
    this.model = model;
    this.time = 0;
    this.roots = [];
    this.meshes = [];
    this.materials = images.map((img) => {
      const map = new Texture(img);
      map.magFilter = map.minFilter = 1003; // NearestFilter: ostre piksele
      return new Material({ map, side: 2, alphaTest: 0.1 });
    });
    this.bones = [];
    for (const b of model.bones) {
      const g = new Group();
      g.rotation.order = 'ZYX';
      const byTexture = new Map();
      for (const q of b.quads) {
        if (!byTexture.has(q[0])) byTexture.set(q[0], { p: [], n: [], t: [] });
        const o = byTexture.get(q[0]);
        for (const v of [0, 1, 2, 0, 2, 3]) {
          const i = 4 + v * 5;
          o.p.push(q[i], q[i + 1], q[i + 2]);
          o.n.push(q[1], q[2], q[3]);
          o.t.push(q[i + 3], 1 - q[i + 4]);
        }
      }
      for (const [texture, { p, n, t }] of byTexture) {
        const geo = new Geometry();
        geo.setAttribute('position', new Attribute(p, 3));
        geo.setAttribute('normal', new Attribute(n, 3));
        geo.setAttribute('uv', new Attribute(t, 2));
        const mesh = new Mesh(geo, this.materials[texture]);
        mesh.frustumCulled = false; // animacja może wyjść poza pierwotne granice
        this.meshes.push(mesh);
        g.add(mesh);
      }
      if (b.parent < 0) {
        const part = PART_AT[b.part] ? b.part : 'body';
        const root = new Group();
        const [x, y, z] = PART_AT[part];
        root.position.set(-x, -24 - y, -z);
        root.rotation.y = Math.PI;
        root.add(g);
        skin[part].add(root);
        this.roots.push(root);
      } else this.bones[b.parent].add(g);
      this.bones.push(g);
    }
    this.update(0);
  }

  update(dt) {
    this.time += dt;
    const a = this.model.anims.idle;
    this.model.bones.forEach((b, i) => {
      const track = a && a.bones[i];
      const f = [0, 0, 0, 0, 0, 0, 1, 1, 1];
      if (track) {
        const x = ((this.time / a.length) % 1) * a.frames;
        const from = Math.floor(x) % a.frames;
        const to = (from + 1) % a.frames;
        for (let k = 0; k < 9; k++) f[k] = track[from * 9 + k] + (track[to * 9 + k] - track[from * 9 + k]) * (x - Math.floor(x));
      }
      const g = this.bones[i];
      const rad = (k) => ((b.rotation[k] + f[k]) * Math.PI) / 180;
      g.position.set(b.pivot[0] + f[3], b.pivot[1] + f[4], b.pivot[2] + f[5]);
      g.rotation.set(rad(0), rad(1), rad(2));
      g.scale.set(...f.slice(6).map((s) => Math.max(s, 0.001)));
    });
  }

  box() { return meshBox(this.meshes); }

  dispose() {
    for (const r of this.roots) r.removeFromParent();
    for (const m of this.meshes) m.geometry.dispose();
    for (const m of this.materials) { m.map.dispose(); if (m.userData.mask) m.userData.mask.dispose(); m.dispose(); }
  }
}
/** Granice na ekranie: [x od, x do, y od, y do]. */
function meshBox(meshes) {
  const r = [Infinity, -Infinity, Infinity, -Infinity];
  for (const m of meshes) {
    m.updateWorldMatrix(true, false);
    const p = m.geometry.attributes.position;
    const v = m.position.clone();
    for (let i = 0; i < p.count; i++) {
      v.set(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(m.matrixWorld);
      r[0] = Math.min(r[0], v.x); r[1] = Math.max(r[1], v.x); r[2] = Math.min(r[2], v.y); r[3] = Math.max(r[3], v.y);
    }
  }
  return r;
}
const cosmeticImages = (model) => Promise.all(model.textures.map(async (b64) => {
  const img = new Image();
  img.src = `data:image/png;base64,${b64}`;
  await img.decode();
  return img;
}));

/**
 * Wskazywanie kosmetyków na postaci: biała obwódka pod kursorem i kliknięcie.
 * Gdy kursor jest nad podglądem, scena rysuje się drugi raz jako maska: każdy kosmetyk swoim numerem, a postać zerem,
 * więc to, co zasłania ciało, nie reaguje. Z maski czytamy piksel pod kursorem, a obwódkę dorysowuje osobny przebieg.
 */
class CosmeticPicker {
  /** parts() = [{ materials, target }] rzeczy do wskazania; onPick(target) po kliknięciu. */
  constructor(viewer, container, parts, onPick) {
    this.viewer = viewer;
    this.container = container;
    this.parts = parts;
    this.at = null; // kursor: [x, y] w częściach płótna, y od dołu
    this.pixel = new Uint8Array(4);
    const { composer, fxaaPass, canvas } = viewer;
    // klasy three.js bierzemy z obiektów biblioteki, tak jak w CosmeticMesh
    this.Material = fxaaPass.material.constructor;
    this.mask = new composer.renderTarget1.constructor(1, 1, { minFilter: 1003, magFilter: 1003 });
    // mały spis kratek 8×8 pikseli maski, w których jest wskazany kosmetyk: poza nimi obwódka nie musi niczego szukać
    this.blocks = new composer.renderTarget1.constructor(1, 1, { minFilter: 1003, magFilter: 1003, depthBuffer: false });
    this.blocksPass = new fxaaPass.constructor({
      uniforms: { mask: { value: null }, id: { value: 0 }, size: { value: fxaaPass.material.uniforms.resolution.value.clone() } },
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D mask; uniform float id; uniform vec2 size;
        void main() {
          vec2 corner = floor(gl_FragCoord.xy) * 8.0 + 0.5;
          float any = 0.0;
          for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) {
            vec2 p = min(corner + vec2(float(x), float(y)), size - 0.5);
            any += abs(texture2D(mask, p / size).r * 255.0 - id) < 0.5 ? 1.0 : 0.0;
          }
          gl_FragColor = vec4(any > 0.5 ? 1.0 : 0.0, 0.0, 0.0, 1.0);
        }`,
    });
    this.blocksPass.uniforms.mask.value = this.mask.texture;
    // kratki sprawdzamy w 9 punktach co grubość obwódki; jest nie większa niż kratka, więc żadnej nie pominiemy
    this.outline = new fxaaPass.constructor({
      uniforms: { tDiffuse: { value: null }, mask: { value: null }, blocks: { value: null }, grid: { value: fxaaPass.material.uniforms.resolution.value.clone() }, id: { value: 0 }, step: { value: fxaaPass.material.uniforms.resolution.value.clone() } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform sampler2D mask; uniform sampler2D blocks; uniform vec2 grid; uniform float id; uniform vec2 step; varying vec2 vUv;
        float hit(vec2 p) { return abs(texture2D(mask, p).r * 255.0 - id) < 0.5 ? 1.0 : 0.0; }
        float block(vec2 p) { return texture2D(blocks, clamp(p, 0.0, 1.0) * grid).r; }
        void main() {
          gl_FragColor = texture2D(tDiffuse, vUv);
          float close = 0.0;
          for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) close += block(vUv + vec2(float(x), float(y)) * step);
          if (close < 0.5) return;
          if (hit(vUv) > 0.5) return;
          float near = 0.0;
          for (int i = 0; i < 16; i++) {
            float a = float(i) * 0.3926991;
            vec2 d = vec2(cos(a), sin(a)) * step;
            near += hit(vUv + d) + hit(vUv + d * 0.5);
          }
          if (near > 0.5) gl_FragColor = vec4(1.0);
        }`,
    });
    this.outline.uniforms.mask.value = this.mask.texture;
    this.outline.uniforms.blocks.value = this.blocks.texture;
    this.outline.enabled = false;
    composer.insertPass(this.outline, 1); // przed wygładzaniem krawędzi
    const render = viewer.render.bind(viewer);
    viewer.render = () => { this.hover(); render(); };

    const spot = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height]; };
    let down = null;
    canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    canvas.addEventListener('pointermove', (e) => { this.at = e.buttons ? null : spot(e); }); // w trakcie obracania bez obwódki
    canvas.addEventListener('pointerleave', () => { this.at = null; });
    canvas.addEventListener('click', (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return; // to było obracanie
      const hit = this.find(spot(e));
      if (hit) onPick(hit.target);
    });
  }

  /** Rysuje maskę i obwódkę raz na zapas (niczego nie zaznacza), żeby karta nie przygotowywała ich dopiero pod kursorem. */
  prepare() {
    if (this.broken) return;
    try {
      this.drawMask(this.parts());
      this.showOutline(255);
      this.viewer.composer.render();
    } catch (e) {
      console.warn('Błąd podglądu 3D:', e);
      this.broken = true;
    }
    this.outline.enabled = false;
  }

  /** Włącza obwódkę wokół rzeczy o tym numerze na masce. */
  showOutline(id) {
    const { renderer } = this.viewer;
    this.blocksPass.uniforms.id.value = this.outline.uniforms.id.value = id;
    this.blocksPass.render(renderer, this.blocks, this.mask);
    renderer.setRenderTarget(null);
    this.outline.enabled = true;
  }

  /** Co klatkę: co jest pod kursorem (także gdy kursor stoi, a rusza się postać). */
  hover() {
    const hit = this.at && this.find(this.at);
    if (hit) this.showOutline(hit.id); else this.outline.enabled = false;
    this.container.classList.toggle('on-cosmetic', !!hit);
  }

  find([x, y]) {
    const parts = this.broken ? [] : this.parts();
    if (!parts.length) return null;
    try {
      this.drawMask(parts);
      const { width, height } = this.mask;
      this.viewer.renderer.readRenderTargetPixels(this.mask, Math.min(width - 1, Math.floor(x * width)), Math.min(height - 1, Math.floor(y * height)), 1, 1, this.pixel);
    } catch (e) {
      console.warn('Błąd podglądu 3D:', e);
      this.broken = true; // sam podgląd działa dalej
      return null;
    }
    const id = this.pixel[0];
    return id && parts[id - 1] ? { id, target: parts[id - 1].target } : null;
  }

  drawMask(parts) {
    const { renderer, scene, camera, width, height } = this.viewer;
    const ratio = renderer.getPixelRatio();
    const [w, h] = [Math.floor(width * ratio), Math.floor(height * ratio)];
    if (this.mask.width !== w || this.mask.height !== h) {
      this.mask.setSize(w, h);
      this.blocks.setSize(Math.ceil(w / 8), Math.ceil(h / 8));
      this.blocksPass.uniforms.size.value.set(w, h);
      this.outline.uniforms.grid.value.set(w / 8 / this.blocks.width, h / 8 / this.blocks.height);
    }
    const thick = Math.min(2.5 * ratio, 8); // grubość obwódki, najwyżej jedna kratka
    this.outline.uniforms.step.value.set(thick / w, thick / h);
    const ids = new Map(parts.flatMap((p, i) => p.materials.map((m) => [m, i + 1])));
    const back = [];
    scene.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      back.push([o, m]);
      const mask = m.userData.mask || (m.userData.mask = new this.Material({
        side: m.side,
        uniforms: { map: { value: null }, id: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform sampler2D map; uniform float id; varying vec2 vUv; void main() { if (texture2D(map, vUv).a < 0.1) discard; gl_FragColor = vec4(id / 255.0, 0.0, 0.0, 1.0); }',
      }));
      mask.uniforms.map.value = m.map;
      mask.uniforms.id.value = ids.get(m) || 0;
      o.material = mask;
    });
    try {
      renderer.setRenderTarget(this.mask);
      renderer.clear();
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(null);
      for (const [o, m] of back) o.material = m;
    }
  }
}

class SkinPreview {
  /** onPick = kliknięto kosmetyk na postaci; dostaje jego model albo null (peleryna z konta Microsoft). */
  constructor(container, width = 280, height = 330, onPick = null) {
    this.box = container;
    this.is3d = false;
    this.lib = window.skinview3d;
    const lib = this.lib;
    if (lib && lib.SkinViewer) {
      try {
        const canvas = document.createElement('canvas');
        container.append(canvas);
        this.viewer = new lib.SkinViewer({ canvas, width, height });
        this.viewer.autoRotate = false; // postać stoi w miejscu – obraca się tylko myszką
        this.viewer.autoRotateSpeed = 0.6;
        if (this.viewer.controls) {
          this.viewer.controls.enableZoom = false; // bez przybliżania kółkiem myszy
          this.viewer.controls.enablePan = false;
          this.viewer.controls.minPolarAngle = Math.PI / 2; // obracanie tylko w lewo i w prawo
          this.viewer.controls.maxPolarAngle = Math.PI / 2;
        }
        // trochę ładniejsze światło
        if (this.viewer.globalLight) this.viewer.globalLight.intensity = 3;
        if (this.viewer.cameraLight) this.viewer.cameraLight.intensity = 0.6;
        // większe płótno dokłada tylko miejsca dookoła: postać ma zawsze ten sam rozmiar, co na płótnie 280×330
        this.viewer.fov = (Math.atan(Math.tan(Math.PI / 8) * height / 330) * 360) / Math.PI;
        this.viewer.zoom = (0.85 * 330) / height;
        this.viewer.playerWrapper.rotation.y = 0.42; // postać stoi lekko obrócona w prawo
        this.viewer.animation = new IdleWithGestures();
        this.viewer.animation.onFrame = (_, dt) => { for (const c of this.cosmetics) c.update(dt); };
        this.cosmetics = [];
        this.is3d = true;
        if (onPick) {
          const { cape } = this.viewer.playerObject;
          this.picker = new CosmeticPicker(this.viewer, container, () => [
            ...this.cosmetics.map((c) => ({ materials: c.materials, target: c.model })),
            ...(cape.visible && cape.map ? [{ materials: [cape.material], target: this.capeModel }] : []),
          ], onPick);
        }
        if (this.picker) this.picker.prepare();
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

  /** models = kosmetyki z panelu; peleryna z launchera zastępuje tę z konta Microsoft, tak jak w grze. */
  async show(skinDataUrl, slim, capeDataUrl, models = []) {
    if (!this.is3d) return drawSkin2D(this.canvas, skinDataUrl, slim);
    const seq = this.seq = (this.seq || 0) + 1;
    const cape = models.find((m) => m.cape !== undefined);
    if (cape) capeDataUrl = capeImage(cape);
    try {
      if (skinDataUrl) await this.viewer.loadSkin(skinDataUrl, { model: slim ? 'slim' : 'default' });
      else if (this.viewer.resetSkin) this.viewer.resetSkin();
      if (seq !== this.seq) return; // w międzyczasie wybrano coś innego
      const meshes = models.filter((m) => !capeImage(m));
      const images = await Promise.all(meshes.map(cosmeticImages));
      if (seq !== this.seq) return;
      const same = meshes.length === this.cosmetics.length && meshes.every((m, i) => this.cosmetics[i].model === m);
      if (!same) {
        for (const c of this.cosmetics) c.dispose();
        this.cosmetics = meshes.map((m, i) => new CosmeticMesh(this.viewer.playerObject, m, images[i]));
      }
      await this.viewer.loadCape(capeDataUrl || null);
      this.capeModel = cape || null;
      if (this.picker && !same) this.picker.prepare(); // nowy kosmetyk na masce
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

async function renderThumb(dataUrl, slim) {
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
  }
  try {
    await thumbViewer.loadSkin(dataUrl, { model: slim ? 'slim' : 'default' });
    thumbViewer.render();
    return thumbViewer.canvas.toDataURL('image/png'); // od razu po narysowaniu, później WebGL czyści obraz
  } finally {
    thumbIdle = setTimeout(() => { thumbViewer.dispose(); thumbViewer = null; }, 3000);
  }
}

/** Wstawia do `box` miniaturę skina; bez WebGL rysuje go płasko, od przodu. */
async function showSkinThumb(box, { id, dataUrl, variant }) {
  const slim = variant === 'slim';
  const key = `${id}:${variant}`;
  if (!thumbs.has(key)) {
    const p = thumbQueue.then(() => renderThumb(dataUrl, slim));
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

// ---------- kafelki kosmetyków ----------
// Sam kosmetyk, bez postaci i bez ruchu. Rysuje je jeden ukryty podgląd, który znika, gdy skończy.
const COS_BACK = new Set(['cape', 'wings']); // te pokazujemy od tyłu
const cosThumbs = new Map(); // nazwa modelu → obrazek (Promise)
let cosViewer = null;
let cosQueue = Promise.resolve();
let cosIdle = null;

async function renderCosmetic(model, category) {
  clearTimeout(cosIdle);
  if (!cosViewer) {
    cosViewer = new window.skinview3d.SkinViewer({ canvas: document.createElement('canvas'), width: 267, height: 345, renderPaused: true });
    cosViewer.fov = 30;
    cosViewer.globalLight.intensity = 3;
    cosViewer.cameraLight.intensity = 0.6;
    const blank = document.createElement('canvas');
    blank.width = blank.height = 64;
    cosViewer.loadSkin(blank, { model: 'default' });
    const { skin } = cosViewer.playerObject;
    // chowamy tylko ciało: kosmetyk jest zaczepiony w jego częściach
    for (const part of Object.keys(PART_AT)) skin[part].innerLayer.visible = skin[part].outerLayer.visible = false;
  }
  const v = cosViewer;
  let mesh = null;
  try {
    const back = COS_BACK.has(category);
    v.playerWrapper.rotation.y = back ? Math.PI - 0.5 : 0.5;
    v.playerWrapper.position.set(0, 0, 0);
    let [x, y, size] = [0, 0, 21];
    await v.loadCape(capeImage(model));
    if (!capeImage(model)) mesh = new CosmeticMesh(v.playerObject, model, await cosmeticImages(model));
    {
      // kosmetyk zawsze na środku kafelka; peleryna wisi z tyłu, więc po obrocie postaci byłaby z boku
      const [x1, x2, y1, y2] = mesh ? mesh.box() : meshBox([v.playerObject.cape.cape]);
      if (x2 >= x1) [x, y, size] = [(x1 + x2) / 2, (y1 + y2) / 2, Math.max(8, (y2 - y1) * 1.25, ((x2 - x1) * 1.25 * 345) / 267)];
    }
    v.zoom = 33 / size;
    v.playerWrapper.position.set(-x, -y, 0);
    v.render();
    return v.canvas.toDataURL('image/png');
  } finally {
    if (mesh) mesh.dispose();
    cosIdle = setTimeout(() => { cosViewer.dispose(); cosViewer = null; }, 3000);
  }
}
/** Obrazek kosmetyku na kafelek. Błąd = brak WebGL albo zły model. */
function cosmeticThumb(key, model, category) {
  if (!cosThumbs.has(key)) {
    const p = cosQueue.then(() => renderCosmetic(model, category));
    cosQueue = p.catch(() => {});
    cosThumbs.set(key, p);
  }
  return cosThumbs.get(key);
}

window.cosmeticThumb = cosmeticThumb;
window.COS_BACK = COS_BACK;
window.SkinPreview = SkinPreview;
window.showSkinThumb = showSkinThumb;
window.drawCapeThumb = drawCapeThumb;
