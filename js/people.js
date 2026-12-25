// People made from the Blender body parts in assets/models/people.glb (tools/blender/make_people.py).
// The parts hang on joints (hips, knees, shoulders, elbows, neck), so the walk, sit, carry, chop and eat
// movements are done here in code. Colours, hair, body shape and size vary per person.
import * as THREE from './vendor/three.module.min.js';
import { getModel, hasModel, tinted } from './models.js';

export const peopleReady = () => hasModel('p_head') && hasModel('p_torso_m');

const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const chance = p => Math.random() < p;

export const PALETTE = {
  skin: ['#f6d7c3', '#eec1a0', '#e0ac69', '#c68642', '#a8693f', '#8d5524', '#6b4226', '#f1c27d'],
  hair: ['#1b1512', '#2b1d14', '#3b2a1a', '#5a3b22', '#7a4b28', '#b0772f', '#d9b36c', '#8c2f1c'],
  grey: ['#9e9e9e', '#c8c8c8', '#e6e3dc', '#7d7d7d'],
  shirt: ['#3a6ea5', '#c0392b', '#27ae60', '#8e44ad', '#f39c12', '#16a085', '#e67e22', '#2c3e50', '#d35400', '#f4d03f',
    '#e8e1d5', '#ff8fa3', '#5dade2', '#7f8c8d', '#a04000', '#1abc9c', '#6c3483'],
  pants: ['#2d2d3a', '#4a3b2a', '#30475e', '#555555', '#1f3a5f', '#6b5b4b', '#2e4a3a', '#8a7f72', '#3d3d3d'],
  skirt: ['#7b2d3b', '#2f3e6b', '#4a6b3a', '#9c6b3c', '#2d2d3a', '#b5838d'],
  shoe: ['#2b2420', '#1a1a1a', '#5a3b24', '#e8e8e8', '#7a1f1f', '#2f4858'],
  cap: ['#c0392b', '#1f4e8c', '#2f6f4e', '#111111', '#f39c12'],
};

// a random guest: man or woman, child, adult or elder, slim or big, with their own clothes and hair
export function randomLook() {
  const female = chance(0.5);
  const age = chance(0.08) ? 'kid' : chance(0.16) ? 'elder' : 'adult';
  const look = {
    torso: female ? (chance(0.8) ? 'f' : 'big') : (chance(0.72) ? 'm' : 'big'),
    height: age === 'kid' ? rand(0.66, 0.74) : female ? rand(0.92, 1.0) : rand(0.97, 1.06),
    skin: pick(PALETTE.skin),
    hairColor: age === 'elder' ? pick(PALETTE.grey) : pick(PALETTE.hair),
    shirt: pick(PALETTE.shirt), pants: pick(PALETTE.pants), shoe: pick(PALETTE.shoe),
    sleeves: chance(0.5),
  };
  if (age === 'kid') look.torso = female ? 'f' : 'm';
  if (female) {
    look.hair = pick(['long', 'long', 'bun', 'ponytail', 'curly', 'short']);
    if (chance(0.45)) { look.skirt = true; look.pants = pick(PALETTE.skirt); }
  } else {
    look.hair = age === 'elder' && chance(0.5) ? pick(['side', 'none']) : pick(['short', 'short', 'spiky', 'curly', 'side']);
    if (age !== 'kid' && chance(0.22)) look.beard = true;
    else if (age !== 'kid' && chance(0.18)) look.moustache = true;
  }
  if (chance(age === 'elder' ? 0.45 : 0.14)) look.glasses = true;
  if (!look.skirt && chance(age === 'kid' ? 0.25 : 0.1)) { look.cap = pick(PALETTE.cap); if (look.hair === 'long' || look.hair === 'curly') look.hair = 'short'; }
  return look;
}

// staff: grown-ups in uniform. Waiters wear black with a white apron; cooks wear chef's whites and a hat.
export function staffLook(role) {
  const l = randomLook();
  l.height = l.torso === 'f' ? rand(0.93, 0.99) : rand(0.97, 1.04);
  l.skirt = false; l.cap = null; l.sleeves = true;
  if (role === 'waiter') Object.assign(l, { shirt: '#1f2326', pants: '#1f2326', shoe: '#111111', apron: true });
  else Object.assign(l, { shirt: '#f7f5f0', pants: '#3d3d3d', shoe: '#1a1a1a', chefHat: true, torso: l.torso === 'big' ? 'big' : 'm' });
  if (l.torso === 'big' && role === 'waiter') l.apron = false;     // the apron is shaped for a slim body
  if (!l.hair || l.hair === 'none') l.hair = 'short';
  return l;
}

