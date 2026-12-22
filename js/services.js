// More ways to sell food, and more food to sell:
//   - the drive-thru: a window kiosk on the footpath; cars stop on the road, order, wait, and pay when you (or a
//     waiter) hand the dish through the window
//   - delivery: orders come in by phone; the cooked dish goes on the delivery shelf by the door and a rider takes it
//   - chefs from other countries: from level 10 you can hire up to 4; each one adds their country's dishes to the menu
// The cars and riders are "virtual guests": an order with a hand-off point instead of a table, so the kitchen, the
// pass and the waiters handle them exactly like table orders.
import * as THREE from './vendor/three.module.min.js';
import { TUNING as T } from './tuning.js';
import { stepsFor } from './food.js';
import { Sound } from './sound.js';
import { getModel } from './models.js';
import { makePerson, animatePerson, randomLook, peopleReady } from './people.js';

const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const CAR_COLS = ['#c0392b', '#2e86de', '#f1c40f', '#27ae60', '#ecf0f1', '#34495e', '#e67e22'];

// a car or the delivery scooter (with its rider): Blender models (tools/blender/make_vehicles.py), each car its own
// colour; boxes if the model file is missing
// (kind and colour may be given: a friend's game builds the same car, multiplayer)
export function makeCar(scooter, kind = null, colour = null) {
  kind = kind || (scooter ? 'veh_scooter' : pick(['veh_hatch', 'veh_sedan', 'veh_van'])); colour = colour || pick(CAR_COLS);
  const model = getModel(kind);
  if (model) {
    const g = new THREE.Group(); g.add(model);
    g.userData.net = ['car', scooter, kind, colour];
    model.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      if (o.material && o.material.name === 'CarPaint') { o.material = o.material.clone(); o.material.color.set(colour); }
    });
    if (scooter && peopleReady()) {                        // the rider, sitting on the seat, hands on the handlebar
      const r = makePerson({ look: { ...randomLook(), cap: true, chefHat: false, apron: false } });
      animatePerson(r, 0, 1, { seated: true });
      r.position.set(0, 0.3, -0.12); g.add(r);
    }
    return g;
  }
  const g = new THREE.Group(), m = c => new THREE.MeshLambertMaterial({ color: c });
  const box = (c, x, y, z, sx, sy, sz) => { const o = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m(c)); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  if (scooter) { box('#e74c3c', 0, 0.45, 0, 0.32, 0.3, 1.1); box('#f39c12', 0, 0.95, -0.38, 0.42, 0.38, 0.42); }
  else { const col = pick(CAR_COLS); box(col, 0, 0.55, 0, 1.7, 0.6, 3.6); box(col, 0, 1.08, -0.15, 1.5, 0.5, 1.9); }
  return g;
}

