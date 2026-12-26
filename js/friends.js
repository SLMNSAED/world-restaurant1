// More fun with friends (phase 3 of the five-phase update, asked for by the owner): names over the players' heads,
// emotes (wave, thumbs up, clap, dance) and the "best chef of the day" with a gold cup over the winner's head for the
// next day. Only while playing with friends; the host's game runs it and net.js shows it to everyone.
// All numbers: TUNING.friends. Model: tools/blender/make_friends.py.
import { TUNING as T } from './tuning.js';
import { netModel } from './netparts.js';
import { CanvasSprite, drawBubble, makeLabel, setLabel } from './world.js';
import { Sound } from './sound.js';

const F = T.friends;
export const EMOTES = [
  { id: 'wave', icon: '👋', name: 'Wave' }, { id: 'thumbs', icon: '👍', name: 'Thumbs up' },
  { id: 'clap', icon: '👏', name: 'Clap' }, { id: 'dance', icon: '💃', name: 'Dance' },
];
const TALK = { id: 'talk', icon: '💬' };
// a player's name: letters (any language), numbers, spaces and _ . - only, short
export const cleanName = s => String(s ?? '').replace(/[^\p{L}\p{M}\p{N} _.-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, F.nameLength).trim();

// the emote someone is doing right now, for the animation (a dance stops when they walk; nothing with full hands)
export function emoteOf(m) { return m.emoteT > 0 && !(m.emote === 'dance' && m.vel > 0.5) ? m.emote : null; }
export function startEmote(m, id) {
  if (!Object.hasOwn(F.emotes, id) || m.emoteWait > 0) return false;
  m.emote = id; m.emoteT = F.emotes[id]; m.emoteWait = F.emoteEvery;
  return true;
}
export function tickEmote(m, dt) { if (m.talkT > 0) m.talkT -= dt; if (m.emoteWait > 0) m.emoteWait -= dt; if (m.emoteT > 0) m.emoteT -= dt; }

export function installFriends(Game) {
  const P = Game.prototype;
  P.initFriends = function () { this.chefDay = new Map(); this.bestChef = 0; };       // bestChef: the winner's player number (1 = the host)
  P.newChefDay = function () { this.chefDay.clear(); };

  // the player (host or friend) `who` did something useful
  P.chefPoint = function (what, who = this.player) {
    if (!this.net || this.net.role !== 'host' || !who) return;
    const n = who.remote ? who.n : 1; let r = this.chefDay.get(n);
    if (!r) this.chefDay.set(n, r = { n, name: '', points: 0, menu: 0, order: 0, cook: 0, serve: 0, clear: 0 });
    r.name = this.net.nameOf(n); r[what]++; r.points += F.points[what];
  };
  // at the end of the day: everyone who played, the best first (null when nobody else played)
  P.chefRanking = function () {
    if (!this.net || this.net.role !== 'host') return null;
    for (const n of this.net.numbers()) {
      const r = this.chefDay.get(n);
      if (r) r.name = this.net.nameOf(n); else this.chefDay.set(n, { n, name: this.net.nameOf(n), points: 0, menu: 0, order: 0, cook: 0, serve: 0, clear: 0 });
    }
    if (this.chefDay.size < 2) return null;
    const list = [...this.chefDay.values()].map(r => ({ ...r })).sort((a, b) => b.points - a.points);
    this.bestChef = list[0].points > 0 ? list[0].n : 0;
    return list;
  };

  // each frame in the host's game: names, emote bubbles and the winner's cup over the players
  P.updateFriends = function (dt) {
    const net = this.net && this.net.role === 'host' ? this.net : null;
    const people = net ? [this.player, ...net.movers()] : [this.player];
    for (const m of people) {
      tickEmote(m, dt);
      const n = m.remote ? m.n : 1, on = !!net && net.players > 1;
      if (on && !m.tag) { m.tag = makeLabel(' ', '#000000'); this.world.scene.add(m.tag.sprite); }
      const cup = on && this.bestChef === n;
      if (m.cup && (!cup || m.cup.parent !== m.obj)) { if (m.cup.parent) m.cup.parent.remove(m.cup); m.cup = null; }     // (a new look makes a new body)
      if (cup && !m.cup) { m.cup = netModel('fr_trophy'); m.cup.position.set(0, 2.1, 0); m.cup.scale.setScalar(0.75); m.obj.add(m.cup); }
      if (m.cup) m.cup.rotation.y += dt * 1.4;
      const doing = (m.emoteT > 0 && EMOTES.find(e => e.id === m.emote)) || (on && m.talkT > 0 && TALK);      // (💬: they wrote something)
      if (m.cup) m.cup.visible = !doing;                       // (the emote takes its place: the ceiling is close)
      const y = m.pos.y + (cup && !doing ? 2.62 : 2.26);
      if (m.tag) {
        setLabel(m.tag, net ? net.nameOf(n) : ' ', F.colors[(n - 1) % F.colors.length], n);
        m.tag.sprite.position.set(m.pos.x, y, m.pos.z);
        m.tag.visible = on && !!m.remote;                       // your own name is not over your own head...
        m.tag.sprite.userData.netVis = on;                      // ...but the friends see it
      }
      if (doing && !m.emoteBubble) { m.emoteBubble = new CanvasSprite(128, 0.7); this.world.scene.add(m.emoteBubble.sprite); }
      if (m.emoteBubble) {
        m.emoteBubble.visible = !!doing;
        if (doing) m.emoteBubble.draw(doing.id, (c, s) => drawBubble(c, s, 'badge', null, null, doing.icon), ['bubble', 'badge', null, null, doing.icon]);
        m.emoteBubble.sprite.position.set(m.pos.x, y + 0.38, m.pos.z);
      }
    }
  };
  // a friend left, or playing together stopped: nothing stays in the air
  P.dropTags = function (m) {
    for (const k of ['tag', 'emoteBubble']) if (m[k]) { if (m[k].sprite.parent) m[k].sprite.parent.remove(m[k].sprite); m[k].tex.dispose(); m[k] = null; }
    if (m.cup) { if (m.cup.parent) m.cup.parent.remove(m.cup); m.cup = null; }
  };

  // the emote button or key: in a friend's game it goes to the host, who shows it to everyone
  P.playEmote = function (id) {
    if (!startEmote(this.player, id)) return false;
    Sound.play('pop');
    if (this.netClient && this.netClient.emote) this.netClient.emote(id);
    return true;
  };
}