// the old makeCharacter() options (shirt, skin, hair, pants, hat, apron) still work
export function makePerson(o = {}) {
  const look = {
    torso: o.torso || 'm', height: o.height || 1, skin: o.skin || '#e0ac69', hairColor: o.hairColor || o.hair || '#3b2a1a',
    shirt: o.shirt || '#3a6ea5', pants: o.pants || '#2d2d3a', shoe: o.shoe || '#2b2420', sleeves: o.sleeves ?? true,
    hair: typeof o.hairStyle === 'string' ? o.hairStyle : (o.hair && o.hair.startsWith && o.hair.startsWith('#') ? 'short' : (o.hair || 'short')),
    ...o.look,
  };
  if (o.hat) look.chefHat = true;
  if (o.apron) look.apron = true;
  if (o.look) Object.assign(look, o.look);

  const colours = { Skin: look.skin, Shirt: look.shirt, Pants: look.pants, Hair: look.hairColor, HairBrow: look.hairColor, Shoe: look.shoe, Cap: look.cap || '#c0392b', Beret: look.beret || '#8c1f2b', Scarf: look.scarf || '#d8a13a', PartyHat: look.partyHat || '#ff5fa2' };
  const part = (name, parent, x = 0, y = 0, z = 0) => {
    const g = getModel(name); if (!g) return null;
    g.position.set(x, y, z);
    g.traverse(m => { if (m.isMesh && colours[m.material.name]) m.material = tinted(m.material, colours[m.material.name]); });
    parent.add(g); return g;
  };
  const joint = (parent, x, y, z) => { const j = new THREE.Group(); j.position.set(x, y, z); parent.add(j); return j; };

  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const pelvis = joint(body, 0, 0.92, 0);
  part('p_pelvis', pelvis);
  if (look.skirt) part('p_skirt', pelvis);
  if (look.apron) part('p_apron', pelvis);
  const legs = [-1, 1].map(s => {
    const hip = joint(pelvis, s * 0.095, -0.02, 0); part('p_thigh', hip);
    const knee = joint(hip, 0, -0.43, 0); part('p_shin', knee);
    return { hip, knee };
  });
  const spine = joint(pelvis, 0, 0.06, 0);
  part(look.torso === 'f' ? 'p_torso_f' : look.torso === 'big' ? 'p_torso_big' : 'p_torso_m', spine);
  if (look.apron) part('p_apron_bib', spine);
  const sh = look.torso === 'f' ? 0.17 : look.torso === 'big' ? 0.22 : 0.195;
  const arms = [-1, 1].map(s => {
    const shoulder = joint(spine, s * sh, 0.42, 0); part('p_upperarm', shoulder);
    const elbow = joint(shoulder, 0, -0.29, 0); part(look.sleeves ? 'p_forearm_sleeve' : 'p_forearm', elbow);
    return { shoulder, elbow, side: s };
  });
  const neck = joint(spine, 0, 0.53, 0);
  part('p_head', neck);
  if (look.chefHat) { part('p_hair_short', neck); part('p_hat_chef', neck); }
  else {
    if (look.hair && look.hair !== 'none') part('p_hair_' + look.hair, neck);
    if (look.cap) part('p_cap', neck);
  }
  // special guests (special.glb)
  if (look.beret) part('p_beret', neck);
  if (look.partyHat) part('p_partyhat', neck);
  if (look.shades) part('p_shades', neck);
  if (look.scarf) part('p_scarf', neck);
  if (look.bowtie) part('p_bowtie', neck);
  if (look.glasses) part('p_glasses', neck);
  if (look.beard) part('p_beard', neck);
  if (look.moustache) part('p_moustache', neck);

  root.scale.setScalar(look.height);
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.34, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.012; root.add(blob);
  const carry = new THREE.Group(); carry.position.set(0, 1.12, 0.42); body.add(carry);
  root.userData = { rig: 'person', body, pelvis, spine, neck, legs, arms, carry, blob, phase: Math.random() * 6, t: Math.random() * 10, seed: Math.random() * 6, look };
  return root;
}

