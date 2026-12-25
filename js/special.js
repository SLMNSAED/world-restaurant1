// Special guests (phase 2 of the five-phase update, asked for by the owner): now and then a food critic, a VIP or a
// birthday party comes in. The critic's review counts as several, the VIP pays a lot but waits less, and a birthday
// party brings a cake, balloons and a gift for you. All numbers: TUNING.special. Models: tools/blender/make_special.py.
import * as THREE from './vendor/three.module.min.js';
import { TUNING as T } from './tuning.js';
import { randomLook } from './people.js';
import { netModel } from './netparts.js';
import { LAYOUT } from './world.js';
import { Sound } from './sound.js';

const S = T.special;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const HATS = ['#ff5fa2', '#3fa7e8', '#ffd23f', '#4cc26a', '#9b5de5'];
export const BADGE = { critic: '📰', vip: '👑', party: '🎂' };

function lookOf(kind) {
  let l = randomLook();
  for (let i = 0; i < 40 && kind !== 'party' && l.height < 0.9; i++) l = randomLook();      // the critic and the VIP are grown-ups
  l.cap = null;
  if (kind !== 'vip' && ['bun', 'spiky', 'curly', 'none'].includes(l.hair)) l.hair = 'short';   // hair that would poke through a hat
  if (kind === 'critic') Object.assign(l, { beret: '#8c1f2b', scarf: '#d8a13a', glasses: true, shirt: '#3b3f4a', pants: '#23252c', shoe: '#1a1a1a', sleeves: true });
  if (kind === 'vip') Object.assign(l, { shades: true, glasses: false, bowtie: true, shirt: '#3a1f5c', pants: l.skirt ? '#c9a13a' : '#1b1b22', shoe: '#1a1a1a', sleeves: true });
  if (kind === 'party') l.partyHat = pick(HATS);
  return l;
}

