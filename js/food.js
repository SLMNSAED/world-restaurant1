import * as THREE from './vendor/three.module.min.js';
import { getModel } from './models.js';

// ---------------------------------------------------------------- recipe steps (same rules as Unity's MenuItemDefinition.GetSteps)
const DRINK_WORDS = ['water', 'lemonade', 'horchata', 'lassi', 'tea', 'coffee', 'espresso', 'juice'];

export function isDrink(d) {
  if (d.drink) return true;
  const k = (d.icon || d.name).toLowerCase();
  return DRINK_WORDS.some(w => k.includes(w));
}

export function stepsFor(d) {
  if (d.steps && d.steps.length) return d.steps.slice();
  if (isDrink(d)) return ['Fridge'];
  switch (d.method) {
    case 'Chop': case 'Mix': case 'Pour': case 'Fridge': return [d.method];
    default: {
      const dough = d.ingredients.some(i => /flour|dough|cake mix/i.test(i.name));
      return [d.method === 'Bake' && dough ? 'Mix' : 'Chop', d.method];
    }
  }
}

export const ingredientCost = d => d.ingredients.reduce((s, i) => s + i.cost * i.amount, 0);
export const margin = d => d.price - ingredientCost(d);

export const STEP_LABEL = { Chop: 'Chop', Mix: 'Mix', Boil: 'Boil', Fry: 'Fry', Grill: 'Grill', Bake: 'Bake', Pour: 'Pour', Fridge: 'Drink' };

// ---------------------------------------------------------------- the look of a dish: one small description used by
// both the 2D icon and the 3D model, so the plate on the table always matches the picture in the bubble and menu.
const FORMS = {
  stew: ['bowl', 'stew'], curry: ['bowl', 'stew'], soup: ['bowl', 'soup'], tagine: ['plate', 'tagine'],
  ramen: ['bowl', 'noodles'], noodles: ['bowl', 'noodles'], hummus: ['bowl', 'dip'], koshari: ['bowl', 'mound'],
  salad: ['bowl', 'leafy'], rice: ['plate', 'mound'], couscous: ['plate', 'mound'], biryani: ['plate', 'mound'],
  pasta: ['plate', 'noodles'], flat: ['plate', 'disc'], crepe: ['plate', 'fold'], pizza: ['board', 'pizza'],
  samosa: ['plate', 'tri'], nachos: ['plate', 'tri'], dumpling: ['plate', 'pieces'], mochi: ['plate', 'pieces'],
  macaron: ['plate', 'pieces'], tempura: ['plate', 'sticks'], fries: ['plate', 'sticks'], churro: ['plate', 'sticks'],
  sushi: ['board', 'rolls'], roll: ['plate', 'rolls'], burrito: ['plate', 'rolls'], sausage: ['plate', 'rolls'],
  skewer: ['plate', 'skewer'], souvlaki: ['plate', 'skewer'], satay: ['plate', 'skewer'],
  cake: ['plate', 'wedge'], tiramisu: ['plate', 'wedge'], scone: ['plate', 'loaf'], icecream: ['cup', 'scoop'],
  burger: ['plate', 'stack'], bread: ['plate', 'loaf'], croissant: ['plate', 'loaf'], naan: ['plate', 'disc'],
  taco: ['plate', 'taco'],
  coffee: ['cup', 'drink'], espresso: ['cup', 'drink'], tea: ['cup', 'drink'],
  lemonade: ['glass', 'drink'], water: ['glass', 'drink'], horchata: ['glass', 'drink'], lassi: ['glass', 'drink'],
};

const GARNISH = [
  [/tomato/i, '#e63946'], [/chili|pepper|paprika/i, '#d62828'], [/herb|mint|basil|parsley|coriander|cilantro|lettuce|spinach|cabbage|green|leaf|okra|pea\b/i, '#57a639'],
  [/lemon|lime/i, '#f4e04d'], [/cheese|butter/i, '#ffd166'], [/chickpea|bean|lentil/i, '#d9b26f'], [/fish|salmon|shrimp|prawn|tuna|seafood/i, '#f4a261'],
  [/lamb|beef|meat|pork|goat|mutton/i, '#8d5524'], [/chicken|egg/i, '#f2c14e'], [/spice|curry|saffron|cumin/i, '#e07a2f'], [/rice/i, '#f5f1e3'],
  [/onion/i, '#d8b4e2'], [/garlic/i, '#efe9dc'], [/sugar|cream|milk|yogurt|coconut/i, '#fff3e0'], [/chocolate|cocoa/i, '#4b2e1a'],
  [/berry|fruit|mango|banana|apple|plantain/i, '#c9184a'], [/avocado/i, '#7cb342'], [/potato|cassava|yam/i, '#e9c46a'], [/flour|dough|bread/i, '#f3e3c3'],
  [/nut|peanut|almond|cashew/i, '#a47148'], [/corn|maize/i, '#f6c90e'], [/seaweed|nori/i, '#2d6a4f'], [/sesame/i, '#e9d8a6'], [/honey|syrup/i, '#e0a526'],
];

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

const lookCache = new Map();
export function lookFor(d) {
  const key = d.name;
  if (lookCache.has(key)) return lookCache.get(key);
  const id = (d.icon || '').toLowerCase();
  let [container, form] = FORMS[id] || (isDrink(d) ? ['glass', 'drink'] : ['plate', 'stew']);
  const garnish = [];
  for (const ing of d.ingredients) {
    for (const [re, col] of GARNISH) if (re.test(ing.name) && !garnish.includes(col)) { garnish.push(col); break; }
  }
  const look = { container, form, color: d.plate || '#e0b060', garnish: garnish.slice(0, 3), seed: hash(d.name) };
  lookCache.set(key, look);
  return look;
}

// ---------------------------------------------------------------- 2D icon (canvas)
const shade = (hex, k) => {
  const c = new THREE.Color(hex);
  if (k > 0) c.lerp(new THREE.Color('#ffffff'), k); else c.lerp(new THREE.Color('#000000'), -k);
  return '#' + c.getHexString();
};
function rng(seed) { let s = seed || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }

export function drawDish(ctx, look, cx, cy, size) {
  const r = size * 0.42, R = rng(look.seed);
  ctx.save();
  ctx.lineJoin = 'round';
  const col = look.color, dark = shade(col, -0.35), light = shade(col, 0.35);
  const g = look.garnish.length ? look.garnish : [shade(col, -0.5)];
  // container
  if (look.container === 'glass' || look.container === 'cup') {
    const w = r * 1.05, h = r * 1.5, top = cy - h * 0.5;
    if (look.container === 'cup') {
      ctx.strokeStyle = '#e8e2d8'; ctx.lineWidth = size * 0.07;
      ctx.beginPath(); ctx.arc(cx + w * 0.62, cy, h * 0.22, -1.4, 1.4); ctx.stroke();
      ctx.fillStyle = '#f4efe7';
    } else ctx.fillStyle = 'rgba(220,240,255,0.55)';
    ctx.beginPath(); ctx.moveTo(cx - w * 0.6, top); ctx.lineTo(cx + w * 0.6, top); ctx.lineTo(cx + w * 0.48, top + h); ctx.lineTo(cx - w * 0.48, top + h); ctx.closePath(); ctx.fill();
    ctx.fillStyle = col;
    const lt = look.container === 'cup' ? top + h * 0.12 : top + h * 0.2;
    ctx.beginPath(); ctx.moveTo(cx - w * 0.56, lt); ctx.lineTo(cx + w * 0.56, lt); ctx.lineTo(cx + w * 0.47, top + h - 3); ctx.lineTo(cx - w * 0.47, top + h - 3); ctx.closePath(); ctx.fill();
    ctx.fillStyle = light; ctx.fillRect(cx - w * 0.5, lt, w, h * 0.06);
    if (look.form === 'scoop') { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx, top, w * 0.5, Math.PI, 0); ctx.fill(); }
    if (look.container === 'glass' && g[0]) { ctx.fillStyle = g[0]; ctx.beginPath(); ctx.arc(cx + w * 0.45, top + 2, size * 0.08, 0, 7); ctx.fill(); }
    ctx.restore(); return;
  }
  // plate / bowl / board
  if (look.container === 'board') {
    ctx.fillStyle = '#9c6b3f'; roundRect(ctx, cx - r * 1.1, cy - r * 0.55 + r * 0.25, r * 2.2, r * 1.1, r * 0.2); ctx.fill();
  } else {
    ctx.fillStyle = '#f5f2ec'; ctx.beginPath(); ctx.ellipse(cx, cy + r * 0.25, r * 1.1, r * 0.62, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#d8d2c8'; ctx.lineWidth = size * 0.025; ctx.stroke();
  }
  if (look.container === 'bowl') {
    ctx.fillStyle = '#e9e4dc';
    ctx.beginPath(); ctx.moveTo(cx - r * 0.95, cy); ctx.quadraticCurveTo(cx, cy + r * 1.15, cx + r * 0.95, cy); ctx.closePath(); ctx.fill();
    ctx.fillStyle = look.form === 'soup' ? col : dark;
    ctx.beginPath(); ctx.ellipse(cx, cy, r * 0.95, r * 0.36, 0, 0, 7); ctx.fill();
  }
  const blob = (x, y, rx, ry, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 7); ctx.fill(); };
  switch (look.form) {
    case 'soup': for (let i = 0; i < 5; i++) blob(cx + (R() - 0.5) * r * 1.2, cy + (R() - 0.5) * r * 0.4, r * 0.1, r * 0.07, g[i % g.length]); break;
    case 'stew': case 'dip': case 'leafy':
      for (let i = 0; i < 7; i++) blob(cx + (R() - 0.5) * r * 1.3, cy - r * 0.05 + (R() - 0.5) * r * 0.45, r * 0.2, r * 0.13, i % 2 ? col : g[i % g.length]);
      if (look.form === 'dip') blob(cx, cy - r * 0.05, r * 0.15, r * 0.08, '#c9a227');
      break;
    case 'noodles':
      blob(cx, cy, r * 0.85, r * 0.32, col);
      ctx.strokeStyle = light; ctx.lineWidth = size * 0.03;
      for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.ellipse(cx + (i - 1.5) * r * 0.25, cy, r * 0.3, r * 0.12, 0.4, 0, 3.5); ctx.stroke(); }
      blob(cx + r * 0.4, cy - r * 0.05, r * 0.14, r * 0.09, g[0]);
      break;
    case 'mound':
      ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(cx, cy + r * 0.1, r * 0.75, r * 0.55, 0, Math.PI, 0); ctx.fill();
      for (let i = 0; i < 4; i++) blob(cx + (R() - 0.5) * r, cy - r * 0.1 - R() * r * 0.3, r * 0.09, r * 0.06, g[i % g.length]);
      break;
    case 'disc': case 'pizza': case 'fold':
      blob(cx, cy + r * 0.15, r * 0.85, r * 0.45, look.form === 'pizza' ? '#e8b04b' : col);
      if (look.form === 'pizza') blob(cx, cy + r * 0.15, r * 0.7, r * 0.36, '#d1482c');
      for (let i = 0; i < 6; i++) blob(cx + (R() - 0.5) * r * 1.1, cy + r * 0.15 + (R() - 0.5) * r * 0.5, r * 0.08, r * 0.05, g[i % g.length]);
      if (look.form === 'fold') { ctx.fillStyle = light; ctx.beginPath(); ctx.moveTo(cx - r * 0.8, cy + r * 0.15); ctx.lineTo(cx + r * 0.8, cy + r * 0.15); ctx.lineTo(cx, cy - r * 0.2); ctx.fill(); }
      break;
    case 'tagine':
      blob(cx, cy + r * 0.1, r * 0.8, r * 0.35, col);
      ctx.fillStyle = '#c0582c'; ctx.beginPath(); ctx.moveTo(cx - r * 0.75, cy + r * 0.05); ctx.lineTo(cx + r * 0.75, cy + r * 0.05); ctx.lineTo(cx + r * 0.08, cy - r * 0.95); ctx.lineTo(cx - r * 0.08, cy - r * 0.95); ctx.closePath(); ctx.fill();
      blob(cx, cy - r * 1.0, r * 0.12, r * 0.1, '#e07a4a');
      break;
    case 'tri':
      for (let i = 0; i < 3; i++) { const x = cx + (i - 1) * r * 0.55, y = cy + r * 0.1; ctx.fillStyle = i === 1 ? light : col; ctx.beginPath(); ctx.moveTo(x - r * 0.35, y + r * 0.2); ctx.lineTo(x + r * 0.35, y + r * 0.2); ctx.lineTo(x, y - r * 0.4); ctx.closePath(); ctx.fill(); }
      if (g[0]) blob(cx + r * 0.6, cy + r * 0.35, r * 0.15, r * 0.08, g[0]);
      break;
    case 'pieces': for (let i = 0; i < 5; i++) blob(cx + ((i % 3) - 1) * r * 0.45, cy + (i < 3 ? 0.25 : -0.05) * r, r * 0.25, r * 0.2, i % 2 ? col : light); break;
    case 'sticks':
      ctx.lineCap = 'round'; ctx.lineWidth = size * 0.07;
      for (let i = 0; i < 6; i++) { ctx.strokeStyle = i % 2 ? col : dark; ctx.beginPath(); const x = cx + (i - 2.5) * r * 0.22; ctx.moveTo(x, cy + r * 0.35); ctx.lineTo(x + r * 0.15, cy - r * 0.45); ctx.stroke(); }
      break;
    case 'rolls':
      for (let i = 0; i < 3; i++) { const x = cx + (i - 1) * r * 0.6; blob(x, cy + r * 0.1, r * 0.27, r * 0.27, look.container === 'board' ? '#1f3b2c' : col); blob(x, cy + r * 0.1, r * 0.17, r * 0.17, look.container === 'board' ? '#f5f1e3' : light); if (g[i % g.length]) blob(x, cy + r * 0.1, r * 0.07, r * 0.07, g[i % g.length]); }
      break;
    case 'skewer':
      ctx.strokeStyle = '#7a5230'; ctx.lineWidth = size * 0.03;
      for (let k = 0; k < 2; k++) { const y = cy + (k ? 0.3 : -0.05) * r; ctx.beginPath(); ctx.moveTo(cx - r, y); ctx.lineTo(cx + r, y); ctx.stroke(); for (let i = 0; i < 4; i++) blob(cx + (i - 1.5) * r * 0.42, y, r * 0.17, r * 0.15, i % 2 ? col : (g[0] || dark)); }
      break;
    case 'wedge':
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(cx - r * 0.7, cy + r * 0.35); ctx.lineTo(cx + r * 0.7, cy + r * 0.35); ctx.lineTo(cx + r * 0.55, cy - r * 0.35); ctx.lineTo(cx - r * 0.2, cy - r * 0.45); ctx.closePath(); ctx.fill();
      ctx.fillStyle = light; ctx.fillRect(cx - r * 0.6, cy - r * 0.05, r * 1.2, r * 0.1);
      blob(cx + r * 0.15, cy - r * 0.5, r * 0.14, r * 0.12, g[0] || '#c9184a');
      break;
    case 'stack':
      blob(cx, cy + r * 0.25, r * 0.7, r * 0.2, '#d9a05b'); blob(cx, cy + r * 0.08, r * 0.75, r * 0.14, '#6b3e26');
      blob(cx, cy - r * 0.04, r * 0.78, r * 0.08, g[0] || '#57a639');
      ctx.fillStyle = '#e0a458'; ctx.beginPath(); ctx.ellipse(cx, cy - r * 0.1, r * 0.72, r * 0.48, 0, Math.PI, 0); ctx.fill();
      break;
    case 'loaf':
      ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(cx, cy + r * 0.12, r * 0.8, r * 0.42, 0, Math.PI, 0); ctx.fill(); blob(cx, cy + r * 0.12, r * 0.8, r * 0.12, dark);
      ctx.strokeStyle = light; ctx.lineWidth = size * 0.025; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(cx + (i - 1) * r * 0.4 - r * 0.1, cy - r * 0.15); ctx.lineTo(cx + (i - 1) * r * 0.4 + r * 0.1, cy - r * 0.05); ctx.stroke(); }
      break;
    case 'taco':
      ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(cx, cy + r * 0.3, r * 0.85, r * 0.75, 0, Math.PI, 0); ctx.fill();
      for (let i = 0; i < 5; i++) blob(cx + (i - 2) * r * 0.3, cy - r * 0.25 + Math.abs(i - 2) * r * 0.12, r * 0.13, r * 0.09, g[i % g.length]);
      break;
    default: blob(cx, cy, r * 0.7, r * 0.35, col);
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