// a point on a path of points at distance s along it, and the way it is going there
function pathAt(P, s) {
  for (let i = 0; i < P.length - 1; i++) {
    const L = P[i].distanceTo(P[i + 1]);
    if (s <= L || i === P.length - 2) return P[i].clone().lerp(P[i + 1], Math.max(0, Math.min(1, s / L)));
    s -= L;
  }
  return P[P.length - 1].clone();
}
function pathLength(P) { let L = 0; for (let i = 0; i < P.length - 1; i++) L += P[i].distanceTo(P[i + 1]); return L; }
export function installServices(Game) {
  const P = Game.prototype;

  // ---------------------------------------------------------------- the dishes on the menu (yours + the foreign chefs')
  P.menuDishes = function () {
    const out = [...this.cuisine.dishes, ...(this.cuisine.extraDishes || []).filter(d => this.level >= d.unlock)];
    for (const iso of this.foreign || []) { const c = (Game.allCuisines || []).find(x => x.iso3 === iso); if (c) out.push(...c.dishes); }
    return out;
  };
  P.foreignSlots = function () {             // how many foreign chefs you may have at this level
    return (T.foreignChefs.levels || []).filter(l => this.level >= l).length;
  };
  P.hireForeignChef = function (iso, free = false) {
    this.foreign ??= [];
    if (!free) {
      const i = this.foreign.length, cost = T.foreignChefs.costs[i];
      if (i >= this.foreignSlots()) { this.ui.toast(`The next chef from abroad comes at level ${T.foreignChefs.levels[i] ?? '-'}.`, 'info'); return false; }
      if (this.foreign.includes(iso) || iso === this.cuisine.iso3) return false;
      if (this.cash < cost) { this.ui.toast(`Not enough cash: this chef costs $${cost}, you have $${this.cash}.`, 'loss'); return false; }
      this.spend(cost, 'upgrade');
    }
    this.foreign.push(iso);
    this.addStaff('chef', true);
    const s = this.staff[this.staff.length - 1]; s.country = iso;
    if (!free) {
      const c = (Game.allCuisines || []).find(x => x.iso3 === iso);
      this.ui.toast(`A chef from ${c ? c.country : iso} joined! ${c ? c.dishes.length : 0} new dishes are on your menu.`, 'money');
      Sound.play('level'); this.save();
    }
    return true;
  };

  // ---------------------------------------------------------------- drive-thru and delivery
  P.initServices = function (s) {
    this.services = { drive: !!(s.services && s.services.drive), delivery: !!(s.services && s.services.delivery) };
    this.svc = { cars: [], riders: [], driveT: rand(...T.services.driveInterval) * 0.5, delivT: rand(...T.services.deliveryInterval) * 0.5 };
    if (this.services.drive) { this.svcHandoff('drive', this.world.buildDriveThru()); this.addDriveStaff(); }
    if (this.services.delivery) this.svcHandoff('delivery', this.world.buildDeliveryShelf());
  };
  // the hand-off point works like a table: a number for the ticket and places to stand
  P.svcHandoff = function (kind, spot) { (this.svcSpots ??= {})[kind] = spot ? { ...spot, number: kind === 'drive' ? 'Car' : 'Bike', seats: [], virtual: kind } : null; };
  P.buyService = function (id) {
    const item = T.services.items.find(x => x.id === id);
    if (!item || this.services[id]) return;
    if (id === 'drive' && !(this.reno && this.reno.sides[0][1])) { this.ui.toast('Build Bigger restaurant: left first: the drive-thru PICK UP window is in the left room.', 'info'); return; }
    if (this.cash < item.cost) { this.ui.toast(`Not enough cash: the ${item.name.toLowerCase()} costs $${item.cost}, you have $${this.cash}.`, 'loss'); return; }
    this.spend(item.cost, 'upgrade');
    this.services[id] = true;
    this.svcHandoff(id, id === 'drive' ? this.world.buildDriveThru(true) : this.world.buildDeliveryShelf(true));
    if (id === 'drive') this.addDriveStaff();
    this.ui.closePanel();
    const spot = this.svcSpots[id];
    this.world.cinematic = spot.shot || { pos: spot.pos.clone().add(new THREE.Vector3(-2.5, 2.6, -3.5)), look: spot.pos.clone().add(new THREE.Vector3(0, 0.8, 0)) };
    this.building = { t: 3.2, item, service: true };
    Sound.play('level'); this.save();
  };
  P.newVirtualOrder = function (kind) {
    const spot = this.svcSpots[kind], dish = pick(this.menuDishes());
    const g = { virtual: kind, state: 'waitFood', t: 0, dish, seat: { table: spot } };
    const order = { id: this.nextOrder++, dish, guest: g, seat: g.seat, table: spot, steps: stepsFor(dish), stepIdx: 0, status: 'queued', burnt: false, claimed: null, ingredientsPaid: 0, ticket: 'flying' };
    g.order = order; this.orders.push(order);
    // the ticket flies from the window (or the phone by the door) to the stand
    const S = this.world.ticketStand, mesh = this.world.ticketMesh(order, 0.2);
    const from = (spot.ticketFrom || spot.pos).clone().add(new THREE.Vector3(0, 0.5, 0)), to = S.pos.clone().add(new THREE.Vector3(0.45, 0.4, 0));
    this.world.fly(mesh, from, to, T.tickets.flySeconds * (1 + from.distanceTo(to) / 20), 1.2, m => {
      this.world.scene.remove(m); m.userData.dispose();
      if (order.status !== 'cancelled') { order.ticket = 'stand'; Sound.play('bell'); }
    }, 9);
    this.ui.toast(kind === 'drive' ? `Drive-thru: a car orders ${dish.name} (ticket #${order.id}).` : `Phone order for delivery: ${dish.name} (ticket #${order.id}).`, 'info');
    Sound.play(kind === 'drive' ? 'door' : 'ding');
    return g;
  };
  // the dish is handed over: paid at once (a delivery adds the delivery fee), the car or rider leaves
  P.serveVirtual = function (g, order) {
    if (g.state !== 'waitFood' || g.order !== order) return false;
    order.status = 'served'; g.state = 'paid';
    const base = Math.round(order.dish.price * (order.burnt ? T.economy.burntPayFactor : 1));
    const pay = g.paid ? 0 : base + (g.virtual === 'delivery' ? T.services.deliveryFee : 0);   // drive-thru cars paid at the PAY window
    if (!pay) this.ui.toast(`${order.dish.name} handed to the car. Enjoy!`, 'money');
    else this.money(pay,g.virtual === 'drive' ? `${order.dish.name}, drive-thru` : `${order.dish.name}, delivery`);
    this.addXp(order.dish.price + T.economy.xpBonusPerOrder);
    this.servedCount++;
    if (g.vehicle) g.vehicle.leave = true;
    for (let i = 0; i < 6 && !this.ui.reducedFx; i++) this.world.puff(g.seat.table.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), '#ffd84a', 1.6, 0.06);
    Sound.play('plate');
    return true;
  };
  P.updateServices = function (dt) {
    if (!this.services) return;
    const open = this.isOpenNow && this.tutorialDone;
    // the drive-thru: up to 3 cars in the lane; each stops at ORDER, PAY and PICK UP in turn
    if (this.services.drive) {
      this.svc.driveT -= dt;
      if (open && this.svc.driveT <= 0 && this.svc.cars.filter(c => c.phase !== 'out').length < T.services.driveQueue) {
        this.svc.driveT = rand(...T.services.driveInterval) * this.waiterRush();
        const car = makeCar(false); this.world.scene.add(car);
        this.svc.cars.push({ obj: car, s: 0, stage: 0, phase: 'in', t: 0 });
        if (!this.driveStaffOn()) this.ui.toast('A car is coming to the drive-thru: take its order at the headset by the PICK UP window.', 'info');
      }
      this.updateCars(dt);
    }    if (this.services.delivery) {
      this.svc.delivT -= dt;
      if (open && this.svc.delivT <= 0) {
        this.svc.delivT = rand(...T.services.deliveryInterval);
        if (this.orders.filter(o => o.guest && o.guest.virtual === 'delivery' && o.status !== 'served' && o.status !== 'cancelled').length < 2) {
          const g = this.newVirtualOrder('delivery');
          const r = makeCar(true), stop = this.svcSpots.delivery.riderStop; r.position.set(stop.x - 30, 0, stop.z); r.rotation.y = Math.PI / 2; this.world.scene.add(r);
          const v = { obj: r, x: stop.x - 30, stop, phase: 'in', g }; g.vehicle = v; this.svc.riders.push(v);
        }
      }
    }
    // delivery riders drive in along the road, wait, and drive away
    for (const v of this.svc.riders) {
      if (v.phase === 'in') {
        v.x = Math.min(v.stop.x, v.x + dt * 9);
        if (v.x >= v.stop.x) { v.phase = 'wait'; if (!v.g) { v.g = this.newVirtualOrder('drive'); v.g.vehicle = v; } }
      } else if (v.phase === 'wait') {
        v.g.t += dt;
        const limit = (v.g.virtual === 'drive' ? T.services.drivePatience : T.services.deliveryPatience) * (1 + this.decorOwned.length * T.decor.patiencePerPiece);
        if (v.leave) v.phase = 'out';
        else if (v.g.t > limit && v.g.state === 'waitFood') {
          this.cancelOrder(v.g.order); v.g.state = 'gone'; v.phase = 'out'; this.lostCount++;
          this.ui.toast(v.g.virtual === 'drive' ? 'A drive-thru car waited too long and drove off.' : 'A delivery was too slow: the order was cancelled.', 'loss');
        }
      } else { v.x += dt * 12; if (v.x > v.stop.x + 45) { this.world.scene.remove(v.obj); v.done = true; } }
      v.obj.position.x = v.x;
    }
    this.svc.riders = this.svc.riders.filter(v => !v.done);
  };
  // ---------------------------------------------------------------- the drive-thru lane
  // The cars follow the path the world gives (in from the road by the west lane, round the back of the booth, out by
  // the east lane). stage 0: to the speaker, wait for someone to take the order; 1: to PAY, wait to pay; 2: to PICK UP,
  // wait for the food; then on and away. A car never drives into the one in front. A car that waits too long drives
  // on without stopping (it cannot turn round in the lane).
  P.driveStops = function () { return this.svcSpots.drive.stops; };
  P.carAt = function (stage) { return this.svc.cars.find(c => c.phase === 'wait' && c.stage === stage) || null; };
  P.updateCars = function (dt) {
    const D = T.services, S = this.svcSpots.drive, stops = S.stops, P = S.path, cars = this.svc.cars;
    const total = S.total ??= pathLength(P);
    const k = 1 + this.decorOwned.length * T.decor.patiencePerPiece;
    cars.sort((a, b) => b.s - a.s);                          // the front car first
    cars.forEach((v, i) => {
      const ahead = i > 0 ? cars[i - 1].s - D.carGap : Infinity;
      const goal = v.phase === 'out' ? total : stops[v.stage];
      const target = Math.min(goal, ahead);
      if (v.s < target - 0.02) {
        const left = target - v.s;
        v.s = Math.min(target, v.s + dt * (left > 6 ? 8 : Math.max(1.5, left * 1.3)));
        if (v.phase === 'wait') v.phase = 'in';
      } else if (v.phase !== 'out' && Math.abs(v.s - stops[v.stage]) < 0.05) {
        if (v.phase !== 'wait') { v.phase = 'wait'; v.t = 0; Sound.play('ding'); }
        v.t += dt;
      }
      if (v.phase === 'out' && v.s >= total - 0.05) { this.world.scene.remove(v.obj); v.done = true; return; }
      if (v.g && v.phase !== 'out') v.g.t += dt;
      if (v.phase !== 'out') {
        // patience: at the speaker and at the till a short wait each; the food has the drive-thru patience
        const angry = (v.stage < 2 && v.phase === 'wait' && v.t > D.driveStagePatience * k) || (v.g && v.g.state === 'waitFood' && v.g.t > D.drivePatience * k);
        if (angry) {
          if (v.g && v.g.order && v.g.order.status !== 'served') this.cancelOrder(v.g.order);
          if (v.g) v.g.state = 'gone';
          this.lostCount++; this.leaveLane(v);
          this.ui.toast(v.stage === 0 ? 'A drive-thru car waited at the speaker and drove off: nobody took the order.' : v.stage === 1 ? 'A drive-thru car gave up waiting to pay and drove off.' : 'A drive-thru car waited too long for its food and drove off.', 'loss');
        }
        if (v.leave) this.leaveLane(v, true);
      }
      // place and turn the car: it faces along the path (looking a little ahead and behind, to round the corners)
      const p = pathAt(P, v.s), a = pathAt(P, Math.max(0, v.s - 1.3)), b = pathAt(P, Math.min(total, v.s + 1.3));
      v.obj.position.copy(p);
      if (b.distanceToSquared(a) > 1e-4) v.obj.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
    });
    this.svc.cars = cars.filter(v => !v.done);
  };
  P.leaveLane = function (v) { v.phase = 'out'; };  // the ORDER window: the car at the speaker orders; the ticket goes to the stand
  P.driveTakeOrder = function () {
    const v = this.carAt(0); if (!v) return false;
    v.g = this.newVirtualOrder('drive'); v.g.vehicle = v; v.g.state = 'toPay'; v.stage = 1; v.phase = 'in';
    return true;
  };
  // the PAY window: the car pays for its order, then drives on to PICK UP
  P.driveTakePay = function () {
    const v = this.carAt(1); if (!v || !v.g) return false;
    const o = v.g.order; v.g.paid = true; v.g.state = 'waitFood'; v.stage = 2; v.phase = 'in';
    if (o.status !== 'cancelled') this.money(o.dish.price, `${o.dish.name}, drive-thru (paid at the window)`);
    return true;
  };
  // ---------------------------------------------------------------- the two drive-thru staff (asked for by the owner:
  // "2 waiters: one takes the money from the cars, one takes the order and gives the food"). They come with the
  // drive-thru, in the waiters' uniform, and only work the drive-thru: the cashier stands at the PAY window, the other
  // takes orders on the headset at the PICK UP window, fetches the car's dish from the pass and hands it out.
  P.driveStaffOn = function () { return this.staff.some(s => s.role === 'drive'); };
  P.addDriveStaff = function () {
    if (this.driveStaffOn() || !this.svcSpots.drive) return;
    for (const duty of ['pay', 'order']) {
      this.addStaff('waiter', true);
      const s = this.staff[this.staff.length - 1]; s.role = 'drive'; s.duty = duty; s.busy = 0;
      s.pos.copy(duty === 'pay' ? this.svcSpots.drive.pay.approach[0] : this.svcSpots.drive.approach[0]);
    }
  };
  P.driveThink = function (s, dt) {
    const S = this.svcSpots.drive; if (!S || s.job || s.path.length) return;
    const home = s.duty === 'pay' ? S.pay.approach[0] : S.approach[0];
    const at = v => Math.abs(s.pos.x - v.x) < 0.45 && Math.abs(s.pos.z - v.z) < 0.45 && Math.abs(s.pos.y) < 0.5;
    const work = (act) => { s.busy += dt; s.working = true; if (s.busy > 1.1) { s.busy = 0; s.working = null; act(); } };
    if (s.duty === 'pay') {
      if (!at(home)) { this.moveTo(s, home, () => { s.face = S.pay.face; }); return; }
      s.face = S.pay.face;
      const v = this.carAt(1);
      if (v && v.g) work(() => this.driveTakePay()); else { s.busy = 0; s.working = null; }
      return;
    }
    // the order taker: a dish in hand goes to the car at PICK UP (it waits at the window for it)
    if (s.carry) {
      const o = s.carry.order;
      if (o.status === 'cancelled' || (o.guest.state !== 'waitFood' && o.guest.state !== 'toPay')) { this.dropCarry(s); return; }
      if (!at(home)) { s.job = { thing: o }; this.moveTo(s, home, () => { s.job = null; s.face = S.face; }); return; }
      s.face = S.face;
      const v = this.carAt(2);
      if (v && v.g === o.guest && o.guest.state === 'waitFood') { if (this.serve(o.guest, o)) this.dropCarry(s); }
      return;
    }
    // a car at the speaker: take its order on the headset (from wherever they stand)
    if (this.carAt(0)) { work(() => this.driveTakeOrder()); return; }
    s.busy = 0; s.working = null;
    // a drive-thru dish on the pass: fetch it
    const pd = this.passDishes.find(p => !p.flying && !this.claimed(p) && p.order.guest.virtual === 'drive' && (p.order.guest.state === 'waitFood' || p.order.guest.state === 'toPay'));
    if (pd) { s.job = { thing: pd }; this.moveTo(s, this.world.pass.approachDining, () => { s.job = null; if (this.passDishes.includes(pd)) this.takeFromPass(s, pd); }); return; }
    if (!at(home)) this.moveTo(s, home, () => { s.face = S.face; });
    else s.face = S.face;
  };
  // waiters work the ORDER and PAY windows too, when there are no drive-thru staff (older saves)
  P.driveWaiterTask = function (w) {
    if (!this.services || !this.services.drive || !this.svcSpots.drive || this.driveStaffOn()) return false;
    const S = this.svcSpots.drive;
    // first a car already waiting (PAY first: it frees the lane), then one driving up to a window (the waiter waits
    // there instead of walking back in)
    // one waiter on drive-thru duty at a time: the tables need the others (with two at the booth, guests left)
    if (this.staff.some(o => o !== w && o.job && o.job.thing && o.job.thing.stage != null)) return false;
    const W = [[1, S.pay, () => this.driveTakePay()], [0, S.mic, () => this.driveTakeOrder()]];
    for (const waiting of [true, false]) for (const [stage, spot, act] of W) {
      const v = waiting ? this.carAt(stage) : this.svc.cars.find(c => c.stage === stage && c.phase === 'in' && c.s > S.stops[stage] - 25);
      if (!v || this.claimed(v)) continue;
      w.job = { thing: v };
      this.moveTo(w, spot.approach[0], () => { w.job = null; if (this.carAt(stage) === v) { act(); w.face = spot.face ?? 0; } });
      return true;
    }
    return false;
  };
}
