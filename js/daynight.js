// Day and night: the sky, sun, moon, stars, light colours and night glow follow the game clock.
// When a working day ends, a short nightfall plays (the sun sets, the moon rises) before the day report;
// the next morning the sky brightens again. Everything is drawn in code: no textures or models to download.
import * as THREE from './vendor/three.module.min.js';
import { TUNING as T } from './tuning.js';

// look of the sky at a given hour. sky: ground, horizon, low, high, zenith colours (bottom to top of the dome)
const KEYS = [
  [0,    { sky: ['#0b0e18', '#232c4c', '#161e3c', '#0f1630', '#060a1a'], fog: '#1a2036', hemi: ['#9fb2e6', '#2a2632', 0.85], sun: ['#b8c8ff', 0.55], stars: 1, glow: 1 }],
  [4.8,  { sky: ['#0b0e18', '#232c4c', '#161e3c', '#0f1630', '#060a1a'], fog: '#1a2036', hemi: ['#9fb2e6', '#2a2632', 0.85], sun: ['#b8c8ff', 0.55], stars: 1, glow: 1 }],
  [6,    { sky: ['#7a6a78', '#ffb48a', '#e3a3a6', '#8a8cbf', '#3b4c82'], fog: '#c4a198', hemi: ['#ffcdb0', '#5a4a50', 1.0], sun: ['#ffb07a', 1.3], stars: 0.15, glow: 0.45 }],
  [7.5,  { sky: ['#d3c6b8', '#ffe4c4', '#d6e4ee', '#a6cbec', '#679edb'], fog: '#e9ddd0', hemi: ['#fff0dc', '#7f6f5e', 1.4], sun: ['#ffe2b8', 2.3], stars: 0, glow: 0 }],
  [10,   { sky: ['#c9d3d6', '#e6f1f7', '#bfe0f2', '#8fc2ea', '#4f8fd6'], fog: '#d8e8f0', hemi: ['#f4f6ff', '#8a7a68', 1.55], sun: ['#fff3e0', 2.6], stars: 0, glow: 0 }],
  [15.5, { sky: ['#c9d3d6', '#e6f1f7', '#bfe0f2', '#8fc2ea', '#4f8fd6'], fog: '#d8e8f0', hemi: ['#f4f6ff', '#8a7a68', 1.55], sun: ['#fff3e0', 2.6], stars: 0, glow: 0 }],
  // late afternoon: the game's original look
  [17.3, { sky: ['#d9c2a5', '#ffd9ad', '#f2c7a8', '#a9c6e3', '#6f9fd4'], fog: '#f1d3b4', hemi: ['#ffe9d2', '#7d6a58', 1.45], sun: ['#ffd6a6', 2.3], stars: 0, glow: 0 }],
  [19,   { sky: ['#8c6a5a', '#ff9a5a', '#ee8a6c', '#9b7fb0', '#3f5596'], fog: '#d89a7c', hemi: ['#ffc49a', '#5e4a44', 1.1], sun: ['#ff9450', 1.4], stars: 0.05, glow: 0.5 }],
  [20,   { sky: ['#3a3550', '#c9708a', '#6e5a8e', '#34407a', '#1a2350'], fog: '#5a4a6a', hemi: ['#b9a6d8', '#3a3442', 0.9], sun: ['#9fb0e0', 0.35], stars: 0.55, glow: 1 }],
  [21.2, { sky: ['#0b0e18', '#232c4c', '#161e3c', '#0f1630', '#060a1a'], fog: '#1a2036', hemi: ['#9fb2e6', '#2a2632', 0.85], sun: ['#b8c8ff', 0.55], stars: 1, glow: 1 }],
  [24,   { sky: ['#0b0e18', '#232c4c', '#161e3c', '#0f1630', '#060a1a'], fog: '#1a2036', hemi: ['#9fb2e6', '#2a2632', 0.85], sun: ['#b8c8ff', 0.55], stars: 1, glow: 1 }],
];
const SKY_Y = [-0.2, 0, 0.25, 0.55, 1];
const SUNRISE = 6, SUNSET = 19.6;            // the sun is up between these hours, the moon the rest of the time
// materials of the Blender town and restaurant that light up at night
const GLOW = /^(ShopWindowLit|ShopUpperWindow|UpperWindow|StreetLamp|Lamp|Lantern|Bulb|SignBulb|SignLamp|StripLight|RgNeon|RgNeonBlue|RgJukeGlass)$/;
const WARM = new THREE.Color('#ffc977');

