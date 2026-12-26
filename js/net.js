// Playing with friends (asked for by the owner): one player hosts, friends join with a 5-letter room code.
// At most TUNING.net.maxPlayers in a restaurant, the host included; the host may set a lower limit, never a higher one.
//
// How it works
//   - The connection: PeerJS (WebRTC between the browsers) with its free public server only to find each other.
//     The PeerJS script is loaded from a CDN the first time someone hosts or joins; nothing else is downloaded.
//   - The host plays the real game. Each friend is one more chef in the host's restaurant (a "remote mover"):
//     the friend's browser moves its own chef and sends where it is, and what it pressed; the host does the rest
//     (orders, cooking, money) exactly as for the host's own chef.
//   - The friend's browser builds the same restaurant from the host's save, and shows every moving thing the host
//     sends: people, dishes, tickets, bubbles, the cooking on the stations, cars. Things that can be made again
//     carry their "recipe" in userData.net (see makeCharacter, makeDish, netModel...).
//   - Money is shared (it is the host's restaurant). Friends may use the shop only when the host allows it;
//     renaming, opening hours, the sign, the look of the restaurant and the next day stay with the host.
import * as THREE from './vendor/three.module.min.js';
import { TUNING } from './tuning.js';
import { makeCharacter, animateCharacter, CanvasSprite, drawBubble, drawGauge, drawLabel, orderLite } from './world.js';
import { makeDish, makeRaw } from './food.js';
import { makeCookRig } from './cooking.js';
import { makeCar } from './services.js';
import { netModel } from './netparts.js';
import { randomLook, setHeadVisible } from './people.js';
import { REACH } from './game.js';
import { Sound } from './sound.js';
import { relayServers } from './relay.js';
import { cleanName, emoteOf, startEmote, tickEmote } from './friends.js';
import { Chat, cleanChat } from './chat.js';

const T = TUNING.net;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// the game's own copy first (js/vendor, MIT licence); the CDNs only if it is missing
const PEERJS = ['js/vendor/peerjs.min.js', 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js', 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'];
const PREFIX = 'wrt5-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';     // no 0/O or 1/I: easy to read out loud
// what friends may do in the shop (when the host allows it) and what stays with the host
const SHOP_CALLS = ['addStaff', 'hireForeignChef', 'buyTable', 'buyTableTier', 'buyPatio', 'buyLounge', 'buyEquipment', 'buyDecor', 'buyReno', 'buyService', 'setDesign', 'stepLook'];
// asked for by the owner: every player may open / close, rename, change the hours and start the next day, like the host.
// Spending the shared money or changing the restaurant's look needs the host's OK (the "friends may use the shop" switch).
const HOST_CALLS = ['skipTutorial'];                          // the host's own lesson (a friend has one of their own)
const FREE_CALLS = ['rename', 'setHours', 'startNextDay'];
const HOST_TARGETS = [];                                      // (none now: every player may use the signs)
const LOCAL_TARGETS = ['hoursBoard', 'nameSign', 'reviewBoard'];             // these open a panel on the friend's own screen
// what in the save changes the building itself: when one of these changes, friends build the restaurant again
const WORLD_KEYS = ['tables', 'tableTier', 'patio', 'lounge', 'equipment', 'decor', 'sides', 'floors', 'kitchenTier', 'design', 'services', 'foreign', 'waiters', 'chefs'];
const r2 = v => Math.round(v * 100) / 100;
const ONLY_HOST = 'Only the host can change that.';

// ---------------------------------------------------------------- PeerJS
let peerLib = null;
function loadPeer() {
  if (window.Peer) return Promise.resolve(window.Peer);
  if (peerLib) return peerLib;
  peerLib = (async () => {
    for (const src of PEERJS) {
      try {
        await new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.async = true; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
        if (window.Peer) return window.Peer;
      } catch (e) { /* try the next one */ }
    }
    peerLib = null;
    throw Object.assign(new Error('peerjs'), { type: 'load' });
  })();
  return peerLib;
}
function openPeer(Peer, id) {
  return new Promise((res, rej) => {
    // (PeerJS's own relay servers no longer exist, so the list is ours: TUNING.net.ice, and the owner's relay in relay.js)
    const opt = { debug: 0, config: { iceServers: [...T.ice, ...relayServers()] } };
    const p = id ? new Peer(id, opt) : new Peer(opt);
    let done = false;                         // (the time-out must not close a connection that did open)
    const fail = e => { if (done) return; done = true; p.off('open', ok); p.destroy(); rej(e); };
    const ok = () => { if (done) return; done = true; p.off('error', fail); p.on('error', e => Net.peerError(e)); res(p); };
    p.once('open', ok); p.once('error', fail);
    setTimeout(() => fail(Object.assign(new Error('timeout'), { type: 'network' })), 15000);
  });
}
function makeCode() { let s = ''; for (let i = 0; i < 5; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]; return s; }
export function netErrorText(e) {
  const t = e && e.type;
  if (t === 'opening') return e.message;
  if (t === 'load') return 'Could not load the multiplayer part. Check the internet connection. (Playing with friends does not work inside the claude.ai preview.)';
  if (t === 'network' || t === 'server-error' || t === 'socket-error') return 'Could not reach the multiplayer server. Check the internet connection and try again. (Some game sites block it.)';
  if (t === 'peer-unavailable') return 'No game found with that code. Check the code, and that your friend is still hosting.';
  if (t === 'blocked') return 'The code is right, but the two internet connections could not reach each other. Both of you: keep the game open on the screen and try again, use the same Wi-Fi, or try a phone hotspot. School and office networks often block this.';
  if (t === 'full') return 'That restaurant is full.';
  if (t === 'browser-incompatible') return 'This browser cannot play with friends.';
  return 'Could not connect. Check the internet connection and try again.';
}

// ---------------------------------------------------------------- big messages
// PeerJS refuses a message over 16 KB, and a grown restaurant is bigger than that: friends were thrown out the moment
// they joined (reported by the owner). So a long message goes in pieces, and the other side puts them together again.
const PIECE = 5000;                       // letters in one piece (at most 3 bytes each, so always under the limit)
function sendOn(conn, msg) {
  const s = JSON.stringify(msg);
  if (s.length <= PIECE) { conn.send(msg); return; }
  const n = Math.ceil(s.length / PIECE);
  for (let i = 0; i < n; i++) conn.send({ t: 'part', i, n, s: s.slice(i * PIECE, (i + 1) * PIECE) });
}
// gives the whole message back once its last piece is here, null before that (the pieces always come in order)
function joinPart(box, d) {
  if (d.i === 0) box.parts = [];
  if (!box.parts || box.parts.length !== d.i) { box.parts = null; return null; }
  box.parts.push(String(d.s));
  if (d.i < d.n - 1) return null;
  const s = box.parts.join(''); box.parts = null;
  return JSON.parse(s);
}

// ---------------------------------------------------------------- dishes in messages: sent once, then by name
const isDish = x => x && typeof x === 'object' && Array.isArray(x.ingredients) && typeof x.name === 'string';
const dishKey = d => d.name + '|' + (d.icon || '') + '|' + d.price;
function encode(v, out) {          // out: (key, dish) for each dish met
  if (Array.isArray(v)) return v.map(x => encode(x, out));
  if (isDish(v)) { const k = dishKey(v); out(k, v); return { $d: k }; }
  if (v && typeof v === 'object') { const o = {}; for (const k in v) if (k[0] !== '_' && typeof v[k] !== 'function') o[k] = encode(v[k], out); return o; }
  return v;
}
function decode(v, dishes) {
  if (Array.isArray(v)) return v.map(x => decode(x, dishes));
  if (v && typeof v === 'object') {
    if (v.$d) return dishes.get(v.$d) || { name: '?', icon: '', price: 0, ingredients: [], steps: [] };
    const o = {}; for (const k in v) o[k] = decode(v[k], dishes); return o;
  }
  return v;
}
const plainDish = d => { const o = {}; for (const k in d) if (k[0] !== '_' && typeof d[k] !== 'function') o[k] = d[k]; return o; };

