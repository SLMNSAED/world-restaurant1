// Rush hour and the serve combo (phase 4 of the five-phase update, asked for by the owner). Kept gentle: the owner found
// the game hard, so guests in a rush wait longer, and new ones still stay outside while the team is behind.
//   Rush hour: once in a normal day (more in very long ones), at another time every day, guests come faster and pay more; a red lamp turns on the
//              counter, the food cooks and the staff walk faster; at the end there is a bonus, bigger when nobody left
//              unhappy.
//   Combo:     dishes the players serve one soon after the other: x2, then x3, with a tip for every dish.
//              Playing with friends, everyone builds the same combo.
// All numbers: TUNING.rush and TUNING.combo. Model: tools/blender/make_rush.py. The host's game runs it (net.js shows it).
import { TUNING as T } from './tuning.js';
import { netModel } from './netparts.js';
import { Sound } from './sound.js';

const R = T.rush, C = T.combo, SEC = T.day.realSecondsPerHour / 60;      // real seconds in a game minute

export function installRush(Game) {
  const P = Game.prototype;
  P.initRush = function (s = {}) {
    this.rush = null; this.combo = { n: 0, t: 0 }; this.rushNewDay();
    if (Array.isArray(s.rushAt)) this.rushAt = this.rushAt.map((r, i) => s.rushAt[i] >= 0 && s.rushAt[i] <= 1 ? +s.rushAt[i] : r);   // (loading the game again keeps today's times)
  };
  P.rushNewDay = function () { this.rushAt = [0, 1, 2, 3].map(() => +Math.random().toFixed(3)); this.rush = null; this.rushTold = -1; this.rushDay = { served: 0, bonus: 0 }; this.comboDay = { best: 0, tips: 0 }; this.combo.n = 0; };

  // today's rush hours in game minutes: [start, end], one for about every perHours hours. The opening
  // hours are cut in that many parts, and each part has its rush at a random time (rushAt, new every day)
  P.rushTimes = function () {
    const a = this.hours.open * 60, len = this.hours.close * 60 - a, n = Math.max(1, Math.round(len / 60 / R.perHours)), d = Math.min(R.hours * 60, len / n * 0.4);
    const part = len / n, free = Math.max(0, part - d - R.after - R.before);
    return Array.from({ length: n }, (_, i) => { const s = a + part * i + R.after + free * (this.rushAt[i] ?? 0.5); return [s, s + d]; });
  };
  P.updateRush = function (dt) {
    const on = this.level >= R.minLevel && !this.tutorialActive && this.isOpenNow;
    const times = this.rushTimes(), i = on ? times.findIndex(t => this.clock >= t[0] && this.clock < t[1]) : -1;
    if (this.rush && i < 0) this.endRush();
    if (!this.rush && i >= 0 && (times[i][1] - this.clock) * SEC > R.leastSeconds) {
      this.rush = { end: times[i][1], served: this.servedCount, lost: this.lostCount };
      this.spawnTimer = Math.min(this.spawnTimer, 1.5);
      this.ui.toast(`🔥 Rush hour! More guests, and they pay ${Math.round(R.pay * 100)}% more.`, 'level'); Sound.play('rush');
    }
    if (this.rush) for (const g of this.guests) g.rushed = true;             // (for their whole visit, also after the rush)
    const next = on ? times.findIndex(t => this.clock < t[0] && (t[0] - this.clock) * SEC <= R.warnSeconds) : -1;
    if (next >= 0 && next !== this.rushTold) { this.rushTold = next; this.ui.toast('🔥 Rush hour is about to start. Get ready!', 'level'); }
    // the combo runs out when nobody serves for a while
    if (this.combo.n && (this.combo.t -= dt) <= 0) this.combo.n = 0;
    this.updateRushLamp(dt);
  };
  P.endRush = function () {
    const r = this.rush, served = this.servedCount - r.served, calm = this.lostCount === r.lost; this.rush = null;
    this.rushDay.served += served;
    if (!served) return;
    const bonus = served * (calm ? R.bonusCalm : R.bonus); this.rushDay.bonus += bonus;
    this.money(bonus, `rush hour bonus: ${served} guest${served > 1 ? 's' : ''} served${calm ? ', nobody left unhappy!' : ''}`);
  };
  P.rushArrival = function () { return this.rush ? R.arrival : 1; };
  P.rushHurry = function () { return this.rush ? R.hurry : 1; };             // cooking (everyone) and walking (the staff)
  P.rushPay = function () { return this.rush ? R.pay : 0; };

  // ---------------------------------------------------------------- combo
  P.comboTier = function (n = this.combo.n) { return 1 + C.at.filter(a => n >= a).length; };
  // a player (you or a friend) put a dish in front of a guest
  P.comboServe = function (order) {
    if (this.tutorialActive || (order && order.burnt)) return;               // (a burnt dish does not count)
    const c = this.combo, before = this.comboTier(); c.n++; c.t = C.seconds;
    const tier = this.comboTier(); this.comboDay.best = Math.max(this.comboDay.best, c.n);
    if (tier < 2) return;
    const tip = (tier - 1) * C.tip * (this.rush ? C.rushTimes : 1);
    this.cash += tip; this.revenue += tip; this.comboDay.tips += tip;        // (no message for each one: the combo sign shows it)
    if (tier > before) { this.ui.toast(`Combo x${tier}! A $${tip} tip for every dish. Keep serving!`, 'level'); Sound.play('level'); } else Sound.play('cash');
  };
  P.comboLost = function () { this.combo.n = 0; };

  // what the signs on the screen show (a friend's game gets the same from the host)
  P.rushInfo = function () {
    if (this.netClient) return this.rushShown || {};
    const n = this.combo.n, tier = this.comboTier();
    return { left: this.rush ? Math.max(0, Math.ceil((this.rush.end - this.clock) * SEC)) : 0,
      n, tier, sec: n ? Math.ceil(this.combo.t) : 0, tip: (tier - 1) * C.tip * (this.rush ? C.rushTimes : 1) };
  };

  // ---------------------------------------------------------------- the lamp on the counter
  P.updateRushLamp = function (dt) {
    const S = this.world.scene, at = this.world.ticketStand && this.world.ticketStand.pos; if (!at) return;
    if (!this.rushLamp || this.rushLamp.base.parent !== S) {
      const L = this.rushLamp = { base: netModel('rs_base'), off: netModel('rs_dome_off'), on: netModel('rs_dome_on') };
      S.add(L.base, L.off, L.on);
    }
    const L = this.rushLamp, show = this.level >= R.minLevel;
    for (const o of [L.base, L.off, L.on]) o.position.set(at.x + R.lamp[0], at.y + R.lamp[1], at.z + R.lamp[2]);
    L.base.visible = show; L.off.visible = show && !this.rush; L.on.visible = show && !!this.rush;
    if (this.rush) L.on.rotation.y = (L.on.rotation.y + dt * 5) % (Math.PI * 2);
  };
}
