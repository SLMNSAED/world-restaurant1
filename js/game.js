import * as THREE from './vendor/three.module.min.js';
import { TUNING as T } from './tuning.js';
import { stepsFor, ingredientCost, STEP_LABEL, makeDish, makeRaw, lookFor } from './food.js';
import { LAYOUT, CanvasSprite, drawBubble, drawGauge, makeCharacter, animateCharacter, FH, STAIRS, flightOf, renoTarget } from './world.js';
import { getModel } from './models.js';
import { randomLook, staffLook, setHeadVisible, peopleReady } from './people.js';
import { makeCookRig } from './cooking.js';
import { Platform, Saves } from './platform.js';
import { Sound } from './sound.js';
import { installServices } from './services.js';
import { installLooks } from './looks.js';
import { netModel } from './netparts.js';
import { installReviews } from './reviews.js';
import { installSpecial } from './special.js';
import { installFriends, emoteOf } from './friends.js';
import { installRush } from './rush.js';

const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const SHIRTS = ['#d1495b', '#00798c', '#edae49', '#66a182', '#8e6c8a', '#2e4057', '#f18f01', '#5c946e'];
const SKINS = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
const HAIRS = ['#2b1d14', '#6b4423', '#d6b370', '#111', '#a33a2a', '#888'];
export const REACH = 1.9;   // metres: close enough to use a table or station

const TIPS = {
  menu: 'Tip: hire a waiter in Staff to hand out menus.',
  order: 'Tip: a waiter also takes orders. Look for the notepad bubble.',
  food: 'Tip: cook tickets in order, and hire a chef in Staff to cook for you.',
};
const REASONS = { menu: 'nobody brought a menu', order: 'nobody took the order', food: 'the food took too long' };