const _a = new THREE.Color(), _b = new THREE.Color();
function keyAt(h) {
  h = ((h % 24) + 24) % 24;
  let i = 0; while (i < KEYS.length - 2 && h > KEYS[i + 1][0]) i++;
  const [h0, k0] = KEYS[i], [h1, k1] = KEYS[i + 1], t = THREE.MathUtils.clamp((h - h0) / (h1 - h0 || 1), 0, 1);
  const s = t * t * (3 - 2 * t);
  const col = (x, y) => '#' + _a.set(x).lerp(_b.set(y), s).getHexString();
  const num = (x, y) => x + (y - x) * s;
  return {
    sky: k0.sky.map((c, j) => col(c, k1.sky[j])), fog: col(k0.fog, k1.fog),
    hemi: [col(k0.hemi[0], k1.hemi[0]), col(k0.hemi[1], k1.hemi[1]), num(k0.hemi[2], k1.hemi[2])],
    sun: [col(k0.sun[0], k1.sun[0]), num(k0.sun[1], k1.sun[1])],
    stars: num(k0.stars, k1.stars), glow: num(k0.glow, k1.glow),
  };
}

// where the sun (or the moon) is: x east-west, y up, z toward the street in front of the restaurant
function bodyDir(h, out) {
  h = ((h % 24) + 24) % 24;
  const isSun = h >= SUNRISE && h < SUNSET;
  const span = isSun ? SUNSET - SUNRISE : 24 - (SUNSET - SUNRISE);
  const t = isSun ? (h - SUNRISE) / span : (((h - SUNSET) + 24) % 24) / span;
  const up = Math.sin(Math.PI * t) * 0.95 - 0.08;                 // a little below the horizon at the ends
  const hx = 12 * (2 * t - 1), hz = 14;       // both rise on the left (-x) and set on the right (+x), seen from the door
  const len = Math.hypot(hx, hz);
  out.set(hx / len * Math.cos(up), Math.sin(up), hz / len * Math.cos(up));
  return { isSun, up, t };
}