// ---------------------------------------------------------------- the friend's side: everything the host sends, shown
class Mirror {
  constructor(game) { this.g = game; this.ents = new Map(); }
  parentOf(ref) {
    const W = this.g.world;
    if (ref[0] === 'h') { const s = W.stations[ref[1]]; return s ? s.holder : W.scene; }
    if (ref[0] === 'e') {
      const e = this.ents.get(ref[1]); if (!e) return W.scene;
      let o = e.obj; for (const i of ref[2] || []) { if (!o.children[i]) break; o = o.children[i]; }
      return o;
    }
    return W.scene;
  }
  make(rec) {
    const W = this.g.world;
    switch (rec[0]) {
      case 'char': return makeCharacter(rec[1]);
      case 'dish': return makeDish(rec[1], rec[2]);
      case 'raw': return makeRaw(rec[1]);
      case 'ticket': return W.ticketMesh(rec[1], rec[2]);
      case 'sprite': { const cs = new CanvasSprite(rec[1], rec[2], rec[3] || 1); return cs.sprite; }
      case 'rig': { const rig = makeCookRig(rec[1], rec[2], rec[3], rec[4]); rig.group.userData.netRig = rig; return rig.group; }
      case 'car': return makeCar(rec[1], rec[2], rec[3]);
      case 'model': return netModel(rec[1], rec[2]);
    }
    return new THREE.Group();
  }
  add(id, rec, own) {
    const g = this.g;
    if (this.ents.has(id)) this.remove(id);
    let obj;
    if (own) {
      // my own chef, as the host made it: it takes the place of the one this game started with
      obj = this.make(rec); const p = g.player, old = p.obj;
      obj.position.copy(old.position); obj.rotation.y = old.rotation.y;
      if (old.parent) old.parent.remove(old);
      g.world.scene.add(obj); p.obj = obj; p.pos = obj.position; g._fp = undefined;
    } else obj = this.make(rec);
    const e = { id, obj, kind: rec[0], rec, own: !!own, tp: new THREE.Vector3(), tr: new THREE.Euler(), ts: new THREE.Vector3(1, 1, 1), anim: null, refKey: '', snap: true };
    if (e.kind === 'rig') e.rig = obj.userData.netRig;
    e.name = e.kind === 'model' ? rec[1] : '';
    this.ents.set(id, e);
    return e;
  }
  remove(id) {
    const e = this.ents.get(id); if (!e) return;
    this.ents.delete(id);
    if (e.own) return;                       // my own chef stays
    if (e.obj.parent) e.obj.parent.remove(e.obj);
    e.obj.traverse(m => { if (m.userData && m.userData.dispose) m.userData.dispose(); });
    if (e.rig && e.rig.dispose) e.rig.dispose();
  }
  // the person this thing hangs on (for the glass pivot and the bite on the fork)
  personOf(e) { let o = e.obj.parent; while (o && !(o.userData && o.userData.rig === 'person')) o = o.parent; return o; }
  state(e, st, dishes) {
    const [ref, px, py, pz, rx, ry, rz, sx, sy, sz, vis, extra] = st;
    const key = JSON.stringify(ref);
    if (key !== e.refKey) {
      e.refKey = key; e.snap = true;
      if (!e.own) this.parentOf(ref).add(e.obj);
      if (e.kind === 'model') {
        const who = this.personOf(e);
        if (who && e.name === 'pivot') who.userData.drinkPivot = e.obj;
        if (who && e.name === 'bite') who.userData.bite = e.obj;
      }
    }
    if (e.own) return;
    e.tp.set(px, py, pz); e.tr.set(rx, ry, rz); e.ts.set(sx, sy, sz);
    if (e.name !== 'bite') e.obj.visible = !!vis;           // the bite shows and hides with the eating
    const x = extra == null ? null : decode(extra, dishes);
    if (e.kind === 'sprite' && x && x[0] === 'label' && x[3] && x[3] === Net.myNumber) e.obj.visible = false;   // not your own name over your own head
    if (e.kind === 'char' || e.kind === 'rig') e.anim = x;
    else if (e.kind === 'sprite') drawRecipe(e.obj.userData.cs, x);
    else if (e.kind === 'dish' && x) this.eat(e, x);
    else if (e.name === 'bite' && x) e.obj.material.color.set(x);
  }
  eat(e, v) {
    if (!e.bites) {
      e.bites = []; e.liquid = [];
      e.obj.traverse(m => {
        if (!m.isMesh || m.userData.container) return;
        e.bites.push({ m, s: m.scale.clone() });
        if (m.scale.x >= 0.02 && m.position.y < 0.26) e.liquid.push({ m, s: m.scale.clone(), p: m.position.clone() });
      });
    }
    if (v[0]) { const f = v[1], base = v[2]; for (const L of e.liquid) { L.m.position.y = base + (L.p.y - base) * f; if (L.s.y > 0.05) L.m.scale.y = L.s.y * f; } }
    else for (const b of e.bites) b.m.scale.copy(b.s).multiplyScalar(v[1]);
  }
  frame(dt) {
    const k = 1 - Math.exp(-dt * 14), W = this.g.world;
    const ang = (a, b) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
    for (const e of this.ents.values()) {
      if (e.own) continue;
      const o = e.obj;
      if (e.snap || o.position.distanceToSquared(e.tp) > 9) { o.position.copy(e.tp); o.scale.copy(e.ts); if (e.name !== 'pivot') o.rotation.copy(e.tr); e.snap = false; }
      else {
        o.position.lerp(e.tp, k); o.scale.lerp(e.ts, k);
        if (e.name !== 'pivot') o.rotation.set(ang(o.rotation.x, e.tr.x), ang(o.rotation.y, e.tr.y), ang(o.rotation.z, e.tr.z));
      }
      if (e.kind === 'char' && e.anim) {
        const [speed, opts, glass, writing] = e.anim;
        o.userData.glassHeld = !!glass; o.userData.writing = !!writing;
        animateCharacter(o, speed, dt, opts || {});
      } else if (e.kind === 'rig' && e.rig && e.anim) {
        e.rig.update(dt, { ...e.anim, focus: !!(W.stationFocus && o.parent === W.stationFocus) });
      }
    }
  }
}
function drawRecipe(cs, rec) {
  if (!cs || !rec) return;
  const key = JSON.stringify(rec);
  if (rec[0] === 'bubble') cs.draw(key, (c, s) => drawBubble(c, s, rec[1], rec[2], rec[3], rec[4]), rec);
  else if (rec[0] === 'label') cs.draw(key, c => drawLabel(c, String(rec[1]), rec[2]), rec);
  else if (rec[0] === 'gauge') cs.draw(key, (c, s) => drawGauge(c, s, rec[1], rec[2], rec[3]), rec);
}