const iconUrlCache = new Map();
export function dishIconUrl(d, size = 96) {
  const k = d.name + '@' + size;
  if (iconUrlCache.has(k)) return iconUrlCache.get(k);
  const c = document.createElement('canvas'); c.width = c.height = size;
  drawDish(c.getContext('2d'), lookFor(d), size / 2, size / 2, size);
  const url = c.toDataURL();
  iconUrlCache.set(k, url);
  return url;
}

// ---------------------------------------------------------------- 3D model built from the same look
const matCache = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshLambertMaterial({ color, ...opts }));
  return matCache.get(key);
}
// a diced piece of food: a cube with soft, rounded edges (a dodecahedron used here looked like a stone)
function roundedCube(round) {
  const g = new THREE.BoxGeometry(1, 1, 1, 4, 4, 4), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const s = v.clone().normalize().multiplyScalar(0.62);
    v.lerp(s, round); p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals(); return g;
}
// textures for food, drawn once (white-based, so the material colour tints them):
//   'cut'  : the inside of a fresh cut piece: fine fibres, pores and a little sheen
//   'skin' : the outside of a whole vegetable or fruit: long lines from top to bottom, small spots
const texCache = {};
export function foodTexture(kind = 'cut') {
  if (texCache[kind]) return texCache[kind];
  const N = 128, c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d');
  let seed = kind === 'cut' ? 7 : 13; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, N, N);
  if (kind === 'cut') {
    for (let i = 0; i < 70; i++) {                    // fibres
      x.strokeStyle = `rgba(${150 + R() * 60},${130 + R() * 60},${120 + R() * 50},${0.18 + R() * 0.2})`; x.lineWidth = 0.6 + R() * 1.4;
      const y = R() * N; x.beginPath(); x.moveTo(0, y); x.bezierCurveTo(N * 0.3, y + (R() - 0.5) * 18, N * 0.7, y + (R() - 0.5) * 18, N, y + (R() - 0.5) * 10); x.stroke();
    }
    for (let i = 0; i < 160; i++) { x.fillStyle = `rgba(110,90,80,${0.08 + R() * 0.15})`; x.beginPath(); x.arc(R() * N, R() * N, 0.6 + R() * 1.6, 0, 6.3); x.fill(); }   // pores
    for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(255,255,255,${0.3 + R() * 0.4})`; x.beginPath(); x.arc(R() * N, R() * N, 0.8 + R() * 2, 0, 6.3); x.fill(); }    // wet sheen
  } else {
    for (let i = 0; i < 26; i++) {                    // lines from the stalk down
      x.strokeStyle = `rgba(120,100,80,${0.15 + R() * 0.25})`; x.lineWidth = 1 + R() * 2.5;
      const xx = (i / 26) * N + R() * 3; x.beginPath(); x.moveTo(xx, 0); x.bezierCurveTo(xx + 8, N * 0.35, xx - 8, N * 0.65, xx, N); x.stroke();
    }
    for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(90,70,50,${0.1 + R() * 0.2})`; x.fillRect(R() * N, R() * N, 1 + R() * 1.5, 1 + R() * 1.5); }
    const sh = x.createLinearGradient(0, 0, N, 0); sh.addColorStop(0.3, 'rgba(255,255,255,0)'); sh.addColorStop(0.45, 'rgba(255,255,255,0.45)'); sh.addColorStop(0.6, 'rgba(255,255,255,0)');
    x.fillStyle = sh; x.fillRect(0, 0, N, N);         // a soft highlight down one side
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return (texCache[kind] = t);
}
const lathe = (pts, seg) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg);
const geo = {
  sphere: new THREE.SphereGeometry(1, 16, 12),
  lowSphere: new THREE.SphereGeometry(1, 10, 7),
  chunk: roundedCube(0.42),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 20),
  cone: new THREE.ConeGeometry(1, 1, 18),
  box: new THREE.BoxGeometry(1, 1, 1),
  disc: new THREE.CylinderGeometry(1, 1, 1, 32),
  tri: new THREE.CylinderGeometry(1, 1, 1, 3),
  tetra: new THREE.TetrahedronGeometry(1, 0),
  ringSmall: new THREE.TorusGeometry(1, 0.22, 6, 16),
  crust: new THREE.TorusGeometry(0.215, 0.028, 8, 36),
  rim: new THREE.TorusGeometry(0.3, 0.0045, 4, 56),
  bowlRim: new THREE.TorusGeometry(0.266, 0.006, 4, 48),
  noodle: new THREE.TorusKnotGeometry(0.055, 0.0085, 56, 5, 2, 5),
  crest: new THREE.TorusGeometry(0.048, 0.012, 6, 14, Math.PI),
  shell: new THREE.CylinderGeometry(1, 1, 1, 18, 1, true, Math.PI / 2, Math.PI),
  croissant: new THREE.TorusGeometry(0.1, 0.048, 10, 18, Math.PI * 1.15),
  handle: new THREE.TorusGeometry(0.045, 0.012, 6, 14),
  plate: lathe([[0, 0.004], [0.2, 0], [0.235, 0.012], [0.29, 0.038], [0.315, 0.046], [0.31, 0.052], [0.285, 0.046], [0.235, 0.026], [0.2, 0.022], [0, 0.022]], 44),
  bowl: lathe([[0, 0], [0.12, 0], [0.13, 0.018], [0.2, 0.06], [0.25, 0.13], [0.268, 0.18], [0.258, 0.186], [0.24, 0.168], [0.188, 0.075], [0.12, 0.04], [0, 0.036]], 40),
  saucer: lathe([[0, 0.003], [0.075, 0], [0.085, 0.01], [0.1, 0.026], [0.096, 0.03], [0.08, 0.016], [0, 0.014]], 24),
  bigSaucer: lathe([[0, 0.003], [0.12, 0], [0.14, 0.01], [0.17, 0.028], [0.165, 0.032], [0.13, 0.017], [0, 0.015]], 30),
  glass: lathe([[0, 0], [0.098, 0], [0.135, 0.3], [0.127, 0.3], [0.092, 0.016], [0, 0.016]], 28),
  cup: lathe([[0, 0], [0.07, 0], [0.098, 0.022], [0.108, 0.14], [0.101, 0.142], [0.092, 0.03], [0, 0.026]], 28),
  sundae: lathe([[0, 0], [0.06, 0], [0.06, 0.012], [0.018, 0.03], [0.018, 0.09], [0.13, 0.16], [0.122, 0.166], [0.012, 0.1], [0, 0.1]], 28),
};

