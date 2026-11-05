/* Ramaatha Nilaya — the carved teak doorway, rendered in WebGL (three.js).
   Everything here is procedural: wood grain, carved relief (height map -> normal map + displacement),
   brass bells and pulls, warm downlights with shadows. No image files. If WebGL or the CDN is
   unavailable, index.html keeps showing the SVG door instead. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const BAKE = /[?&]bake/.test(location.search);   // dev only: generate textures and dump them as images
const baked = {};
const QUALITY = (innerWidth < 700 || (navigator.hardwareConcurrency || 4) <= 4) ? 0.6 : 0.85;

(async function () {
  const portal = document.querySelector('.portal');
  const canvas = document.getElementById('door3d');
  if (!portal || !canvas) return;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (e) { window.__door3dPending = false; window.dispatchEvent(new Event('door3d-done')); return; }


  /* ------------------------------------------------------------------ noise + image helpers */
  function hash(x, y) {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  }
  function vn(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function boxBlur(src, W, H, r) {
    if (r < 1) return src;
    const k = 2 * r + 1, tmp = new Float32Array(W * H), out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      const o = y * W; let acc = 0;
      for (let x = -r; x <= r; x++) acc += src[o + Math.min(W - 1, Math.max(0, x))];
      for (let x = 0; x < W; x++) {
        tmp[o + x] = acc / k;
        acc += src[o + Math.min(W - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < W; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += tmp[Math.min(H - 1, Math.max(0, y)) * W + x];
      for (let y = 0; y < H; y++) {
        out[y * W + x] = acc / k;
        acc += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x];
      }
    }
    return out;
  }
  const tick = () => new Promise(r => setTimeout(r, 0));

  /* Build albedo, normal and displacement textures from a drawn height map.
     draw(ctx,W,H) paints grey levels: 128 = flat stile, lower = recessed, higher = raised carving. */
  async function surface(W0, H0, draw, opt = {}) {
    const q = opt.q || QUALITY, W = Math.max(1, Math.round(W0 * q)), H = Math.max(1, Math.round(H0 * q));
    const hc = document.createElement('canvas'); hc.width = W; hc.height = H;
    const hx = hc.getContext('2d', { willReadFrequently: true });
    hx.scale(q, q);
    hx.fillStyle = 'rgb(128,128,128)'; hx.fillRect(0, 0, W0, H0);
    draw(hx, W0, H0);
    const px = hx.getImageData(0, 0, W, H).data;
    let h = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) h[i] = px[i * 4] / 255;
    const bv = Math.max(1, Math.round((opt.bevel || 2) * q));
    h = boxBlur(boxBlur(h, W, H, bv), W, H, bv);
    await tick();

    const seed = opt.seed || 3, base = opt.base || [150, 84, 36], dark = opt.dark || [70, 32, 12];
    const albedo = new ImageData(W, H), hb = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x, X = x / q, Y = y / q;
        const t = vn(X * 0.010 + seed, Y * 0.0016) + 0.5 * vn(X * 0.045, Y * 0.005 + seed);
        const ring = Math.sin(X * 0.030 + t * 8) * 0.5 + 0.5;
        const fine = vn(X * 0.55, Y * 0.025);
        let s = 0.22 + 0.52 * ring + 0.26 * fine;
        s = Math.max(0, Math.min(1, s));
        let m = (0.62 + 0.78 * h[i]) * (0.88 + 0.24 * vn(X * 0.004 + 40, Y * 0.0009));
        if (vn(X * 1.1, Y * 0.12 + seed) > 0.80) m *= 0.84;
        m = Math.max(0.55, Math.min(1.32, m));
        const o = i * 4;
        albedo.data[o]     = Math.min(255, (dark[0] + (base[0] - dark[0]) * s) * m);
        albedo.data[o + 1] = Math.min(255, (dark[1] + (base[1] - dark[1]) * s) * m);
        albedo.data[o + 2] = Math.min(255, (dark[2] + (base[2] - dark[2]) * s) * m);
        albedo.data[o + 3] = 255;
        hb[i] = h[i] + (fine - 0.5) * 0.030 + (ring - 0.5) * 0.010;   // wood grain also shows in the relief
      }
      if ((y & 127) === 0) await tick();
    }
    const S = (opt.strength || 7.5) * q, normal = new ImageData(W, H);
    for (let y = 0; y < H; y++) {
      const y0 = Math.max(0, y - 1), y1 = Math.min(H - 1, y + 1);
      for (let x = 0; x < W; x++) {
        const x0 = Math.max(0, x - 1), x1 = Math.min(W - 1, x + 1);
        const dx = hb[y * W + x1] - hb[y * W + x0], dy = hb[y1 * W + x] - hb[y0 * W + x];
        let nx = -dx * S, ny = dy * S, nz = 1; const l = Math.hypot(nx, ny, nz);
        const o = (y * W + x) * 4;
        normal.data[o] = (nx / l * 0.5 + 0.5) * 255; normal.data[o + 1] = (ny / l * 0.5 + 0.5) * 255;
        normal.data[o + 2] = (nz / l * 0.5 + 0.5) * 255; normal.data[o + 3] = 255;
      }
      if ((y & 127) === 0) await tick();
    }
    const hd = boxBlur(h, W, H, Math.max(1, Math.round(3 * q))), disp = new ImageData(W, H);
    for (let i = 0; i < W * H; i++) { const v = Math.max(0, Math.min(255, hd[i] * 255)); disp.data[i * 4] = disp.data[i * 4 + 1] = disp.data[i * 4 + 2] = v; disp.data[i * 4 + 3] = 255; }

    const mk = (img, srgb) => {
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      c.getContext('2d').putImageData(img, 0, 0);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      return t;
    };
    return { map: mk(albedo, true), normal: mk(normal, false), disp: mk(disp, false) };
  }

  /* Textures come from pre-rendered images (assets/tex/*). If they're missing, generate them live. */
  async function tex(name, W, H, draw, opt) {
    if (!BAKE) {
      try {
        const L = new THREE.TextureLoader(), base = 'assets/tex/' + name, aniso = renderer.capabilities.getMaxAnisotropy();
        const [map, normal, disp] = await Promise.all([L.loadAsync(base + '_map.jpg'), L.loadAsync(base + '_normal.jpg'), L.loadAsync(base + '_disp.jpg')]);
        map.colorSpace = THREE.SRGBColorSpace; normal.colorSpace = disp.colorSpace = THREE.NoColorSpace;
        [map, normal, disp].forEach(x => { x.anisotropy = aniso; });
        return { map, normal, disp };
      } catch (e) { /* fall through to live generation */ }
    }
    const t = await surface(W, H, draw, Object.assign({}, opt, BAKE ? { q: 0.8 } : {}));
    if (BAKE) baked[name] = t;
    return t;
  }
  function emitBake() {
    const out = {};
    for (const k in baked) {
      const b = baked[k];
      out[k] = { map: b.map.image.toDataURL('image/jpeg', 0.92), normal: b.normal.image.toDataURL('image/jpeg', 0.95), disp: b.disp.image.toDataURL('image/jpeg', 0.9) };
    }
    const s = document.createElement('script'); s.type = 'application/json'; s.id = 'bake'; s.textContent = JSON.stringify(out);
    document.body.appendChild(s);
  }

  /* ------------------------------------------------------------------ carving vocabulary */
  const g = v => 'rgb(' + v + ',' + v + ',' + v + ')';
  const PETAL = new Path2D('M0 0 C-14 -10 -14 -34 0 -48 C14 -34 14 -10 0 0Z');
  const VEIN = new Path2D('M0 -4 C0 -18 0 -30 0 -42');
  const TRAY = new Path2D('M-30 6 C-20 0 -8 -2 0 4 C8 -2 20 0 30 6 C20 14 8 14 0 12 C-8 14 -20 14 -30 6Z');

  function lotus(c, cx, cy, s) {
    const layers = [[-72, .72, 190], [72, .72, 190], [-40, .9, 215], [40, .9, 215], [0, 1, 238]];
    layers.forEach(([a, k, lv]) => {
      c.save(); c.translate(cx, cy); c.rotate(a * Math.PI / 180); c.scale(s * k, s * k);
      c.fillStyle = g(lv); c.fill(PETAL);
      c.lineWidth = 1.6 / (s * k); c.strokeStyle = g(60); c.stroke(PETAL);
      c.lineWidth = 1.2 / (s * k); c.strokeStyle = g(105); c.stroke(VEIN);
      c.restore();
    });
    c.save(); c.translate(cx, cy); c.scale(s, s);
    c.fillStyle = g(205); c.fill(TRAY); c.lineWidth = 1.4 / s; c.strokeStyle = g(60); c.stroke(TRAY);
    c.restore();
  }
  function flower(c, cx, cy, r, n, lv) {
    for (let ring = 0; ring < 2; ring++) {
      const rr = ring ? r * 0.62 : r;
      for (let i = 0; i < n; i++) {
        c.save(); c.translate(cx, cy); c.rotate((i + ring * 0.5) / n * Math.PI * 2);
        c.beginPath(); c.ellipse(0, -rr * 0.62, rr * 0.26, rr * 0.42, 0, 0, 6.2832);
        c.fillStyle = g(ring ? lv + 24 : lv); c.fill();
        c.lineWidth = 2; c.strokeStyle = g(62); c.stroke();
        c.restore();
      }
    }
    c.beginPath(); c.arc(cx, cy, r * 0.2, 0, 6.2832); c.fillStyle = g(246); c.fill();
    c.lineWidth = 2; c.strokeStyle = g(70); c.stroke();
  }
  function leaf(c, x, y, ang, len, w, lv) {
    c.save(); c.translate(x, y); c.rotate(ang);
    c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(len * .5, -w, len, 0); c.quadraticCurveTo(len * .5, w, 0, 0);
    c.fillStyle = g(lv); c.fill(); c.lineWidth = 2; c.strokeStyle = g(62); c.stroke();
    c.beginPath(); c.moveTo(len * .05, 0); c.lineTo(len * .86, 0); c.lineWidth = 1.8; c.strokeStyle = g(96); c.stroke();
    c.restore();
  }
  const bez = (p0, p1, p2, p3, t) => { const m = 1 - t; return [m*m*m*p0[0] + 3*m*m*t*p1[0] + 3*m*t*t*p2[0] + t*t*t*p3[0], m*m*m*p0[1] + 3*m*m*t*p1[1] + 3*m*t*t*p2[1] + t*t*t*p3[1]]; };
  function strokePts(c, pts, w0, w1, lv) {
    c.strokeStyle = g(lv); c.lineCap = 'round';
    for (let i = 0; i < pts.length - 1; i++) {
      c.lineWidth = w0 + (w1 - w0) * i / (pts.length - 1);
      c.beginPath(); c.moveTo(pts[i][0], pts[i][1]); c.lineTo(pts[i + 1][0], pts[i + 1][1]); c.stroke();
    }
  }
  /* a curling vine: bezier stem into a spiral, leaves along it, a flower at the heart */
  function scrollArm(c, o) {
    const stem = []; for (let i = 0; i <= 30; i++) stem.push(bez(o.s, o.c1, o.c2, [o.cx - o.r0, o.cy], i / 30));
    const sp = []; const n = 70;
    for (let i = 1; i <= n; i++) { const t = i / n, a = Math.PI + o.turns * 6.2832 * t, r = o.r0 + (o.r1 - o.r0) * t; sp.push([o.cx + Math.cos(a) * r, o.cy + Math.sin(a) * r]); }
    const pts = stem.concat(sp);
    strokePts(c, pts, o.w, o.w * 0.45, 214);
    let k = 0;
    for (let i = 5; i < pts.length - 4; i += 6) {
      const a = Math.atan2(pts[i + 2][1] - pts[i - 2][1], pts[i + 2][0] - pts[i - 2][0]);
      const f = 1 - (i / pts.length) * 0.45, side = (k++ % 2) ? 1 : -1;
      leaf(c, pts[i][0], pts[i][1], a + side * 0.95, o.leaf * f, o.leaf * 0.34 * f, 198 + (k % 3) * 8);
    }
    flower(c, o.cx, o.cy, o.fr, 8, 196);
  }
  function mirrored(c, W, fn) { c.save(); c.translate(W, 0); c.scale(-1, 1); fn(); c.restore(); }
  function beads(c, path, lw, lv, inset, cx, cy) {
    c.save(); c.translate(cx, cy); c.scale(inset, inset); c.translate(-cx, -cy);
    c.setLineDash([0.1, 15]); c.lineCap = 'round'; c.lineWidth = lw; c.strokeStyle = g(lv); c.stroke(path); c.restore();
  }
  function recess(c, path, floor) {
    c.fillStyle = g(floor); c.fill(path);
    c.lineJoin = 'round'; c.lineWidth = 22; c.strokeStyle = g(172); c.stroke(path);
    c.lineWidth = 3; c.strokeStyle = g(50); c.stroke(path);
  }

  /* one door leaf, drawn for the left leaf (seam on the right); mirrored for the right leaf */
  function drawLeaf(mirror) {
    return (c, W, H) => {
      if (mirror) { c.translate(W, 0); c.scale(-1, 1); }
      c.fillStyle = g(128); c.fillRect(0, 0, W, H);
      c.lineWidth = 6; c.strokeStyle = g(46); c.strokeRect(24, 24, W - 48, H - 48);
      const arch = new Path2D('M60 1370 V360 C60 300 130 270 190 215 C240 170 290 140 320 90 C350 140 400 170 450 215 C510 270 580 300 580 360 V1370 Z');
      recess(c, arch, 84);
      beads(c, arch, 9, 222, 0.9, 320, 730);
      c.beginPath(); c.arc(320, 128, 17, 0, 6.2832); c.fillStyle = g(240); c.fill(); c.lineWidth = 3; c.strokeStyle = g(60); c.stroke();

      const A1 = { s: [318, 1188], c1: [210, 1210], c2: [100, 1125], cx: 168, cy: 1040, r0: 60, r1: 12, turns: 1.7, w: 17, leaf: 64, fr: 30 };
      const A2 = { s: [318, 1172], c1: [270, 1100], c2: [212, 965], cx: 262, cy: 880, r0: 40, r1: 9, turns: 1.6, w: 14, leaf: 52, fr: 24 };
      scrollArm(c, A1); scrollArm(c, A2);
      mirrored(c, W, () => { scrollArm(c, A1); scrollArm(c, A2); });
      [2.35, 1.57, 0.79].forEach(a => leaf(c, 320, 1092, a, 128, 42, 204));
      lotus(c, 320, 1080, 2.7);

      c.fillStyle = g(150); c.fillRect(48, 1396, W - 96, 14);          // mid rail
      c.fillStyle = g(60); c.fillRect(48, 1404, W - 96, 3);

      const pan = new Path2D(); pan.roundRect(60, 1470, W - 120, 440, 12);
      recess(c, pan, 84); beads(c, pan, 9, 222, 0.92, 320, 1690);
      [[140, 1550], [W - 140, 1550], [140, 1830], [W - 140, 1830]].forEach(([x, y]) => flower(c, x, y, 46, 8, 190));
      for (let i = 0; i < 4; i++) {
        const sx = i % 2 ? W - 140 : 140, sy = i < 2 ? 1550 : 1830;
        for (let k = 0; k < 3; k++) {
          const a = Math.atan2(1690 - sy, 320 - sx) + (k - 1) * 0.42;
          leaf(c, sx + Math.cos(a) * 44, sy + Math.sin(a) * 44, a, 92, 28, 200);
        }
      }
      flower(c, 320, 1690, 150, 12, 186);
      c.beginPath(); c.arc(320, 1690, 38, 0, 6.2832); c.fillStyle = g(244); c.fill(); c.lineWidth = 3; c.strokeStyle = g(60); c.stroke();
      c.beginPath(); c.arc(320, 1690, 22, 0, 6.2832); c.lineWidth = 2.5; c.strokeStyle = g(90); c.stroke();
    };
  }

  function drawLintel(c, W, H) {
    c.fillStyle = g(128); c.fillRect(0, 0, W, H);
    c.lineWidth = 6; c.strokeStyle = g(46); c.strokeRect(14, 14, W - 28, H - 28);
    [[40, 180], [W - 220, W - 40]].forEach(([x0, x1]) => {
      const blk = new Path2D(); blk.roundRect(x0, 40, x1 - x0, H - 80, 8); recess(c, blk, 90);
      flower(c, (x0 + x1) / 2, H / 2, 58, 10, 192);
    });
    c.fillStyle = g(104); c.fillRect(250, 44, W - 500, H - 88);        // fluted band
    for (let x = 262; x < W - 250; x += 22) { c.fillStyle = g(168); c.fillRect(x, 54, 9, H - 108); c.fillStyle = g(52); c.fillRect(x + 9, 54, 3, H - 108); }
    const arm = { s: [W / 2 - 60, H - 70], c1: [W / 2 - 220, H - 50], c2: [W / 2 - 330, H - 160], cx: W / 2 - 400, cy: H - 200, r0: 52, r1: 9, turns: 1.6, w: 15, leaf: 62, fr: 28 };
    scrollArm(c, arm);
    mirrored(c, W, () => scrollArm(c, arm));
    lotus(c, W / 2, H - 56, 5.0);
  }

  function drawPillar(c, W, H) {
    c.fillStyle = g(128); c.fillRect(0, 0, W, H);
    c.lineWidth = 6; c.strokeStyle = g(46); c.strokeRect(10, 10, W - 20, H - 20);
    [[30, 230], [H - 230, H - 30]].forEach(([y0, y1]) => {
      const blk = new Path2D(); blk.roundRect(24, y0, W - 48, y1 - y0, 8); recess(c, blk, 90);
      flower(c, W / 2, (y0 + y1) / 2, 62, 10, 192);
    });
    c.lineWidth = 3; c.strokeStyle = g(60); c.strokeRect(34, 262, W - 68, H - 524);
    const pts = []; for (let y = 262; y <= H - 262; y += 4) pts.push([W / 2 + 34 * Math.sin((y - 262) / 110), y]);
    strokePts(c, pts, 15, 15, 212);
    let k = 0;
    for (let i = 6; i < pts.length - 6; i += 9) {
      const a = Math.atan2(pts[i + 3][1] - pts[i - 3][1], pts[i + 3][0] - pts[i - 3][0]);
      leaf(c, pts[i][0], pts[i][1], a + ((k++ % 2) ? 1.0 : -1.0), 62, 20, 200);
    }
    for (let y = 262; y < H - 262; y += 345.6) flower(c, W / 2, y, 44, 8, 196);
  }

  /* ------------------------------------------------------------------ scene */
  async function build() {
    const LW = 0.78, LH = 2.43, LD = 0.07, DOOR_Y = 0.12;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1b0f06);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.28;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const camera = new THREE.PerspectiveCamera(30, 0.7, 0.1, 40);

    // textures (done in slices so the gate stays responsive)
    const [leafL, leafR, lintelT, pillarT] = await Promise.all([
      tex('leafL', 640, 1970, drawLeaf(false), { seed: 2 }),
      tex('leafR', 640, 1970, drawLeaf(true), { seed: 9 }),
      tex('lintel', 1728, 440, drawLintel, { seed: 5 }),
      tex('pillar', 240, 1944, drawPillar, { seed: 11 })
    ]);
    if (BAKE) { emitBake(); return; }

    const plainWood = (await surface(128, 128, () => {}, { seed: 21, dark: [92, 44, 16], q: 1 })).map;
    plainWood.wrapS = plainWood.wrapT = THREE.RepeatWrapping;
    const sideMat = new THREE.MeshStandardMaterial({ map: plainWood, roughness: 0.6 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xe2b65a, metalness: 1, roughness: 0.24, envMapIntensity: 3.2 });
    const dispScale = 0.02, dispBias = -0.01;

    function carved(tex, w, h, d, sx, sy) {
      const grp = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), sideMat);
      body.castShadow = body.receiveShadow = true; grp.add(body);
      const mat = new THREE.MeshPhysicalMaterial({
        map: tex.map, normalMap: tex.normal, normalScale: new THREE.Vector2(1.15, 1.15),
        displacementMap: tex.disp, displacementScale: dispScale, displacementBias: dispBias,
        roughness: 0.5, clearcoat: 0.28, clearcoatRoughness: 0.38
      });
      const front = new THREE.Mesh(new THREE.PlaneGeometry(w, h, sx, sy), mat);
      front.position.z = d / 2 + 0.006; front.castShadow = true; front.receiveShadow = true; grp.add(front);
      return grp;
    }

    // wall with the doorway cut out, and a lit room behind
    const shape = new THREE.Shape();
    shape.moveTo(-1.2, 0); shape.lineTo(1.2, 0); shape.lineTo(1.2, 3.4); shape.lineTo(-1.2, 3.4); shape.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-0.78, DOOR_Y); hole.lineTo(-0.78, 2.55); hole.lineTo(0.78, 2.55); hole.lineTo(0.78, DOOR_Y); hole.closePath();
    shape.holes.push(hole);
    const nc = document.createElement('canvas'); nc.width = nc.height = 256;
    const nx = nc.getContext('2d'), nd = nx.createImageData(256, 256);
    for (let i = 0; i < 65536; i++) { const v = 150 + hash(i % 256, (i / 256) | 0) * 90 + vn((i % 256) * .1, ((i / 256) | 0) * .1) * 20; nd.data[i * 4] = nd.data[i * 4 + 1] = nd.data[i * 4 + 2] = v; nd.data[i * 4 + 3] = 255; }
    nx.putImageData(nd, 0, 0);
    const plaster = new THREE.CanvasTexture(nc); plaster.wrapS = plaster.wrapT = THREE.RepeatWrapping; plaster.repeat.set(2.5, 2.5);
    const wall = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: false }),
      new THREE.MeshStandardMaterial({ color: 0xa8956c, roughness: 0.92, bumpMap: plaster, bumpScale: 0.6 }));
    wall.position.z = -0.6; wall.receiveShadow = true; scene.add(wall);

    const gc = document.createElement('canvas'); gc.width = 128; gc.height = 256;
    const gx = gc.getContext('2d'), grad = gx.createRadialGradient(64, 150, 6, 64, 150, 150);
    grad.addColorStop(0, '#fff0bf'); grad.addColorStop(0.3, '#ffc861'); grad.addColorStop(0.65, '#c8771d'); grad.addColorStop(1, '#4a2208');
    gx.fillStyle = grad; gx.fillRect(0, 0, 128, 256);
    const glowTex = new THREE.CanvasTexture(gc); glowTex.colorSpace = THREE.SRGBColorSpace;
    const room = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 2.43), new THREE.MeshBasicMaterial({ map: glowTex, color: 0x6a5a48 }));
    room.position.set(0, DOOR_Y + LH / 2, -0.58); scene.add(room);
    const roomLight = new THREE.PointLight(0xffb552, 0, 6, 2); roomLight.position.set(0, 1.4, -0.45); scene.add(roomLight);

    // frame: pillars, lintel, cornice with dentils, sill
    [-1, 1].forEach(s => {
      const p = carved(pillarT, 0.3, LH, 0.22, 24, 190); p.position.set(s * 0.93, DOOR_Y + LH / 2, 0.02); scene.add(p);
    });
    const lintel = carved(lintelT, 2.16, 0.55, 0.24, 216, 54); lintel.position.set(0, 2.55 + 0.275, 0.03); scene.add(lintel);
    const trim = new THREE.MeshStandardMaterial({ map: plainWood, roughness: 0.55, color: 0xd8a878 });
    const mk = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), trim); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
    mk(2.32, 0.12, 0.34, 0, 3.21, 0.1); mk(2.38, 0.05, 0.4, 0, 3.295, 0.12);
    for (let i = 0; i < 36; i++) mk(0.034, 0.05, 0.05, -1.05 + i * 0.06, 3.125, 0.17);
    mk(1.56, 0.03, 0.3, 0, 2.535, 0.1);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.12, 0.62), new THREE.MeshStandardMaterial({ color: 0x1b1612, roughness: 0.22, metalness: 0.1 }));
    sill.position.set(0, 0.06, 0.28); sill.receiveShadow = true; scene.add(sill);

    // brass pieces
    const bellGeo = new THREE.LatheGeometry([[0, 0], [0.016, 0], [0.026, -0.012], [0.034, -0.04], [0.044, -0.08], [0.058, -0.118], [0.074, -0.15], [0.088, -0.166], [0.094, -0.176], [0.086, -0.182], [0.078, -0.172], [0.064, -0.14], [0.046, -0.1], [0.02, -0.07], [0, -0.06]].map(p => new THREE.Vector2(p[0], p[1])), 36);
    const chainMat = new THREE.MeshStandardMaterial({ color: 0x8a6a2a, metalness: 1, roughness: 0.4 });

    function leaf(side, tex) {
      const pivot = new THREE.Group(); pivot.position.set(side * -0.78, DOOR_Y, 0);
      const body = carved(tex, LW, LH, LD, 90, 270); body.position.set(side * LW / 2, LH / 2, 0); pivot.add(body);
      const cx = side * LW / 2, zf = LD / 2 + 0.016, add = (m) => { m.castShadow = true; m.receiveShadow = true; pivot.add(m); return m; };
      // bells on a chain from a carved ring
      const ring = add(new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.004, 10, 20), brass)); ring.position.set(cx, LH - 0.159, zf);
      [0.2, 0.455, 0.71].forEach((dy, i) => {
        const y = LH - 0.30 - dy + 0.2 - 0.2;
        const top = LH - 0.30 - i * 0.245;
        const chain = add(new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.09, 6), chainMat)); chain.position.set(cx, top + 0.045, zf);
        const bell = add(new THREE.Mesh(bellGeo, brass)); bell.position.set(cx, top, zf);
        const clap = add(new THREE.Mesh(new THREE.SphereGeometry(0.014, 14, 12), brass)); clap.position.set(cx, top - 0.19, zf);
      });
      const chain0 = add(new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.13, 6), chainMat)); chain0.position.set(cx, LH - 0.23, zf);
      // long pull handle near the seam
      const hx = side * (LW - 0.066), hy = LH * 0.47, hz = LD / 2 + 0.048;
      const rod = add(new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.52, 18), brass)); rod.position.set(hx, hy, hz);
      [-0.27, 0.27].forEach(o => { const k = add(new THREE.Mesh(new THREE.SphereGeometry(0.03, 18, 14), brass)); k.position.set(hx, hy + o, hz); });
      [-0.14, -0.07, 0, 0.07, 0.14].forEach(o => { const b = add(new THREE.Mesh(new THREE.SphereGeometry(0.025, 16, 12), brass)); b.position.set(hx, hy + o, hz); b.scale.y = 0.5; });
      [-0.22, 0.22].forEach(o => { const p = add(new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.05, 10), brass)); p.rotation.x = Math.PI / 2; p.position.set(hx, hy + o, LD / 2 + 0.022); });
      // hinges
      [0.35, 1.2, 2.05].forEach(y => { const h = add(new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.18, 0.014), brass)); h.position.set(side * 0.014, y, LD / 2 + 0.014); });
      scene.add(pivot); return pivot;
    }
    const left = leaf(1, leafL), right = leaf(-1, leafR);

    // downlights
    const halo = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), r = x.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,240,200,1)'); r.addColorStop(0.35, 'rgba(255,200,120,.45)'); r.addColorStop(1, 'rgba(255,190,100,0)'); x.fillStyle = r; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
    [-0.42, 0, 0.42].forEach(x => {
      const s = new THREE.SpotLight(0xffc684, 11, 7, 0.66, 0.9, 1.5);
      s.position.set(x, 2.5, 0.2); s.target.position.set(x * 1.15, 1.1, 0.02);
      s.castShadow = true; s.shadow.mapSize.set(1024, 1024); s.shadow.bias = -0.0005; s.shadow.radius = 4;
      scene.add(s, s.target);
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 20), new THREE.MeshBasicMaterial({ color: 0xfff2c8 }));
      lamp.position.set(x, 2.52, 0.2); scene.add(lamp);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 }));
      sp.scale.setScalar(0.34); sp.position.set(x, 2.5, 0.24); scene.add(sp);
    });
    scene.add(new THREE.HemisphereLight(0xfff0d8, 0x2a1608, 0.38));
    const fill = new THREE.DirectionalLight(0xfff0dd, 0.55); fill.position.set(1.5, 2.2, 5); scene.add(fill);

    // sizing and camera
    const look = new THREE.Vector3(0, 1.7, 0);
    let dolly = 0, tiltX = 0, tiltY = 0, tx = 0, ty = 0, baseDist = 6.3;
    function resize() {
      const w = portal.clientWidth, h = portal.clientHeight; if (!w || !h) return;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h; camera.updateProjectionMatrix();
      const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      baseDist = Math.max(1.7 / t, 1.13 / (camera.aspect * t));
    }
    resize();
    if (window.ResizeObserver) new ResizeObserver(resize).observe(portal); else addEventListener('resize', resize);
    addEventListener('pointermove', e => { tx = (e.clientX / innerWidth - 0.5) * 2; ty = (e.clientY / innerHeight - 0.5) * 2; }, { passive: true });

    // opening
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let openT = null;
    const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    function open() { openT = performance.now(); if (reduce) openT -= 5000; }
    window.__door3d = { ok: true, open };

    const gate = document.getElementById('gate');
    function frame(now) {
      if (gate && gate.classList.contains('gone')) { renderer.setAnimationLoop(null); return; }
      tiltX += (tx - tiltX) * 0.05; tiltY += (ty - tiltY) * 0.05;
      let k = 0; if (openT !== null) k = ease(Math.min(1, (now - openT) / 1700));
      left.rotation.y = k * 1.78; right.rotation.y = -k * 1.78;
      dolly = k * 1.5;
      roomLight.intensity = k * 14;
      room.material.color.setScalar(0.42 + 0.58 * k);
      const d = baseDist - dolly;
      camera.position.set(tiltX * 0.16, 1.7 - tiltY * 0.07 + k * 0.05, d);
      camera.lookAt(look.x, look.y + (openT !== null ? 0.05 * k : 0), look.z);
      renderer.render(scene, camera);
    }
    renderer.setAnimationLoop(frame);
    portal.classList.add('gl'); portal.classList.remove('wait');
  }
  try { await build(); } catch (e) { console.warn('door3d: falling back to the SVG door', e); }
  window.__door3dPending = false; window.dispatchEvent(new Event('door3d-done'));
})();
