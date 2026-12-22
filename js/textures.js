// Poly Haven textures (polyhaven.com, CC0), shrunk to 512 px in assets/textures/. The Blender models keep plain
// colours; here each material, found by its Blender name, gets a texture, with UVs worked out from the mesh's own
// coordinates ("box mapping"), so a 14 m wall shows many bricks instead of one stretched brick.
import * as THREE from './vendor/three.module.min.js';

export const TEX_NAMES = ['painted_plaster_wall', 'brick_wall_001', 'concrete_tile_facade', 'grey_plaster', 'herringbone_parquet',
  'floor_tiles_02', 'marble_tiles', 'asphalt_02', 'brick_pavement_02', 'clay_roof_tiles', 'grey_roof_tiles', 'metal_plate',
  'fine_grained_wood', 'kitchen_wood', 'dark_wood'];
const TEX = {};
export function tex(name) { return TEX[name] || null; }

// The photos are dark (concrete averages 55 of 255), and the game tints them with each look's colours, which would
// make them darker still. So each one is brightened to the same average; the grey ones (stone, plaster, metal) also
// lose most of their own colour, so the look's colour decides it. Wood, brick and clay keep theirs.
const NEUTRAL = /concrete|plaster|marble|metal|grey_roof|floor_tiles|pavement/;
const TARGET = 190;      // average brightness after the fix (new, proposed)
// The painted look (asked for by the owner: one consistent cartoon style, CrazyGames asks for a consistent visual
// style). The characters and models are simple and colourful, the photos were not: each photo is softened (the fine
// grain and dirt blurred away), its contrast pulled in toward its average and its brightness cut into a few flat bands,
// so bricks, planks and tiles keep their shapes but read as painted. Numbers new, proposed.
export const PAINTED = { on: true, blur: 1.6, contrast: 0.62, bands: 6, saturation: 1.25 };
function paint(x, w, h) {
  const P = PAINTED;
  if (P.blur > 0 && 'filter' in x) {                       // (Safari has no canvas filter: it just skips the softening)
    const c2 = document.createElement('canvas'); c2.width = w; c2.height = h;
    const y = c2.getContext('2d'); y.filter = `blur(${P.blur}px)`;
    // draw it three times side by side so the blur wraps around the edges and the tiling shows no seams
    for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) y.drawImage(x.canvas, dx, dy);
    x.clearRect(0, 0, w, h); x.drawImage(c2, 0, 0);
  }
  const im = x.getImageData(0, 0, w, h), d = im.data;
  let sum = 0; for (let i = 0; i < d.length; i += 4) sum += 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
  const mean = sum / (d.length / 4), step = 255 / P.bands;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], l = 0.3 * r + 0.59 * g + 0.11 * b || 1;
    let lq = mean + (l - mean) * P.contrast;                 // softer contrast
    lq = Math.round(lq / step) * step * 0.35 + lq * 0.65;      // gentle bands (pure bands looked blotchy on wood)
    const k = Math.max(0, lq) / l;
    for (let c = 0; c < 3; c++) {
      const v = [r, g, b][c] * k, sat = l * k + (v - l * k) * P.saturation;
      d[i + c] = Math.max(0, Math.min(255, sat));
    }
  }
  x.putImageData(im, 0, 0);
}
function evenOut(img, name) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
  if (PAINTED.on) paint(x, c.width, c.height);
  const im = x.getImageData(0, 0, c.width, c.height), d = im.data;
  let sum = 0; for (let i = 0; i < d.length; i += 4) sum += 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
  const gain = Math.min(3.5, TARGET / (sum / (d.length / 4))), grey = NEUTRAL.test(name) ? 0.75 : 0;
  for (let i = 0; i < d.length; i += 4) {
    const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
    for (let k = 0; k < 3; k++) d[i + k] = Math.min(255, (d[i + k] * (1 - grey) + l * grey) * gain);
  }
  x.putImageData(im, 0, 0);
  return new THREE.CanvasTexture(c);
}
export async function loadTextures() {
  await Promise.all(TEX_NAMES.map(async n => {
    try {
      const img = new Image(); img.src = `assets/textures/${n}.jpg`; await img.decode();
      const t = evenOut(img, n);
      t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
      TEX[n] = t;
    } catch (e) { /* a missing texture: that material just keeps its colour */ }
  }));
  return Object.keys(TEX).length;
}

// UVs from the positions: each face uses the two axes it lies along, divided by `tile` (metres per texture repeat)
const done = new WeakMap();
export function boxUV(geo, tile) {
  if (done.get(geo) === tile) return;
  const p = geo.attributes.position, n = geo.attributes.normal; if (!p || !n) return;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); }
    else if (ax >= az) { u = p.getZ(i); v = p.getY(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u / tile; uv[i * 2 + 1] = v / tile;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  done.set(geo, tile);
}

// put texture `name` (tiled every `tile` metres) on every mesh under root whose material is called `matName`
export function texturize(root, rules) {
  root.traverse(m => {
    if (!m.isMesh || Array.isArray(m.material)) return;
    const r = rules[m.material.name]; if (!r) return;
    const t = r.tex ? tex(r.tex) : null;
    if (t) boxUV(m.geometry, r.tile || 1.5);
    if (m.material.map !== t) { m.material.map = t; m.material.needsUpdate = true; }
    if (r.color) m.material.color.set(r.color);
    if (r.rough != null) m.material.roughness = r.rough;
  });
}
