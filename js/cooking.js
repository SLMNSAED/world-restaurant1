// What you see on a station while a dish is being made: a cooking "rig" per station. The cookware is made in Blender
// (tools/blender/make_cookware.py -> assets/models/cookware.glb); simple shapes are used if that file is missing.
//   prep (Chop): board, knife rocking on its tip in the chef's hand, the ingredient turns into pieces
//   prep (Mix): bowl and whisk
//   stove (Boil): pot with bubbling liquid, blue gas flame, steam, a ladle stirring
//   fryer (Fry): oil vat and basket, oil bubbles and sparks, the food goes golden; the chef shakes the basket
//   grill (Grill): flames, the food gets grill marks and is flipped with a spatula half way
//   oven (Bake): tray on glowing elements, the dough rises and browns
//   drinks (Pour / Fridge): a glass that fills, with a stream while you pour
// The chef's hands only show in the close-up camera (s.focus). update(dt, s) gets
// s = { phase, prog (0..1), active (being worked now), burn (0..1), focus (the chef is at this station, close-up) }.
import * as THREE from './vendor/three.module.min.js';
import { lookFor, addSteam, softTex, foodGeo as geo, lighten, foodTexture } from './food.js';
import { getModel } from './models.js';
import { ticketTexture, orderLite } from './world.js';

const metal = new THREE.MeshStandardMaterial({ color: '#d3d9de', roughness: 0.3, metalness: 0.25, side: THREE.DoubleSide });
const darkMetal = new THREE.MeshStandardMaterial({ color: '#4a4e53', roughness: 0.5, metalness: 0.2 });
const wood = new THREE.MeshStandardMaterial({ color: '#b3814e', roughness: 0.75 });
const bubbleGeo = new THREE.SphereGeometry(1, 8, 6);
const flameGeo = new THREE.ConeGeometry(1, 1, 7);

function own(color, rough = 0.55) { return new THREE.MeshStandardMaterial({ color, roughness: rough }); }
function mesh(g, m, x, y, z, sx, sy, sz, parent) { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.castShadow = true; parent.add(o); return o; }
// a Blender part, or the fallback shape
function part(name, parent, fallback) {
  let o = getModel(name);
  if (!o) { o = new THREE.Group(); if (fallback) fallback(o); }
  o.traverse(m => { if (m.isMesh) m.castShadow = true; });
  parent.add(o); return o;
}
function hand(parent, x, y, z, ry = 0) {
  const h = part('ck_hand', parent, g => { mesh(geo.sphere, own('#e0ac69'), 0, 0.02, 0.02, 0.045, 0.03, 0.05, g); mesh(geo.cyl, own('#f4f4f2'), 0, 0.09, 0.2, 0.045, 0.25, 0.045, g).rotation.x = 1.2; });
  h.position.set(x, y, z); h.rotation.y = ry; h.scale.setScalar(0.72); h.visible = false; return h;
}