// ---------------------------------------------------------------- the one Net object
export const Net = {
  role: null,               // null, 'host' or 'client'
  peer: null, code: '',
  max: T.maxPlayers, allowShop: T.allowShopAtStart,
  clients: new Map(),       // the host's friends, by PeerJS id
  hooks: null,
  init(hooks) { this.hooks = hooks; },
  get game() { return this.hooks && this.hooks.game(); },
  get ui() { return this.hooks.ui; },
  // the players' names (friends.js): this player's own is kept in the settings of this browser
  get myName() { return cleanName(this.hooks.settings.nick); },
  setMyName(name) {
    this.hooks.settings.nick = cleanName(name); this.hooks.saveSettings();
    if (this.role === 'client') this.toHost({ t: 'name', name: this.myName });
    this.sendHudSoon = true;
  },
  // in the host's game: the name of player n (1 = the host), and the numbers of everyone here
  nameOf(n) { if (n === 1) return this.myName || 'Host'; const c = [...this.clients.values()].find(x => x.n === n); return c ? c.name : 'Player ' + n; },
  numbers() { return [1, ...[...this.clients.values()].map(c => c.n)]; },
  freeName(name, c) {                                        // two players never carry the same name
    name = cleanName(name); const taken = [this.nameOf(1), ...[...this.clients.values()].filter(x => x !== c).map(x => x.name)];
    return !name || taken.some(x => x.toLowerCase() === name.toLowerCase()) ? (name ? name.slice(0, 10) + ' ' + c.n : 'Player ' + c.n) : name;
  },
  get players() { return this.role === 'host' ? this.clients.size + 1 : this.role === 'client' ? (this.hud && this.hud.np) || 1 : 1; },
  peerError(e) {
    console.warn('multiplayer:', e && e.type, e);
    // (only the line to the code server: while the two games are still connected to each other, keep playing)
    if (this.role === 'client' && !(this.conn && this.conn.open) && e && (e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error')) this.lost('The connection to the host was lost.');
  },

  // ============================================================ the host
  async host() {
    const g = this.game; if (!g || this.role) return;
    const Peer = await loadPeer();
    let peer = null, code = '';
    for (let tries = 0; tries < 4 && !peer; tries++) {
      code = makeCode();
      try { peer = await openPeer(Peer, PREFIX + code); } catch (e) { if (e.type !== 'unavailable-id') throw e; }
    }
    if (!peer) throw Object.assign(new Error('no code'), { type: 'network' });
    this.peer = peer; this.code = code; this.role = 'host';
    this.max = T.maxPlayers; this.allowShop = T.allowShopAtStart;
    this.ids = new WeakMap(); this.nextId = 1; this.sendT = 0; this.sigT = 0; this.sig = this.worldSig(g); this.lastPending = !!g.pendingNextDay; this.lastBuild = g.building;
    g.net = this; g.paused = false;
    peer.on('connection', conn => this.onConnect(conn));
    // the line to the code server dropped (a phone put away, Wi-Fi changed): keep asking until the code works again.
    // It used to try only once, and after that nobody could find the code.
    const again = () => {
      if (this.peer !== peer || peer.destroyed || !peer.disconnected) return;
      try { peer.reconnect(); } catch (e) { /* tried again below */ }
      clearTimeout(this.againT); this.againT = setTimeout(again, 4000);
    };
    peer.on('disconnected', () => { clearTimeout(this.againT); this.againT = setTimeout(again, 500); });
    if (!this.wakeOn) {
      this.wakeOn = true;
      const wake = () => { if (this.role === 'host' && this.wake && !document.hidden) this.wake(); };
      document.addEventListener('visibilitychange', wake); window.addEventListener('online', wake);
    }
    this.wake = again;
    // money, level-ups and losses show for everyone
    const ui = this.ui; this.realToast = ui.toast.bind(ui);
    ui.toast = (msg, kind) => { this.realToast(msg, kind); if (this.role === 'host' && (kind === 'money' || kind === 'level' || kind === 'loss')) this.broadcast({ t: 'toast', msg, kind }); };
  },
  // chat: every message goes through the host, who shows it to everyone
  say(text) {
    if (this.role === 'client') this.toHost({ t: 'chat', m: text });
    else if (this.role === 'host') this.chat(1, this.game && this.game.player, text);
  },
  chat(n, mover, text) {
    text = cleanChat(text); if (!text) return;
    const name = this.nameOf(n); if (mover) mover.talkT = TUNING.friends.chat.talkSeconds;       // the speech bubble over the head
    Chat.add(n, name, text); this.broadcast({ t: 'chat', n, name, m: text }); if (n !== 1) Sound.play('pop');
  },
  setMax(n) { this.max = Math.max(T.minPlayers, Math.min(T.maxPlayers, n | 0)); this.sendHudSoon = true; },
  setAllowShop(on) { this.allowShop = !!on; this.sendHudSoon = true; this.broadcast({ t: 'toast', msg: on ? 'The host lets everyone use the shop now.' : 'Only the host can use the shop now.', kind: 'info' }); },

  onConnect(conn) {
    conn.on('open', () => {
      const g = this.game;
      if (!g || this.role !== 'host') { conn.close(); return; }
      if (this.clients.size + 1 >= this.max) { conn.send({ t: 'full', max: this.max }); setTimeout(() => conn.close(), 600); return; }
      const used = new Set([...this.clients.values()].map(c => c.n));
      let n = 2; while (used.has(n)) n++;
      const c = { conn, id: conn.peer, n, name: 'Player ' + n, mover: null, known: new Map(), anchors: new Map(), dishes: new Set(), hudKey: '', youKey: '', queue: [], inp: null, inputMode: 'keys' };
      c.name = this.freeName(conn.metadata && conn.metadata.name, c);
      c.ui = this.proxyUi(c);
      this.clients.set(conn.peer, c);
      this.spawnRemote(c);
      conn.on('data', d => this.onHostData(c, d));
      conn.on('close', () => this.dropClient(c));
      conn.on('error', e => { console.warn('multiplayer:', e && e.type, e); if (!conn.open) this.dropClient(c); });
      this.sendWorld(c);
      this.realToast(`${c.name} joined your restaurant.`, 'level'); Sound.play('pop');
      this.broadcast({ t: 'toast', msg: `${c.name} joined.`, kind: 'info' }, c);
      this.lobbyChanged();
    });
  },
  // the friend's chef in the host's game
  spawnRemote(c) {
    const g = this.game;
    const obj = makeCharacter({ look: { ...randomLook(), height: 1, chefHat: true, apron: true, sleeves: true, cap: false } });
    const m = g.makeMover(obj, TUNING.player.speed);
    Object.assign(m, { remote: true, peerId: c.id, n: c.n, carry: null, floor: g.player.floor || 0, stair: null, remoteHold: false });
    const base = g.player.pos, W = g.world;
    const spots = [[0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9], [0.9, 0.9], [-0.9, -0.9], [0, 0]];
    const s = spots.find(([dx, dz]) => W.walkable(base.x + dx, base.z + dz, m.floor)) || [0, 0];
    m.pos.set(base.x + s[0], base.y, base.z + s[1]); m.face = g.player.face || 0; obj.rotation.y = m.face;
    c.mover = m;
  },
  dropClient(c) {
    if (!this.clients.has(c.id)) return;
    this.clients.delete(c.id);
    const g = this.game, m = c.mover;
    if (g && m) {
      m.gone = true;
      // what the friend held goes back: tickets to the stand, dishes to the counter (or to the host's tray)
      const carry = m.carry;
      if (carry && (carry.kind === 'ticket' || carry.kind === 'prep')) { const o = carry.order; g.dropCarry(m); o.ticket = 'stand'; o.claimed = null; }
      else if (carry && carry.kind === 'dish') {
        while (g.trayOrders(m).length && g.putOnPass(m)) { /* one by one */ }
        for (const o of g.trayOrders(m)) { if (g.trayRoom(g.player) > 0) g.addToTray(g.player, o); else g.cancelOrder(o); }
        g.dropCarry(m);
      }
      for (const st of Object.values(g.stations)) if (st.by === m) st.by = g.player;     // the host can finish it
      const r = g.chefDay.get(c.n); if (r) { r.name = c.name; g.chefDay.delete(c.n); g.chefDay.set('left' + c.id, { ...r, n: -1 }); }   // their day's work still counts, under their name
      if (g.bestChef === c.n) g.bestChef = 0;
      g.dropTags(m);
      if (m.obj.parent) m.obj.parent.remove(m.obj);
    }
    try { c.conn.close(); } catch (e) { /* closed */ }
    if (this.role === 'host') { this.realToast(`${c.name} left.`, 'info'); this.lobbyChanged(); }
  },
  movers() { return this.role === 'host' ? [...this.clients.values()].map(c => c.mover).filter(Boolean) : []; },
  // the game's code calls this.ui: while it works for a friend, its messages go to that friend
  proxyUi(c) {
    const net = this, real = this.ui;
    const own = {
      toast(msg, kind) { if (kind === 'money' || kind === 'level' || kind === 'loss') real.toast(msg, kind); else net.send(c, { t: 'toast', msg, kind }); },
      openPanel(kind) { if (kind === 'hours' || kind === 'reviews') net.send(c, { t: 'open', k: kind }); else net.send(c, { t: 'toast', msg: ONLY_HOST, kind: 'info' }); },
      openRename() { net.send(c, { t: 'open', k: 'rename' }); },
      closePanel() { net.send(c, { t: 'close' }); },
      vibrate() { },
      panelOpen: false,
      get inputMode() { return c.inputMode; },
      get reducedFx() { return real.reducedFx; },
    };
    return new Proxy(own, { get: (t, k) => (k in t ? t[k] : typeof real[k] === 'function' ? () => { } : real[k]) });
  },
  // the game, for a moment, as seen by this friend: their chef is "the player", their screen gets the messages
  asRemote(c, fn) {
    const g = this.game, P = g.player, U = g.ui, H = g.holding, F = g.focusSt;
    g.player = c.mover; g.ui = c.ui; g.holding = c.mover.remoteHold;
    try { return fn(); } finally { g.player = P; g.ui = U; g.holding = H; g.focusSt = F; }
  },
  onHostData(c, d) {
    if (!d || typeof d !== 'object') return;
    if (d.t === 'in') { c.inp = d; if (d.im) c.inputMode = d.im; }
    else if (d.t === 'emote') { if (c.mover && startEmote(c.mover, String(d.k))) Sound.play('pop'); }
    else if (d.t === 'chat') {
      const now = performance.now(); if (typeof d.m !== 'string' || now - (c.chatAt || -1e9) < TUNING.friends.chat.every * 700) return;     // (not faster than allowed)
      c.chatAt = now; this.chat(c.n, c.mover, d.m);
    }
    else if (d.t === 'name') { c.name = this.freeName(d.name, c); this.lobbyChanged(); }
    else if (d.t === 'use' || d.t === 'tap' || d.t === 'call') { if (c.queue.length < 20) c.queue.push(d); }
  },
  targetFrom(t) {
    const g = this.game;
    if (!t || typeof t.type !== 'string') return null;
    if (t.type === 'table') { const tb = g.world.tables[t.n]; return tb ? { type: 'table', table: tb } : null; }
    if (t.type === 'station') return g.stations[t.id] ? { type: 'station', id: t.id } : null;
    return { type: t.type };
  },
  // in the game's update, after the host's own chef: the friends' chefs
  updateRemotes(dt) {
    const g = this.game;
    for (const c of this.clients.values()) {
      const m = c.mover; if (!m) continue;
      const i = c.inp;
      if (i && Array.isArray(i.p)) {
        m.pos.set(+i.p[0] || 0, +i.p[1] || 0, +i.p[2] || 0); m.face = +i.f || 0; m.floor = i.fl | 0; m.remoteHold = !!i.h;
      }
      m.path = []; g.stepMover(m, dt); m.vel = i ? Math.min(10, +i.v || 0) : 0;
      while (c.queue.length) {
        const q = c.queue.shift();
        if (q.t === 'use') this.asRemote(c, () => { const t = g.nearestTarget(); if (!t) return; if (HOST_TARGETS.includes(t.type)) g.ui.toast(ONLY_HOST, 'info'); else g.interact(t); });
        else if (q.t === 'tap') this.asRemote(c, () => {
          const t = this.targetFrom(q.target); if (!t) return;
          if (HOST_TARGETS.includes(t.type)) { g.ui.toast(ONLY_HOST, 'info'); return; }
          if (m.pos.distanceTo(g.approachFor(t, m.pos)) < REACH + 0.3) g.interact(t);
        });
        else if (q.t === 'call' && FREE_CALLS.includes(q.m)) {
          const a = Array.isArray(q.a) ? q.a : [];
          if (q.m === 'rename' && typeof a[0] === 'string') this.asRemote(c, () => g.rename(a[0]));
          else if (q.m === 'setHours' && Number.isFinite(a[0]) && Number.isFinite(a[1])) { g.setHours(a[0], a[1]); this.sendHudSoon = true; }
          else if (q.m === 'startNextDay' && g.pendingNextDay) { g.startNextDay(); if (this.ui.panelOpen && this.ui.panelKind === 'day') this.ui.closePanel(); }
          this.sendHudSoon = true;
        }
        else if (q.t === 'call') {
          if (!SHOP_CALLS.includes(q.m) || typeof g[q.m] !== 'function') { this.send(c, { t: 'toast', msg: ONLY_HOST, kind: 'info' }); continue; }
          if (!this.allowShop) { this.send(c, { t: 'toast', msg: 'Only the host can buy things. The host can let friends use the shop (Settings).', kind: 'info' }); continue; }
          const args = Array.isArray(q.a) ? q.a.slice(0, 3).map(a => (typeof a === 'string' || typeof a === 'number' ? a : null)) : [];
          if (q.m === 'addStaff') args[1] = false;                   // never a free hire
          if (q.m === 'hireForeignChef') args.length = 1;
          this.asRemote(c, () => g[q.m](...args));
          if (q.m !== 'stepLook' && q.m !== 'setDesign') this.realToast(`${c.name} used the shop.`, 'info');
          this.sendHudSoon = true;
        }
      }
      const atHold = this.holdStation(m);
      animateCharacter(m.obj, m.vel, dt, { carrying: !!m.carry, working: !!(atHold && m.remoteHold), emote: emoteOf(m) });
    }
  },
  holdStation(m) { const g = this.game; return Object.values(g.stations).find(s => s.phase === 'hold' && s.order && s.by === m && m.pos.distanceTo(s.w.approach) < REACH); },

  // ---------------------------------------------------------------- what the host sends
  worldSig(g) { const s = g.saveData(); return JSON.stringify(WORLD_KEYS.map(k => s[k])); },
  sendWorld(c) {
    const g = this.game, m = c.mover;
    c.known.clear(); c.anchors.clear(); c.hudKey = ''; c.youKey = '';
    this.send(c, { t: 'world', save: g.saveData(), day: g.pendingNextDay ? g.lastReport : null, you: { n: c.n, p: [m.pos.x, m.pos.y, m.pos.z], f: m.face || 0, fl: m.floor || 0 } });
  },
  hud() {
    const g = this.game;
    const open = g.orders.filter(o => o.status === 'queued' || o.status === 'active' || o.status === 'ready').slice(0, 8).map(orderLite);
    return {
      cash: g.cash, revenue: g.revenue, expenses: g.expenses, upgrades: g.upgrades, level: g.level, xp: g.xp,
      clock: Math.round(g.clock), day: g.day, hours: g.hours, signOpen: g.signOpen, name: g.name,
      served: g.servedCount, lost: g.lostCount, pending: g.pendingNextDay, tut: g.tutorialDone, goals: [...g.goalsDone],
      ru: g.rushInfo(), stars: g.stars, reviews: g.reviews, rc: g.reviewCount, five: g.fiveStars, sp: g.specials,
      orders: open, max: this.max, shop: this.allowShop, np: this.clients.size + 1, who: this.numbers().map(n => this.nameOf(n)),
    };
  },
  you(c) {
    const g = this.game, m = c.mover;
    const near = this.asRemote(c, () => g.nearestTarget());
    const action = near && !HOST_TARGETS.includes(near.type) ? this.asRemote(c, () => g.describe(near)) : null;
    const hs = this.holdStation(m);
    const fs = Object.values(g.stations).find(s => s.by === m && s.phase !== 'idle' && m.pos.distanceTo(s.w.approach) < REACH);
    return { a: action, ho: hs ? orderLite(hs.order) : null, hs: hs ? hs.id : null, fs: fs ? fs.id : null, c: !!m.carry };
  },
  // every moving thing that can be made again (userData.net), with where it hangs
  collect() {
    const g = this.game, W = g.world, out = [], anchors = new Map();
    for (const [id, s] of Object.entries(W.stations)) { anchors.set(s.holder, id); anchors.set(s.gauge.sprite, null); }
    const idOf = o => { let id = this.ids.get(o); if (!id) { id = this.nextId++; this.ids.set(o, id); } return id; };
    const walk = (o, ref, path) => {
      const kids = o.children;
      for (let i = 0; i < kids.length; i++) {
        const ch = kids[i], ud = ch.userData;
        if (ud.netSkip) continue;
        if (anchors.has(ch)) { const sid = anchors.get(ch); if (sid) walk(ch, ['h', sid], 0); continue; }
        if (ud.net) {
          const id = idOf(ch);
          // under the scene but inside something that is not sent (a table, a wall): sent with its place in the world
          const world = ref[0] === 's' && path === 1;
          out.push({ id, obj: ch, ref: ref[0] === 'e' ? ['e', ref[1], path] : [ref[0], ref[1] || 0], world });
          walk(ch, ['e', id], []);
        } else walk(ch, ref, ref[0] === 'e' ? [...path, i] : 1);   // (inside a person or a car: the way down, by child number)
      }
    };
    walk(W.scene, ['s'], 0);
    return out;
  },
  stateOf(e, own) {
    const o = e.obj, ud = o.userData, net = ud.net;
    let p = o.position, q = o.rotation, s = o.scale;
    if (e.world) { const P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(); o.matrixWorld.decompose(P, Q, S); p = P; q = new THREE.Euler().setFromQuaternion(Q); s = S; }
    let extra = null;
    if (net[0] === 'char') {
      const a = ud.netAnim || [0, {}], op = a[1] || {};
      extra = [Math.round((a[0] || 0) * 10) / 10, { seated: !!op.seated, carrying: !!op.carrying, working: !!op.working, eating: !!op.eating, drinking: !!op.drinking, ...(op.cheer ? { cheer: true } : {}), ...(op.emote ? { emote: op.emote } : {}) }, ud.glassHeld ? 1 : 0, ud.writing ? 1 : 0];
    } else if (net[0] === 'rig') { const a = ud.netAnim; extra = a ? { phase: a.phase, prog: r2(a.prog), active: !!a.active, burn: r2(a.burn) } : null; }
    else if (net[0] === 'sprite') extra = ud.netDraw || null;
    else if (net[0] === 'dish') extra = ud.netEat || null;
    else if (net[0] === 'model' && net[1] === 'bite') extra = net[2] || null;
    const noRot = net[0] === 'model' && net[1] === 'pivot';
    if (own) return [e.ref, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, null];
    return [e.ref, r2(p.x), r2(p.y), r2(p.z), noRot ? 0 : r2(q.x), noRot ? 0 : r2(q.y), noRot ? 0 : r2(q.z), r2(s.x), r2(s.y), r2(s.z), (ud.netVis ?? o.visible) ? 1 : 0, extra];
  },
  hostTick(dt) {
    const g = this.game; if (!g) return;
    // something is being built: every friend watches the builders too (asked for by the owner). Their restaurant is
    // made again only a moment after the builders are done, so the animation is never cut short.
    const b = g.building;
    if (b && b !== this.lastBuild) {
      const kind = b.reno ? 'reno' : b.patio ? 'patio' : b.lounge ? 'lounge' : b.service ? 'service' : 'decor', cam = g.world.cinematic;
      this.broadcast({ t: 'build', kind, id: b.item.id || '', secs: b.t, cam: cam ? [cam.pos.toArray(), cam.look.toArray()] : null });
    }
    this.lastBuild = b;
    this.sigT = b ? 0 : this.sigT + dt;
    if (this.sigT > 1) {
      this.sigT = 0;
      const sig = this.worldSig(g);
      if (sig !== this.sig) { this.sig = sig; for (const c of this.clients.values()) this.sendWorld(c); }
    }
    // the day is over: everyone sees the nightfall and the day report (asked for by the owner)
    if (g.pendingNextDay && !this.lastPending && g.lastReport) this.broadcast({ t: 'dayEnd', r: g.lastReport });
    this.lastPending = !!g.pendingNextDay;
    this.sendT += dt;
    if (this.sendT < 1 / T.sendRate && !this.sendHudSoon) return;
    this.sendT = 0; this.sendHudSoon = false;
    if (!this.clients.size) return;
    const list = this.collect(), hud = this.hud(), hudKey = JSON.stringify(hud);
    const gauges = Object.entries(g.world.stations).map(([id, s]) => [id, s.gauge.sprite.visible ? 1 : 0, s.gauge.sprite.userData.netDraw || null]);
    for (const c of this.clients.values()) {
      if (!c.conn.open) continue;
      const D = {}, seen = (k, d) => { if (!c.dishes.has(k)) { c.dishes.add(k); D[k] = plainDish(d); } };
      const msg = { t: 's' }, n = [], u = [], now = new Set();
      for (const e of list) {
        now.add(e.id);
        const own = e.obj === c.mover.obj;
        const st = encode(this.stateOf(e, own), seen), key = JSON.stringify(st);
        if (!c.known.has(e.id)) n.push([e.id, encode(e.obj.userData.net, seen), st, own ? 1 : 0]);
        else if (c.known.get(e.id) !== key) u.push([e.id, st]);
        else continue;
        c.known.set(e.id, key);
      }
      const r = []; for (const id of c.known.keys()) if (!now.has(id)) { r.push(id); c.known.delete(id); }
      const a = [];
      for (const gg of gauges) { const enc = encode(gg, seen), k = JSON.stringify(enc); if (c.anchors.get(gg[0]) !== k) { c.anchors.set(gg[0], k); a.push(enc); } }
      if (n.length) msg.n = n; if (u.length) msg.u = u; if (r.length) msg.r = r; if (a.length) msg.a = a;
      if (hudKey !== c.hudKey) { c.hudKey = hudKey; msg.h = encode(hud, seen); }
      const you = this.you(c), yk = JSON.stringify(you);
      if (yk !== c.youKey) { c.youKey = yk; msg.y = encode(you, seen); }
      if (Object.keys(D).length) msg.D = D;
      if (Object.keys(msg).length > 1) this.send(c, msg);
    }
  },
  send(c, msg) { try { if (c.conn.open) sendOn(c.conn, msg); } catch (e) { /* closed */ } },
  broadcast(msg, except = null) { for (const c of this.clients.values()) if (c !== except) this.send(c, msg); },

  // ============================================================ a friend
  // one try to reach the host. The code server says at once when a code does not exist ('peer-unavailable'); when it
  // stays quiet but no connection comes, the code was right and a network is in the way ('blocked')
  async reach(Peer, code) {
    const peer = await openPeer(Peer, null);
    const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json', metadata: { name: this.myName } });
    await new Promise((res, rej) => {
      let done = false;
      const fail = e => { if (done) return; done = true; peer.destroy(); rej(e); };
      const blocked = () => fail(Object.assign(new Error('blocked'), { type: answered ? 'blocked' : 'peer-unavailable' }));
      // only an answer from the host proves that the code is right (the code server can be slow to say it is wrong)
      let answered = false; const pc = conn.peerConnection;
      if (pc) pc.addEventListener('signalingstatechange', () => { if (pc.remoteDescription) answered = true; });
      peer.once('error', fail);
      const soon = () => setTimeout(blocked, 1000);          // (a wrong code closes this too, just before the server's answer is told)
      conn.once('error', soon); conn.once('close', soon);
      conn.once('open', () => { if (done) return; done = true; peer.off('error', fail); res(); });
      conn.on('data', d => { if (d && d.t === 'full') fail(Object.assign(new Error('full'), { type: 'full' })); });
      setTimeout(blocked, 15000);
    });
    return { peer, conn };
  },
  async join(code) {
    if (this.role) this.stop();
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 5) throw Object.assign(new Error('code'), { type: 'peer-unavailable' });
    const Peer = await loadPeer();
    let got = null;
    for (let tries = 0; !got; tries++) {                     // two tries: the host may be getting their line back just now
      try { got = await this.reach(Peer, code); }
      catch (e) { if (tries >= 1 || (e.type !== 'peer-unavailable' && e.type !== 'blocked')) throw e; await new Promise(r => setTimeout(r, 2000)); }
    }
    const { peer, conn } = got;
    this.peer = peer; this.conn = conn; this.code = code; this.role = 'client';
    this.dishes = new Map(); this.hud = null; this.youInfo = {}; this.mirror = null; this.inT = 0; this.lastHold = false;
    this.waiting = true;
    conn.on('data', d => this.onClientData(d));
    conn.on('close', () => this.lost(this.waiting ? 'Your friend was found, but the connection closed before the restaurant opened. Both of you: refresh the page (Ctrl+F5) and try again with a new code.' : 'The connection to the host closed.'));
    // joined only when the restaurant is really on the screen; until then the join window stays open with its message
    await new Promise((res, rej) => {
      this.opening = { res, rej };
      setTimeout(() => { if (this.conn === conn && this.waiting) this.lost('Your friend was found, but their restaurant did not arrive. Both of you: refresh the page (Ctrl+F5) and try again with a new code.'); }, 30000);
    });
  },
  onClientData(d) {
    if (d && d.t === 'part') d = joinPart(this, d);
    if (!d || typeof d !== 'object') return;
    if (d.t === 'full') { this.lost('That restaurant is full.'); return; }
    if (d.t === 'world') {
      try { this.buildFromHost(d); } catch (e) { console.error('multiplayer:', e); this.lost('The restaurant could not be opened here (' + String(e && e.message).slice(0, 120) + ').'); }
      return;
    }
    if (d.t === 'toast') { this.ui.toast(String(d.msg).slice(0, 200), d.kind); if (d.kind === 'money') Sound.play('cash'); return; }
    if (d.t === 'chat') { const s = cleanChat(d.m); if (s) { Chat.add(d.n | 0, cleanName(d.name) || 'Player', s); if (d.n !== this.myNumber) Sound.play('pop'); } return; }
    if (d.t === 'close') { this.ui.closePanel(); return; }
    if (d.t === 'confetti') { if (this.mirror) { this.mirror.g.confetti(...d.p); if (d.first) Sound.play('party'); } return; }
    const g = this.mirror && this.mirror.g;
    if (d.t === 'open' && g) { if (d.k === 'hours' || d.k === 'reviews') this.ui.openPanel(d.k, g); else if (d.k === 'rename') this.ui.openRename(g); return; }
    if (d.t === 'dayEnd' && g) {
      g.lastReport = d.r; g.pendingNextDay = true;
      const report = () => { if (g.pendingNextDay && this.role === 'client') { this.ui.openPanel('day', g); Sound.play(d.r && d.r.profit >= 0 ? 'level' : 'click'); } };
      if (g.world.dayNight && !this.ui.panelOpen) g.world.dayNight.nightfall(report); else report();
      return;
    }
    if (d.t === 'build' && g) { this.playBuild(g, d); return; }
    if (d.t === 'bye') { this.lost('The host closed the game.'); return; }
    if (d.t === 's' && this.mirror) this.applySnapshot(d);
  },
  buildFromHost(d) {
    const s = d.save || {}, cu = this.hooks.cuisine(s.iso3);
    if (!cu) { this.lost('This restaurant\'s country is missing in this version of the game.'); return; }
    const W = this.hooks.world, view = this.mirror ? { yaw: W.yaw, pitch: W.pitch, camDist: W.camDist } : null;
    if (this.build) this.endBuild(W);
    const g = this.hooks.startClient(s, cu);
    if (view) Object.assign(W, view);                        // made again after an upgrade: keep looking the same way
    // a friend's copy: nothing is simulated here, the host sends it all
    for (const st of g.staff) if (st.obj.parent) st.obj.parent.remove(st.obj);
    g.netClient = { update: (dt, input) => this.clientUpdate(g, dt, input), emote: k => this.toHost({ t: 'emote', k }) };
    g.save = () => { };
    for (const m of SHOP_CALLS) g[m] = (...a) => {
      if (!(this.hud && this.hud.shop)) { this.ui.toast('Only the host can buy things. The host can let friends use the shop (Settings).', 'info'); return false; }
      this.toHost({ t: 'call', m, a: a.map(x => (typeof x === 'object' ? null : x)) }); return true;
    };
    for (const m of HOST_CALLS) g[m] = () => { this.ui.toast(ONLY_HOST, 'info'); return false; };
    g.skipTutorial = () => { if (this.ft) this.ft.done = true; if (g.arrow) g.arrow.visible = false; };   // the friend's own lesson
    // what every player may do: shown here at once, done for real in the host's game
    const G = Object.getPrototypeOf(g);
    g.rename = name => {
      name = String(name || '').trim().slice(0, 24); if (!name || name === g.name) return;
      g.name = name; g.world.setName(name); this.toHost({ t: 'call', m: 'rename', a: [name] });
    };
    g.setHours = (open, close) => { G.setHours.call(g, open, close); this.toHost({ t: 'call', m: 'setHours', a: [g.hours.open, g.hours.close] }); };
    g.startNextDay = () => { this.toHost({ t: 'call', m: 'startNextDay', a: [] }); };
    g.onTap = target => this.clientTap(g, target);
    const y = d.you || {}, p = g.player;
    if (Array.isArray(y.p)) { p.pos.set(y.p[0], y.p[1], y.p[2]); p.floor = y.fl | 0; p.face = y.f || 0; p.obj.rotation.y = p.face; }
    this.myNumber = y.n;
    this.mirror = new Mirror(g);
    if (this.hud) this.applyHud(g, this.hud, true);
    if (d.day) { g.lastReport = d.day; g.pendingNextDay = true; this.ui.openPanel('day', g); }     // the day is over there: the report
    if (this.waiting) { this.ft = { step: 0, moved: 0, t: 0 }; }
    if (this.opening) { this.opening.res(); this.opening = null; }
    if (this.waiting) { this.waiting = false; this.ui.toast(`You joined the restaurant as Player ${y.n}. Work together: the money is shared.`, 'level'); }
  },
  // the host's restaurant is being built on: the same builders, camera and new part here. (The host's save follows when
  // they are done and settles everything.)
  playBuild(g, d) {
    const W = g.world, id = String(d.id || ''), secs = Math.max(0.5, Math.min(12, +d.secs || 3));
    if (this.build) this.endBuild(W);
    try {
      if (d.kind === 'decor') { if (W.placeDecor(id, true, TUNING.decor.buildSeconds)) g.decorOwned.push(id); }
      else if (d.kind === 'reno') { if (!g.renoOwned(id)) W.startRenoBuild(id, TUNING.reno.buildSeconds, () => g.raiseReno(id)); }
      else if (d.kind === 'patio') { if (!g.patio) { g.patio = true; g.addPatioTables(); } }
      else if (d.kind === 'lounge') { if (!g.lounge) W.startRenoBuild('lounge', TUNING.reno.buildSeconds, () => g.raiseLounge()); }
      else if (d.kind === 'service' && g.services && !g.services[id]) {
        g.services[id] = true; g.svcHandoff(id, id === 'drive' ? W.buildDriveThru(true) : W.buildDeliveryShelf(true));
      }
    } catch (e) { console.warn('multiplayer build:', e); }
    // the camera goes there, unless this friend is typing a name or reading the day report
    let shot = null;
    if (Array.isArray(d.cam) && !W.cinematic) {
      if (this.ui.panelOpen) this.ui.closePanel();
      shot = { pos: new THREE.Vector3(...d.cam[0]), look: new THREE.Vector3(...d.cam[1]) };
      W.cinematic = shot; this.focus = null; W.stationFocus = null;
      for (const o of W.firstPersonOnly || []) o.visible = true;
    }
    this.build = { t: secs, shot };
    Sound.play('click');
  },
  endBuild(W) { const b = this.build; this.build = null; if (b && b.shot && W.cinematic === b.shot) W.cinematic = null; },
  applySnapshot(d) {
    const M = this.mirror, g = M.g;
    if (d.D) for (const k in d.D) this.dishes.set(k, d.D[k]);
    const made = [];
    for (const [id, rec, st, own] of d.n || []) made.push([M.add(id, decode(rec, this.dishes), own), st]);
    for (const [e, st] of made) M.state(e, st, this.dishes);
    for (const [id, st] of d.u || []) { const e = M.ents.get(id); if (e) M.state(e, st, this.dishes); }
    for (const id of d.r || []) M.remove(id);
    for (const [id, vis, rec] of d.a || []) {
      const s = g.world.stations[id]; if (!s) continue;
      s.gauge.visible = !!vis; drawRecipe(s.gauge, decode(rec, this.dishes));
    }
    if (d.h) { this.hud = decode(d.h, this.dishes); this.applyHud(g, this.hud); }
    if (d.y) this.youInfo = decode(d.y, this.dishes);
  },
  applyHud(g, h, fresh = false) {
    const W = g.world;
    if (fresh || h.signOpen !== g.signOpen) { g.signOpen = h.signOpen; W.setDoorSign(h.signOpen); }
    if (fresh || JSON.stringify(h.hours) !== JSON.stringify(g.hours)) { g.hours = h.hours; W.setHoursBoard(h.hours.open, h.hours.close); }
    if (h.name && h.name !== g.name) { g.name = h.name; W.setName(h.name); }
    Object.assign(g, { cash: h.cash, revenue: h.revenue, expenses: h.expenses, upgrades: h.upgrades, level: h.level, xp: h.xp, clock: h.clock, day: h.day,
      servedCount: h.served, lostCount: h.lost, pendingNextDay: h.pending, tutorialDone: h.tut, orders: h.orders || [] });
    g.goalsDone = new Set(h.goals || []); g.specials = h.sp || 0;
    if (h.ru && h.ru.left && !(g.rushShown && g.rushShown.left) && !fresh) Sound.play('rush');
    g.rushShown = h.ru || {};
    if (fresh || h.rc !== g.reviewCount) { g.stars = h.stars || []; g.reviews = h.reviews || []; g.reviewCount = h.rc || 0; g.fiveStars = h.five || 0; g.showRating(); }
    const ui = this.ui;
    if (!h.pending && ui.panelOpen && ui.panelKind === 'day') ui.closePanel();     // someone started the next day
    if (ui.panelOpen && ui.panelKind === 'settings' && (this.lastNp !== h.np || this.lastShop !== h.shop)) ui.renderPanel();
    this.lastNp = h.np; this.lastShop = h.shop;
  },
  clientTap(g, target) {
    if (!target || target.type === 'floor') return;
    if (HOST_TARGETS.includes(target.type)) { this.ui.toast(ONLY_HOST, 'info'); return; }
    if (target.type === 'nameSign') { g.interact(target); return; }        // renaming works from anywhere
    const p = g.player, spot = g.approachFor(target, p.pos);
    if (LOCAL_TARGETS.includes(target.type) && p.pos.distanceTo(spot) < REACH) { g.interact(target); return; }
    if (p.pos.distanceTo(spot) >= REACH) { this.ui.toast(`Walk closer first, then ${this.ui.inputMode === 'keys' ? 'press E' : 'press USE'}.`, 'info'); return; }
    const t = { type: target.type };
    if (target.type === 'table') t.n = g.world.tables.indexOf(target.table);
    if (target.type === 'station') t.id = target.id;
    if (this.ft) this.ft.used = true;
    this.toHost({ t: 'tap', target: t });
  },
  // the friend's game, each frame: walk your own chef, show what the host sent
  clientUpdate(g, dt, input) {
    const W = g.world, p = g.player, you = this.youInfo || {}, b = this.build;
    if (b) {                                                 // watching the builders, like the host
      b.t -= dt;
      if (Math.floor((b.t + dt) * 3) !== Math.floor(b.t * 3) && b.t > 1) Sound.play('click');
      if (b.t <= 0) { this.endBuild(W); Sound.play('level'); }
      else if (b.shot) input = { ...input, dx: 0, dz: 0, use: false, hold: false };
    }
    const yaw = W.camMode === 'top' ? 0 : (W.yaw || 0), cy = Math.cos(yaw), sy = Math.sin(yaw);
    const atWork = !!(input.hold && you.hs);
    if (atWork) input = { ...input, dx: 0, dz: 0 };
    if (this.focus && (input.dx || input.dz || you.fs !== this.focus)) this.focus = null;
    if (!this.focus && you.fs && (input.use || input.hold) && !input.dx && !input.dz) this.focus = you.fs;
    W.stationFocus = this.focus && W.stations[this.focus] ? W.stations[this.focus].holder : null;
    g.keyboardMove(cy * input.dx + sy * input.dz, -sy * input.dx + cy * input.dz, dt);
    const moving = (p.moveSpeed || 0) > 0.3;
    W.followHint = { forward: moving && -input.dz > Math.abs(input.dx) * 0.6, face: p.face ?? 0 };
    if (W.camMode === 'fp') p.face = yaw + Math.PI;
    const hideBody = W.camMode === 'fp' || !!this.focus;
    if (hideBody !== g._fp) { g._fp = hideBody; setHeadVisible(p.obj, !hideBody); }
    g.holding = input.hold;
    g.stepMover(p, dt); p.vel = Math.max(p.vel, p.moveSpeed || 0);
    if (input.use) this.toHost({ t: 'use' });
    this.inT += dt;
    if (this.inT > 1 / 15 || input.hold !== this.lastHold) {
      this.inT = 0; this.lastHold = input.hold;
      this.toHost({ t: 'in', p: [r2(p.pos.x), r2(p.pos.y), r2(p.pos.z)], f: r2(p.face ?? p.obj.rotation.y), fl: p.floor | 0, h: !!input.hold, v: r2(p.vel), im: this.ui.inputMode });
    }
    tickEmote(p, dt);
    if (atWork) { this.sndT = (this.sndT || 0) + dt; if (this.sndT > 0.32) { this.sndT = 0; Sound.play('chop'); } }
    g.updateWalkers(dt);
    if (this.mirror) this.mirror.frame(dt);
    animateCharacter(p.obj, p.vel, dt, { carrying: !!you.c, working: atWork, emote: emoteOf(p) });
    W.updateFx(dt);
    if (!W.cinematic) W.updateCamera(dt, p.pos, p.obj.scale.y);
    const tutorial = this.friendTutorial(g, dt, input, you);
    return { tutorial, holdStation: you.ho ? { order: you.ho } : null, action: you.a || null, near: null };
  },
  // a short lesson for a friend who joins (asked for by the owner: the friend got no tutorial).
  // Each card goes away when the friend has done what it says.
  friendTutorial(g, dt, input, you) {
    const ft = this.ft; if (!ft || ft.done) return null;
    const p = g.player, U = g.useHint(), arrow = g.arrow;
    if (ft.last) ft.moved += Math.hypot(p.pos.x - ft.last.x, p.pos.z - ft.last.z);
    ft.last = { x: p.pos.x, z: p.pos.z };
    if (input.use && you.a) ft.used = true;
    let card = null, at = null;
    if (ft.step === 0) {
      card = { title: `Welcome, ${this.myName || 'Player ' + (this.myNumber || 2)}!`, detail: this.ui.inputMode === 'keys' ? 'Walk with W A S D or the arrow keys.' : 'Walk with the joystick.' };
      if (ft.moved > 2.5) ft.step = 1;
    }
    if (ft.step === 1) {
      card = { title: 'Help the guests', detail: `Walk to a guest who needs something and ${U}. Watch the bubble over their head.` };
      if (ft.used) ft.step = 2;
    }
    if (ft.step === 2) {
      card = { title: 'Cook the food', detail: `Take a ticket from the ticket stand (${U}), then cook it where the ticket says.` };
      at = g.world.ticketStand && g.world.ticketStand.pos;
      if (you.c) { ft.step = 3; ft.carried = true; }
    }
    if (ft.step === 3) {
      card = { title: 'Finish the order', detail: `Cook every step, then carry the dish to the guest's table and ${U}.` };
      if (!you.c && ft.carried) { ft.carried = false; ft.served = (ft.served || 0) + 1; }
      else if (you.c) ft.carried = true;
      if (ft.served >= 2) { ft.step = 4; ft.t = 0; }
    }
    if (ft.step === 4) {
      ft.t += dt;
      card = { title: 'Great teamwork!', detail: 'All the money goes to the restaurant you share with the host.' };
      if (ft.t > 6) { ft.done = true; card = null; }
    }
    if (arrow) {
      arrow.visible = !!at;
      if (at) { arrow.position.set(at.x, (at.y > 2 ? at.y : 0) + 3.0 + Math.sin(performance.now() / 180) * 0.2, at.z); arrow.rotation.y += dt * 3; }
    }
    return card;
  },
  toHost(msg) { try { if (this.role === 'client' && this.conn && this.conn.open) this.conn.send(msg); } catch (e) { /* closed */ } },
  lost(why) {
    if (this.role !== 'client') return;
    const op = this.opening; this.opening = null;
    this.stop();
    if (this.game || !op) this.hooks.toTitle(op ? '' : why);       // (the reason stays on the screen in the join window)
    if (op) op.rej(Object.assign(new Error(why || 'Could not connect.'), { type: 'opening' }));
  },

  // ============================================================ both
  tick(dt) { if (this.role === 'host') this.hostTick(dt); },
  stop() {
    const role = this.role; if (!role) return;
    this.role = null; Chat.clear();
    if (this.opening) { const op = this.opening; this.opening = null; op.rej(Object.assign(new Error('Could not connect. Try again.'), { type: 'opening' })); }
    if (this.build) this.endBuild(this.hooks.world);
    if (role === 'host') {
      this.broadcast({ t: 'bye' });
      for (const c of [...this.clients.values()]) this.dropClient(c);
      this.clients.clear();
      const g = this.game; if (g && g.net === this) { g.dropTags(g.player); g.bestChef = 0; g.net = null; g.paused = !!this.ui.panelOpen; }
      if (this.realToast) { this.ui.toast = this.realToast; this.realToast = null; }
    }
    const peer = this.peer; this.peer = null; this.conn = null; this.mirror = null; this.parts = null;
    setTimeout(() => { try { peer && peer.destroy(); } catch (e) { /* gone */ } }, 300);
  },
  lobbyChanged() { const ui = this.ui; if (ui.panelOpen && ui.panelKind === 'settings') ui.renderPanel(); },

  // ---------------------------------------------------------------- the "Play with friends" part of Settings
  settingsHtml(g) {
    const nick = `<b>Your name</b><input id="net-nick" class="net-nick" maxlength="${TUNING.friends.nameLength}" autocomplete="off" spellcheck="false" placeholder="Your name" value="${esc(this.myName)}">`;
    if (this.role === 'client') {
      const h = this.hud || {};
      return `<div class="net-box"><b>Playing with friends</b><p class="muted">You are Player ${this.myNumber || '?'} in ${esc(g.name)} (code <b>${esc(this.code)}</b>). ${h.np || 1} of ${h.max || T.maxPlayers} players: ${(h.who || []).map(esc).join(', ')}. The money is shared. Everyone may open or close, rename and set the hours${h.shop ? '; the host lets everyone use the shop and change the look too' : '; only the host uses the shop and changes the look'}.</p>
        ${nick}<button class="btn wide" id="net-leave">Leave the restaurant</button></div>`;
    }
    if (this.role === 'host') {
      const seg = (name, opts, cur) => `<div class="seg">${opts.map(([v, l]) => `<button class="btn ${cur === v ? 'on' : ''}" data-net="${name}" data-val="${v}">${l}</button>`).join('')}</div>`;
      const nums = []; for (let n = T.minPlayers; n <= T.maxPlayers; n++) nums.push([n, String(n)]);
      const who = [`${this.nameOf(1)} (you)`, ...[...this.clients.values()].map(c => c.name)];
      return `<div class="net-box"><b>Playing with friends</b>
        <p class="net-code">Room code: <b>${this.code}</b></p>
        <p class="muted">Friends press <b>Join a friend</b> on the main menu and type this code. Keep this game open on your screen until they are in. ${this.clients.size + 1} of ${this.max} players: ${who.map(esc).join(', ')}.</p>
        ${nick}<b>Most players</b>${seg('max', nums, this.max)}
        ${this.clients.size + 1 > this.max ? '<p class="muted">Nobody is sent away; new friends cannot join until there is room.</p>' : ''}
        <p class="muted">Everyone may open or close the restaurant, rename it and set the hours.</p>
        <b>Friends may use the shop and change the look</b>${seg('shop', [[false, 'Off'], [true, 'On']], this.allowShop)}
        <button class="btn wide" id="net-stop">Stop playing with friends</button></div>`;
    }
    return `<div class="net-box"><b>Playing with friends</b><p class="muted">Up to ${T.maxPlayers} players work together in this restaurant. You host; friends join with a code.</p>
      ${nick}<button class="btn wide primary" id="net-host">Play with friends</button><p class="muted" id="net-msg"></p></div>`;
  },
  bindSettings(body, rerender) {
    const q = id => body.querySelector('#' + id);
    if (q('net-nick')) { q('net-nick').onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') e.target.blur(); }; q('net-nick').onchange = e => { this.setMyName(e.target.value); e.target.value = this.myName; }; }
    if (q('net-host')) q('net-host').onclick = async () => {
      q('net-host').disabled = true; q('net-msg').textContent = 'Connecting...';
      try { await this.host(); rerender(); } catch (e) { const m = q('net-msg'); if (m) m.textContent = netErrorText(e); const b = q('net-host'); if (b) b.disabled = false; }
    };
    if (q('net-stop')) q('net-stop').onclick = () => { this.stop(); this.ui.toast('You stopped playing with friends.', 'info'); rerender(); };
    if (q('net-leave')) q('net-leave').onclick = () => { this.ui.closePanel(); this.stop(); this.hooks.toTitle(); };
    body.querySelectorAll('[data-net]').forEach(b => b.onclick = () => {
      const v = b.dataset.val;
      if (b.dataset.net === 'max') this.setMax(+v); else this.setAllowShop(v === 'true');
      Sound.play('click'); rerender();
    });
  },
};