const CONTAINERS = new Set([geo.plate, geo.bowl, geo.saucer, geo.bigSaucer, geo.glass, geo.cup, geo.sundae, geo.rim, geo.bowlRim, geo.handle]);

// food materials: a little glossy, so sauces and glazes catch the light
const stdCache = new Map();
function food(color, rough = 0.55, extra = null) {
  const key = color + '|' + rough + (extra ? JSON.stringify(extra) : '');
  let m = stdCache.get(key);
  if (!m) {
    const { grain, ...rest } = extra || {};          // grain: 'cut' or 'skin' gives the food a texture (foodTexture)
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, ...rest });
    if (grain) { m.map = foodTexture(grain); m.bumpMap = m.map; m.bumpScale = 0.6; }
    stdCache.set(key, m);
  }
  return m;
}
const ceramic = c => food(c, 0.28, { side: THREE.DoubleSide });
// the same food material with the cut-food texture (chunks of meat, vegetables and fruit)
const grained = m => (typeof m === 'string' ? food(m, 0.55, { grain: 'cut' }) : m.isMeshStandardMaterial && !m.map ? food('#' + m.color.getHexString(), m.roughness, { grain: 'cut' }) : m);
const dblCache = new Map();
function doubleSided(m) { let d = dblCache.get(m.uuid); if (!d) { d = m.clone(); d.side = THREE.DoubleSide; dblCache.set(m.uuid, d); } return d; }
export { food, geo as foodGeo, lighten, darken };
const lighten = (hex, k) => '#' + new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), k).getHexString();
const darken = (hex, k) => '#' + new THREE.Color(hex).lerp(new THREE.Color('#000000'), k).getHexString();

// steam: soft white puffs that rise and fade over a hot dish (animated while it is on screen)
let softTexture = null;
export function softTex() {
  if (softTexture) return softTexture;
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 2, 32, 32, 31); g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.5, 'rgba(255,255,255,0.4)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  softTexture = new THREE.CanvasTexture(c); return softTexture;
}
export function addSteam(root, n = 3, y0 = 0.2, spread = 0.12, strength = 1, rise = 0.45) {
  for (let i = 0; i < n; i++) {
    const m = new THREE.SpriteMaterial({ map: softTex(), transparent: true, opacity: 0, depthWrite: false });
    const s = new THREE.Sprite(m), off = i / n + Math.random() * 0.2;
    const x0 = (Math.random() - 0.5) * spread, z0 = (Math.random() - 0.5) * spread, sp = 0.38 + Math.random() * 0.15;
    s.onBeforeRender = () => {
      const t = (performance.now() / 1000 * sp + off) % 1;
      s.position.set(x0 + Math.sin(t * 6 + i * 2) * 0.03, y0 + t * rise, z0);
      const k = 0.07 + t * 0.18; s.scale.set(k, k * 1.3, 1);
      m.opacity = Math.sin(t * Math.PI) * 0.32 * strength;
    };
    root.add(s);
  }
}

const HOT_FORMS = new Set(['soup', 'stew', 'noodles', 'mound', 'tagine', 'disc', 'pizza', 'stack', 'skewer', 'taco', 'tri', 'sticks']);