export function installSpecial(Game) {
  const P = Game.prototype;
  P.initSpecial = function (s) {
    this.specials = s.specials || 0;                 // special guests who left happy
    this.special = null; this.specialT = S.first; this.specialKind = null; this.specialHold = 0;
  };

  // called while the restaurant is open. True: a special guest is at the corner waiting for a seat, so nobody else is sent
  P.dueSpecial = function (dt) {
    if (this.special || this.level < S.minLevel) return false;
    this.specialT -= dt;
    if (this.specialT > 0 || this.clock > this.hours.close * 60 - S.lastMinutes) return false;
    if (!this.specialKind) this.specialKind = pick(['critic', 'vip', 'party'].filter(k => k !== this.lastSpecial));
    this.specialHold += dt; this.specialTry = (this.specialTry || 0) - dt;
    if (this.specialTry > 0) return true;
    this.specialTry = 0.5;
    if (this.spawnSpecial(this.specialKind)) return false;
    if (this.specialHold > S.holdSeconds) { this.lastSpecial = this.specialKind; this.specialKind = null; this.specialHold = 0; this.specialT = 12; return false; }   // no room: try another kind later
    return true;
  };

  P.spawnSpecial = function (kind) {
    let guests = [], table = null, fam = null;
    if (kind === 'party') {
      const empty = this.world.tables.filter(t => t.seats.every(s => !s.guest && !s.dirty));
      const long = empty.filter(t => t.family), small = empty.filter(t => !t.family && t.slot < LAYOUT.patioFirst);
      const inside = this.guests.filter(g => !g.virtual && g.state !== 'leave').length;
      table = pick(long.length ? long : small.filter(t => !t.floor).length ? small.filter(t => !t.floor) : small);
      if (!table || inside > this.guestCap() - 2) return false;
      const kid = table.family ? [2, 3] : [0];
      fam = { members: [] };
      table.seats.forEach((seat, i) => {
        const g = this.spawnGuest(seat, kid.includes(i), lookOf('party')); if (!g) return;
        g.family = fam; fam.members.push(g); guests.push(g);
        g.pos.set(LAYOUT.spawn.x - 1.2 + i * 0.6, 0, LAYOUT.spawn.z + (i % 2) * 0.6);
        this.moveTo(g, seat.approach, () => this.sitDown(g));
      });
    } else {
      const g = this.spawnGuest(null, false, lookOf(kind));
      if (g) guests.push(g);
      table = g && g.seat.table;
    }
    if (!guests.length) return false;
    for (const g of guests) { g.special = kind; g.badge = BADGE[kind]; g.patience = S[kind].patience; g.payFactor = S[kind].pay || 1; }
    this.special = { kind, guests, table, props: [], placed: false, cheer: 0, cheered: false };
    this.lastSpecial = kind; this.specialKind = null; this.specialHold = 0;
    if (kind === 'vip') this.specialProp('sp_carpet', this.world.scene, S.carpet[0], 0, S.carpet[1]);
    this.ui.toast({
      critic: `📰 A food critic is here! Their review counts as ${S.critic.weight}. Be quick and burn nothing.`,
      vip: `👑 A VIP is here! They pay ${S.vip.pay} times the price, but they do not like to wait.`,
      party: `🎂 A birthday party is here! Look after everyone and they leave you a gift.`,
    }[kind], 'level');
    Sound.play('level');
    return true;
  };

  P.specialProp = function (name, parent, x, y, z, ry = 0, size = 1) {
    const o = netModel(name); o.position.set(x, y, z); o.rotation.y = ry; o.scale.setScalar(size);
    o.traverse(m => { if (m.isMesh) { m.receiveShadow = true; m.castShadow = name !== 'sp_carpet'; } });
    parent.add(o); this.special.props.push(o); return o;
  };

  P.updateSpecial = function (dt) {
    const E = this.special; if (!E) return;
    const here = E.guests.filter(g => !g.gone && g.state !== 'leave');
    if (!E.placed && here.some(g => g.seated)) {
      E.placed = true;
      if (E.kind === 'critic') {
        const s = E.guests[0].seat, side = s.face, c = s.plate.clone().sub(s.sit).setY(0).normalize();
        this.specialProp('sp_notebook', this.world.scene, s.plate.x + c.z * 0.36 * (c.x > 0 ? 1 : -1), s.plate.y - 0.015, s.plate.z + Math.abs(c.x) * 0.36, side + Math.PI);
      }
      if (E.kind === 'party') {
        const p = E.table.family ? S.party.propsLong : S.party.propsSmall;
        this.specialProp('sp_cake', E.table.group, ...p.cake);
        this.specialProp('sp_balloons', E.table.group, ...p.balloons);
      }
    }
    // the sweet comes: everyone at the birthday table throws up their arms, with a song and confetti
    if (E.kind === 'party' && !E.cheered && here.some(g => g.state === 'eating' && g.courses[g.course] === 'sweet')) {
      E.cheered = true; E.cheer = S.party.cheerSeconds; E.pop = 0;
      Sound.play('party'); this.ui.toast('🎂 Happy birthday!', 'level');
    }
    if (E.cheer > 0) {
      E.cheer -= dt; E.pop -= dt;
      if (E.pop <= 0) {
        E.pop = 0.3; const q = E.table.pos;
        this.confetti(q.x, q.y, q.z);
        if (this.net && this.net.role === 'host') this.net.broadcast({ t: 'confetti', p: [q.x, q.y, q.z], first: E.cheer > S.party.cheerSeconds - 0.2 });
      }
    }
    for (const g of E.guests) g.cheer = E.cheer > 0 && g.seated && g.state !== 'leave';
    // the cake, balloons and notebook go when they get up; the red carpet when the VIP has walked away
    if (here.length || (E.kind === 'vip' && !E.guests[0].gone)) return;
    for (const o of E.props) if (o.parent) o.parent.remove(o);
    this.special = null; this.specialT = rand(...S.everySec);
  };

  P.confetti = function (x, y, z) {
    if (this.ui.reducedFx) return;
    for (let i = 0; i < 7; i++) this.world.puff(new THREE.Vector3(x + rand(-0.8, 0.8), y + rand(1.4, 2.1), z + rand(-0.8, 0.8)), pick(HATS), rand(0.6, 1.6), 0.05);
  };

  // they gave their stars (see leaveReview in reviews.js): what a happy special guest leaves you
  P.specialReviewed = function (g, stars) {
    if (stars < 4) {
      if (g.special === 'critic') this.ui.toast(`📰 The food critic wrote only ${stars} star${stars > 1 ? 's' : ''}. The next one may be kinder!`, 'loss');
      return;
    }
    this.specials++;
    if (g.special === 'critic') {
      const n = S.critic.reward[stars - 4];
      this.ui.toast(`📰 In the newspaper: ${stars} stars for ${this.name}!`, 'level'); this.money(n, 'from readers of the newspaper');
    } else if (g.special === 'party') this.money(S.party.gift * g.family.members.length, 'birthday gift: thank you for the party!');
    else this.ui.toast('👑 The VIP loved it!', 'level');
  };
}

export const SPECIAL_TEXT = {
  critic: {
    5: ['A masterpiece. The {dish} deserves a prize!', 'I have eaten everywhere. This is the best {dish}.'],
    4: ['Fine cooking. The {dish} was excellent.', 'A very good kitchen. I will write about it again.'],
    3: ['Good {dish}, but service must be faster.'], 2: ['My notebook has little good to say.'], 1: ['I cannot recommend this place.'],
  },
  vip: { 5: ['They treated me like a star!', 'Finally, a place worth my time.'], 4: ['Classy. I may come back with friends.'] },
  party: { 5: ['The best birthday ever!', 'Cake, balloons and {dish}. Thank you!'], 4: ['Such a happy birthday party!'] },
};