function sparks(parent, n, color, y0) {
  const list = [];
  for (let i = 0; i < n; i++) {
    const m = new THREE.SpriteMaterial({ map: softTex(), color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const s = new THREE.Sprite(m); s.scale.setScalar(0.03); parent.add(s);
    list.push({ s, m, t: Math.random(), vx: 0, vy: 0, vz: 0, y0 });
  }
  return list;
}
function stepSparks(list, dt, on, spread, speed) {
  for (const p of list) {
    p.t += dt * speed;
    if (p.t >= 1) { p.t = 0; p.s.position.set((Math.random() - 0.5) * spread, p.y0, (Math.random() - 0.5) * spread); p.vx = (Math.random() - 0.5) * 0.6; p.vy = 0.6 + Math.random() * 0.6; p.vz = (Math.random() - 0.5) * 0.6; }
    p.s.position.x += p.vx * dt; p.s.position.z += p.vz * dt; p.s.position.y += p.vy * dt; p.vy -= 2.5 * dt;
    p.m.opacity = on ? Math.sin(p.t * Math.PI) * 0.9 : 0;
  }
}
function bubbles(parent, n, mat, y, r) {
  const list = [];
  for (let i = 0; i < n; i++) { const b = mesh(bubbleGeo, mat, 0, y, 0, 0.001, 0.001, 0.001, parent); list.push({ b, t: Math.random(), r }); }
  return list;
}
function stepBubbles(list, dt, rate, size) {
  for (const q of list) {
    q.t += dt * rate * (0.6 + Math.random() * 0.8);
    if (q.t >= 1) { q.t = 0; const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * q.r; q.b.position.x = Math.cos(a) * d; q.b.position.z = Math.sin(a) * d; }
    q.b.scale.setScalar(Math.max(0.0005, (q.t < 0.85 ? q.t / 0.85 : 0) * size));
  }
}
function pieces(parent, dish, n, area, y, size = 0.05) {
  const look = lookFor(dish), cols = [look.color, ...(look.garnish.length ? look.garnish : [lighten(look.color, 0.3)])];
  const list = [];
  for (let i = 0; i < n; i++) {
    const raw = new THREE.Color(lighten(cols[i % cols.length], 0.25));
    const m = own('#' + raw.getHexString(), 0.45); m.map = foodTexture('cut'); m.bumpMap = m.map; m.bumpScale = 0.6;   // a cut piece, not a stone
    const s = size * (0.75 + Math.random() * 0.5);
    const o = mesh(geo.chunk, m, (Math.random() - 0.5) * area, y, (Math.random() - 0.5) * area * 0.7, s, s * 0.8, s, parent);
    o.rotation.set(Math.random() * 6, Math.random() * 6, 0);
    list.push({ o, m, raw, base: o.position.clone(), ph: Math.random() * 6 });
  }
  return list;
}
const BROWN = new THREE.Color('#8a4b1c'), CHAR = new THREE.Color('#1c130d');
function brown(list, k, burn) { for (const p of list) { p.m.color.copy(p.raw).lerp(BROWN, k * 0.6); if (burn > 0) p.m.color.lerp(CHAR, burn * 0.85); } }

export function makeCookRig(stationId, dish, step, order = null) {
  const rig = makeRig(stationId, dish, step);
  // multiplayer: friends build the same rig and play it with the numbers the host sends
  rig.group.userData.net = ['rig', stationId, dish, step, order ? orderLite(order) : null];
  if (!order) return rig;
  // the close-up: the order ticket held up in the left hand, so you can read what you are making
  const tex = ticketTexture(order), tk = new THREE.Group();
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.16), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  tk.add(paper);
  // (no extra hand: the chef has two hands, both busy cooking; the ticket stands in a little clip beside the work)
  // the ticket is laid down flat on the counter, in the free space beside the work, at every station
  const SPOT = { prep: [-0.4, 0.16], stove: [-0.42, 0.2], fryer: [-0.42, 0.2], grill: [-0.44, 0.2], oven: [-0.44, 0.22], drinks: [-0.36, 0.18] };
  const [sx, sz] = SPOT[stationId] || [-0.42, 0.2];
  tk.position.set(sx - rig.group.position.x, 0.004 - rig.group.position.y, sz - rig.group.position.z);
  tk.rotation.set(-Math.PI / 2, 0, 0.25);
  rig.group.add(tk);
  const inner = rig.update;
  return {
    group: rig.group,
    update: (dt, s) => { inner(dt, s); },
    dispose: () => { tex.dispose(); paper.material.dispose(); paper.geometry.dispose(); },
  };
}

function makeRig(stationId, dish, step) {
  const g = new THREE.Group(), look = lookFor(dish);
  let t = 0, update;

  if (stationId === 'prep' && step === 'Mix') {
    part('ck_bowl', g, o => mesh(new THREE.CylinderGeometry(0.17, 0.09, 0.13, 24, 1, true), metal, 0, 0.065, 0, 1, 1, 1, o));
    const batter = mesh(geo.disc, own(lighten(look.color, 0.35), 0.3), 0, 0.085, 0, 0.135, 0.01, 0.135, g);
    const swirl = mesh(geo.ringSmall, own(lighten(look.color, 0.55), 0.3), 0, 0.092, 0, 0.07, 0.07, 0.02, g); swirl.rotation.x = Math.PI / 2;
    const whisk = new THREE.Group(); whisk.position.set(0, 0.06, 0); g.add(whisk);
    part('ck_whisk', whisk, o => mesh(geo.cyl, darkMetal, 0, 0.18, 0, 0.012, 0.25, 0.012, o));
    const h1 = hand(whisk, 0, 0.22, 0.0, 0.3), h2 = hand(g, -0.17, 0.11, 0.06, -0.55);
    update = (dt, s) => {
      if (s.active) t += dt;
      whisk.position.x = Math.cos(t * 10) * 0.05; whisk.position.z = Math.sin(t * 10) * 0.04; whisk.rotation.z = Math.cos(t * 10) * 0.25;
      swirl.rotation.z = t * 6; swirl.visible = s.active;
      batter.material.color.set(lighten(look.color, 0.35 - s.prog * 0.3));
      h1.visible = h2.visible = s.focus;
    };
  } else if (stationId === 'prep') {
    part('ck_board', g, o => mesh(geo.box, wood, 0, 0.012, 0, 0.5, 0.024, 0.32, o));
    const wholeMat = own(look.garnish[0] || look.color, 0.4); wholeMat.map = foodTexture('skin'); wholeMat.bumpMap = wholeMat.map; wholeMat.bumpScale = 0.4;
    const whole = mesh(geo.sphere, wholeMat, -0.12, 0.085, 0, 0.07, 0.06, 0.065, g);
    // a little green stalk on top, so it reads as a vegetable
    mesh(geo.cyl, own('#4f7a2a', 0.6), 0, 1.05, 0, 0.12, 0.25, 0.12, whole);
    const cut = pieces(g, dish, 16, 0.16, 0.042, 0.026);
    cut.forEach(p => { p.base.x = 0.02 + Math.abs(p.base.x); p.o.position.copy(p.base); p.o.visible = false; });
    const knife = new THREE.Group(); g.add(knife);
    part('ck_knife', knife, o => mesh(geo.box, metal, 0.11, 0.025, 0, 0.2, 0.05, 0.004, o));
    const h1 = hand(knife, 0.29, 0.035, 0.0, 0.5), h2 = hand(g, -0.16, 0.1, 0.035, -0.55);   // arms come from the front, left and right
    update = (dt, s) => {
      if (s.active) t += dt;
      // the knife rocks on its tip: the handle goes up and down, and slowly moves across the ingredient
      knife.position.set(-0.07 + ((t * 0.35) % 1) * 0.06, 0.025, 0.02);
      knife.rotation.set(0, 0.25, s.active ? Math.abs(Math.sin(t * 15)) * 0.45 : 0.3);
      const n = s.phase === 'done' ? cut.length : Math.floor(s.prog * cut.length);
      cut.forEach((p, i) => { p.o.visible = i < n; });
      const left = Math.max(0.12, 1 - s.prog); whole.scale.set(0.07 * left, 0.06 * Math.min(1, left + 0.25), 0.065);
      whole.visible = s.phase !== 'done';
      h1.visible = h2.visible = s.focus; h2.visible = s.focus && whole.visible;
    };
  } else if (stationId === 'stove') {
    part('ck_pot', g, o => mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.22, 24, 1, true), metal, 0, 0.11, 0, 1, 1, 1, o));
    const liquid = mesh(geo.disc, own(lighten(look.color, 0.2), 0.15), 0, 0.17, 0, 0.185, 0.004, 0.185, g);
    const food = pieces(g, dish, 6, 0.2, 0.17, 0.04);
    const bub = bubbles(g, 12, own('#ffffff', 0.1), 0.175, 0.15);
    const flames = [];
    for (let i = 0; i < 12; i++) { const a = i / 12 * 6.28; flames.push(mesh(flameGeo, new THREE.MeshBasicMaterial({ color: '#3d7dff', transparent: true, opacity: 0.85 }), Math.cos(a) * 0.13, -0.005, Math.sin(a) * 0.13, 0.015, 0.04, 0.015, g)); }
    const ladle = new THREE.Group(); g.add(ladle);
    part('ck_ladle', ladle, o => mesh(geo.cyl, metal, 0, 0.17, 0.06, 0.008, 0.34, 0.008, o));
    const h1 = hand(ladle, 0, 0.33, 0.12, 0);
    addSteam(g, 4, 0.25, 0.14, 1.2, 0.6);
    update = (dt, s) => {
      t += dt; const boiling = s.phase === 'cooking' || s.phase === 'done';
      stepBubbles(bub, dt, boiling ? 2.2 : 0, 0.018);
      food.forEach(p => { p.o.position.y = 0.165 + Math.sin(t * 5 + p.ph) * 0.012; p.o.rotation.y += dt * 0.6; });
      flames.forEach((f, i) => { f.scale.y = 0.03 + Math.abs(Math.sin(t * 20 + i)) * 0.03; f.visible = s.phase !== 'done' || s.burn > 0; });
      brown(food, s.prog * 0.4, s.burn);
      liquid.material.color.set(lighten(look.color, 0.2 - s.prog * 0.15)); if (s.burn > 0) liquid.material.color.lerp(CHAR, s.burn * 0.7);
      // the ladle stirs while the chef watches; otherwise it rests in the pot
      const stir = s.focus && s.phase === 'cooking';
      ladle.position.set(stir ? Math.cos(t * 3) * 0.08 : 0.1, 0.15, stir ? Math.sin(t * 3) * 0.06 : 0);
      ladle.rotation.set(0, stir ? -t * 3 : 0.4, 0);
      h1.visible = stir;
    };
  } else if (stationId === 'fryer') {
    g.position.y = -0.07;                                   // down into the fryer's well
    part('ck_vat', g, o => mesh(geo.box, metal, 0, 0.06, 0, 0.44, 0.12, 0.3, o));
    const oil = mesh(geo.box, own('#e9b23a', 0.08), 0, 0.121, 0, 0.42, 0.004, 0.28, g);
    const basket = new THREE.Group(); g.add(basket);
    part('ck_basket', basket, o => { for (const [x, z, sx, sz] of [[0, 0.1, 0.34, 0.01], [0, -0.1, 0.34, 0.01], [0.17, 0, 0.01, 0.2], [-0.17, 0, 0.01, 0.2]]) mesh(geo.box, metal, x, 0.05, z, sx, 0.09, sz, o); });
    const food = pieces(basket, dish, 8, 0.24, 0.05, 0.042);
    const h1 = hand(basket, 0, 0.24, 0.38, 0);
    const bub = bubbles(g, 16, own('#fff1b8', 0.1), 0.124, 0.17);
    const sp = sparks(g, 10, '#ffd27a', 0.13);
    update = (dt, s) => {
      t += dt; const frying = s.phase === 'cooking';
      basket.position.y = frying ? 0.06 + Math.sin(t * 3) * 0.008 : 0.12;
      basket.position.x = s.focus && frying ? Math.sin(t * 9) * 0.012 : 0;        // the chef shakes the basket
      stepBubbles(bub, dt, frying ? 3.5 : s.phase === 'done' ? 0.6 : 0, 0.012);
      stepSparks(sp, dt, frying, 0.3, 1.6);
      brown(food, Math.min(1, s.prog * 1.1), s.burn);
      oil.material.color.set(s.burn > 0.3 ? '#7a5a1c' : '#e9b23a');
      h1.visible = s.focus;
    };
  } else if (stationId === 'grill') {
    const flames = [];
    for (let i = 0; i < 9; i++) flames.push(mesh(flameGeo, new THREE.MeshBasicMaterial({ color: i % 2 ? '#ffb020' : '#ff6a1a', transparent: true, opacity: 0.8 }), (Math.random() - 0.5) * 0.32, 0.03, (Math.random() - 0.5) * 0.2, 0.025, 0.07, 0.025, g));
    const food = pieces(g, dish, 5, 0.3, 0.07, 0.055);
    food.forEach(p => { p.o.scale.y *= 0.6; p.o.rotation.set(0, Math.random() * 6, 0); });
    const marks = new THREE.MeshBasicMaterial({ color: '#2a170b', transparent: true, opacity: 0 });
    food.forEach(p => { for (let k = -1; k <= 1; k++) { const m = new THREE.Mesh(geo.box, marks); m.scale.set(1.6, 0.06, 0.18); m.position.set(0, 0.55, k * 0.5); p.o.add(m); } });
    const sp = sparks(g, 8, '#ff9a3c', 0.05);
    const spat = new THREE.Group(); g.add(spat);
    part('ck_spatula', spat, o => mesh(geo.box, metal, 0, 0.002, 0, 0.1, 0.004, 0.11, o));
    const h1 = hand(spat, 0, 0.11, 0.24, 0);
    let flipped = false, flipT = 0;
    update = (dt, s) => {
      t += dt; const on = s.phase === 'cooking' || s.burn > 0;
      flames.forEach((f, i) => { f.visible = on; f.scale.y = 0.05 + Math.abs(Math.sin(t * 13 + i * 1.7)) * 0.07; f.position.y = 0.03 + f.scale.y * 0.4; });
      stepSparks(sp, dt, on, 0.3, 1.2);
      marks.opacity = Math.min(0.85, s.prog * 1.4);
      brown(food, s.prog, s.burn);
      if (!flipped && s.prog > 0.5) { flipped = true; flipT = 0; }
      if (flipped && flipT < 1) { flipT = Math.min(1, flipT + dt * 2); food.forEach(p => { p.o.rotation.x = flipT * Math.PI; p.o.position.y = p.base.y + Math.sin(flipT * Math.PI) * 0.12; }); }
      // the spatula slides under the food for the flip, then rests on the side
      const flipping = flipped && flipT < 1;
      spat.position.set(flipping ? 0 : 0.27, flipping ? 0.06 + Math.sin(flipT * Math.PI) * 0.1 : 0.06, flipping ? 0.02 : 0.08);
      spat.rotation.set(flipping ? -flipT * 1.2 : 0, 0, 0);
      h1.visible = s.focus && flipping;
    };
  } else if (stationId === 'oven') {
    // baking happens INSIDE the oven (asked for by the owner): the glass door drops open, the tray slides in on the
    // runners, the door shuts and the fire glows through the glass while the dough rises and browns; when it is
    // ready the door opens and the tray comes half out. The rig sits down in the chamber (kitchen.glb st_oven):
    // its origin is 0.55 below the worktop holder, i.e. 0.5 above the floor.
    g.position.y = -0.55;
    const HEARTH = -0.262, IN_Z = -0.14, OUT_Z = 0.78, HALF_Z = 0.3, DOOR_Y = -0.3, DOOR_Z = 0.42;
    const pan = new THREE.Group(); g.add(pan);
    part('ck_tray', pan, o => mesh(geo.box, darkMetal, 0, 0.005, 0, 0.42, 0.01, 0.3, o));
    const doughCol = new THREE.Color(lighten(look.color, 0.45));
    const dough = [];
    for (let i = 0; i < 2; i++) { const m = own('#' + doughCol.getHexString(), 0.6); dough.push({ o: mesh(geo.sphere, m, (i - 0.5) * 0.19, 0.03, 0, 0.08, 0.03, 0.08, pan), m }); }
    const els = [];                                          // heating elements glowing on the hearth, under the tray
    for (let i = -1; i <= 1; i++) els.push(mesh(geo.box, new THREE.MeshBasicMaterial({ color: '#ff4a1a' }), 0, HEARTH + 0.004, IN_Z + i * 0.09, 0.6, 0.006, 0.014, g));
    const glow = new THREE.SpriteMaterial({ map: softTex(), color: '#ff7a2a', transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending });
    const halo = new THREE.Sprite(glow); halo.scale.set(0.8, 0.45, 1); halo.position.set(0, -0.12, -0.12); g.add(halo);
    const door = part('ck_ovendoor', g, o => {
      mesh(geo.box, darkMetal, 0, 0.3, 0, 0.84, 0.6, 0.03, o);
    });
    door.position.set(0, DOOR_Y, DOOR_Z);
    const smooth = k => k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k);
    let doneT = 0;
    update = (dt, s) => {
      t += dt;
      // the door: 0 shut, 1 fully open (lying flat, top toward the cook)
      let open, z;
      if (s.phase === 'cooking') {
        open = t < 0.45 ? smooth(t / 0.45) : t < 1.15 ? 1 : 1 - smooth((t - 1.15) / 0.45);
        z = OUT_Z + (IN_Z - OUT_Z) * smooth((t - 0.35) / 0.75);
        doneT = 0;
      } else {                                               // done: the door opens and the tray slides half out
        doneT += dt;
        open = smooth(doneT / 0.45);
        z = IN_Z + (HALF_Z - IN_Z) * smooth((doneT - 0.3) / 0.6);
      }
      door.rotation.x = open * 1.5;
      pan.position.set(0, HEARTH + 0.012, z);
      const on = s.phase === 'cooking' && t > 0.9;
      els.forEach((e, i) => e.material.color.setHSL(0.03, 1, on ? 0.45 + Math.sin(t * 3 + i) * 0.06 : 0.2));
      glow.opacity = on ? 0.45 + Math.sin(t * 3) * 0.12 : 0.12;
      const rise = 0.03 + Math.min(1, s.prog) * 0.045;
      dough.forEach(d => { d.o.scale.y = rise; d.o.position.y = 0.03 + rise * 0.5; d.m.color.copy(doughCol).lerp(BROWN, Math.min(1, s.prog) * 0.55); if (s.burn > 0) d.m.color.lerp(CHAR, s.burn * 0.85); });
    };
  } else {
    g.position.x = 0.22;                                     // fully on the worktop
    part('ck_glass', g, o => mesh(new THREE.CylinderGeometry(0.135, 0.098, 0.3, 24, 1, true), new THREE.MeshStandardMaterial({ color: '#e8f4fb', transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }), 0, 0.15, 0, 1, 1, 1, o));
    const liquid = mesh(geo.cyl, own(look.color, 0.15), 0, 0.02, 0, 0.11, 0.001, 0.11, g);
    const stream = mesh(geo.cyl, new THREE.MeshStandardMaterial({ color: look.color, roughness: 0.1, transparent: true, opacity: 0.85 }), 0, 0.42, 0, 0.012, 0.5, 0.012, g);
    const h1 = hand(g, 0.13, 0.12, 0.03, -0.9);
    update = (dt, s) => {
      t += dt;
      const h = Math.max(0.002, Math.min(1, s.phase === 'done' ? 1 : s.prog) * 0.22);
      liquid.scale.y = h; liquid.position.y = 0.018 + h / 2;
      liquid.scale.x = liquid.scale.z = 0.1 + h * 0.12;              // the glass is wider at the top
      stream.visible = s.active && s.phase !== 'done';
      stream.scale.x = stream.scale.z = 0.011 + Math.sin(t * 30) * 0.002;
      stream.scale.y = 0.66 - h; stream.position.y = 0.018 + h + stream.scale.y / 2;
      h1.visible = s.focus && s.phase !== 'done';
    };
  }
  return { group: g, update };
}