export function makeDish(d, scale = 1) {
  const root = buildDish(d, scale);
  root.userData.net = ['dish', d, scale];                       // multiplayer: friends build the same dish
  return root;
}
function buildDish(d, scale) {
  const look = lookFor(d), R = rng(look.seed), id = (d.icon || '').toLowerCase();
  const root = new THREE.Group();
  const add = (g, m, x, y, z, sx, sy, sz, ry = 0, rx = 0, rz = 0) => {
    if (g === geo.shell || g === geo.crest) m = doubleSided(m);      // open shapes are seen from both sides
    if (g === geo.chunk) m = grained(m);                               // chunks of food get the cut-food texture
    const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.rotation.set(rx, ry, rz);
    if (CONTAINERS.has(g) || (g === geo.box && sx > 0.25) || m.transparent) o.userData.container = true;   // eaten food shrinks, these stay
    o.castShadow = true; o.receiveShadow = true; root.add(o); return o;
  };
  const C = look.color;
  const col = food(C, 0.5), light = food(lighten(C, 0.35), 0.6), dark = food(darken(C, 0.3), 0.45);
  const sauce = food(darken(C, 0.12), 0.2);
  const gar = (look.garnish.length ? look.garnish : ['#57a639']).map(c => food(c, 0.5));
  const greens = ['#4f9a3a', '#6cb446', '#3b7f2c'].map(c => food(c, 0.55));
  const herbs = (n, r, y, cx = 0, cz = 0) => { for (let i = 0; i < n; i++) add(geo.lowSphere, greens[i % 3], cx + (R() - 0.5) * r, y, cz + (R() - 0.5) * r, 0.03, 0.005, 0.015, R() * 6, (R() - 0.5) * 0.5); };
  const seeds = (n, r, y, color = '#f3e7c6', cx = 0, cz = 0) => { const m = food(color, 0.5); for (let i = 0; i < n; i++) add(geo.lowSphere, m, cx + (R() - 0.5) * r, y, cz + (R() - 0.5) * r, 0.009, 0.005, 0.006, R() * 6); };
  const chunks = (n, r, y, mats, size = 0.042) => { for (let i = 0; i < n; i++) { const s = size * (0.7 + R() * 0.6); add(geo.chunk, grained(mats[i % mats.length]), (R() - 0.5) * r, y + s * 0.3, (R() - 0.5) * r, s, s * 0.8, s, R() * 6, R() * 6); } };
  const dipSaucer = (x, z, color, rough = 0.2) => { add(geo.saucer, ceramic('#f4f1ea'), x, top - 0.005, z, 1, 1, 1); add(geo.disc, food(color, rough), x, top + 0.012, z, 0.08, 0.004, 0.08); };
  let top = 0.024, hot = HOT_FORMS.has(look.form);

  // ---- drinks
  if (look.container === 'glass' || look.container === 'cup') {
    const cupKind = look.container === 'cup';
    if (look.form === 'scoop') {                                   // ice cream in a dessert glass
      add(geo.sundae, food('#e8f4fb', 0.05, { transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }), 0, 0, 0, 1, 1, 1);
      add(geo.sphere, col, -0.035, 0.19, 0, 0.075, 0.065, 0.075); add(geo.sphere, light, 0.045, 0.2, 0.02, 0.07, 0.06, 0.07);
      add(geo.sphere, food('#c8102e', 0.25), 0.005, 0.27, 0.01, 0.02, 0.02, 0.02);
      add(geo.box, food('#d9a05b', 0.6), 0.06, 0.25, -0.03, 0.02, 0.1, 0.04, 0.3, 0, -0.4);
      root.scale.setScalar(scale); return root;
    }
    if (cupKind) {
      add(geo.bigSaucer, ceramic('#f7f4ee'), 0, 0, 0, 1, 1, 1);
      add(geo.cup, ceramic('#f7f4ee'), 0, 0.012, 0, 1, 1, 1);
      add(geo.handle, ceramic('#f7f4ee'), 0.112, 0.095, 0, 1, 1, 1);
      add(geo.disc, food(darken(C, 0.1), 0.15), 0, 0.135, 0, 0.098, 0.004, 0.098);
      if (/coffee|latte|cappuccino/i.test(d.name) || id === 'coffee') {      // a little foam heart
        const foam = food('#f1e2c8', 0.5);
        add(geo.lowSphere, foam, -0.016, 0.138, 0.01, 0.026, 0.002, 0.026); add(geo.lowSphere, foam, 0.016, 0.138, 0.01, 0.026, 0.002, 0.026);
        add(geo.cone, foam, 0, 0.138, -0.018, 0.033, 0.002, 0.04, 0, 0, 0);
      }
      addSteam(root, 2, 0.16, 0.05, 0.9, 0.3);
      root.userData.drink = 'cup';
      root.scale.setScalar(scale); return root;
    }
    const clear = /water|lemonade|tea|juice/i.test(d.name);
    // the glass from Blender (assets/models/drinkware.glb, tools/blender/make_drinkware.py); the simple one if missing
    const gm = getModel('dw_glass');
    if (gm) { gm.traverse(o => { if (o.isMesh) { o.userData.container = true; o.renderOrder = 2; } }); root.add(gm); }
    else add(geo.glass, food('#e8f4fb', 0.04, { transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }), 0, 0, 0, 1, 1, 1);
    root.userData.drink = 'glass';
    add(geo.cyl, food(C, 0.15, clear ? { transparent: true, opacity: 0.8 } : null), 0, 0.13, 0, 0.112, 0.23, 0.112);
    add(geo.disc, food(lighten(C, 0.15), 0.1), 0, 0.246, 0, 0.118, 0.003, 0.118);
    if (clear) { const ice = food('#ffffff', 0.05, { transparent: true, opacity: 0.55 }); for (let i = 0; i < 3; i++) add(geo.box, ice, (i - 1) * 0.05, 0.235, (R() - 0.5) * 0.06, 0.045, 0.04, 0.045, R(), R() * 0.4); }
    add(geo.cyl, food(R() < 0.5 ? '#e63946' : '#2a9d8f', 0.4), 0.03, 0.27, 0.01, 0.007, 0.32, 0.007, 0, 0, -0.28);
    if (look.garnish.length || /lemon/i.test(d.name)) add(geo.shell, food(look.garnish.includes('#f4e04d') || /lemon/i.test(d.name) ? '#f4e04d' : look.garnish[0], 0.4), -0.12, 0.29, 0, 0.055, 0.01, 0.055, 0, Math.PI / 2, 0);
    root.scale.setScalar(scale); return root;
  }

  // ---- plate, board or bowl
  const rims = ['#2f5d8a', '#b8322a', '#c9a227', '#2e7d5b'];
  if (look.container === 'board') {
    add(geo.box, food('#a8743f', 0.7), 0, 0.025, 0, 0.66, 0.05, 0.38); top = 0.05;
    for (let i = -2; i <= 2; i++) add(geo.box, food('#946234', 0.75), i * 0.13, 0.0505, 0, 0.004, 0.001, 0.37);
  } else if (look.container === 'bowl') {
    const bowlCol = ['#f4f0e8', '#2c3440', '#e8dcc6', '#a83b2c'][look.seed % 4];
    add(geo.bigSaucer, ceramic('#f4f1ea'), 0, 0, 0, 1.75, 1, 1.75);
    add(geo.bowl, ceramic(bowlCol), 0, 0.02, 0, 1, 1, 1);
    add(geo.bowlRim, ceramic(rims[look.seed % 4]), 0, 0.2, 0, 1, 1, 1, 0, Math.PI / 2);
    top = 0.175;
    add(geo.disc, look.form === 'soup' || look.form === 'noodles' ? food(lighten(C, 0.1), 0.15) : sauce, 0, top, 0, 0.228, 0.006, 0.228);
  } else {
    add(geo.plate, ceramic('#f8f6f1'), 0, 0, 0, 1, 1, 1);
    add(geo.rim, ceramic(rims[look.seed % 4]), 0, 0.05, 0, 1, 1, 1, 0, Math.PI / 2);
  }

  // ---- the food
  switch (look.form) {
    case 'soup':
      for (let i = 0; i < 7; i++) add(geo.disc, food(lighten(C, 0.45), 0.1), (R() - 0.5) * 0.3, top + 0.004, (R() - 0.5) * 0.3, 0.008 + R() * 0.014, 0.002, 0.008 + R() * 0.014);
      chunks(5, 0.26, top, gar, 0.03); herbs(5, 0.26, top + 0.012);
      break;
    case 'stew': case 'dip': case 'leafy':
      if (look.form === 'leafy') {
        hot = false;
        const leaf = ['#5aa83c', '#7cc24a', '#3d8a2e', '#8fd05a'].map(c => food(c, 0.6));
        for (let i = 0; i < 18; i++) add(geo.lowSphere, leaf[i % 4], (R() - 0.5) * 0.3, top + 0.02 + R() * 0.05, (R() - 0.5) * 0.3, 0.06, 0.008, 0.035, R() * 6, (R() - 0.5) * 1.2, (R() - 0.5) * 1.2);
        for (let i = 0; i < 5; i++) add(geo.sphere, gar[i % gar.length], (R() - 0.5) * 0.24, top + 0.07, (R() - 0.5) * 0.24, 0.028, 0.022, 0.028);
        seeds(10, 0.24, top + 0.09, '#fff7e0');
      } else if (look.form === 'dip') {
        hot = false;
        add(geo.cyl, col, 0, top + 0.012, 0, 0.215, 0.02, 0.215);
        add(geo.ringSmall, light, 0, top + 0.024, 0, 0.12, 0.12, 0.05, 0, Math.PI / 2);
        add(geo.disc, food('#c9a227', 0.12), 0, top + 0.025, 0, 0.06, 0.003, 0.06);
        for (let i = 0; i < 5; i++) add(geo.sphere, food('#d9b26f', 0.55), (R() - 0.5) * 0.1, top + 0.032, (R() - 0.5) * 0.1, 0.018, 0.016, 0.018);
        seeds(14, 0.3, top + 0.024, '#c2402a'); herbs(3, 0.15, top + 0.03);
      } else {
        if (look.container !== 'bowl') add(geo.disc, sauce, 0, top + 0.006, 0, 0.21, 0.012, 0.21);
        chunks(9, 0.28, top + 0.008, [col, dark, ...gar]);
        if (look.garnish.includes('#fff3e0')) add(geo.ringSmall, food('#fff6e6', 0.3), 0.03, top + 0.03, -0.02, 0.07, 0.07, 0.03, 0, Math.PI / 2);
        herbs(6, 0.24, top + 0.05);
      }
      break;
    case 'noodles':
      if (look.container === 'bowl') {
        for (let i = 0; i < 3; i++) add(geo.noodle, food(lighten(C, 0.55), 0.4), (i - 1) * 0.07, top + 0.012, (R() - 0.5) * 0.08, 1.15, 0.45, 1.15, R() * 6, Math.PI / 2);
        const egg = food('#fbf7ef', 0.35), yolk = food('#f2a516', 0.25);
        add(geo.sphere, egg, 0.11, top + 0.02, 0.06, 0.055, 0.03, 0.04, 0.5); add(geo.sphere, yolk, 0.105, top + 0.042, 0.06, 0.027, 0.012, 0.022, 0.5);
        for (let i = 0; i < 2; i++) add(geo.disc, food(darken(C, 0.35), 0.45), -0.1 + i * 0.05, top + 0.025, 0.08, 0.055, 0.012, 0.055, 0, 0.5, 0.2);
        add(geo.box, food('#1d3324', 0.6), -0.06, top + 0.06, -0.15, 0.11, 0.13, 0.005, 0.2, -0.25);
        for (let i = 0; i < 8; i++) add(geo.ringSmall, food('#6cbf4a', 0.5), (R() - 0.5) * 0.2, top + 0.03, (R() - 0.5) * 0.2, 0.011, 0.011, 0.011, 0, Math.PI / 2);
        seeds(8, 0.2, top + 0.035);
      } else {
        for (let i = 0; i < 4; i++) add(geo.noodle, food(lighten(C, 0.4), 0.45), (R() - 0.5) * 0.06, top + 0.03 + i * 0.012, (R() - 0.5) * 0.06, 1.45, 0.5, 1.45, R() * 6, Math.PI / 2);
        add(geo.cone, sauce, 0, top + 0.06, 0, 0.09, 0.05, 0.09);
        seeds(16, 0.12, top + 0.08, '#fff2c2'); herbs(3, 0.08, top + 0.09);
      }
      break;
    case 'mound':
      add(geo.sphere, col, -0.03, top, 0, 0.17, 0.1, 0.16);
      seeds(18, 0.24, top + 0.06, lighten(C, 0.55));
      chunks(5, 0.2, top + 0.05, gar, 0.032);
      add(geo.disc, sauce, 0.16, top + 0.004, 0.08, 0.07, 0.006, 0.07);
      herbs(5, 0.2, top + 0.09, -0.03);
      break;
    case 'disc': case 'pizza': case 'fold':
      if (look.form === 'pizza') {
        add(geo.disc, food('#e8b04b', 0.6), 0, top + 0.012, 0, 0.215, 0.016, 0.215);
        add(geo.crust, food('#d0893a', 0.65), 0, top + 0.02, 0, 1, 1, 0.8, 0, Math.PI / 2);
        add(geo.disc, food('#c8321e', 0.3), 0, top + 0.021, 0, 0.195, 0.004, 0.195);
        for (let i = 0; i < 9; i++) add(geo.lowSphere, food('#ffe08a', 0.35), (R() - 0.5) * 0.28, top + 0.025, (R() - 0.5) * 0.28, 0.04, 0.008, 0.035, R() * 6);
        for (let i = 0; i < 7; i++) add(geo.disc, gar[i % gar.length], (R() - 0.5) * 0.26, top + 0.03, (R() - 0.5) * 0.26, 0.022, 0.006, 0.022);
        herbs(4, 0.22, top + 0.035);
      } else if (look.form === 'fold') {
        hot = false;
        add(geo.shell, col, 0, top + 0.02, 0, 0.17, 0.2, 0.05, 0, 0, Math.PI / 2);
        add(geo.shell, light, 0.02, top + 0.05, 0.01, 0.15, 0.17, 0.04, 0.3, 0, Math.PI / 2);
        add(geo.ringSmall, food('#4b2e1a', 0.2), 0, top + 0.08, 0, 0.14, 0.1, 0.03, 0, Math.PI / 2);
        for (let i = 0; i < 4; i++) add(geo.sphere, gar[i % gar.length], (R() - 0.5) * 0.2, top + 0.1, (R() - 0.5) * 0.2, 0.025, 0.025, 0.025);
        seeds(20, 0.28, top + 0.1, '#ffffff');
      } else {
        add(geo.disc, col, 0, top + 0.012, 0, 0.23, 0.018, 0.2);
        for (let i = 0; i < 10; i++) add(geo.lowSphere, light, (R() - 0.5) * 0.3, top + 0.022, (R() - 0.5) * 0.26, 0.035, 0.012, 0.03, R() * 6);
        for (let i = 0; i < 9; i++) add(geo.disc, food(darken(C, 0.55), 0.7), (R() - 0.5) * 0.32, top + 0.022, (R() - 0.5) * 0.28, 0.012, 0.003, 0.016, R() * 6);
        herbs(6, 0.26, top + 0.03);
      }
      break;
    case 'tagine':
      add(geo.disc, sauce, 0, top + 0.01, 0, 0.215, 0.02, 0.215);
      add(geo.cone, food('#c0582c', 0.65), 0, top + 0.17, 0, 0.215, 0.3, 0.215);
      add(geo.ringSmall, food('#e0a050', 0.5), 0, top + 0.055, 0, 0.2, 0.2, 0.05, 0, Math.PI / 2);
      add(geo.sphere, food('#e07a4a', 0.5), 0, top + 0.33, 0, 0.035, 0.035, 0.035);
      addSteam(root, 2, top + 0.34, 0.03, 0.8, 0.35); hot = false;
      break;
    case 'tri':
      for (let i = 0; i < 4; i++) add(geo.tetra, i % 2 ? col : light, (i - 1.5) * 0.09, top + 0.045, (R() - 0.5) * 0.08, 0.075, 0.06, 0.075, R() * 3, 0.6, 0.2);
      dipSaucer(0.12, 0.13, gar[0] === undefined ? '#57a639' : look.garnish[0] || '#57a639');
      herbs(3, 0.12, top + 0.03, -0.05, -0.1);
      break;
    case 'pieces':
      if (id === 'macaron') {
        hot = false;
        for (let i = 0; i < 5; i++) { const a = i / 5 * 6.28, x = Math.cos(a) * 0.15, z = Math.sin(a) * 0.15, m = [col, light, ...gar][i % (2 + gar.length)];
          add(geo.disc, m, x, top + 0.012, z, 0.05, 0.02, 0.05); add(geo.disc, food('#fff4e0', 0.4), x, top + 0.027, z, 0.045, 0.012, 0.045); add(geo.disc, m, x, top + 0.042, z, 0.05, 0.02, 0.05); }
      } else if (id === 'mochi') {
        hot = false;
        for (let i = 0; i < 5; i++) { const a = i / 5 * 6.28; add(geo.sphere, [col, light, ...gar][i % (2 + gar.length)], Math.cos(a) * 0.14, top + 0.035, Math.sin(a) * 0.14, 0.06, 0.045, 0.06); }
        seeds(20, 0.3, top + 0.08, '#ffffff');
      } else {
        // dumplings: pale dough with a pleated crest, golden bottoms, soy sauce and spring onion on the side
        const dough = food(lighten(C, 0.5), 0.5), crest = food(lighten(C, 0.62), 0.5), fried = food(darken(lighten(C, 0.3), 0.25), 0.55);
        for (let i = 0; i < 5; i++) {
          const a = i / 5 * 6.28 + 0.3, x = Math.cos(a) * 0.13 - 0.03, z = Math.sin(a) * 0.12, ry = -a;
          add(geo.disc, fried, x, top + 0.005, z, 0.07, 0.006, 0.05, ry);
          add(geo.sphere, dough, x, top + 0.028, z, 0.078, 0.042, 0.056, ry);
          add(geo.crest, crest, x, top + 0.04, z, 1.25, 0.95, 0.9, ry);
        }
        dipSaucer(0.19, 0.16, '#3b2314', 0.12);
        for (let i = 0; i < 6; i++) add(geo.ringSmall, food('#6cbf4a', 0.5), -0.03 + (R() - 0.5) * 0.1, top + 0.07, (R() - 0.5) * 0.1, 0.012, 0.012, 0.012, 0, Math.PI / 2);
        seeds(10, 0.18, top + 0.07, '#f3e7c6');
      }
      break;
    case 'sticks': {
      const gold = id === 'churro' ? food(C, 0.6) : food(lighten(C, 0.1), 0.55);
      for (let i = 0; i < 11; i++) add(id === 'churro' ? geo.tri : geo.box, gold, (R() - 0.5) * 0.18 - 0.04, top + 0.02 + R() * 0.04, (R() - 0.5) * 0.16, 0.026, id === 'churro' ? 0.22 : 0.026, id === 'churro' ? 0.026 : 0.22, R() * 6, id === 'churro' ? Math.PI / 2 : 0.1, (R() - 0.5) * 0.3);
      if (id === 'churro') { seeds(20, 0.24, top + 0.05, '#fff7e8'); dipSaucer(0.16, 0.14, '#4b2e1a'); hot = false; }
      else dipSaucer(0.16, 0.14, '#c8321e');
      break;
    }
    case 'rolls':
      if (look.container === 'board') {
        const nori = food('#1d3324', 0.6), rice = food('#f7f3e8', 0.7);
        for (let i = 0; i < 6; i++) {
          const x = -0.2 + (i % 3) * 0.075, z = i < 3 ? -0.05 : 0.05;
          add(geo.cyl, nori, x, top + 0.03, z, 0.034, 0.06, 0.034); add(geo.cyl, rice, x, top + 0.061, z, 0.028, 0.004, 0.028);
          add(geo.cyl, gar[i % gar.length], x, top + 0.064, z, 0.012, 0.004, 0.012);
        }
        for (let i = 0; i < 2; i++) { add(geo.sphere, rice, 0.08 + i * 0.1, top + 0.022, 0, 0.042, 0.022, 0.025); add(geo.box, col, 0.08 + i * 0.1, top + 0.045, 0, 0.1, 0.014, 0.052, 0, 0, 0.05); }
        add(geo.sphere, food('#8bc34a', 0.6), 0.26, top + 0.015, 0.1, 0.025, 0.018, 0.022);
        for (let i = 0; i < 3; i++) add(geo.lowSphere, food('#f4b6b0', 0.5), 0.25, top + 0.008 + i * 0.004, -0.09, 0.035, 0.004, 0.025, i);
        hot = false;
      } else {
        for (let i = 0; i < 2; i++) {
          const z = (i - 0.5) * 0.13;
          add(geo.cyl, light, 0, top + 0.045, z, 0.048, 0.28, 0.048, 0.15, 0, Math.PI / 2);
          add(geo.cyl, col, 0.142, top + 0.045, z + 0.02, 0.036, 0.004, 0.036, 0.15, 0, Math.PI / 2);
        }
        dipSaucer(-0.15, 0.15, gar[0] ? look.garnish[0] : '#c8321e', 0.3);
        herbs(4, 0.18, top + 0.1);
      }
      break;
    case 'skewer':
      for (let k = 0; k < 2; k++) {
        const z = k ? 0.06 : -0.06;
        add(geo.cyl, food('#7a5230', 0.7), 0, top + 0.045, z, 0.006, 0.52, 0.006, 0, 0, Math.PI / 2);
        for (let i = 0; i < 5; i++) { const s = 0.04 + R() * 0.01; add(geo.chunk, i % 2 ? col : (i % 4 ? dark : gar[0]), (i - 2) * 0.075, top + 0.045, z, s, s * 0.9, s, R() * 6, R() * 6); }
      }
      add(geo.shell, food('#f4e04d', 0.4), 0.17, top + 0.02, 0.15, 0.05, 0.035, 0.05, 0.5, 0, 0);
      herbs(4, 0.3, top + 0.01);
      break;
    case 'wedge': {
      hot = false;
      const cream = food('#fff6e6', 0.4);
      add(geo.tri, col, 0, top + 0.03, 0, 0.17, 0.05, 0.17, 0.3);
      add(geo.tri, cream, 0, top + 0.064, 0, 0.17, 0.018, 0.17, 0.3);
      add(geo.tri, id === 'tiramisu' ? food('#5a3a22', 0.8) : light, 0, top + 0.094, 0, 0.17, 0.04, 0.17, 0.3);
      add(geo.sphere, cream, 0.03, top + 0.13, 0, 0.03, 0.025, 0.03);
      add(geo.sphere, gar[0] || food('#c9184a', 0.3), 0.03, top + 0.16, 0, 0.022, 0.022, 0.022);
      herbs(2, 0.03, top + 0.165, 0.045, 0);
      add(geo.ringSmall, food('#c9184a', 0.2), -0.12, top + 0.004, 0.12, 0.05, 0.05, 0.02, 0, Math.PI / 2);
      break;
    }
    case 'stack':
      add(geo.cyl, food('#d9a05b', 0.6), 0, top + 0.02, 0, 0.13, 0.035, 0.13);
      add(geo.cyl, food('#5a3420', 0.75), 0, top + 0.055, 0, 0.138, 0.035, 0.138);
      add(geo.box, food('#ffc93c', 0.35), 0, top + 0.077, 0, 0.2, 0.008, 0.2, 0.78, 0.04);
      add(geo.cyl, food('#c8321e', 0.35), 0.02, top + 0.088, 0, 0.11, 0.012, 0.11);
      for (let i = 0; i < 7; i++) { const a = i / 7 * 6.28; add(geo.lowSphere, greens[i % 3], Math.cos(a) * 0.11, top + 0.098, Math.sin(a) * 0.11, 0.05, 0.007, 0.035, -a, 0.2); }
      add(geo.sphere, food('#d48f45', 0.5), 0, top + 0.105, 0, 0.135, 0.075, 0.135);
      seeds(16, 0.14, top + 0.17);
      for (let i = 0; i < 5; i++) add(geo.box, food('#f2c14e', 0.55), 0.18 + (R() - 0.5) * 0.06, top + 0.015, (R() - 0.5) * 0.18, 0.02, 0.02, 0.13, R() * 6);
      break;
    case 'loaf':
      if (id === 'croissant') add(geo.croissant, col, 0, top + 0.04, 0, 1, 1, 0.75, 0.3, Math.PI / 2);
      else {
        add(geo.sphere, col, 0, top + 0.05, 0, 0.21, 0.09, 0.12);
        for (let i = 0; i < 3; i++) add(geo.box, light, (i - 1) * 0.09, top + 0.13, 0, 0.012, 0.006, 0.1, 0.5);
      }
      add(geo.box, food('#ffd166', 0.3), 0.16, top + 0.012, 0.13, 0.06, 0.025, 0.04, 0.4);
      hot = false;
      break;
    case 'taco':
      for (let k = 0; k < 2; k++) {
        const z = (k - 0.5) * 0.16;
        add(geo.shell, col, 0, top + 0.09, z, 0.09, 0.26, 0.09, 0, -Math.PI / 2, Math.PI / 2);     // a U-shaped shell, open at the top
        for (let i = 0; i < 5; i++) add(geo.chunk, i % 2 ? dark : gar[i % gar.length], (i - 2) * 0.04, top + 0.13, z, 0.022, 0.018, 0.022, R() * 6);
        for (let i = 0; i < 4; i++) add(geo.lowSphere, greens[i % 3], (R() - 0.5) * 0.18, top + 0.15, z + (R() - 0.5) * 0.04, 0.03, 0.006, 0.01, R() * 6);
      }
      add(geo.shell, food('#7cb342', 0.4), 0.18, top + 0.02, 0.15, 0.045, 0.035, 0.045, 0.8);
      break;
    default:
      add(geo.disc, sauce, 0, top + 0.006, 0, 0.2, 0.012, 0.2);
      add(geo.sphere, col, 0, top + 0.02, 0, 0.16, 0.06, 0.16);
      herbs(5, 0.2, top + 0.07);
  }
  if (hot) addSteam(root, 3, top + 0.1, 0.16);
  root.scale.setScalar(scale);
  return root;
}

// a pot or a pan of food on a station while it cooks (data-driven colour)
export function makeRaw(d) {
  const look = lookFor(d), root = new THREE.Group(), R = rng(look.seed);
  const g = look.garnish.length ? look.garnish : [look.color];
  for (let i = 0; i < 7; i++) {
    const s = i < 3 ? 0.06 : 0.045;
    const m = new THREE.Mesh(geo.chunk, food(i % 2 ? look.color : g[i % g.length], 0.55, { grain: 'cut' }));
    m.scale.set(s, s * 0.8, s); m.rotation.set(R() * 6, R() * 6, 0);
    m.position.set((R() - 0.5) * 0.22, 0.035, (R() - 0.5) * 0.14); m.castShadow = true; root.add(m);
  }
  root.userData.net = ['raw', d];
  return root;
}