export class Game {
  static allCuisines = [];
  constructor(world, ui, cuisine, slot, save) {
    this.world = world; this.ui = ui; this.cuisine = cuisine; this.slot = slot;
    const s = save || {};
    this.name = s.name || `${cuisine.country} Kitchen`;
    this.cash = s.cash ?? T.economy.startCash;
    this.revenue = s.revenue ?? 0; this.expenses = s.expenses ?? 0; this.upgrades = s.upgrades ?? 0;
    this.level = s.level ?? 1; this.xp = s.xp ?? 0;
    this.tablesOwned = s.tables ?? T.shop.startTables;
    this.tutorialDone = !!s.tutorialDone;
    this.created = s.created || Date.now();
    this.servedCount = s.served ?? 0;
    this.lostCount = s.lost ?? 0;
    this.tipsShown = new Set(s.tipsShown || []);
    this.goalsDone = new Set(s.goalsDone || []);
    this.playTime = s.playTime ?? 0;
    // the working day (see TUNING.day)
    this.day = s.day ?? 1;
    this.hours = s.hours || { open: T.day.openHour, close: T.day.closeHour };
    this.clock = s.clock ?? this.hours.open * 60 - T.day.prepMinutes;     // minutes since midnight
    this.signOpen = s.signOpen ?? false;
    this.initReviews(s); this.initSpecial(s); this.initFriends(); this.initRush(s);
    this.dayStart = s.dayStart || this.snapshot();
    this.pendingNextDay = false;

    this.guests = []; this.orders = []; this.nextOrder = 1; this.staff = [];
    this.passDishes = [];
    this.paused = false; this.holding = false; this.saveTimer = 0;
    this.spawnTimer = T.guests.firstDelay;
    this.accent = accentFor(cuisine);

    world.clear();
    world.build(cuisine, this.name, this.accent);
    // the bigger restaurant and the upper floors come first: their tables need the floors to stand on
    // sides[level] = [right, left]; older saves had only `annex` (the right room) and floors without their sides
    const sides = [0, 1, 2].map(k => [0, 1].map(j => !!(s.sides && s.sides[k] && s.sides[k][j])));
    if (s.annex) sides[0][0] = true;
    if (s.lounge) sides[0][0] = true;                        // saves from when the lounge was one table: its room is past the right room, so they get that room too
    const floors = Math.min(2, s.floors || 0);
    if (floors) sides[0][0] = sides[0][1] = true;            // older saves: floor 2 came straight after the right room
    this.reno = { floors, sides, kitchen: Math.max(s.kitchen ? 1 : 0, Math.min(5, s.kitchenTier || 0)) };
    world.applyRenovation(this.reno);
    this.writers = [];
    // the decor update (asked for by the owner): table settings, outdoor seating, kitchen equipment
    this.tableTier = Math.min(T.shop.tableTiers.length, s.tableTier || 0); world.tableTier = this.tableTier;
    this.patio = !!s.patio;
    this.equipOwned = (s.equipment || []).filter(id => T.equipment.some(e => e.id === id));
    for (let i = 0; i < this.tablesOwned; i++) world.addTable(i, i + 1);
    for (const slot of this.renoSlots()) world.addTable(slot, world.tables.length + 1);
    if (this.patio) this.addPatioTables();
    this.lounge = !!s.lounge;
    if (this.lounge) world.addFamilyTables();
    this.familyT = 0;
    for (const id of this.equipOwned) world.placeEquipment(T.equipment.find(e => e.id === id));
    this.decorOwned = (s.decor || []).filter(id => T.decor.items.some(d => d.id === id));
    for (const id of this.decorOwned) world.placeDecor(id);
    this.design = s.design ?? 0; world.applyDesign(this.design);
    this.stations = {};
    for (const st of LAYOUT.stations) this.stations[st.id] = { id: st.id, def: st, w: world.stations[st.id], order: null, phase: 'idle', progress: 0, t: 0, dur: 0, by: null, model: null };
    if (this.reno.kitchen) this.bigKitchen();
    world.setDoorSign(this.signOpen); if (world.doorSign) world.doorSign.swing = 0;
    world.setHoursBoard(this.hours.open, this.hours.close);
    this.showRating();
    this.walkers = [];
    this.spawnWalkers();

    // the player: a chef
    this.player = this.makeMover(makeCharacter({ shirt: '#ffffff', pants: '#333', hat: true, apron: true, skin: '#e0ac69', look: { torso: 'm', height: 1, sleeves: true, shoe: '#1a1a1a' } }), T.player.speed);
    this._fp = undefined;
    this.player.pos.set(2.3, 0, 2.6); this.player.obj.rotation.y = Math.PI; this.player.face = Math.PI;
    this.player.carry = null; this.player.floor = 0; this.player.stair = null;
    this.initLooks(s);                                       // the owner's own look for the chef, and the staff uniforms
    for (let i = 0; i < (s.waiters ?? 0); i++) this.addStaff('waiter', true);
    for (let i = 0; i < (s.chefs ?? 0); i++) this.addStaff('chef', true);
    this.foreign = [];
    for (const iso of s.foreign || []) this.hireForeignChef(iso, true);
    this.initServices(s);
    // a save from before the goals: what it already reached counts as done, without paying out again
    if (s.v && !s.goalsDone) for (const g of T.goals.list) if (this.goalValue(g) >= g.n) this.goalsDone.add(g.id);
    this.goalsOld = !!(s.v && !s.goalsV);   // saved before the long goal list (see updateGoals)

    // tutorial marker: a bouncing arrow
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.6, 4), new THREE.MeshBasicMaterial({ color: '#ffcc33' }));
    this.arrow.rotation.x = Math.PI; world.scene.add(this.arrow); this.arrow.visible = false;
    this.tutorial = { step: 'guest', guest: null };
    if (this.tutorialDone || this.revenue > 0) this.tutorialDone = true;
    world.camFocus.set(0, 0, 0);       // the camera snaps to the chef on the first frame
    world.yaw = 0; world.pitch = world.camera.aspect < 1 ? 0.55 : 0.42;   // a bit higher on a phone, so less floor fills the screen
    world.camDist = undefined;
  }

  // ---------------------------------------------------------------- people walking round the block (they are not guests)
  spawnWalkers() {
    const T2 = this.world.town; if (!T2 || !T2.loop || !peopleReady()) return;
    const [[x0, z0], [x1, z1]] = T2.loop;
    const corners = [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];
    const per = 2 * ((x1 - x0) + (z1 - z0));
    for (let i = 0; i < 8; i++) {
      const obj = makeCharacter({ look: randomLook() });
      obj.userData.netSkip = true;                 // multiplayer: every player has their own walkers
      this.world.scene.add(obj);
      const lane = (i % 2 ? 0.5 : -0.5);          // (0.7 took the inner side through the opening-hours board)
      this.walkers.push({ obj, s: per * i / 8 + rand(0, 4), dir: i % 2 ? 1 : -1, speed: rand(1.0, 1.5), corners, per, lane, pause: 0 });
    }
    this.updateWalkers(0);   // put them on the pavement at once (they used to wait at 0,0 - inside the restaurant - until the first frame)
  }
  updateWalkers(dt) {
    for (const w of this.walkers) {
      const c = w.corners;
      // where along the loop (s from 0 to per), as a point on the rectangle
      // wait for a drive-thru car crossing the footpath (they used to walk through cars, and through the old kiosk)
      const cars = this.svc && this.svc.cars, p0 = w.obj.position;
      const blocked = cars && cars.some(v => { const q = v.obj.position, dx = q.x - p0.x, dz = q.z - p0.z; return dx * dx + dz * dz < 9 && (dx * w.dir * (w.lastFx || 1) + dz * w.dir * (w.lastFz || 0)) > 0; });
      if (!blocked) w.s = (w.s + w.dir * w.speed * dt + w.per) % w.per;
      let s = w.s, x = 0, z = 0, fx = 0, fz = 0;
      for (let k = 0; k < 4; k++) {
        const a = c[k], b = c[(k + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (s <= L) { const t = s / L; x = a[0] + (b[0] - a[0]) * t; z = a[1] + (b[1] - a[1]) * t; fx = (b[0] - a[0]) / L; fz = (b[1] - a[1]) / L; break; }
        s -= L;
      }
      // keep to one side of the footpath, so walkers going opposite ways pass each other
      x += -fz * w.lane; z += fx * w.lane;
      w.obj.position.set(x, 0, z); w.lastFx = fx; w.lastFz = fz;
      w.obj.rotation.y = Math.atan2(fx * w.dir, fz * w.dir);
      animateCharacter(w.obj, blocked ? 0 : w.speed, dt, {});
    }
  }

  // ---------------------------------------------------------------- helpers
  get seats() { return this.world.tables.flatMap(t => t.seats.map(s => Object.assign(s, { table: t }))); }
  get freeSeats() { return this.seats.filter(s => !s.guest && !s.dirty); }
  get soloAssist() { return T.solo.enabled && this.staff.length === 0; }
  get xpForNext() { return T.economy.xpBase + T.economy.xpPerLevel * this.level; }
  get tutorialActive() { return !this.tutorialDone; }
  get profit() { return this.revenue - this.expenses; }
  verb() { return this.ui.inputMode === 'touch' ? 'Tap' : 'Click'; }

  makeMover(obj, speed) {
    this.world.scene.add(obj);
    const m = { obj, pos: obj.position, path: [], speed, onArrive: null, vel: 0, face: null };
    return m;
  }

  moveTo(m, point, onArrive) {
    m.path = this.route(m.pos, point);
    m.onArrive = onArrive || null;
  }

  // a walk that may change floors: to the foot (or head) of each flight of stairs, along it, then on
  floorOf(p) { return Math.max(0, Math.round(p.y / FH)); }
  route(from, to) {
    const W = this.world, V = THREE.Vector3, out = [];
    let f = this.floorOf(from), cur = from.clone();
    const t = Math.min(this.floorOf(to), W.reno.floors);
    const leg = (a, b, fl) => { for (const p of (W.grids[fl] || W.grid).path(a, b)) { p.y = fl * FH; out.push(p); } };
    for (let guard = 0; f !== t && guard < 4; guard++) {
      const up = t > f, fl = flightOf(up ? f : f - 1), dir = Math.sign(fl.zt - fl.zb);
      const foot = new V(fl.x, fl.f * FH, fl.zb - dir * 0.45), head = new V(fl.x, (fl.f + 1) * FH, fl.zt + dir * 0.45);
      const a = up ? foot : head, b = up ? head : foot;
      leg(cur, a, f);
      out.push(new V(fl.x, up ? fl.f * FH : (fl.f + 1) * FH, up ? fl.zb : fl.zt));
      out.push(new V(fl.x, up ? (fl.f + 1) * FH : fl.f * FH, up ? fl.zt : fl.zb));
      out.push(b.clone());
      cur = b; f += up ? 1 : -1;
    }
    leg(cur, to, t);
    return out;
  }

  stepMover(m, dt) {
    let moved = 0;
    if (m.path.length) {
      const tgt = m.path[0], d = new THREE.Vector3(tgt.x - m.pos.x, 0, tgt.z - m.pos.z), len = d.length();
      const step = m.speed * dt * (m.role ? this.rushHurry() : 1);       // (the staff hurry in a rush hour)
      const ty = tgt.y ?? 0;                                  // up or down stairs: the height follows the walk
      if (len <= step) { m.pos.x = tgt.x; m.pos.z = tgt.z; m.pos.y = ty; m.path.shift(); moved = len; }
      else { m.pos.y += (ty - m.pos.y) * (step / len); d.multiplyScalar(step / len); m.pos.add(d); moved = step; }
      if (len > 0.01) m.face = Math.atan2(d.x, d.z);
      if (!m.path.length && m.onArrive) { const f = m.onArrive; m.onArrive = null; f(); }
    }
    if (m.face != null) {
      let a = m.face - m.obj.rotation.y; a = Math.atan2(Math.sin(a), Math.cos(a));
      m.obj.rotation.y += a * Math.min(1, dt * 12);
    }
    m.vel = dt > 0 ? moved / dt : 0;
  }

  money(n, why) { this.cash += n; this.revenue += n; this.ui.toast(`+$${n} ${why}`, 'money'); Sound.play('cash'); }
  spend(n, what) {
    const paid = Math.min(n, this.cash);
    this.cash -= paid;
    if (what === 'ingredients') this.expenses += paid; else this.upgrades += paid;
    return paid;
  }

  addXp(n) {
    this.xp += n;
    while (this.xp >= this.xpForNext) {
      this.xp -= this.xpForNext; this.level++;
      const prize = Math.round(T.economy.levelCashBase + T.economy.levelCashPerLevel * this.level);
      this.cash += prize;
      this.ui.toast(`Level up! You are now level ${this.level}. Reward: +$${prize}`, 'level'); Sound.play('level');
      const unlock = (T.foreignChefs.levels || []).indexOf(this.level);
      if (unlock >= 0) this.ui.toast(`New at level ${this.level}: you can hire a chef from another country (Staff).`, 'level');
      for (const d of (this.cuisine.extraDishes || []).filter(d => d.unlock === this.level))
        this.ui.toast(`New dish unlocked: ${d.name}! It sells for $${d.price}.`, 'level');
      if (this.level % 5 === 0) Platform.happyTime();
    }
  }

  // ---------------------------------------------------------------- small goals (TUNING.goals)
  goalValue(g) {
    switch (g.kind) {
      case 'served': return this.servedCount;
      case 'tables': return this.tablesOwned;
      case 'waiters': return this.staff.filter(s => s.role === 'waiter').length;
      case 'decor': return (this.decorOwned || []).length;
      case 'day': return this.day;
      case 'level': return this.level;
      // the long goal list (new, proposed)
      case 'revenue': return Math.floor(this.revenue);
      case 'play': return Math.floor(this.playTime / 60);
      case 'seats': return this.world.tables.length;
      case 'chefs': return this.staff.filter(s => s.role === 'chef' && !s.country).length;
      case 'foreign': return (this.foreign || []).length;
      case 'reno': return this.renoParts();
      case 'kitchen': return this.reno.kitchen;
      case 'tier': return this.tableTier || 0;
      case 'patio': return this.patio ? 1 : 0;
      case 'equip': return (this.equipOwned || []).length;
      case 'five': return this.fiveStars || 0;
      case 'special': return this.specials || 0;
      case 'rating': return this.stars && this.reviewCount >= 10 ? Math.floor(this.rating * 10 + 0.001) / 10 : 0;
      case 'services': return this.services ? Object.values(this.services).filter(Boolean).length : 0;
    }
    return 0;
  }
  // the goals on screen now: the first `show` not yet done
  activeGoals() { return T.goals.list.filter(g => !this.goalsDone.has(g.id)).slice(0, T.goals.show); }
  updateGoals() {
    if (this.tutorialActive) return;
    // a save from before the long goal list: the new goals it has already reached count as done, with no reward,
    // so an old restaurant does not get dozens of rewards at once
    if (this.goalsOld) { this.goalsOld = false; for (const g of T.goals.list) if (g.id.startsWith('g_') && this.goalValue(g) >= g.n) this.goalsDone.add(g.id); this.save(); }
    for (const g of this.activeGoals()) {
      if (this.goalValue(g) < g.n) continue;
      this.goalsDone.add(g.id); this.cash += g.reward;
      this.ui.toast(`Goal done: ${g.text.replace(/ \(.*\)$/, '')}! Reward: +$${g.reward}`, 'level'); Sound.play('level');
      this.save();
    }
  }

  tipOnce(key) {
    if (!TIPS[key] || this.tipsShown.has(key)) return '';
    this.tipsShown.add(key); return ' ' + TIPS[key];
  }

  // ---------------------------------------------------------------- guests
  // with staff: how many guests the team can look after, and is it behind right now (T.shop.family.pace)
  teamRoom() {
    const P = T.shop.family.pace, chefs = this.staff.filter(s => s.role === 'chef').length;
    return P.team + Math.min(this.waiterCount(), chefs) + (this.reno.kitchen || 0) + P.perPlayer * (this.net ? this.net.players : 1) + (this.rush ? T.rush.room : 0);
  }
  teamBehind() {
    let n = 0, used = 0;
    for (const g of this.guests) { const lim = this.patienceLimit(g); if (lim) { n++; used += g.t / lim; } }
    return n > 0 && used / n > T.shop.family.pace.waitShare;
  }
  waiterCount() { return this.staff.filter(s => s.role === 'waiter').length; }
  // waiters bring more guests: the wait between guests shrinks with each waiter
  waiterRush() { const n = this.waiterCount(); return n ? Math.max(T.guests.waiterArrivalMin, Math.pow(T.guests.waiterArrival, n)) : 1; }
  spawnGuest(forceSeat = null, kid = false, look = null) {
    const free = this.freeSeats.filter(s => !s.table.family);       // the lounge table is kept for families
    if (!forceSeat && !free.length) return null;
    const most = this.guestCap();
    if (!forceSeat && this.guests.filter(g => g.state !== 'leave').length >= most) return null;
    // prefer an empty table so guests do not crowd one table while another is free
    const empty = free.filter(s => s.table.seats.every(x => !x.guest && !x.dirty));
    const seat = forceSeat || pick(empty.length ? empty : free);
    const obj = peopleReady() ? makeCharacter({ look: look || randomLook() })      // every guest looks different
      : makeCharacter({ shirt: pick(SHIRTS), skin: pick(SKINS), hair: pick(HAIRS), pants: pick(['#2d2d3a', '#4a3b2a', '#30475e', '#555']) });
    // a family: two children at a set size, the grown-ups at least grown-up size (some looks are small already)
    if (kid) obj.scale.setScalar(T.shop.family.kidScale);
    else if (forceSeat && obj.scale.y < 0.95) obj.scale.setScalar(1);
    const g = this.makeMover(obj, this.waiterCount() ? T.guests.walkSpeedWithWaiter : T.guests.walkSpeed);
    g.pos.set(LAYOUT.spawn.x + rand(-1.5, 1.5), 0, LAYOUT.spawn.z);
    g.state = 'enter'; g.t = 0; g.seat = seat; g.dish = null; g.order = null; g.seated = false;
    // the meal: starter, main, drink and sweet, one after the other (the tutorial guest has only the main dish)
    g.courses = this.tutorialActive ? ['main'] : T.courses.order.slice(); g.course = 0;
    g.bill = 0; g.billXp = 0; g.billDishes = 0; g.billBurnt = 0;
    seat.guest = g;
    g.bubble = new CanvasSprite(128, 1.05); g.bubble.visible = false; this.world.scene.add(g.bubble.sprite);
    this.moveTo(g, seat.approach, () => this.sitDown(g));
    // a guest for an upper floor must walk in at the door and take the stairs: if the walk somehow does not
    // (reported by the owner on floors 2 and 3), say so in the console and send the guest round the stairs again
    if (seat.approach.y > 0.5) {
      const stairs = g.path.filter(p => Math.abs(p.x - STAIRS.laneX[0]) < 0.05 || Math.abs(p.x - STAIRS.laneX[1]) < 0.05).length;
      if (!g.path.length || g.path[0].y > 0.05 || stairs < 2) {
        console.warn('[WRT] upstairs guest without a stairs walk', seat.table.slot, g.path.length);
        g.path = this.route(g.pos.clone(), seat.approach);
      }
    }
    this.guests.push(g);
    Sound.play('door');
    return g;
  }

  sitDown(g) {
    g.seated = true; g.path = [];
    g.pos.copy(g.seat.sit); g.face = g.seat.face; g.obj.rotation.y = g.seat.face;
    this.setGuestState(g, 'waitMenu');
  }

  setGuestState(g, s) { g.state = s; g.t = 0; }

  // what the guest orders for the course they are on (see T.courses)
  dishForCourse(g) {
    const kind = (g.courses || ['main'])[g.course || 0], menu = this.menuDishes();
    const drinkish = d => lookFor(d).form === 'drink';
    if (kind === 'starter' && this.cuisine.starter) return this.cuisine.starter;
    if (kind === 'sweet' && this.cuisine.sweet) return this.cuisine.sweet;
    if (kind === 'drink') { const ds = menu.filter(drinkish); return ds.length ? pick(ds) : T.courses.drinkFallback; }
    const mains = menu.filter(d => !drinkish(d));
    return pick(mains.length ? mains : menu);
  }

  patienceLimit(g) {
    const k = (g.patience || 1) * (g.rushed ? T.rush.patience : 1) * (this.soloAssist ? T.solo.patienceMultiplier : 1) * (1 + this.decorOwned.length * T.decor.patiencePerPiece);
    if (g.state === 'waitMenu') return T.patience.menu * k;
    if (g.state === 'waitOrder') return T.patience.order * k;
    if (g.state === 'waitFood') return T.patience.food * k;
    return 0;
  }

  giveMenu(g) {
    if (g.state !== 'waitMenu') return false;
    this.noteWait(g);
    this.setGuestState(g, 'choosing'); g.chooseTime = rand(...T.guests.chooseTime);
    Sound.play('pop');
    return true;
  }

  // the order is written on a notepad (you can keep walking), then the ticket flies to the stand on the counter
  takeOrder(g, byPlayer = true, writer = null) {
    if (g.state !== 'waitOrder') return false;
    const order = { id: this.nextOrder++, dish: g.dish, guest: g, seat: g.seat, table: g.seat.table, steps: stepsFor(g.dish), stepIdx: 0, status: 'queued', burnt: false, claimed: null, ingredientsPaid: 0, ticket: 'writing' };
    this.orders.push(order); g.order = order;
    this.noteWait(g);
    this.setGuestState(g, 'waitFood');
    const who = writer || this.player;
    this.writers.push({ who, order, t: 0 });
    this.showWritingProps(who, true);
    if (byPlayer) this.ui.toast(`Writing ticket #${order.id}: ${g.dish.name} for table ${order.table.number}`, 'info');
    Sound.play('pop');
    return true;
  }
  updateWriters(dt) {
    for (const w of this.writers) {
      w.t += dt;
      if (w.t < T.tickets.writeSeconds || w.done) continue;
      w.done = true;
      this.showWritingProps(w.who, this.writers.some(x => x !== w && !x.done && x.who === w.who));
      if (w.who.job && w.who.job.thing === 'write') w.who.job = null;
      const o = w.order; if (o.status === 'cancelled') continue;
      // the paper flies from the writer's hand to the end of the stand's row
      o.ticket = 'flying';
      const S = this.world.ticketStand, n = this.orders.filter(x => x.ticket === 'stand').length;
      const mesh = this.world.ticketMesh(o, 0.2);
      const from = w.who.pos.clone().add(new THREE.Vector3(0, 1.4, 0));
      const to = S.pos.clone().add(new THREE.Vector3(-0.45 + Math.min(5, n) * 0.18, 0.4, 0));
      this.world.fly(mesh, from, to, T.tickets.flySeconds * (1 + from.distanceTo(to) / 20), 0.9, m => {
        this.world.scene.remove(m); m.userData.dispose();
        if (o.status !== 'cancelled') { o.ticket = 'stand'; Sound.play('bell'); }
      }, 9);
    }
    this.writers = this.writers.filter(w => !w.done);
    this.world.hangTickets(this.orders.filter(o => o.ticket === 'stand' && o.status === 'queued' && !o.claimed));
  }
  // the notepad in the left hand and the pen in the right, only while writing
  showWritingProps(who, on) {
    const u = who.obj.userData; if (!u.arms) return;
    if (!u.pad) {
      const [AL, AR] = u.arms;
      u.pad = netModel('ck_notepad');
      u.pad.position.set(0, -0.31, 0.05); u.pad.rotation.set(0.25, 0, 0); u.pad.scale.setScalar(1.3); AL.elbow.add(u.pad);
      u.pen = netModel('ck_pen');
      u.pen.position.set(0, -0.3, 0.03); u.pen.rotation.set(-1.2, 0, 0); AR.elbow.add(u.pen);
    }
    u.pad.visible = u.pen.visible = on; u.writing = on;
  }

  serve(g, order) {
    if (g.virtual) return this.serveVirtual(g, order);
    if (g.state !== 'waitFood' || g.order !== order) return false;
    order.status = 'served'; this.noteWait(g);
    // a drink is picked up and sipped (asked for by the owner: they used to "eat" it with a fork)
    const drink = lookFor(order.dish).form === 'drink';
    this.setGuestState(g, 'eating'); g.eatTime = rand(...(drink ? T.courses.drinkTime : T.guests.eatTime));
    g.drinking = drink; g.drunk = 0;
    const d = makeDish(order.dish, T.tableDishScale); d.position.copy(g.seat.plate); this.world.scene.add(d); g.seat.dishMesh = d;
    // the food on the plate gets smaller bite by bite (the plate, bowl or glass stays); a drink goes down sip by sip
    g.bites = []; g.liquid = [];
    d.traverse(m => {
      if (!m.isMesh || m.userData.container) return;
      if (!drink) g.bites.push({ m, s: m.scale.clone() });
      else if (m.scale.x >= 0.02 && m.position.y < 0.26) g.liquid.push({ m, s: m.scale.clone(), p: m.position.clone() });   // not the straw or the lemon
    });
    this.giveCutlery(g, order.dish, !drink);
    Sound.play('plate');
    return true;
  }
  // the glass (or cup) goes from the table into the guest's right hand, and back
  holdGlass(g, on) {
    const u = g.obj.userData, d = g.seat.dishMesh; if (!u.arms || !d) return;
    if (!u.drinkPivot) { u.drinkPivot = netModel('pivot'); u.drinkPivot.position.set(0, -0.3, 0.04); u.arms[1].elbow.add(u.drinkPivot); }
    if (on) {
      if (d.parent) d.parent.remove(d);
      d.position.set(0, -0.1, 0.08); d.rotation.set(0, 0, 0); d.scale.setScalar(0.8);
      u.drinkPivot.add(d); u.glassHeld = true;
    } else {
      if (d.parent) d.parent.remove(d);
      d.position.copy(g.seat.plate); d.rotation.set(0, 0, 0); d.scale.setScalar(T.tableDishScale);
      this.world.scene.add(d); u.glassHeld = false;
    }
  }
  // a fork, or chopsticks for East Asian food, in the right hand while eating, with a bite on it on the way up
  giveCutlery(g, dish, on) {
    const u = g.obj.userData; if (!u.arms) return;
    if (!u.cutlery) {
      const chop = ['JPN', 'CHN', 'KOR', 'VNM', 'TWN', 'HKG', 'MNG', 'SGP'].includes(this.cuisine.iso3);
      u.cutlery = netModel(chop ? 'ck_chopsticks' : 'ck_fork');
      u.cutlery.position.set(0, -0.29, 0.03); u.cutlery.rotation.set(-1.9, 0, 0);
      u.arms[1].elbow.add(u.cutlery);
      u.bite = netModel('bite');
      u.bite.position.set(0, 0.17, 0); u.cutlery.add(u.bite);
    }
    if (dish) { const col = lookFor(dish).color; u.bite.material.color.set(col); u.bite.userData.net = ['model', 'bite', col]; }
    u.cutlery.visible = on; u.eating = on;
  }

  finishEating(g) {
    const tip = this.tableTier ? T.shop.tableTiers[this.tableTier - 1].tip : 0;      // the table settings: guests pay a little more
    const o = g.order, pay = Math.round(o.dish.price * (o.burnt ? T.economy.burntPayFactor : 1) * (1 + tip + this.rushPay()));
    const seat = g.seat;
    if (g.obj.userData.glassHeld) this.holdGlass(g, false);
    if (seat.dishMesh) { if (seat.dishMesh.parent) seat.dishMesh.parent.remove(seat.dishMesh); seat.dishMesh = null; }
    // the meal goes on the bill; the guest pays for everything at the end
    g.bill += pay; g.billXp += o.dish.price + T.economy.xpBonusPerOrder; g.billDishes++; if (o.burnt) g.billBurnt++;
    g.lastDish = o.dish;
    if (g.course < g.courses.length - 1) {
      // the next course: they already know what they want, someone just has to take the order
      g.course++; g.order = null; g.drinking = false; g.dish = this.dishForCourse(g);
      this.setGuestState(g, 'waitOrder'); Sound.play('pop');
      return;
    }
    this.leaveBill(g);
    if (g.family) {                                          // a family waits at the table until everyone has finished
      g.mealDone = true; this.setGuestState(g, 'waitFamily');
      this.familyCheck(g.family);
      return;
    }
    this.guestLeave(g, null);
  }
  // the guest leaves the money on the table; clearing the dishes takes it (no cashier trip, no "waited to pay")
  leaveBill(g) {
    const seat = g.seat; if (!g.billDishes || seat.dirty) return;
    seat.dirty = { pay: Math.round(g.bill * (g.payFactor || 1)), xp: g.billXp, count: g.billDishes, burnt: g.billBurnt, name: (g.lastDish || g.dish).name };
    const dm = netModel('dirtyplate');
    dm.position.copy(seat.plate); this.world.scene.add(dm); seat.dirtyMesh = dm;
    seat.dirtySprite = seat.dirtySprite || new CanvasSprite(128, 0.9);
    seat.dirtySprite.sprite.position.copy(seat.plate).add(new THREE.Vector3(0, 1.3, 0));
    seat.dirtySprite.draw('dirty', (c, s) => drawBubble(c, s, 'dirty', null, null), ['bubble', 'dirty', null, null]);
    this.world.scene.add(seat.dirtySprite.sprite); seat.dirtySprite.visible = true;
  }

  clearSeat(seat, by) {
    if (!seat.dirty) return false;
    const { pay, xp, count, burnt, name } = seat.dirty;
    seat.dirty = null;
    if (seat.dirtyMesh) { this.world.scene.remove(seat.dirtyMesh); seat.dirtyMesh = null; }
    if (seat.dirtySprite) seat.dirtySprite.visible = false;
    const what = count > 1 ? `meal of ${count} dishes, table ${seat.table.number}` : `${name}, table ${seat.table.number}`;
    this.money(pay, burnt ? `${what} (${burnt} burnt, half price)` : what);
    this.addXp(xp);
    this.servedCount++;
    for (let i = 0; i < 6 && !this.ui.reducedFx; i++) this.world.puff(seat.plate.clone().add(new THREE.Vector3(0, 0.2, 0)), '#ffd84a', 1.6, 0.06);
    return true;
  }

  guestLeave(g, reasonKey) {
    if (g.state === 'leave') return;
    if (reasonKey) {
      // explain every loss: why, what it cost, and (once) what to do about it
      const o = g.order;
      let msg = `A guest left: ${REASONS[reasonKey]}.`;
      if (o) {
        msg += ` Lost $${o.dish.price}`;
        if (o.ingredientsPaid) msg += ` (and $${o.ingredientsPaid} of ingredients)`;
        msg += '.';
      }
      msg += this.tipOnce(reasonKey);
      this.ui.toast(msg, 'loss'); Sound.play('error');
      this.lostCount++; this.comboLost();
      if (o) this.cancelOrder(o);
      g.bubble.draw('angry', (c, s) => drawBubble(c, s, 'angry', null, null), ['bubble', 'angry', null, null]);
      if (g.billDishes) this.leaveBill(g);      // a guest who gives up after some courses still pays for what they ate
    }
    this.leaveReview(g, reasonKey);
    g.seat.guest = null;
    if (g.seated) { g.pos.copy(g.seat.approach); g.seated = false; }
    this.setGuestState(g, 'leave');
    this.moveTo(g, LAYOUT.spawn.clone().add(new THREE.Vector3(rand(-3, 3), 0, 2)), () => { g.gone = true; });
    if (g.family) this.familyCheck(g.family);                 // the rest of the family may have been waiting for this one
  }

  cancelOrder(o) {
    o.status = 'cancelled';
    for (const st of Object.values(this.stations)) if (st.order === o) this.resetStation(st);
    for (const w of [this.player, ...this.staff, ...(this.net ? this.net.movers() : [])]) {
      if (this.trayOrders(w).includes(o)) this.removeFromTray(w, o);
      else if (w.carry && w.carry.order === o) this.dropCarry(w);
    }
    const pi = this.passDishes.findIndex(p => p.order === o);
    if (pi >= 0) { this.world.scene.remove(this.passDishes[pi].mesh); this.passDishes.splice(pi, 1); this.layoutPass(); }
  }

  updateGuests(dt) {
    const frozen = this.tutorialActive && T.solo.freezePatienceDuringTutorial;
    for (const g of this.guests) {
      this.stepMover(g, dt);
      const waiting = g.state === 'waitMenu' || g.state === 'waitOrder' || g.state === 'waitFood';
      if (!(frozen && waiting)) g.t += dt;
      switch (g.state) {
        case 'enter': if (g.t > 40) this.guestLeave(g, null); break;
        case 'choosing': if (g.t >= g.chooseTime) { g.dish = this.dishForCourse(g); this.setGuestState(g, 'waitOrder'); Sound.play('pop'); } break;
        case 'eating': {
          if (g.drinking) {
            // a drink: pick the glass up, then sip; the drink goes down a little with every sip
            const u = g.obj.userData;
            if (!u.glassHeld && g.t > 0.7) this.holdGlass(g, true);
            if (u.sipping) g.drunk = (g.drunk || 0) + dt;
            const f = Math.max(0.08, 1 - (g.drunk || 0) / Math.max(1, g.eatTime * 0.3)), base = g.seat.dishMesh && g.seat.dishMesh.userData.drink === 'cup' ? 0.03 : 0.015;
            for (const L of g.liquid || []) { L.m.position.y = base + (L.p.y - base) * f; if (L.s.y > 0.05) L.m.scale.y = L.s.y * f; }
            if (g.seat.dishMesh) g.seat.dishMesh.userData.netEat = [1, Math.round(f * 50) / 50, base];   // multiplayer: friends see it too
            if (g.t >= g.eatTime) { this.holdGlass(g, false); this.finishEating(g); }
            break;
          }
          const k = Math.min(1, g.t / g.eatTime), bites = Math.floor(k * 6) / 6;      // six bites, each one takes some food
          for (const b of g.bites || []) b.m.scale.copy(b.s).multiplyScalar(Math.max(0.12, 1 - bites * 0.88));
          if (g.seat.dishMesh) g.seat.dishMesh.userData.netEat = [0, Math.max(0.12, 1 - bites * 0.88)];
          if (g.t >= g.eatTime) { this.giveCutlery(g, null, false); this.finishEating(g); }
          break;
        }
        case 'waitMenu': if (g.t >= this.patienceLimit(g)) this.guestLeave(g, 'menu'); break;
        case 'waitOrder': if (g.t >= this.patienceLimit(g)) this.guestLeave(g, 'order'); break;
        case 'waitFood': if (g.t >= this.patienceLimit(g)) this.guestLeave(g, 'food'); break;
      }
      animateCharacter(g.obj, g.vel, dt, { seated: g.seated, eating: g.state === 'eating' && !g.drinking, drinking: g.state === 'eating' && !!g.drinking, cheer: !!g.cheer });
      // bubble: an icon for what they need, with a patience ring
      const lim = this.patienceLimit(g), ring = lim ? Math.max(0, 1 - g.t / lim) : null;
      const kind = { waitMenu: 'menu', choosing: 'dots', waitOrder: 'order', waitFood: 'food' }[g.state];
      g.bubble.sprite.position.set(g.pos.x, g.pos.y + (g.seated ? 2.35 : 2.6) * Math.min(1, g.obj.scale.y + 0.15), g.pos.z);
      if (g.state === 'leave') {                             // on the way out: angry (if they were), then the stars they gave
        const angry = g.bubble.key === 'angry';
        if (g.starsGiven && (!angry || g.t > 1.6)) { const k = 'stars' + g.starsGiven; g.bubble.draw(k, (c, s) => drawBubble(c, s, k, null, null), ['bubble', k, null, null]); }
        g.bubble.visible = (angry || !!g.starsGiven) && g.t < 5;
      }
      else if (kind) {
        g.bubble.visible = true;
        const q = ring == null ? '' : Math.round(ring * 40);
        g.bubble.draw(kind + q + (g.dish ? g.dish.name : ''), (c, s) => drawBubble(c, s, kind, g.dish, ring, g.badge), ['bubble', kind, g.dish || null, ring == null ? null : q / 40, g.badge || null]);
      } else if (g.badge && g.state === 'enter') {             // a special guest is easy to spot on the way in
        g.bubble.visible = true;
        g.bubble.draw('badge', (c, s) => drawBubble(c, s, 'badge', null, null, g.badge), ['bubble', 'badge', null, null, g.badge]);
      } else g.bubble.visible = false;
    }
    for (const g of this.guests.filter(x => x.gone)) { this.world.scene.remove(g.obj); this.world.scene.remove(g.bubble.sprite); }
    this.guests = this.guests.filter(x => !x.gone);
  }

  // ---------------------------------------------------------------- the working day
  snapshot() { return { revenue: this.revenue, expenses: this.expenses, upgrades: this.upgrades, served: this.servedCount, lost: this.lostCount, cash: this.cash, reviews: this.reviewCount, starSum: this.starSum, specials: this.specials }; }
  get isOpenNow() { return this.signOpen && this.clock >= this.hours.open * 60 && this.clock < this.hours.close * 60; }
  static clockText(min) { const m = Math.floor(min) % (24 * 60); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }

  updateClock(dt) {
    const open = this.hours.open * 60, close = this.hours.close * 60;
    if (this.tutorialActive) {            // while learning, time stands still at opening time and the sign is open
      this.clock = Math.max(this.clock, open); if (!this.signOpen) this.setSign(true, true); return;
    }
    const before = this.clock;
    this.clock += dt * 60 / T.day.realSecondsPerHour;
    if (before < open && this.clock >= open && !this.signOpen)
      this.ui.toast(`It is ${Game.clockText(open)}: opening time! Turn the sign in the front window to OPEN.`, 'level');
    if (before < close - 30 && this.clock >= close - 30) this.ui.toast(`Half an hour to closing time (${Game.clockText(close)}).`, 'info');
    if (this.signOpen && this.clock >= close) { this.setSign(false, true); this.ui.toast(`${Game.clockText(close)}: closing time. No new guests; finish serving the ones inside.`, 'info'); }
    // the day ends (nightfall, then the report) only when every guest has finished and walked out of the door
    // (asked for by the owner: the night used to come while guests were still being served). Guests still inside
    // finish their meal however late it gets; only a guest stuck for 3 hours after closing is no reason to wait.
    const inside = this.guests.some(g => !g.virtual && (g.state !== 'leave' || g.pos.z < LAYOUT.spawn.z - 1.5));
    const svcBusy = this.guests.some(g => g.virtual && g.state !== 'leave');
    if (!this.pendingNextDay && this.clock >= close && ((!inside && !svcBusy) || this.clock >= close + 180)) this.endDay();
  }

  setSign(open, quiet) {
    this.signOpen = open; this.world.setDoorSign(open);
    if (quiet) return;
    Sound.play('click');
    const o = this.hours.open * 60, c = this.hours.close * 60;
    if (open && this.clock < o) this.ui.toast(`Open! Guests come from ${Game.clockText(o)} to ${Game.clockText(c)}.`, 'info');
    else if (open && this.clock >= c) this.ui.toast(`It is after closing time (${Game.clockText(c)}). Guests come again tomorrow.`, 'info');
    else this.ui.toast(open ? 'The sign says OPEN: guests are on their way.' : 'The sign says CLOSED: no new guests will come in.', 'info');
    this.save();
  }

  setHours(open, close) {
    const D = T.day;
    open = Math.max(D.earliestOpen, Math.min(open, D.latestClose - D.minOpenHours));
    close = Math.max(open + D.minOpenHours, Math.min(close, D.latestClose));
    this.hours = { open, close }; this.world.setHoursBoard(open, close); this.save();
  }

  endDay() {
    if (this.rush) this.endRush();
    for (const s of this.seats) if (s.dirty) this.clearSeat(s, null);    // the last tables are cleared and paid before counting
    const a = this.dayStart, r = {
      day: this.day, revenue: this.revenue - a.revenue, ingredients: this.expenses - a.expenses, purchases: this.upgrades - a.upgrades,
      served: this.servedCount - a.served, lost: this.lostCount - a.lost, cashStart: a.cash, cashEnd: this.cash,
      reviews: this.reviewCount - (a.reviews || 0), starSum: this.starSum - (a.starSum || 0), rating: this.rating, specials: this.specials - (a.specials ?? this.specials),
      rush: { ...this.rushDay }, combo: { ...this.comboDay },
      chefs: this.chefRanking(),                             // playing with friends: who did what today (friends.js)
    };
    r.spent = r.ingredients + r.purchases; r.profit = r.revenue - r.spent;
    this.lastReport = r; this.pendingNextDay = true;
    this.save();
    // nightfall first (the sun sets, the moon rises), then the day report
    const report = () => { this.paused = false; this.ui.openPanel('day', this); Sound.play(r.profit >= 0 ? 'level' : 'click'); };
    if (this.world.dayNight && !this.ui.panelOpen) { this.paused = true; this.world.dayNight.nightfall(report); }
    else report();
  }

  startNextDay() {
    this.pendingNextDay = false;
    this.day++; this.clock = this.hours.open * 60 - T.day.prepMinutes;
    this.setSign(false, true); this.dayStart = this.snapshot(); this.specialNewDay(); this.newChefDay(); this.rushNewDay();
    this.ui.toast(`Day ${this.day} begins. It is ${Game.clockText(this.clock)}; you open at ${Game.clockText(this.hours.open * 60)}.`, 'level');
    this.save();
  }

  updateSpawning(dt) {
    if (!this.tutorialActive && !this.isOpenNow) return;      // guests only come while the restaurant is open
    if (this.tutorialActive) {
      // one guest at a time while learning
      if (this.tutorial.step === 'guest' && !this.guests.length && this.tutorial.ready) { this.spawnTimer -= dt; if (this.spawnTimer <= 0) { this.tutorial.guest = this.spawnGuest(); this.spawnTimer = 3; } }
      return;
    }
    if (this.dueSpecial(dt)) return;                         // a critic, a VIP or a birthday party is next (special.js)
    // families for the lounge: now and then, when the long table is free and the room is not full
    if (this.lounge) {
      this.familyT -= dt;
      if (this.familyT <= 0) {
        const room = Math.min(this.guestCap() - 2, this.teamRoom() - T.shop.family.size[0]);
        if (this.guests.filter(g => g.state !== 'leave').length <= room && !this.teamBehind() && this.spawnFamily()) {
          this.ui.toast('A family is here for the family lounge!', 'info');
          this.familyT = T.shop.family.everySec * 1.5;
        } else this.familyT = 1;                             // room is being made for them: look again in a moment
      }
    }
    this.spawnTimer -= dt;
    // (with staff: in every restaurant, not only with the lounge. Guests have more patience now, so without this a small
    // kitchen filled up with guests who all waited and hardly anyone got to the end of their meal)
    if (this.staff.length && this.spawnTimer <= 0 && (this.teamBehind() || this.guests.filter(g => g.state !== 'leave').length >= this.teamRoom())) { this.spawnTimer = 1; return; }
    if (this.spawnTimer > 0) return;
    const g = this.spawnGuest();
    if (g) this.spawnTimer = rand(...T.guests.spawnInterval) * (this.soloAssist ? T.solo.arrivalMultiplier : 1) * this.waiterRush() * this.ratingRush() * this.rushArrival();
    else this.spawnTimer = 2;   // no free seat: no guest is sent (nobody is turned away at the door), look again soon
  }

  // ---------------------------------------------------------------- carrying
  setCarry(who, carry) {
    who.carry = carry;
    const holder = who.obj.userData.carry;
    holder.traverse(m => m.userData.dispose?.());
    holder.clear();
    if (!carry) return;
    const o = carry.order;
    if (carry.kind === 'ticket') {                           // the paper held up in front, readable
      const m = this.world.ticketMesh(o, 0.2); m.position.set(-0.12, 0.1, 0.05); m.rotation.set(0.45, Math.PI, -0.08);
      holder.add(m); return;
    }
    if (carry.kind === 'dish') {
      // finished dishes ride on a serving tray, up to T.tray.size of them (asked for by the owner)
      if (!carry.orders) carry.orders = [o];
      const tray = netModel('dw_tray');
      tray.scale.multiplyScalar(T.tray.trayScale); tray.position.y -= 0.05 + 0.03 * (T.tray.trayScale - 1); holder.add(tray);
      carry.orders.forEach((x, i) => {
        const m = makeDish(x.dish, T.tray.dishScale), [sx, sz] = T.tray.slots[i] || [0, 0];
        m.position.set(sx, -0.02, sz); holder.add(m);
      });
      return;
    }
    else { const tray = netModel('rawtray'); holder.add(tray); const r = makeRaw(o.dish); r.position.y = 0.02; holder.add(r); }
  }
  dropCarry(who) { this.setCarry(who, null); }
  // the tray: the finished dishes someone carries, and how many more fit (0 when the hands hold a ticket or raw food)
  trayOrders(who) { const c = who.carry; return c && c.kind === 'dish' ? (c.orders || [c.order]) : []; }
  trayRoom(who) { const c = who.carry; return !c ? T.tray.size : c.kind === 'dish' ? T.tray.size - this.trayOrders(who).length : 0; }
  addToTray(who, o) { const list = [...this.trayOrders(who), o]; this.setCarry(who, { kind: 'dish', orders: list, order: list[0] }); }
  // a finished dish can be taken from a cooker with a tray in hand (it goes to the counter, or onto the tray)
  trayTakes(st) { const c = this.player.carry; return c && c.kind === 'dish' && st.order && st.order.stepIdx + 1 >= st.order.steps.length && this.trayRoom(this.player) > 0; }
  removeFromTray(who, o) { const list = this.trayOrders(who).filter(x => x !== o); this.setCarry(who, list.length ? { kind: 'dish', orders: list, order: list[0] } : null); }

  // ---------------------------------------------------------------- stations
  stationAccepts(st, order) { return order && st.def.steps.includes(order.steps[order.stepIdx]); }

  // the oldest ticket nobody has started whose first step this station does
  nextTicketFor(st) {
    return this.orders.find(o => o.status === 'queued' && !o.claimed && o.ticket === 'stand' && this.stationAccepts(st, o));
  }
  // the oldest ticket hanging on the stand
  standTicket() { return this.orders.find(o => o.status === 'queued' && !o.claimed && o.ticket === 'stand'); }
  takeTicket(who, o) { o.claimed = who; o.reserved = null; o.ticket = 'hand'; this.setCarry(who, { kind: 'ticket', order: o }); Sound.play('pick'); }

  startAtStation(st, order, who) {
    if (order.status === 'queued') {
      order.status = 'active';
      order.ingredientsPaid = this.spend(ingredientCost(order.dish), 'ingredients');
    }
    order.claimed = who; order.ticket = 'used';
    st.order = order; st.by = who; st.progress = 0; st.t = 0;
    const step = order.steps[order.stepIdx];
    st.phase = st.def.hold ? 'hold' : 'cooking';
    st.dur = st.def.hold ? T.cooking.holdTime[step] : Math.max(T.cooking.cookTimeMin, order.dish.prepTime || 6);
    st.dur /= this.equipSpeed(step);                          // kitchen equipment makes its steps faster
    if (st.model) st.w.holder.remove(st.model);
    if (st.rig && st.rig.dispose) st.rig.dispose();
    st.rig = makeCookRig(st.def.kind || st.def.id, order.dish, step, order);  // pot, pan, grill, board... and the ticket, in the close-up
    st.model = st.rig.group; st.w.holder.add(st.model);
    if (who === this.player && !who.remote) this.focusSt = st;   // the camera goes in close while you work (not for a friend)
    if (!st.def.hold) Sound.play('sizzle');
  }

  resetStation(st) {
    st.order = null; st.phase = 'idle'; st.by = null; st.progress = 0; st.t = 0;
    if (st.model) { st.w.holder.remove(st.model); st.model = null; }
    if (st.rig && st.rig.dispose) st.rig.dispose();
    st.rig = null;
    st.w.gauge.visible = false;
  }

  // a step finished: the food goes to the hands of whoever takes it
  takeFromStation(st, who) {
    const o = st.order;
    if (st.phase === 'done' && st.t > T.cooking.grace + T.cooking.burnTime) o.burnt = true;
    if (!o.burnt && (who === this.player || (who && who.remote))) this.chefPoint('cook', who);
    o.stepIdx++;
    const from = st.w.holder.position.clone();
    if (st.w.holder.userData.lowFocus) from.add(new THREE.Vector3(0, -0.8, 0.2));   // out of the oven's mouth
    this.resetStation(st);
    if (o.stepIdx >= o.steps.length) {
      o.status = 'ready';
      // the finished dish goes onto the counter by itself, where a waiter (or you) picks it up
      if (this.passDishes.length < T.cooking.passSlots) {
        o.claimed = null;
        const mesh = makeDish(o.dish, 1.0), entry = { order: o, mesh, claimed: null, flying: true };
        this.passDishes.push(entry);
        const i = this.passDishes.indexOf(entry), to = new THREE.Vector3(LAYOUT.passX - 1.05 + i * 0.7, 1.08, LAYOUT.counterZ);
        this.world.fly(mesh, from, to, 0.75, 0.7, () => { entry.flying = false; this.layoutPass(); Sound.play('plate'); });
        if (who === this.player) this.ui.toast(`${o.dish.name} is on the counter for table ${o.table.number}.`, 'money');
      } else {
        this.addToTray(who, o);
        if (who === this.player) this.ui.toast('The counter is full: it goes on your tray, serve it yourself.', 'info');
      }
    }
    else this.setCarry(who, { kind: 'prep', order: o });
    Sound.play('pick');
  }

  phaseOf(st) {
    if (st.phase !== 'done') return st.phase;
    if (st.t <= T.cooking.grace) return 'ready';
    if (st.t <= T.cooking.grace + T.cooking.burnTime) return 'burning';
    return 'burnt';
  }

  updateStations(dt) {
    for (const st of Object.values(this.stations)) {
      const g = st.w.gauge;
      if (st.phase === 'idle') { g.visible = false; continue; }
      if (st.phase === 'cooking') {
        st.t += dt * this.rushHurry();
        // pans and fryers sizzle while you stand near them
        if (/fry|grill|stove|wok/.test(st.def.id) && this.player.pos.distanceTo(st.w.approach) < 3 && Math.random() < dt * 3) Sound.play('sizzle');
        if (st.t >= st.dur) { st.phase = 'done'; st.t = 0; Sound.play('ding'); }
      } else if (st.phase === 'done') {
        st.t += dt;
        const ph = this.phaseOf(st);
        if (ph === 'burnt' && !st.order.burnt) { st.order.burnt = true; this.ui.toast(`${st.order.dish.name} burnt! The guest will pay half.`, 'loss'); Sound.play('error'); }
      } else if (st.phase === 'hold') {
        const worker = st.by;
        const near = worker && worker.pos.distanceTo(st.w.approach) < REACH;
        const active = this.workingAt(worker, st, near);
        if (active) {
          const sp = this.rushHurry() * (worker === this.player || worker.remote ? 1 : T.staff.chefWorkSpeed) * (this.reno.kitchen >= 3 ? T.reno.chefKitchenSpeed : 1);
          st.progress += dt * sp / st.dur;
          if (worker === this.player && Math.random() < dt * 6) this.ui.vibrate(8);
          if (worker === this.player) { st.sndT = (st.sndT || 0) + dt; if (st.sndT > 0.32) { st.sndT = 0; Sound.play((st.def.kind || st.def.id) === 'prep' ? 'chop' : 'pop'); } }
          if (st.progress >= 1) { const who = worker; this.takeFromStation(st, who); if (who === this.player) { this.ui.vibrate(30); } continue; }
        }
      }
      // gauge: dish picture + ring
      const ph = this.phaseOf(st);
      const prog = st.phase === 'hold' ? st.progress : st.phase === 'cooking' ? st.t / st.dur : 1;
      g.visible = true;
      g.draw(ph + Math.round(prog * 40) + st.order.dish.name, (c, s) => drawGauge(c, s, st.order.dish, prog, ph === 'hold' || ph === 'cooking' ? 'work' : ph),
        ['gauge', st.order.dish, Math.round(prog * 40) / 40, ph === 'hold' || ph === 'cooking' ? 'work' : ph]);
      // effects: steam while boiling, sizzle while frying, smoke when burning
      if (!this.ui.reducedFx) {
        st.w.fxTimer -= dt;
        if (st.w.fxTimer <= 0) {
          st.w.fxTimer = 0.18;
          const p = st.w.holder.position.clone().add(new THREE.Vector3(0, 0.3, 0));
          if (ph === 'burning' || ph === 'burnt') this.world.puff(p, '#444', 1.4, 0.2);
          else if (st.phase === 'cooking' && (st.def.id === 'grill' || st.def.id === 'fryer') && Math.random() < 0.4) this.world.puff(p, '#e8e2d8', 1.1, 0.12);
        }
      }
      // the cooking animation
      if (st.rig) {
        const worker = st.by, active = st.phase === 'hold' && worker && this.workingAt(worker, st, worker.pos.distanceTo(st.w.approach) < REACH, true);
        const burn = ph === 'burnt' ? 1 : ph === 'burning' ? Math.min(1, (st.t - T.cooking.grace) / T.cooking.burnTime) : 0;
        const rs = { phase: st.phase, prog: Math.min(1, prog), active: !!active, burn, focus: this.focusSt === st };
        st.rig.update(dt, rs);
        st.rig.group.userData.netAnim = rs;                     // multiplayer: friends play the rig with the same numbers
      }
    }
  }
  // is this worker working at the station right now? (you: holding USE; a friend in multiplayer: holding theirs;
  // a chef: busy there)
  workingAt(worker, st, near, anyPath = false) {
    if (!worker || !near) return false;
    if (worker.remote) return !!worker.remoteHold;
    if (worker === this.player) return this.holding && (anyPath || !this.player.path.length);
    return worker.working === st;
  }

  // ---------------------------------------------------------------- the pass
  layoutPass() {
    this.passDishes.forEach((p, i) => { if (!p.flying) p.mesh.position.set(LAYOUT.passX - 1.05 + i * 0.7, 1.08, LAYOUT.counterZ); });
  }
  putOnPass(who) {
    const list = this.trayOrders(who); if (!list.length) return false;
    if (this.passDishes.length >= T.cooking.passSlots) { if (who === this.player) this.ui.toast('The pass is full. Serve a dish first.', 'info'); return false; }
    const o = list[list.length - 1], mesh = makeDish(o.dish, 1.0);      // the last one put on the tray goes back first
    this.world.scene.add(mesh); this.passDishes.push({ order: o, mesh, claimed: null });
    this.layoutPass(); this.removeFromTray(who, o); o.claimed = null;
    Sound.play('plate');
    return true;
  }
  takeFromPass(who, entry) {
    const i = this.passDishes.indexOf(entry); if (i < 0) return false;
    if (this.trayRoom(who) <= 0) return false;
    this.world.scene.remove(entry.mesh); this.passDishes.splice(i, 1); this.layoutPass();
    this.addToTray(who, entry.order);
    return true;
  }

  // ---------------------------------------------------------------- the player's actions
  // tap/click on something: the chef never walks by himself. Close enough: use it. Too far: say so.
  onTap(target) {
    if (this.paused || !target || target.type === 'floor') return;
    if (target.type === 'nameSign') { this.interact(target); return; }   // renaming works from anywhere (asked for by the owner)
    const p = this.player, spot = this.approachFor(target, p.pos);
    if (p.pos.distanceTo(spot) < REACH) { this.interact(target); return; }
    if (!this._walkHint || performance.now() - this._walkHint > 4000) {
      this._walkHint = performance.now();
      this.ui.toast(`Walk closer first (${this.ui.inputMode === 'keys' ? 'WASD' : 'joystick'}), then ${this.ui.inputMode === 'keys' ? 'press E' : 'press USE'}.`, 'info');
    }
  }
  walkHint() { return this.ui.inputMode === 'keys' ? 'Walk with WASD' : 'Walk with the joystick'; }
  useHint() { return this.ui.inputMode === 'keys' ? 'press E' : 'press USE'; }

  approachFor(target, from) {
    if (target.type === 'station') return this.stations[target.id].w.approach;
    if (target.type === 'pass') { const k = this.world.pass.approachKitchen, d = this.world.pass.approachDining; return from.distanceTo(k) < from.distanceTo(d) ? k : d; }
    if (target.type === 'ticketStand') { const S = this.world.ticketStand; return from.distanceTo(S.approachKitchen) < from.distanceTo(S.approachDining) ? S.approachKitchen : S.approachDining; }
    if (target.type === 'table') {
      let best = target.table.approach[0], bd = 1e9;
      for (const a of target.table.approach) { const d = this.world.grid.path(from, a).reduce((s, q, i, arr) => s + (i ? q.distanceTo(arr[i - 1]) : q.distanceTo(from)), 0); if (d < bd) { bd = d; best = a; } }
      return best;
    }
    if (target.approach) return target.approach.reduce((a, b) => (from.distanceTo(b) < from.distanceTo(a) ? b : a));   // a sign or board out front
    return from;
  }

  // what pressing "use" would do here (for the button label and the E key)
  nearestTarget() {
    const p = this.player.pos;
    let best = null, bd = REACH;
    for (const t of this.world.tables) for (const a of t.approach) { const d = p.distanceTo(a); if (d < bd) { bd = d; best = { type: 'table', table: t }; } }
    for (const st of Object.values(this.stations)) { const d = p.distanceTo(st.w.approach); if (d < bd) { bd = d; best = { type: 'station', id: st.id }; } }
    for (const a of [this.world.pass.approachKitchen, this.world.pass.approachDining]) { const d = p.distanceTo(a); if (d < bd) { bd = d; best = { type: 'pass' }; } }
    const TS = this.world.ticketStand;
    if (TS) for (const a of [TS.approachKitchen, TS.approachDining]) { const d = p.distanceTo(a); if (d < bd) { bd = d; best = { type: 'ticketStand' }; } }
    if (p.y < 1) for (const pr of this.world.props || []) for (const a of pr.approach) { const d = Math.hypot(p.x - a.x, p.z - a.z); if (d < Math.min(bd, 1.5)) { bd = d; best = { type: pr.type }; } }
    return best;
  }

  describe(target) {
    if (!target) return null;
    const c = this.player.carry;
    if (target.type === 'table') {
      const t = target.table, seats = t.seats, mine = this.trayOrders(this.player).filter(x => x.table === t);
      if (mine.length) return mine.length > 1 ? `Serve ${mine.length} dishes (table ${t.number})` : `Serve ${mine[0].dish.name}`;
      if (seats.some(s => s.dirty)) return `Clear table ${t.number} and take the money`;
      if (seats.some(s => s.guest && s.guest.state === 'waitMenu')) return `Give the menu (table ${t.number})`;
      if (seats.some(s => s.guest && s.guest.state === 'waitOrder')) return `Take the order (table ${t.number})`;
      return null;
    }
    if (target.type === 'station') {
      const st = this.stations[target.id];
      if (st.phase === 'done') return c && !this.trayTakes(st) ? 'Hands full' : `Take ${st.order.dish.name}`;
      if (st.phase === 'hold' && st.by === this.player) return `Hold to ${STEP_LABEL[st.order.steps[st.order.stepIdx]].toLowerCase()} ${st.order.dish.name}`;
      if (c && c.kind === 'prep' && st.phase === 'idle' && this.stationAccepts(st, c.order)) return `Put ${c.order.dish.name} on the ${st.def.label.toLowerCase()}`;
      if (c && c.kind === 'ticket' && st.phase === 'idle' && this.stationAccepts(st, c.order)) return `Start ${c.order.dish.name} (ticket #${c.order.id})`;
      return null;
    }
    if (target.type === 'pass') {
      const pd = this.passDishes.find(x => !x.flying), n = this.trayOrders(this.player).length;
      if (pd && this.trayRoom(this.player) > 0) return `Take ${pd.order.dish.name} (table ${pd.order.table.number})` + (n ? ` · tray ${n + 1}/${T.tray.size}` : '');
      if (c && c.kind === 'dish') return 'Put a dish back on the counter';
    }
    if (target.type === 'ticketStand') {
      const t = this.standTicket();
      if (c && c.kind === 'ticket') return `Hang ticket #${c.order.id} back up`;
      if (!c && t) return `Take ticket #${t.id}: ${t.dish.name}`;
      return null;
    }
    if (target.type === 'doorSign') return this.signOpen ? 'Turn the sign to CLOSED' : 'Turn the sign to OPEN';
    if (target.type === 'hoursBoard') return 'Set opening hours';
    if (target.type === 'reviewBoard') return 'Read your reviews';
    if (target.type === 'nameSign') return 'Rename your restaurant';
    if (target.type === 'driveMic') return this.carAt && this.carAt(0) ? "Take the car's order (microphone)" : null;
    if (target.type === 'drivePay') { const v = this.carAt && this.carAt(1); return v && v.g ? `Take $${v.g.order.dish.price} from the car` : null; }
    if (target.type === 'driveWindow' || target.type === 'deliveryShelf') {
      const spot = this.svcSpots && this.svcSpots[target.type === 'driveWindow' ? 'drive' : 'delivery'];
      const x = this.trayOrders(this.player).find(o => o.table === spot);
      if (x) return target.type === 'driveWindow' ? `Hand the ${x.dish.name} to the car` : `Put the ${x.dish.name} out for the rider`;
      return null;
    }
    return null;
  }

  interact(target) {
    const p = this.player, c = p.carry;
    if (target.type === 'doorSign') {
      if (this.tutorialActive) { this.ui.toast('The sign stays OPEN while you learn. Finish (or skip) the tutorial first.', 'info'); return; }
      this.setSign(!this.signOpen); return;
    }
    if (target.type === 'hoursBoard') { this.ui.openPanel('hours', this); return; }
    if (target.type === 'reviewBoard') { this.ui.openPanel('reviews', this); return; }
    if (target.type === 'nameSign') { this.ui.openRename(this); return; }
    if (target.type === 'driveMic') { if (!this.driveTakeOrder()) this.ui.toast('No car at the speaker right now.', 'info'); return; }
    if (target.type === 'drivePay') { if (!this.driveTakePay()) this.ui.toast('No car waiting to pay right now.', 'info'); return; }
    if (target.type === 'driveWindow' || target.type === 'deliveryShelf') {
      const spot = this.svcSpots && this.svcSpots[target.type === 'driveWindow' ? 'drive' : 'delivery'];
      const x = this.trayOrders(p).find(o => o.table === spot);
      if (x && x.guest.state === 'toPay') { this.ui.toast('That car has not paid yet: take the money at the PAY window first.', 'info'); return; }
      if (x) { if (this.serve(x.guest, x)) { this.removeFromTray(p, x); this.chefPoint('serve'); this.comboServe(x); } }
      else if (c && c.kind === 'dish') this.ui.toast(`This ${c.order.dish.name} is for ${typeof c.order.table.number === 'number' ? 'table ' : 'the '}${c.order.table.number}.`, 'info');
      else this.ui.toast(target.type === 'driveWindow' ? 'Bring the dish for the car here when it is ready.' : 'Put delivery dishes here when they are ready.', 'info');
      return;
    }
    if (target.type === 'table') {
      const t = target.table;
      let did = false;
      if (c && c.kind === 'dish') {
        // serve every dish on the tray that is for this table
        for (const x of this.trayOrders(p).filter(x => x.table === t)) if (this.serve(x.guest, x)) { this.removeFromTray(p, x); did = true; this.chefPoint('serve'); this.comboServe(x); }
        if (did) return;
        const busy = t.seats.some(s => s.dirty || (s.guest && (s.guest.state === 'waitMenu' || s.guest.state === 'waitOrder')));
        if (!busy) { const o = c.order; this.ui.toast(`This ${o.dish.name} is for ${typeof o.table.number === 'number' ? 'table ' : 'the '}${o.table.number}.`, 'info'); return; }
      }
      for (const s of t.seats) if (s.dirty && this.clearSeat(s, p)) { did = true; this.chefPoint('clear'); }
      if (did) return;
      for (const s of t.seats) if (s.guest && s.guest.state === 'waitMenu' && this.giveMenu(s.guest)) { did = true; this.chefPoint('menu'); }
      if (did) return;
      for (const s of t.seats) if (s.guest && s.guest.state === 'waitOrder' && this.takeOrder(s.guest)) { did = true; this.chefPoint('order'); }
      return;
    }
    if (target.type === 'pass') {
      const pd = this.passDishes.find(x => !x.flying);
      if (pd && this.trayRoom(p) > 0) { this.takeFromPass(p, pd); Sound.play('pick'); return; }
      if (c && c.kind === 'dish') this.putOnPass(p);
      return;
    }
    if (target.type === 'ticketStand') {
      if (c && c.kind === 'ticket') { const o = c.order; this.dropCarry(p); o.ticket = 'stand'; o.claimed = null; Sound.play('pick'); return; }
      if (c) { this.ui.toast('Your hands are full.', 'info'); return; }
      const t = this.standTicket();
      if (!t) { this.ui.toast(this.writers.length || this.orders.some(o => o.ticket === 'flying') ? 'A ticket is on its way. Wait a moment.' : 'No tickets yet. Take an order at a table first.', 'info'); return; }
      this.takeTicket(p, t);
      const st = this.stationFor(t.steps[t.stepIdx]);
      this.ui.toast(`Ticket #${t.id}: ${t.dish.name} for table ${t.table.number}. It starts at the ${st.def.label.toLowerCase()}.`, 'info');
      return;
    }
    if (target.type === 'station') {
      const st = this.stations[target.id];
      if (st.phase === 'done') { if (c && !this.trayTakes(st)) this.ui.toast(c.kind === 'dish' ? 'Your tray is full, or this needs both hands: serve what you carry first.' : 'Your hands are full. Serve or put down what you carry first.', 'info'); else this.takeFromStation(st, p); return; }
      if (st.phase === 'hold') { if (st.by !== p) { this.ui.toast('The chef is using this station.', 'info'); return; } this.holdHintOnce(); return; }
      if (st.phase === 'cooking') { this.ui.toast(`${st.order.dish.name} is cooking. Come back when it shows READY.`, 'info'); return; }
      if (c && (c.kind === 'prep' || c.kind === 'ticket')) {
        if (this.stationAccepts(st, c.order)) { const o = c.order; this.dropCarry(p); this.startAtStation(st, o, p); if (st.def.hold) this.holdHintOnce(); return; }
        const need = c.order.steps[c.order.stepIdx];
        this.ui.toast(`${c.order.dish.name} ${c.kind === 'ticket' ? 'starts at' : 'needs'} the ${this.stationFor(need).def.label.toLowerCase()}${c.kind === 'ticket' ? '' : ' next'}.`, 'info'); return;
      }
      if (c) { this.ui.toast('Your hands are full.', 'info'); return; }
      // cooking starts with a ticket in your hand, from the stand on the counter
      if (this.standTicket()) this.ui.toast('First take a ticket from the ticket stand on the counter.', 'info');
      else if (this.orders.some(x => x.status === 'queued' && (x.ticket === 'writing' || x.ticket === 'flying'))) this.ui.toast('A ticket is on its way to the stand.', 'info');
      else this.ui.toast('No tickets yet. Take an order at a table first.', 'info');
    }
  }

  // the station for a step; with two of a kind (the bigger kitchen) a free one first
  stationFor(step) {
    const all = Object.values(this.stations).filter(s => s.def.steps.includes(step));
    return all.find(s => s.phase === 'idle' && !s.by) || all[0];
  }

  holdHintOnce() {
    if (this._holdHint) return; this._holdHint = true;
    this.ui.toast(this.ui.inputMode === 'keys' ? 'Hold E (or Space) to work.' : 'Press and hold the big HOLD button to work.', 'info');
  }

  // walking with WASD / arrows or the on-screen joystick (a half-pushed joystick walks slower)
  // a slow computer (few frames a second): the walk is done in small steps, so the chef keeps its real speed
  // and still cannot step through a wall
  keyboardMove(dx, dz, dt) {
    if (dt <= 0.05) return this.moveStep(dx, dz, dt);
    const n = Math.ceil(dt / 0.05), p = this.player; let sp = 0;
    for (let i = 0; i < n; i++) { this.moveStep(dx, dz, dt / n); sp += p.moveSpeed; }
    p.moveSpeed = sp / n;
  }
  moveStep(dx, dz, dt) {
    const p = this.player;
    p.moveSpeed = 0;
    if (!dx && !dz) return;
    p.path = []; p.onArrive = null;
    const len = Math.hypot(dx, dz), amt = Math.min(1, len), sp = p.speed * amt * dt;
    const nx = p.pos.x + dx / len * sp, nz = p.pos.z + dz / len * sp, W = this.world;
    const ox = p.pos.x, oz = p.pos.z;
    if (!p.stair) {
      // stepping onto stairs: only from their foot (going up) or their head (going down), not over the side rail
      const fl = W.flightAt(nx, nz, p.floor);
      if (fl && Math.abs(p.pos.x - fl.x) <= STAIRS.half) {
        const t = (nz - fl.zb) / (fl.zt - fl.zb);
        if ((fl.f === p.floor && t < 0.25) || (fl.f === p.floor - 1 && t > 0.75)) p.stair = fl;
      }
    }
    if (p.stair) {
      const fl = p.stair;
      p.pos.x = THREE.MathUtils.clamp(nx, fl.x - 0.3, fl.x + 0.3); p.pos.z = nz;
      const t = (p.pos.z - fl.zb) / (fl.zt - fl.zb);
      if (t < 0) { p.stair = null; p.floor = fl.f; }
      else if (t > 1) { p.stair = null; p.floor = fl.f + 1; }
      p.pos.y = p.stair ? (fl.f + t) * FH : p.floor * FH;
    } else {
      if (W.walkable(nx, p.pos.z, p.floor)) p.pos.x = nx;
      if (W.walkable(p.pos.x, nz, p.floor)) p.pos.z = nz;
      // the ground is a little lower on the road
      const T = W.town;
      p.pos.y = p.floor > 0 ? p.floor * FH : T && W.onRoad(p.pos.x, p.pos.z) ? -0.12 : 0;
    }
    p.face = Math.atan2(dx, dz);
    p.moveSpeed = Math.hypot(p.pos.x - ox, p.pos.z - oz) / dt;   // real speed (0 when walking into a wall)
  }

  // ---------------------------------------------------------------- staff
  // how many waiters / chefs may be hired now: more with floors 2 and 3 (waiters) and the kitchen extensions (chefs)
  staffCap(role) {
    const S = T.staff, R = this.reno;
    if (role === 'waiter') return S.waiterBase + S.waitersPerFloor * Math.min(2, R.floors || 0);
    return S.chefBase + S.chefsPerExtension * Math.max(0, Math.min(2, (R.kitchen || 0) - 3));
  }
  // what the staff panel shows when no more can be hired: what unlocks more
  capHint(role) {
    const R = this.reno, k = R.kitchen || 0;
    if (role === 'waiter') return R.floors < 1 ? 'Floor 2: +4' : R.floors < 2 ? 'Floor 3: +4' : 'Max';
    return k < 4 ? 'Kitchen ext.: +2' : k < 5 ? 'Kitchen ext. left: +2' : 'Max';
  }
  staffCount(role) { return this.staff.filter(s => s.role === role && !s.country).length; }
  addStaff(role, free) {
    const count = this.staffCount(role);
    const costs = role === 'waiter' ? T.staff.waiterHire : T.staff.chefHire;
    const cost = costs[Math.min(count, costs.length - 1)];
    if (!free) {
      if (count >= this.staffCap(role)) {
        const more = role === 'waiter' ? (this.reno.floors < 1 ? ' Build Floor 2 to hire 4 more.' : this.reno.floors < 2 ? ' Build Floor 3 to hire 4 more.' : '')
          : ((this.reno.kitchen || 0) < 4 ? ' The kitchen extension (right) lets you hire 2 more.' : this.reno.kitchen < 5 ? ' The kitchen extension (left) lets you hire 2 more.' : '');
        this.ui.toast(`You already have ${count} ${role}s.` + (more || ' That is the most.'), 'info'); return false;
      }
      if (this.cash < cost) { this.ui.toast(`Not enough cash: a ${role} costs $${cost}, you have $${this.cash}.`, 'loss'); return false; }
      this.spend(cost, 'upgrade');
    }
    const own = staffLook(role);                             // their own face and hair; the uniform comes from Looks
    const obj = peopleReady() ? makeCharacter({ look: this.staffDress(role, own) })
      : makeCharacter(role === 'waiter' ? { shirt: '#20232a', pants: '#20232a', skin: pick(SKINS), hair: pick(HAIRS), apron: true } : { shirt: '#ffffff', pants: '#555', hat: true, skin: pick(SKINS) });
    const s = this.makeMover(obj, role === 'waiter' ? T.staff.waiterSpeed : T.staff.chefSpeed);
    s.own = peopleReady() ? own : null; s.role = role; s.carry = null; s.job = null; s.working = null; s.idle = 0;
    s.pos.set(role === 'waiter' ? 5 : 4.5, 0, role === 'waiter' ? -1.5 : -5.2);
    this.staff.push(s);
    if (!free) { this.ui.toast(`You hired a ${role}!` + (role === 'waiter' ? ' They hand out menus, take orders, serve from the pass and clear tables.' : ' They cook tickets and put the dishes on the pass.'), 'money'); Sound.play('level'); this.save(); }
    return true;
  }

  // the restaurant's look (see DESIGNS in world.js): free to change, everything built stays
  setDesign(i) { this.world.applyDesign(i); this.design = this.world.design; this.save(); }
  hireCost(role) {
    const count = this.staffCount(role), costs = role === 'waiter' ? T.staff.waiterHire : T.staff.chefHire;
    return count >= this.staffCap(role) ? null : costs[Math.min(count, costs.length - 1)];
  }

  updateStaff(dt) {
    for (const s of this.staff) {
      this.stepMover(s, dt);
      animateCharacter(s.obj, s.vel, dt, { carrying: !!s.carry, working: !!s.working });
      if (s.path.length) continue;
      // standing at a station: face the worktop (they used to keep facing the way they walked in)
      for (const st of Object.values(this.stations)) {
        const a = st.w && st.w.approach;
        if (a && Math.abs(s.pos.x - a.x) < 0.4 && Math.abs(s.pos.z - a.z) < 0.4 && Math.abs(s.pos.y) < 0.5) { s.face = Math.PI; break; }
      }
      if (s.role === 'waiter') this.waiterThink(s); else if (s.role === 'drive') this.driveThink(s, dt); else this.chefThink(s, dt);
    }
  }

  claimed(thing) { return this.staff.some(s => s.job && (s.job.thing === thing || (s.job.things && s.job.things.includes(thing)))); }

  waiterThink(w) {
    if (w.job) return;
    // 1. carrying dishes on the tray: serve them, a table at a time
    if (w.carry) {
      if (w.carry.kind !== 'dish') { this.dropCarry(w); return; }
      for (const x of [...this.trayOrders(w)]) if (x.status === 'cancelled' || (x.guest.state !== 'waitFood' && x.guest.state !== 'toPay')) this.removeFromTray(w, x);
      const list = this.trayOrders(w); if (!list.length) return;
      const o = list.find(x => x.guest.state === 'waitFood'); if (!o) return;   // a drive-thru car that has not paid yet: keep the dish
      w.job = { thing: o };
      this.moveTo(w, this.closestApproach(o.table, w.pos), () => {
        w.job = null;
        for (const x of this.trayOrders(w).filter(x => x.table === o.table)) if (this.serve(x.guest, x)) this.removeFromTray(w, x);
      });
      return;
    }
    // a guest who has nearly run out of patience goes before everything else
    if (this.waiterServe(w, T.staff.waiterOrder.urgent)) return;
    // 2. dishes on the pass: up to a tray full in one trip
    const pds = this.passDishes.filter(p => !p.flying && !this.claimed(p) && p.order.guest.state === 'waitFood' && !(p.order.guest.virtual === 'drive' && this.driveStaffOn && this.driveStaffOn())).slice(0, T.tray.size);
    if (pds.length) { w.job = { thing: pds[0], things: pds }; this.moveTo(w, this.world.pass.approachDining, () => { w.job = null; for (const pd of pds) if (this.passDishes.includes(pd)) this.takeFromPass(w, pd); }); return; }
    // the drive-thru speaker and till (a car at either blocks the lane)
    if (this.driveWaiterTask(w)) return;
    // 3. menus, orders and dirty seats
    if (this.waiterServe(w)) return;
    // idle: wait near the pass, each waiter on a spot of their own (they used to all stand on one spot, inside each other)
    const spot = this.idleSpot(w);
    if (w.pos.distanceTo(spot) > 0.3) this.moveTo(w, spot, () => { w.face = 0; });
  }
  // the seat that needs a waiter most: a guest waiting for the menu or to order counts by how much of their patience is
  // used up, dirty dishes a set amount (T.staff.waiterOrder). least: only go for something at least this urgent
  waiterServe(w, least = 0) {
    const O = T.staff.waiterOrder, seats = this.seats, dirty = seats.some(s => !s.guest && !s.dirty && !s.table.family) ? O.dirty : O.dirtyFull;
    let best = null, top = -1;
    for (const s of seats) {
      const g = s.guest, asks = g && (g.state === 'waitMenu' || g.state === 'waitOrder');
      const u = asks ? g.t / this.patienceLimit(g) : s.dirty ? dirty : -1;
      if (u < least) continue;
      const v = u - Math.min(0.15, w.pos.distanceTo(s.table.pos) * 0.006);     // about the same: the nearer one
      if (v > top && !this.claimed(s)) { top = v; best = s; }
    }
    if (!best) return false;
    w.job = { thing: best };
    this.moveTo(w, this.closestApproach(best.table, w.pos), () => {
      w.job = null;
      const g = best.guest;
      if (g && g.state === 'waitMenu') { for (const s of best.table.seats) if (s.guest) this.giveMenu(s.guest); }     // a menu for everyone at the table
      else if (g && g.state === 'waitOrder') { if (this.takeOrder(g, false, w)) w.job = { thing: 'write' }; }
      else if (best.dirty) this.clearSeat(best, w);
    });
    return true;
  }
  // a free place to wait for each staff member: waiters in a row in front of the pass, chefs in a row in the kitchen
  idleSpot(s) {
    const same = this.staff.filter(x => x.role === s.role), i = Math.max(0, same.indexOf(s)), P = this.world.pass;
    // (up to 12 waiters: two rows of 6 in front of the counter; up to 8 chefs: left of the pass, then right of it)
    const v = s.role === 'waiter' ? P.approachDining.clone().add(new THREE.Vector3(1.6 + (i % 6) * 0.85, 0, i < 6 ? 0.6 : -0.15))
      : P.approachKitchen.clone().add(new THREE.Vector3(i < 4 ? -2.4 - i * 0.9 : 3.7 + (i - 4) * 0.8, 0, -0.2));
    v.y = 0; return v;
  }

  closestApproach(table, from) { return table.approach.reduce((a, b) => (from.distanceTo(a) <= from.distanceTo(b) ? a : b)); }

  chefThink(c, dt) {
    if (c.job) return;
    // carrying something: take it to the next station, or the finished dish to the pass
    if (c.carry) {
      const o = c.carry.order;
      if (o.status === 'cancelled') { this.dropCarry(c); return; }
      if (c.carry.kind === 'ticket') { this.dropCarry(c); o.claimed = null; o.ticket = 'stand'; return; }   // (interrupted) hang it back
      if (c.carry.kind === 'dish') {
        if (this.passDishes.length >= T.cooking.passSlots) return;
        c.job = { thing: o }; this.moveTo(c, this.world.pass.approachKitchen, () => { c.job = null; this.putOnPass(c); });
        return;
      }
      const st = Object.values(this.stations).find(s => s.phase === 'idle' && this.stationAccepts(s, o));
      if (!st) return;
      c.job = { thing: st }; this.moveTo(c, st.w.approach, () => { c.job = null; if (st.phase === 'idle' && c.carry) { this.dropCarry(c); this.startAtStation(st, o, c); if (st.def.hold) c.working = st; } });
      return;
    }
    // a finished dish of mine (or nobody's) waiting on a cooker
    const done = Object.values(this.stations).find(s => s.phase === 'done' && (s.by === c || !this.staff.includes(s.by)) && s.by !== this.player && !(s.by && s.by.remote && !s.by.gone) && !this.claimed(s));
    if (done) { c.job = { thing: done }; this.moveTo(c, done.w.approach, () => { c.job = null; if (done.phase === 'done') this.takeFromStation(done, c); }); return; }
    // still working at a hold station
    if (c.working) { if (c.working.phase !== 'hold' || c.working.by !== c) c.working = null; return; }
    // a cooker of mine is still cooking: wait for it
    if (Object.values(this.stations).some(s => s.by === c && s.phase === 'cooking')) return;
    // a new ticket: fetch it from the stand, then go to the station it starts at
    for (const o of this.orders) {
      if (o.status !== 'queued' || o.claimed || o.ticket !== 'stand') continue;
      // another chef already walking for this ticket
      if (o.reserved && o.reserved !== c && this.staff.includes(o.reserved) && o.reserved.job) continue;
      const st = Object.values(this.stations).find(s => s.phase === 'idle' && this.stationAccepts(s, o) && !this.claimed(s));
      if (!st) continue;
      // the ticket stays on the stand (and the player can still take it) until the chef is there and picks it up
      o.reserved = c; c.job = { thing: st };
      this.moveTo(c, this.world.ticketStand.approachKitchen, () => {
        if (o.reserved === c) o.reserved = null;
        if (o.status !== 'queued' || o.claimed || o.ticket !== 'stand') { c.job = null; return; }   // the player took it first
        this.takeTicket(c, o);
        this.moveTo(c, st.w.approach, () => {
          c.job = null;
          if (st.phase === 'idle' && o.status === 'queued' && st.by == null) { this.dropCarry(c); this.startAtStation(st, o, c); if (st.def.hold) c.working = st; }
          else { this.dropCarry(c); o.claimed = null; o.ticket = 'stand'; }
        });
      });
      return;
    }
    // nothing to do: go to my own waiting spot, so two chefs never stand inside each other
    if (!c.path.length) {
      const spot = this.idleSpot(c);
      if (c.pos.distanceTo(spot) > 0.3) this.moveTo(c, spot, () => { c.face = 0; });
    }
  }

  // ---------------------------------------------------------------- shop
  tableCost() { const i = this.tablesOwned - T.shop.startTables; return i < T.shop.tableCosts.length && this.tablesOwned < LAYOUT.tableSlots.length ? T.shop.tableCosts[i] : null; }
  buyTable() {
    const cost = this.tableCost();
    if (cost == null) { this.ui.toast('There is no room for more tables.', 'info'); return; }
    if (this.cash < cost) { this.ui.toast(`Not enough cash: a table costs $${cost}, you have $${this.cash}.`, 'loss'); return; }
    this.spend(cost, 'upgrade'); const t = this.world.addTable(this.tablesOwned, this.world.tables.length + 1); this.tablesOwned++;
    this.ui.toast(`New table ${t.number} with 2 chairs!`, 'money'); Sound.play('level'); this.save();
  }

  // ---------------------------------------------------------------- the bigger restaurant and floors 2 and 3
  // table places that come with the renovation done so far (see tableSlot in world.js)
  renoSlots() {
    const L = LAYOUT, n = L.tableSlots.length, a = L.annexSlots.length, f = L.floorSlots.length, out = [], R = this.reno;
    if (R.sides[0][0]) for (let i = 0; i < a; i++) out.push(n + i);
    for (let k = 0; k < R.floors; k++) for (let i = 0; i < f; i++) out.push(n + a + k * f + i);
    // the side rooms after that, in tableSlot's order: left ground, then right and left of floors 2 and 3
    const base = n + a + 2 * f, blocks = [[0, 1], [1, 0], [1, 1], [2, 0], [2, 1]];
    blocks.forEach(([k, s], b) => { if (R.sides[k][s]) for (let i = 0; i < 4; i++) out.push(base + b * 4 + i); });
    return out;
  }
  renoOwned(id) {
    const R = this.reno;
    if (/^kitchen/.test(id)) return R.kitchen >= (id === 'kitchen' ? 1 : +id.slice(7));
    const { level, side } = renoTarget(id);
    return side == null ? R.floors >= level : !!R.sides[level][side];
  }
  // how many parts of the bigger restaurant are built (each lets more guests in at once)
  renoParts() { return this.reno.floors + this.reno.sides.flat().filter(Boolean).length; }
  guestCap() { return T.guests.maxGuests + T.reno.extraGuests * this.renoParts() + (this.lounge ? T.shop.family.extraGuests : 0); }
  // the bigger kitchen: the world builds it, and its islands' stations become stations here
  bigKitchen() {
    for (const def of this.world.applyKitchen(this.reno.kitchen)) {
      if (this.stations[def.id]) continue;
      this.stations[def.id] = { id: def.id, def, w: this.world.stations[def.id], order: null, phase: 'idle', progress: 0, t: 0, dur: 0, by: null, model: null };
    }
    this.layoutPass();
  }
  buyReno(id) {
    const item = T.reno.items.find(r => r.id === id);
    if (!item || this.renoOwned(id) || this.building) return;
    const missing = [].concat(item.needs || []).filter(n => !this.renoOwned(n));
    if (missing.length) { this.ui.toast(`Build ${missing.map(n => T.reno.items.find(r => r.id === n).name).join(' and ')} first.`, 'info'); return; }
    if (this.cash < item.cost) { this.ui.toast(`Not enough cash: ${item.name.toLowerCase()} costs $${item.cost}, you have $${this.cash}.`, 'loss'); return; }
    this.spend(item.cost, 'upgrade');
    this.ui.closePanel();
    const before = this.world.tables.length;
    this.world.cinematic = this.world.startRenoBuild(id, T.reno.buildSeconds, () => { this.raiseReno(id); this.save(); });
    this.building = { t: T.reno.buildSeconds + 0.8, item, reno: true, before };
    Sound.play('click');
  }
  // the new part appears (also in a friend's copy of the restaurant, see playBuild in net.js)
  raiseReno(id) {
    if (/^kitchen/.test(id)) { this.reno.kitchen = id === 'kitchen' ? 1 : +id.slice(7); this.bigKitchen(); return; }
    const { level, side } = renoTarget(id);
    if (side == null) this.reno.floors = Math.max(this.reno.floors, level); else this.reno.sides[level][side] = true;
    this.world.applyRenovation(this.reno);
    for (const slot of this.renoSlots()) if (!this.world.tables.some(t => t.slot === slot)) this.world.addTable(slot, this.world.tables.length + 1);
  }

  // ---------------------------------------------------------------- the decor update: names, table settings, patio, equipment
  decorName(d) { return d.regional != null ? (T.decor.regionDecor[this.world.region || 'europe'] || [])[d.regional] || d.id : d.name; }
  equipSpeed(step) { return (this.equipOwned || []).reduce((k, id) => { const e = T.equipment.find(x => x.id === id); return e && e.steps.includes(step) ? k * e.speed : k; }, 1); }
  buyTableTier() {
    const next = T.shop.tableTiers[this.tableTier]; if (!next) return;
    if (this.cash < next.cost) { this.ui.toast(`Not enough cash: ${next.name.toLowerCase()} cost $${next.cost}, you have $${this.cash}.`, 'loss'); return; }
    this.spend(next.cost, 'upgrade'); this.tableTier++; this.world.setTableTier(this.tableTier);
    this.ui.toast(`${next.name} on every table! Guests now pay ${Math.round(next.tip * 100)}% more for each dish.`, 'money'); Sound.play('level'); this.save();
  }
  addPatioTables() {
    this.world.buildPatio();
    LAYOUT.patioSlots.forEach((_, i) => { const slot = LAYOUT.patioFirst + i; if (!this.world.tables.some(t => t.slot === slot)) this.world.addTable(slot, this.world.tables.length + 1); });
  }
  buyPatio() {
    const p = T.shop.patio; if (this.patio) return;
    if (this.cash < p.cost) { this.ui.toast(`Not enough cash: outdoor seating costs $${p.cost}, you have $${this.cash}.`, 'loss'); return; }
    if (this.building) return;
    this.spend(p.cost, 'upgrade'); this.patio = true; this.addPatioTables();
    this.ui.closePanel();
    const THREEv = this.world.camera.position.constructor;
    this.world.cinematic = { pos: new THREEv(0, 3.2, 15.5), look: new THREEv(0, 0.8, 9.6) };
    this.building = { t: 2.6, item: { name: p.name }, patio: true };
    this.ui.toast(`Outdoor seating is open: ${LAYOUT.patioSlots.length} tables out front!`, 'money'); Sound.play('level'); this.save();
  }
  buyLounge() {
    const p = T.shop.family; if (this.lounge || this.building) return;
    if (!this.renoOwned('annex')) { this.ui.toast(`Build ${T.reno.items.find(r => r.id === 'annex').name} first: the lounge is the next room.`, 'info'); return; }
    if (this.cash < p.cost) { this.ui.toast(`Not enough cash: the family lounge costs $${p.cost}, you have $${this.cash}.`, 'loss'); return; }
    this.spend(p.cost, 'upgrade');
    this.ui.closePanel();
    this.world.cinematic = this.world.startRenoBuild('lounge', T.reno.buildSeconds, () => { this.raiseLounge(); this.save(); });
    this.building = { t: T.reno.buildSeconds + 0.8, item: { id: 'lounge', name: p.name }, lounge: true };
    Sound.play('click');
  }
  // the room and its tables appear (also in a friend's copy, see playBuild in net.js)
  raiseLounge() { this.lounge = true; this.world.addFamilyTables(); this.familyT = 6; }      // the first family comes soon
  // a family: 4 or 5 guests (two of them children) walk in together and take a free table in the lounge
  spawnFamily() {
    const free = this.world.tables.filter(x => x.family && x.seats.every(s => !s.guest && !s.dirty));
    if (!free.length) return null;
    const t = pick(free);
    const F = T.shop.family, n = Math.min(t.seats.length, Math.round(rand(F.size[0] - 0.49, F.size[1] + 0.49)));
    const fam = { members: [] };
    for (let i = 0; i < n; i++) {
      const g = this.spawnGuest(t.seats[i], i === 2 || i === 3);
      if (!g) break;
      g.family = fam; fam.members.push(g);
      g.pos.set(LAYOUT.spawn.x - 1.2 + i * 0.6, 0, LAYOUT.spawn.z + (i % 2) * 0.6);   // side by side, a step apart
      this.moveTo(g, g.seat.approach, () => this.sitDown(g));
    }
    return fam.members.length ? fam : null;
  }
  // a family leaves together: once nobody is still eating (or has walked out angry), the ones waiting get up
  familyCheck(fam) {
    if (!fam || fam.members.some(m => m.state !== 'leave' && !m.mealDone)) return;
    for (const m of fam.members) if (m.state !== 'leave') this.guestLeave(m, null);
  }
  buyEquipment(id) {
    const e = T.equipment.find(x => x.id === id); if (!e || this.equipOwned.includes(id)) return;
    if (this.cash < e.cost) { this.ui.toast(`Not enough cash: the ${e.name.toLowerCase()} costs $${e.cost}, you have $${this.cash}.`, 'loss'); return; }
    this.spend(e.cost, 'upgrade'); this.equipOwned.push(id); this.world.placeEquipment(e);
    this.ui.toast(`${e.name} is in the kitchen! ${e.about}`, 'money'); Sound.play('level'); this.save();
  }

  // renovation: the builders put the piece up while the camera watches, then play goes on
  buyDecor(id) {
    const item = T.decor.items.find(d => d.id === id);
    if (!item || this.decorOwned.includes(id) || this.building) return;
    const name = this.decorName(item);
    if (this.cash < item.cost) { this.ui.toast(`Not enough cash: the ${name.toLowerCase()} cost $${item.cost}, you have $${this.cash}.`, 'loss'); return; }
    if (!this.world.placeDecor(id, true, T.decor.buildSeconds)) { this.ui.toast('That piece could not be loaded.', 'info'); return; }
    this.spend(item.cost, 'upgrade'); this.decorOwned.push(id);
    this.ui.closePanel();
    this.world.cinematic = this.world.decorShot(id);
    this.building = { t: T.decor.buildSeconds + 0.7, item: { ...item, name } };
    for (const o of this.world.firstPersonOnly || []) o.visible = true;
    Sound.play('click'); this.save();
  }
  updateBuilding(dt) {
    const b = this.building; if (!b) return;
    b.t -= dt;
    if (Math.floor((b.t + dt) * 3) !== Math.floor(b.t * 3) && b.t > 1) Sound.play('click');      // tap tap tap
    if (b.t <= 0) {
      this.building = null; this.world.cinematic = null;
      const n = this.decorOwned.length;
      if (b.patio) return;                                   // (its message came when it was bought)
      if (b.lounge) this.ui.toast(`The family lounge is open: a big room with ${LAYOUT.family.slots.length} long tables. Families of 4 or 5 come in together!`, 'money');
      else if (b.service) this.ui.toast(b.item.id === 'drive' ? 'The drive-thru is open! Cars drive round the restaurant: they order at the speaker (1 ORDER), pay at the back (2 PAY) and get their food at the left room window (3 PICK UP). Your 2 drive-thru staff work it.' : 'Delivery is on! Phone orders come in as tickets: put the finished dish on the DELIVERY shelf by the door.', 'money');
      else if (b.reno && b.item.id === 'kitchen') this.ui.toast('The bigger kitchen is ready: a second prep table and a second stove are on the new island!', 'money');
      else if (b.reno && b.item.id === 'kitchen2') this.ui.toast('Kitchen upgrade 2 is ready: a second fryer and a second grill are on the new island!', 'money');
      else if (b.reno && (b.item.id === 'kitchen4' || b.item.id === 'kitchen5')) this.ui.toast(`${b.item.name} is ready: 3 new stations, and you can hire 2 more chefs!`, 'money');
      else if (b.reno && b.item.id === 'kitchen3') this.ui.toast(`The chef's kitchen is ready: every station cooks ${Math.round((T.reno.chefKitchenSpeed - 1) * 100)}% faster!`, 'money');
      else if (b.reno) this.ui.toast(`${b.item.name} is ready: ${this.world.tables.length - b.before} new tables!` + (b.item.id === 'floor2' ? ' The stairs are by the left wall. You can hire 4 more waiters.' : b.item.id === 'floor3' ? ' You can hire 4 more waiters.' : ''), 'money');
      else this.ui.toast(`${b.item.name} is up! Guests now wait ${Math.round(n * T.decor.patiencePerPiece * 100)}% longer before leaving.`, 'money');
      Sound.play('level');
    }
  }

  // ---------------------------------------------------------------- tutorial: a short title + one line, and an arrow
  updateTutorial(dt) {
    if (!this.tutorialActive) {
      // the restaurant is closed during opening hours (or before them): show where the OPEN card is
      const close = this.hours.close * 60;
      if (!this.signOpen && !this.pendingNextDay && this.clock < close) {
        const ds = this.world.doorSign;
        if (ds) { this.arrow.visible = true; this.arrow.position.set(ds.group.position.x, 2.45 + Math.sin(performance.now() / 200) * 0.12, ds.group.position.z + 0.3); }
        const early = this.clock < this.hours.open * 60;
        return { title: early ? `Get ready: you open at ${Game.clockText(this.hours.open * 60)}` : 'Your restaurant is closed', detail: `Flip the card in the front window to OPEN.` };
      }
      this.arrow.visible = false; return null;
    }
    const tu = this.tutorial, p = this.player, W = this.walkHint(), U = this.useHint();
    // a new restaurant starts on the pavement: walking in through the door starts the lesson
    if (tu.step === 'enter') {
      if (Math.abs(p.pos.x) < 7 && p.pos.z < 7.4 && p.pos.z > -8) {
        tu.step = 'guest'; Sound.play('door');
        this.ui.toast(`Welcome to ${this.name}!`, 'level');
      } else {
        const d = LAYOUT.door, at = new THREE.Vector3(d.x, 0, d.z);
        this.arrow.visible = true;
        this.arrow.position.set(at.x, 3.0 + Math.sin(performance.now() / 180) * 0.2, at.z); this.arrow.rotation.y += dt * 3;
        return { title: 'Walk into your restaurant', detail: `Follow the arrow to the front door.` };
      }
    }
    if (!tu.ready) {
      tu.ready = true; this.spawnTimer = 2;
    }
    const g = tu.guest && this.guests.includes(tu.guest) ? tu.guest : null;
    const o = g && g.order;
    let title, detail, at = null;
    if (tu.finished) {
      tu.doneT += dt;
      title = 'Well done!'; detail = `+$${tu.earned}. Tip: hire a waiter in Staff.`;
      if (tu.doneT > 8) this.finishTutorial();
    } else if (!g || g.state === 'enter') {
      if (tu.guest && !g && tu.guestPaidSeat) { tu.finished = true; tu.doneT = 0; tu.earned = tu.guestPaidSeat; Sound.play('level'); }
      title = 'A guest is coming'; detail = 'Wait for them to sit down.';
      at = g ? g.pos : new THREE.Vector3(0, 0, 8);
      if (tu.guest && !g && !tu.guestPaidSeat) { tu.guest = null; tu.guestLeftSeat = null; tu.step = 'guest'; }
    } else if (g.state === 'waitMenu') { title = 'Give them the menu'; detail = `Table ${g.seat.table.number}: ${U}.`; at = g.seat.table.pos; }
    else if (g.state === 'choosing') { title = 'They are choosing'; detail = 'Wait for the notepad.'; at = g.seat.table.pos; }
    else if (g.state === 'waitOrder') { title = 'Take the order'; detail = `Table ${g.seat.table.number}: ${U}.`; at = g.seat.table.pos; }
    else if (g.state === 'waitFood' && o) {
      const step = o.steps[o.stepIdx];
      const carry = p.carry && (p.carry.order === o || this.trayOrders(p).includes(o)) ? p.carry : null;
      const st = Object.values(this.stations).find(s => s.order === o);
      const onPass = this.passDishes.find(x => x.order === o);
      const TS = this.world.ticketStand;
      if (o.ticket === 'writing' || o.ticket === 'flying') { title = 'Writing the ticket'; detail = 'Head to the ticket stand.'; at = TS.pos; }
      else if (o.ticket === 'stand') { title = 'Take the ticket'; detail = `Ticket stand: ${U}.`; at = TS.pos; }
      else if (carry && carry.kind === 'ticket') { const ns = this.stationFor(step); title = `Cook the ${o.dish.name}`; detail = `${ns.def.label}: ${U}.`; at = ns.w.approach; }
      else if (onPass) { title = 'It is on the counter'; detail = `Pick it up, then table ${o.table.number}.`; at = this.world.pass.pos; }
      else if (carry && carry.kind === 'dish') { title = `Serve the ${o.dish.name}`; detail = `Table ${o.table.number}: ${U}.`; at = o.table.pos; }
      else if (st && st.phase === 'hold') { title = `${STEP_LABEL[step]} it`; detail = (this.ui.inputMode === 'keys' ? 'Hold E or Space' : 'Press and hold the big HOLD button') + ' until the ring is full.'; at = st.w.approach; }
      else if (st && st.phase === 'cooking') { title = 'It is cooking'; detail = 'Take it off at READY.'; at = st.w.approach; }
      else if (st && st.phase === 'done') { title = 'Take it off now!'; detail = `${st.def.label}: ${U}.`; at = st.w.approach; }
      else if (carry && carry.kind === 'prep') { const ns = this.stationFor(step); title = `Now: ${STEP_LABEL[step]}`; detail = `${ns.def.label}: ${U}.`; at = ns.w.approach; }
      else { title = 'Take the ticket'; detail = `Ticket stand: ${U}.`; at = TS.pos; }
    } else if (g.state === 'eating') { title = 'Enjoy!'; detail = 'They pay when they finish.'; at = g.seat.table.pos; }
    else { title = 'Collect the money'; detail = `Clear the table: ${U}.`; }
    // the guest left a paid seat: watch for the clear
    if (g && g.state === 'leave' && !tu.guestLeftSeat) tu.guestLeftSeat = g.seat;
    if (tu.guestLeftSeat && tu.guestLeftSeat.dirty) { title = 'Collect the money'; detail = `Table ${tu.guestLeftSeat.table.number}: ${U}.`; at = tu.guestLeftSeat.table.pos; tu.guestPaidSeat = tu.guestLeftSeat.dirty.pay; }
    else if (tu.guestLeftSeat && !tu.guestLeftSeat.dirty && tu.guestPaidSeat && !tu.finished) { tu.finished = true; tu.doneT = 0; tu.earned = tu.guestPaidSeat; Sound.play('level'); }
    this.arrow.visible = !!at;
    if (at) { this.arrow.position.set(at.x, (at.y > 2 ? at.y : 0) + 3.0 + Math.sin(performance.now() / 180) * 0.2, at.z); this.arrow.rotation.y += dt * 3; }
    return { title, detail };
  }

  // a brand-new restaurant: the chef stands on the pavement facing the door, in first person
  startOutside() {
    const s = LAYOUT.spawn;
    this.player.pos.set(s.x, 0, s.z - 0.5); this.player.face = 0; this.player.obj.rotation.y = 0;
    this.world.camMode = 'fp'; this.world.yaw = 0; this.world.fpPitch = -0.05;
    if (this.tutorialActive) this.tutorial.step = 'enter';
  }

  finishTutorial() {
    this.tutorialDone = true; this.arrow.visible = false; this.spawnTimer = 3; this.save();
  }
  skipTutorial() { this.finishTutorial(); this.ui.toast('Tutorial skipped. Guests now arrive on their own.', 'info'); }

  // ---------------------------------------------------------------- main update
  update(dt, input) {
    if (this.netClient) return this.netClient.update(dt, input);   // multiplayer, a friend's game: the host plays it all
    if (this.paused) { if (!this.world.cinematic) this.world.updateCamera(dt, this.player.pos, this.player.obj.scale.y); return; }
    this.playTime += dt;
    if (this.building) { this.updateBuilding(dt); input = { dx: 0, dz: 0, use: false, hold: false }; }   // watching the builders
    // WASD follows the camera: W walks away from the camera in the 3D view
    const yaw = this.world.camMode === 'top' ? 0 : (this.world.yaw || 0), cy = Math.cos(yaw), sy = Math.sin(yaw);
    // working at a station (chopping, mixing, pouring): the chef stays put, WASD and the joystick do nothing until
    // the step is done (asked for by the owner: "station py hoi ham hilna nhi chahiye")
    // (only while the USE button is held: let go of it and you can walk away, so you are never stuck at a station)
    const atWork = input.hold && Object.values(this.stations).find(s => s.by === this.player && s.phase === 'hold' && this.player.pos.distanceTo(s.w.approach) < REACH);
    if (atWork) { input = { ...input, dx: 0, dz: 0 }; this.player.path = []; if (!this.focusSt) this.focusSt = atWork; }
    // close-up at a station: walking (any direction) leaves it; the camera is fixed meanwhile
    if (this.focusSt && (input.dx || input.dz || this.focusSt.phase === 'idle' || this.player.pos.distanceTo(this.focusSt.w.approach) > REACH)) this.focusSt = null;
    if (!this.focusSt) {
      // pressing USE at a station where you are already working (holding, or a pot you started) also brings the close-up back
      const st = Object.values(this.stations).find(s => s.by === this.player && s.phase !== 'idle' && this.player.pos.distanceTo(s.w.approach) < REACH);
      if (st && (input.use || input.hold) && !input.dx && !input.dz) this.focusSt = st;
    }
    this.world.stationFocus = this.focusSt ? this.focusSt.w.holder : null;
    this.keyboardMove(cy * input.dx + sy * input.dz, -sy * input.dx + cy * input.dz, dt);
    const moving = (this.player.moveSpeed || 0) > 0.3;
    this.world.followHint = { forward: moving && -input.dz > Math.abs(input.dx) * 0.6, face: this.player.face ?? 0 };
    const fp = this.world.camMode === 'fp';
    if (fp) this.player.face = yaw + Math.PI;                      // first person: the body turns with the view
    const hideBody = fp || !!this.focusSt;                  // close-up: like first person, only the hands show
    if (hideBody !== this._fp) { this._fp = hideBody; setHeadVisible(this.player.obj, !hideBody); }
    this.holding = input.hold;
    this.stepMover(this.player, dt);
    this.player.vel = Math.max(this.player.vel, this.player.moveSpeed || 0);
    if (input.use) { const t = this.nearestTarget(); if (t) this.interact(t); }
    if (this.net) this.net.updateRemotes(dt);                // multiplayer: the friends' chefs walk and work here
    this.updateFriends(dt);                                  // their names, emotes and the best chef's cup
    this.updateClock(dt);
    this.updateRush(dt);                                     // rush hour and the combo (rush.js)
    this.updateSpawning(dt);
    this.updateSpecial(dt);
    this.updateGuests(dt);
    this.updateWriters(dt);
    this.updateWalkers(dt);
    this.updateStations(dt);
    this.updateServices(dt);
    // after the stations: a hold that just finished is no longer reported
    const atHold = Object.values(this.stations).find(s => s.phase === 'hold' && s.order && s.by === this.player && this.player.pos.distanceTo(s.w.approach) < REACH);
    animateCharacter(this.player.obj, this.player.vel, dt, { carrying: !!this.player.carry, working: !!(atHold && this.holding), emote: emoteOf(this.player) });
    this.updateStaff(dt);
    const tut = this.updateTutorial(dt);
    this.orders = this.orders.filter(o => o.status !== 'served' && o.status !== 'cancelled' || (o.guest && o.guest.state === 'eating'));
    this.world.updateFx(dt);
    if (!this.world.cinematic) this.world.updateCamera(dt, this.player.pos, this.player.obj.scale.y);
    this.saveTimer += dt; if (this.saveTimer > 10) { this.saveTimer = 0; this.save(); }
    this.goalTimer = (this.goalTimer || 0) + dt; if (this.goalTimer > 0.5) { this.goalTimer = 0; this.updateGoals(); }
    const near = this.nearestTarget();
    return { tutorial: tut, holdStation: atHold, action: this.describe(near), near };
  }

  save() {
    if (this.slot == null) return;                            // a friend's restaurant (multiplayer) is never saved here
    Saves.save(this.slot, this.saveData());
  }
  saveData() {
    return ({
      v: 1, iso3: this.cuisine.iso3, name: this.name, cash: this.cash, revenue: this.revenue, expenses: this.expenses, upgrades: this.upgrades,
      level: this.level, xp: this.xp, tables: this.tablesOwned, waiters: this.staff.filter(s => s.role === 'waiter').length,
      chefs: this.staff.filter(s => s.role === 'chef' && !s.country).length, foreign: this.foreign || [], services: this.services, design: this.design, looks: this.looks, tutorialDone: this.tutorialDone, created: this.created,
      served: this.servedCount, lost: this.lostCount, tipsShown: [...this.tipsShown], goalsDone: [...this.goalsDone], goalsV: 2, playTime: this.playTime,
      stars: this.stars, reviews: this.reviews, reviewCount: this.reviewCount, starSum: this.starSum, fiveStars: this.fiveStars, specials: this.specials,
      day: this.day, clock: Math.round(this.clock), hours: this.hours, signOpen: this.signOpen, dayStart: this.dayStart, rushAt: this.rushAt,
      decor: this.decorOwned, tableTier: this.tableTier, patio: this.patio, lounge: this.lounge, equipment: this.equipOwned, annex:this.reno.sides[0][0], sides: this.reno.sides, floors: this.reno.floors, kitchen: this.reno.kitchen > 0, kitchenTier: this.reno.kitchen,
    });
  }

  rename(name) {
    name = String(name || '').trim().slice(0, 24);
    if (!name || name === this.name) return;
    this.name = name; this.world.setName(name); this.save();
    this.ui.toast(`Your restaurant is now called "${name}".`, 'level');
  }

  dispose() { this.save(); this.world.clear(); }
}

// a colour that stands for the country, from its dishes (flags in the Unity data are all white placeholders)
export function accentFor(cuisine) {
  const c = new THREE.Color(cuisine.dishes[0]?.plate || '#c0582c');
  const hsl = {}; c.getHSL(hsl);
  c.setHSL(hsl.h, 0.55, 0.42);
  return '#' + c.getHexString();
}

installServices(Game);
installLooks(Game);
installReviews(Game);
installSpecial(Game);
installFriends(Game);
installRush(Game);