function discTexture(draw) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const sunTex = () => discTexture(g => {
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,252,236,1)'); r.addColorStop(0.18, 'rgba(255,244,210,1)');
  r.addColorStop(0.24, 'rgba(255,214,140,0.7)'); r.addColorStop(0.5, 'rgba(255,190,110,0.18)'); r.addColorStop(1, 'rgba(255,170,90,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
});
const moonTex = () => discTexture(g => {
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(200,215,255,0.35)'); r.addColorStop(0.45, 'rgba(170,190,255,0.12)'); r.addColorStop(1, 'rgba(160,180,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#eef1f8'; g.beginPath(); g.arc(64, 64, 22, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(150,160,185,0.45)';
  for (const [x, y, s] of [[56, 58, 6], [72, 70, 4.5], [66, 52, 3], [58, 74, 3.5], [74, 58, 2.5]]) { g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill(); }
});

export class DayNight {
  constructor(world, skyMesh) {
    this.world = world; this.sky = skyMesh;
    this.hour = null;            // the hour the sky shows (follows the clock, or an animation)
    this.anim = null;            // { from, span, t, dur, done }
    this.dir = new THREE.Vector3(0.6, 0.6, 0.6);    // toward the light (sun by day, moon by night)
    this.sunDir = new THREE.Vector3(); this.moonDir = new THREE.Vector3();
    this.glowMats = new Map(); this.scanTimer = 0;

    // stars: points on the upper part of the dome
    const n = 700, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const y = 0.08 + Math.random() * 0.92, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - y * y);
      p.set([Math.cos(a) * r * 95, y * 95, Math.sin(a) * r * 95], i * 3);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#ffffff', size: 2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunTex(), fog: false, depthWrite: false, transparent: true }));
    this.sunSprite.scale.setScalar(22);
    this.moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex(), fog: false, depthWrite: false, transparent: true }));
    this.moonSprite.scale.setScalar(20);
    for (const o of [this.stars, this.sunSprite, this.moonSprite]) { o.renderOrder = -1; o.frustumCulled = false; skyMesh.add(o); }

    // a warm light inside the dining room that comes on in the evening, so the restaurant stays easy to see
    this.indoor = new THREE.PointLight('#ffd9a0', 0, 15, 1.4); this.indoor.position.set(0, 2.6, 2.5);
    world.scene.add(this.indoor);
  }

  // targetHour: the clock (hours, may be past 24), or null to keep the sky as it is (behind the day report)
  update(dt, targetHour) {
    if (this.anim) {
      const a = this.anim; a.t = Math.min(a.dur, a.t + dt);
      const k = a.t / a.dur, s = k * k * (3 - 2 * k);
      this.hour = a.from + a.span * s;
      if (a.t >= a.dur) { this.anim = null; if (a.done) a.done(); }
    } else if (targetHour != null) {
      if (this.hour == null) this.hour = targetHour;
      const ahead = (((targetHour - this.hour) % 24) + 24) % 24;
      if (ahead > 0.75 && ahead < 23.5) this.anim = { from: this.hour, span: ahead, t: 0, dur: T.day.sunriseSeconds };   // a jump in the clock (next morning): glide there
      else this.hour = targetHour;
    }
    if (this.hour == null) this.hour = 17.3;
    this.apply(this.hour);
    this.scanTimer -= dt; if (this.scanTimer <= 0) { this.scanTimer = 4; this.scanGlow(); }
  }

  // the end of a working day: sun down, moon up, then `done`
  nightfall(done) {
    // the shot always tells the whole story: it starts in the late afternoon (the camera cuts outside, so
    // going back a few hours is not noticed), the sun sinks behind the shops across the street, the moon comes up
    let from = this.hour == null ? 17.3 : this.hour;
    const h = ((from % 24) + 24) % 24;
    if (h > T.day.nightfallFrom || h < 4) from = T.day.nightfallFrom;
    this.anim = { from, span: T.day.nightHour - from, t: 0, dur: T.day.nightfallSeconds, done, cam: true };
  }

  // the camera during nightfall: on the pavement, looking up across the street from the setting sun to the rising moon
  nightfallShot() {
    const a = this.anim; if (!a || !a.cam) return null;
    const k = a.t / a.dur, s = k * k * (3 - 2 * k);
    const pos = new THREE.Vector3(0, 1.7, 9.8);
    const sx = this.sunDir.x, sz = this.sunDir.z, mx = this.moonDir.x, mz = this.moonDir.z;
    const look = new THREE.Vector3(sx + (mx - sx) * s, 0, sz + (mz - sz) * s).normalize();
    look.y = 0.42; look.normalize().multiplyScalar(30).add(pos);
    return { pos, look };
  }

  apply(h) {
    const w = this.world, k = keyAt(h);
    // sky dome colours
    const geo = this.sky.geometry, pos = geo.attributes.position, col = geo.attributes.color;
    const cs = k.sky.map(c => new THREE.Color(c)), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 110;
      let j = 0; while (j < SKY_Y.length - 2 && y > SKY_Y[j + 1]) j++;
      const t = THREE.MathUtils.clamp((y - SKY_Y[j]) / (SKY_Y[j + 1] - SKY_Y[j]), 0, 1);
      c.copy(cs[j]).lerp(cs[j + 1], t); col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
    if (w.scene.fog) w.scene.fog.color.set(k.fog);
    const L = T.look || {};                                     // the cartoon look: more sky light, a gentler sun
    if (w.hemi) { w.hemi.color.set(k.hemi[0]); w.hemi.groundColor.set(k.hemi[1]); w.hemi.intensity = k.hemi[2] * (L.hemi || 1); }

    // sun and moon: the light comes from whichever is up, never from below the ground
    const isSun = this.place(h);
    this.dir.copy(isSun ? this.sunDir : this.moonDir); if (this.dir.y < 0.35) this.dir.y = 0.35; this.dir.normalize();
    if (w.sun) { w.sun.color.set(k.sun[0]); w.sun.intensity = k.sun[1] * (L.sun || 1); }
    this.stars.material.opacity = k.stars;
    this.stars.visible = k.stars > 0.01;
    this.indoor.intensity = 9 * k.glow;
    for (const [m, o] of this.glowMats) {
      m.emissive.copy(o.e).lerp(WARM, k.glow * o.k);
      m.emissiveIntensity = o.i + (o.top - o.i) * k.glow;
    }
  }

  // sun and moon sprites on the dome (the dome moves with the camera)
  place(h) {
    h = ((h % 24) + 24) % 24;
    const isSun = h >= SUNRISE && h < SUNSET;
    // sun: during the day where it is; at night parked below the western horizon
    bodyDir(isSun ? h : SUNSET + 0.3, this.sunDir);
    if (!isSun) this.sunDir.y = -0.3;
    // moon: during the night where it is; by day parked below the eastern horizon
    bodyDir(isSun ? SUNSET + 0.01 : h, this.moonDir);
    if (isSun) this.moonDir.y = -0.3;
    this.sunSprite.position.copy(this.sunDir).normalize().multiplyScalar(90);
    this.moonSprite.position.copy(this.moonDir).normalize().multiplyScalar(90);
    this.sunSprite.visible = this.sunDir.y > -0.12;
    this.moonSprite.visible = this.moonDir.y > -0.12;
    this.sunSprite.material.color.set(keyAt(h).sun[0]).lerp(_b.set('#ffffff'), 0.5);
    return isSun;
  }

  // find the window and lamp materials (again every few seconds: renovations add new ones)
  scanGlow() {
    this.world.scene.traverse(o => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m || !m.emissive || this.glowMats.has(m) || !GLOW.test(m.name || '')) continue;
        const lamp = !/Window/.test(m.name);
        this.glowMats.set(m, { e: m.emissive.clone(), i: m.emissiveIntensity, k: lamp ? 1 : 0.8, top: lamp ? 2.2 : 1.3 });
      }
    });
  }
}