const lerp = (a, b, k) => a + (b - a) * k;
// smooth every joint toward its target, so switching between walking, standing and carrying never snaps
function ease(obj, prop, target, k) { obj.rotation[prop] = lerp(obj.rotation[prop], target, k); }

export function animatePerson(ch, speed, dt, { seated = false, carrying = false, working = false, eating = false, drinking = false, cheer = false, emote = null } = {}) {
  const u = ch.userData, k = Math.min(1, dt * 12);
  u.t += dt;
  const [L, R] = u.legs, [AL, AR] = u.arms;
  if (seated) {
    u.blob.visible = false;
    u.body.position.y = lerp(u.body.position.y, -0.31, k);
    for (const leg of u.legs) { ease(leg.hip, 'x', -1.5, k); ease(leg.knee, 'x', 1.45, k); ease(leg.hip, 'z', 0, k); }
    ease(u.spine, 'y', 0, k); ease(u.spine, 'x', 0.05, k); ease(u.pelvis, 'y', 0, k); ease(u.pelvis, 'z', 0, k);
    // hands resting on the table top (they used to poke into its edge)
    ease(AL.shoulder, 'x', -0.42, k); ease(AL.elbow, 'x', -1.3, k); ease(AL.shoulder, 'z', 0.05, k);
    u.sipping = false;
    if (drinking) {
      // a drink (asked for by the owner: "they picked glass and drink"): first reach for the glass on the table and
      // pick it up; then, every 3 s, lift it to the mouth, tip it and take a sip (head back a little), and lower it
      const sm = x => x * x * (3 - 2 * x), ks = Math.min(1, k * 1.4);
      const REACH = [-0.95, -0.55], HOLD = [-0.78, -0.95], MOUTH = [-0.58, -2.0];
      let a, b, m, tilt = 0, head = 0.08;
      if (!u.glassHeld) { a = HOLD; b = REACH; m = 1; head = 0.25; }
      else {
        const c = ((u.t + u.seed) % 3.0) / 3.0;
        if (c < 0.25) { a = HOLD; b = HOLD; m = 1; }
        else if (c < 0.42) { a = HOLD; b = MOUTH; m = sm((c - 0.25) / 0.17); tilt = m * 0.35; }
        else if (c < 0.75) { a = MOUTH; b = MOUTH; m = 1; const s = sm(Math.min(1, (c - 0.42) / 0.1)); tilt = 0.35 + s * 0.75; head = 0.08 - s * 0.3; u.sipping = true; }
        else if (c < 0.92) { a = MOUTH; b = HOLD; m = sm((c - 0.75) / 0.17); tilt = (1 - m) * 1.1; head = -0.22 + m * 0.3; }
        else { a = HOLD; b = HOLD; m = 1; }
      }
      ease(AR.shoulder, 'x', a[0] + (b[0] - a[0]) * m, ks); ease(AR.elbow, 'x', a[1] + (b[1] - a[1]) * m, ks);
      ease(u.neck, 'x', head, k); ease(u.neck, 'y', 0, k);
      ease(u.spine, 'x', u.glassHeld ? 0.04 : 0.16, k * 0.5);
      // the glass stays upright in the hand whatever the arm does, and tips toward the mouth for a sip
      if (u.drinkPivot) u.drinkPivot.rotation.x = -(u.spine.rotation.x + AR.shoulder.rotation.x + AR.elbow.rotation.x) - tilt;
      if (u.bite) u.bite.visible = false;
    } else if (eating) {
      // one bite every 2.4 s: reach down to the plate, bring it up to the mouth, chew, rest
      const c = ((u.t + u.seed) % 2.4) / 2.4, sm = x => x * x * (3 - 2 * x);
      const PLATE = [-0.9, -0.6], MOUTH = [-0.5, -2.15], REST = [-0.42, -1.3];
      let a, b, m;
      if (c < 0.3) { a = REST; b = PLATE; m = sm(c / 0.3); }
      else if (c < 0.5) { a = PLATE; b = MOUTH; m = sm((c - 0.3) / 0.2); }
      else if (c < 0.75) { a = MOUTH; b = MOUTH; m = 1; }
      else { a = MOUTH; b = REST; m = sm((c - 0.75) / 0.25); }
      const ks = Math.min(1, k * 1.6);
      ease(AR.shoulder, 'x', a[0] + (b[0] - a[0]) * m, ks); ease(AR.elbow, 'x', a[1] + (b[1] - a[1]) * m, ks);
      const chew = c > 0.5 && c < 0.8 ? Math.sin(u.t * 22) * 0.035 : 0;
      ease(u.neck, 'x', (c < 0.3 ? 0.22 : 0.05) + chew, k); ease(u.neck, 'y', 0, k);
      ease(u.spine, 'x', c < 0.35 ? 0.14 : 0.06, k * 0.5);                     // leans in for each bite
      if (u.bite) u.bite.visible = c > 0.28 && c < 0.52;                      // food on the fork on the way up
    } else {
      ease(AR.shoulder, 'x', -0.42, k); ease(AR.elbow, 'x', -1.3, k);
      ease(u.neck, 'x', 0, k); ease(u.neck, 'y', Math.sin(u.t * 0.6 + u.seed) * 0.35, k * 0.3);   // looking around
    }
    ease(AR.shoulder, 'z', -0.05, k);
    if (cheer) {                                               // a birthday: both arms up, waving
      const w = Math.sin(u.t * 9 + u.seed);
      for (const a of u.arms) { ease(a.shoulder, 'x', -2.75 + w * 0.15, k * 1.5); ease(a.elbow, 'x', -0.35, k * 1.5); ease(a.shoulder, 'z', a.side * (0.3 + w * 0.12), k); }
      ease(u.neck, 'x', -0.15, k); if (u.bite) u.bite.visible = false;
    }
    return;
  }
  u.blob.visible = true;
  const amt = Math.min(1.15, speed / 2.3);                    // 0 standing .. 1 normal walk
  if (amt > 0.02) u.phase += speed * dt * Math.PI / 0.72;     // one step every 0.72 m: the feet do not slide
  const p = u.phase, s = Math.sin(p), c = Math.cos(p);
  const step = (leg, sn, cs) => {
    ease(leg.hip, 'x', -sn * 0.52 * amt, k);
    ease(leg.knee, 'x', (0.08 + Math.max(0, cs) * 1.05) * amt, k);
    ease(leg.hip, 'z', 0, k);
  };
  step(L, s, c); step(R, -s, -c);
  const breathe = Math.sin(u.t * 2.1) * 0.015;
  u.body.position.y = lerp(u.body.position.y, amt > 0.02 ? (Math.cos(2 * p) * 0.022 - 0.012) * amt : 0, k);
  ease(u.pelvis, 'y', -s * 0.09 * amt, k); ease(u.pelvis, 'z', c * 0.035 * amt, k);
  ease(u.spine, 'y', s * 0.14 * amt, k); ease(u.spine, 'x', 0.06 * amt + breathe, k);
  ease(u.neck, 'y', -s * 0.1 * amt, k); ease(u.neck, 'x', -0.04 * amt, k); ease(u.spine, 'z', 0, k);
  if (u.writing && !carrying) {
    // writing an order: the notepad held up in the left hand, the pen moving in the right, eyes on the paper
    const w = Math.sin(u.t * 17), line = Math.sin(u.t * 3.1);
    ease(AL.shoulder, 'x', -0.95, k); ease(AL.elbow, 'x', -1.3, k); ease(AL.shoulder, 'z', 0.32, k);
    ease(AR.shoulder, 'x', -0.85 + line * 0.06, k); ease(AR.elbow, 'x', -1.45 + w * 0.12, 0.7); ease(AR.shoulder, 'z', -0.3 + w * 0.05, 0.7);
    ease(u.neck, 'x', 0.42, k);
  } else if (carrying) {
    for (const a of u.arms) { ease(a.shoulder, 'x', -1.05, k); ease(a.elbow, 'x', -0.6, k); ease(a.shoulder, 'z', -a.side * 0.12, k); }   // hands in, under the tray
  } else if (working) {
    const w = Math.sin(u.t * 13);
    ease(AR.shoulder, 'x', -0.85 + w * 0.22, 0.6); ease(AR.elbow, 'x', -0.95 - w * 0.3, 0.6); ease(AR.shoulder, 'z', -0.1, k);
    ease(AL.shoulder, 'x', -0.7, k); ease(AL.elbow, 'x', -1.0, k); ease(AL.shoulder, 'z', 0.15, k);
  } else {
    for (const a of u.arms) {
      const sw = a.side < 0 ? s : -s;                          // each arm swings with the opposite leg
      ease(a.shoulder, 'x', sw * 0.45 * amt + breathe, k);
      ease(a.elbow, 'x', -0.18 - Math.max(0, -sw) * 0.45 * amt, k);
      ease(a.shoulder, 'z', a.side * (0.07 + 0.02 * amt), k);
    }
    if (emote) playEmote(u, emote, k);
  }
}
// emotes (friends.js): on top of standing or walking, only with free hands
function playEmote(u, emote, k) {
  const [L, R] = u.legs, [AL, AR] = u.arms, t = u.t, q = Math.min(1, k * 1.4);
  if (emote === 'wave') {                                      // the right arm up, waving from side to side
    ease(AR.shoulder, 'x', -2.7, q); ease(AR.elbow, 'x', -0.35, q); ease(AR.shoulder, 'z', 0.35 + Math.sin(t * 10) * 0.35, q);
    ease(u.neck, 'x', -0.08, k);
  } else if (emote === 'thumbs') {                             // the right fist out in front, with a nod
    ease(AR.shoulder, 'x', -1.0, q); ease(AR.elbow, 'x', -0.75 + Math.sin(t * 7) * 0.12, q); ease(AR.shoulder, 'z', 0.12, q);
    ease(u.neck, 'x', 0.12 + Math.sin(t * 7) * 0.14, k);
  } else if (emote === 'clap') {                               // both hands meet in front of the chest
    const open = Math.abs(Math.sin(t * 9));
    for (const a of u.arms) { ease(a.shoulder, 'x', -0.95, q); ease(a.elbow, 'x', -0.85, q); ease(a.shoulder, 'z', -a.side * (0.36 - open * 0.42), 0.6); }
  } else if (emote === 'dance') {                              // hips swing, the arms go up in turn, small hops
    const b = Math.sin(t * 6.5), c = Math.sin(t * 13);
    u.body.position.y = lerp(u.body.position.y, Math.abs(b) * 0.07 - 0.03, q);
    ease(u.pelvis, 'z', b * 0.16, q); ease(u.pelvis, 'y', b * 0.35, q); ease(u.spine, 'y', -b * 0.45, q); ease(u.spine, 'z', -b * 0.12, q);
    ease(u.neck, 'y', b * 0.25, q); ease(u.neck, 'x', c * 0.08, q);
    const up = b > 0 ? AR : AL, low = b > 0 ? AL : AR;
    ease(up.shoulder, 'x', -2.5, q * 0.6); ease(up.elbow, 'x', -0.5, q); ease(up.shoulder, 'z', up.side * 0.35, q);
    ease(low.shoulder, 'x', -0.5, q * 0.6); ease(low.elbow, 'x', -1.6, q); ease(low.shoulder, 'z', low.side * 0.4, q);
    ease(L.knee, 'x', 0.15 + Math.max(0, b) * 0.6, q); ease(R.knee, 'x', 0.15 + Math.max(0, -b) * 0.6, q);
    ease(L.hip, 'x', -Math.max(0, b) * 0.45, q); ease(R.hip, 'x', -Math.max(0, -b) * 0.45, q);
  }
}

// first person: the camera sits in the chef's head, so the head and hat are hidden
// The whole body is hidden (arms in front of the eyes looked wrong); what you carry floats low in front of
// the camera, like a tray held at the bottom of the view.
export function setHeadVisible(ch, on) {
  const u = ch.userData;
  if (u.pelvis) u.pelvis.visible = on; else if (u.neck) u.neck.visible = on;
  if (u.blob) u.blob.visible = on;
  if (u.carry) { if (on) u.carry.position.set(0, 1.12, 0.42); else u.carry.position.set(0, 1.08, 0.98); }
}
