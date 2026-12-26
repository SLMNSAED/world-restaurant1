import { dishIconUrl, stepsFor, ingredientCost, margin, STEP_LABEL } from './food.js';
import { TUNING as T } from './tuning.js';
import { Sound } from './sound.js';
import * as THREE from './vendor/three.module.min.js';
import { LOOK_KEYS, LOOK_LABEL } from './looks.js';
import { REGION_NAMES } from './world.js';
import { starRow } from './reviews.js';

const $ = id => document.getElementById(id);
export const clockText = min => { const m = Math.floor(min) % (24 * 60); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function showScreen(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('show', s.id === id);
}

// ---------------------------------------------------------------- world map: a PNG whose red channel is the country id
export class MapView {
  constructor(img, countries, cuisinesByIso, onSelect) {
    this.countries = countries; this.byId = new Map(countries.map(c => [c.id, c])); this.cuisines = cuisinesByIso; this.onSelect = onSelect;
    this.W = img.width; this.H = img.height;
    const c = document.createElement('canvas'); c.width = this.W; c.height = this.H;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const data = x.getImageData(0, 0, this.W, this.H).data;
    this.ids = new Uint8Array(this.W * this.H);
    for (let i = 0; i < this.ids.length; i++) this.ids[i] = data[i * 4];
    this.base = $('map'); this.over = $('map-over'); this.wrap = $('map-wrap');
    this.base.width = this.over.width = this.W; this.base.height = this.over.height = this.H;
    this.paintBase();
    this.zoom = 1; this.panX = 0; this.panY = 0; this.selected = null;
    this.bindInput();
    new ResizeObserver(() => this.fit()).observe(this.wrap);
  }

  hasMenu(id) { const c = this.byId.get(id); return !!(c && this.cuisines.get(c.iso3)); }

  paintBase() {
    const ctx = this.base.getContext('2d'), img = ctx.createImageData(this.W, this.H), d = img.data, ids = this.ids, W = this.W;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]; let r, g, b;
      if (!id) { r = 42; g = 111; b = 151; }
      else if (this.hasMenu(id)) { const k = (id * 37) % 5; r = 233 - k * 6; g = 196 - k * 8; b = 106 - k * 5; }
      else { r = 140; g = 150; b = 140; }
      // borders between countries
      const x = i % W;
      if (id && ((x + 1 < W && ids[i + 1] !== id) || (i + W < ids.length && ids[i + W] !== id))) { r *= 0.7; g *= 0.7; b *= 0.7; }
      d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }

  // fill the wrapper width (portrait) or fit inside it (landscape), keep the aspect
  fit() {
    const w = this.wrap.clientWidth, h = this.wrap.clientHeight;
    if (!w || !h) return;
    this.fitScale = Math.min(w / this.W, h / this.H);          // zoom 1 = the whole world
    if (!this.fitted) {
      // first view: fill the box (no empty bands) and centre on Africa / Europe / Asia
      this.fitted = true;
      this.zoom = Math.min(6, Math.max(1, Math.max(w / (this.W * this.fitScale), h / (this.H * this.fitScale))));
      this.centerOn({ lon: 25, lat: 18 });
      return;
    }
    this.clampPan(); this.apply();
  }
  get scale() { return this.fitScale * this.zoom; }
  clampPan() {
    const w = this.wrap.clientWidth, h = this.wrap.clientHeight, sw = this.W * this.scale, sh = this.H * this.scale;
    this.panX = sw <= w ? (w - sw) / 2 : Math.min(0, Math.max(w - sw, this.panX));
    this.panY = sh <= h ? (h - sh) / 2 : Math.min(0, Math.max(h - sh, this.panY));
  }
  apply() {
    const t = `translate(${this.panX}px, ${this.panY}px) scale(${this.scale})`;
    this.base.style.transform = this.over.style.transform = t;
  }
  zoomBy(k, cx, cy) {
    const r = this.wrap.getBoundingClientRect();
    cx = cx ?? r.left + r.width / 2; cy = cy ?? r.top + r.height / 2;
    const mx = (cx - r.left - this.panX) / this.scale, my = (cy - r.top - this.panY) / this.scale;
    this.zoom = Math.min(6, Math.max(1, this.zoom * k));
    this.panX = cx - r.left - mx * this.scale; this.panY = cy - r.top - my * this.scale;
    this.clampPan(); this.apply();
  }
  centerOn(c) {
    const p = this.toPx(c), w = this.wrap.clientWidth, h = this.wrap.clientHeight;
    this.panX = w / 2 - p.x * this.scale; this.panY = h / 2 - p.y * this.scale; this.clampPan(); this.apply();
  }
  toPx(c) { return { x: (c.lon + 180) / 360 * this.W, y: (85 - c.lat) / (85 + 58) * this.H }; }

  bindInput() {
    const pts = new Map(); let start = null, pinch = null;
    this.wrap.addEventListener('pointerdown', e => { if (e.target.closest('.map-zoom')) return; this.wrap.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); start = { x: e.clientX, y: e.clientY, px: this.panX, py: this.panY, moved: false }; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: this.zoom }; } });
    this.wrap.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2 && pinch) { const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y); this.zoomBy(pinch.z * d / pinch.d / this.zoom, (a.x + b.x) / 2, (a.y + b.y) / 2); start.moved = true; return; }
      if (!start) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (Math.hypot(dx, dy) > 8) start.moved = true;
      if (start.moved) { this.panX = start.px + dx; this.panY = start.py + dy; this.clampPan(); this.apply(); }
    });
    const up = e => { if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (start && !start.moved && pts.size === 0) this.tapAt(e.clientX, e.clientY); if (!pts.size) start = null; };
    this.wrap.addEventListener('pointerup', up); this.wrap.addEventListener('pointercancel', up);
    this.wrap.addEventListener('wheel', e => { e.preventDefault(); this.zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX, e.clientY); }, { passive: false });
    $('map-in').onclick = () => this.zoomBy(1.5); $('map-out').onclick = () => this.zoomBy(1 / 1.5);
  }

  tapAt(cx, cy) {
    const r = this.wrap.getBoundingClientRect();
    const x = Math.floor((cx - r.left - this.panX) / this.scale), y = Math.floor((cy - r.top - this.panY) / this.scale);
    let id = this.idAt(x, y);
    if (!id || !this.hasMenu(id)) {   // small islands: look around the finger
      const rad = Math.ceil(18 / this.scale); let bd = 1e9;
      for (let dy = -rad; dy <= rad; dy += 2) for (let dx = -rad; dx <= rad; dx += 2) {
        const k = this.idAt(x + dx, y + dy);
        if (k && this.hasMenu(k) && dx * dx + dy * dy < bd) { bd = dx * dx + dy * dy; id = k; }
      }
    }
    const c = this.byId.get(id);
    if (c && this.hasMenu(id)) { Sound.play('click'); this.onSelect(c); }
  }
  idAt(x, y) { return x >= 0 && y >= 0 && x < this.W && y < this.H ? this.ids[y * this.W + x] : 0; }

  // highlight: fill the country and outline its border, and write its name
  select(c) {
    this.selected = c;
    const ctx = this.over.getContext('2d'); ctx.clearRect(0, 0, this.W, this.H);
    if (!c) return;
    const img = ctx.createImageData(this.W, this.H), d = img.data, ids = this.ids, W = this.W, id = c.id;
    let minX = W, minY = this.H, maxX = 0, maxY = 0;
    for (let i = 0; i < ids.length; i++) {
      if (ids[i] !== id) continue;
      const x = i % W, y = (i / W) | 0;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      const edge = ids[i - 1] !== id || ids[i + 1] !== id || ids[i - W] !== id || ids[i + W] !== id;
      const o = i * 4;
      if (edge) { d[o] = 255; d[o + 1] = 255; d[o + 2] = 255; d[o + 3] = 255; } else { d[o] = 255; d[o + 1] = 110; d[o + 2] = 50; d[o + 3] = 235; }
    }
    ctx.putImageData(img, 0, 0);
    // a thick ring so tiny countries are still visible
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, rr = Math.max(10, Math.max(maxX - minX, maxY - minY) / 2 + 6);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy, rr, 0, 7); ctx.stroke();
    const fs = Math.max(26, Math.round(17 / this.scale));       // about 17 screen pixels at any zoom
    ctx.font = `bold ${fs}px system-ui`; ctx.textAlign = 'center'; ctx.lineWidth = fs / 4; ctx.strokeStyle = '#000b';
    const ty = cy - rr - 8 < 30 ? cy + rr + 30 : cy - rr - 10;
    ctx.strokeText(c.name, cx, ty); ctx.fillStyle = '#fff'; ctx.fillText(c.name, cx, ty);
    if (this.zoom > 1.01) this.centerOn(c);
  }
}

// ---------------------------------------------------------------- HUD and panels
export class UI {
  constructor() {
    this.inputMode = matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse';
    this.reducedFx = false;
    this.toastQueue = []; this.toastsShown = 0;
    this.panelOpen = false; this.statsOpen = false;
    this.onPanelChange = () => {};
    document.body.classList.add('input-' + this.inputMode);
    $('stats').onclick = () => { this.statsOpen = !this.statsOpen; Sound.play('click'); };
    $('rate').onclick = () => { if (this.liveGame) this.openPanel('reviews', this.liveGame); };
    $('panel-close').onclick = () => this.closePanel();
    $('panel').addEventListener('pointerdown', e => { if (e.target.id === 'panel') this.closePanel(); });
  }

  setInputMode(m) {
    if (m === this.inputMode) return;
    document.body.classList.remove('input-' + this.inputMode);
    this.inputMode = m; document.body.classList.add('input-' + m);
  }

  // queued toasts in their own area under the stats: never drawn on top of other HUD text
  toast(text, kind = 'info') {
    const last = this.toastQueue[this.toastQueue.length - 1];
    if (last && last.text === text) return;
    this.toastQueue.push({ text, kind });
    if (this.toastQueue.length > 6) this.toastQueue.shift();
    this.pumpToasts();
  }
  pumpToasts() {
    const box = $('toasts');
    while (this.toastQueue.length && box.children.length < 3) {
      const { text, kind } = this.toastQueue.shift();
      const el = document.createElement('div'); el.className = 'toast ' + kind;
      el.innerHTML = `<span class="ti">${{ money: '$', loss: '!', level: '★', info: 'i' }[kind] || 'i'}</span><span>${esc(text)}</span>`;
      box.appendChild(el);
      const life = kind === 'loss' ? 5200 : text.length > 70 ? 4600 : 3000;
      setTimeout(() => { el.classList.add('out'); setTimeout(() => { el.remove(); this.pumpToasts(); }, 300); }, life);
    }
  }

  ping(point) {
    if (!this.world) return;
    const v = point.clone().project(this.world.camera), r = this.world.canvas.getBoundingClientRect();
    const el = document.createElement('div'); el.className = 'ping';
    el.style.left = (r.left + (v.x + 1) / 2 * r.width) + 'px'; el.style.top = (r.top + (1 - v.y) / 2 * r.height) + 'px';
    document.body.appendChild(el); setTimeout(() => el.remove(), 520);
  }

  vibrate(ms) { if (navigator.vibrate && this.inputMode === 'touch' && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) { try { navigator.vibrate(ms); } catch (e) { /* not allowed */ } } }

  // ---------------------------------------------------------------- per-frame HUD
  update(game, info) {
    this.liveGame = game;
    const rk = game.reviewCount ? game.rating.toFixed(1) + '|' + game.reviewCount : 'new';
    if (rk !== this.rateKey) {
      this.rateKey = rk;
      $('rate-n').textContent = game.reviewCount ? game.rating.toFixed(1) : 'New';
      $('rate-c').textContent = game.reviewCount ? `${game.reviewCount} review${game.reviewCount > 1 ? 's' : ''}` : 'No reviews';
      if (this.panelOpen && this.panelKind === 'reviews') this.renderPanel();
    }
    $('st-cash').textContent = '$' + game.cash;
    $('st-lvl').textContent = 'Lv ' + game.level;
    $('st-xp').style.width = Math.round(game.xp / game.xpForNext * 100) + '%';
    const more = $('st-more');
    more.hidden = !this.statsOpen;
    if (this.statsOpen) {
      const seats = game.seats, free = seats.filter(s => !s.guest && !s.dirty).length;
      more.innerHTML = `XP <b>${game.xp}/${game.xpForNext}</b><br>Revenue <b>$${game.revenue}</b><br>Ingredients <b>$${game.expenses}</b><br>Profit <b class="${game.profit < 0 ? 'bad' : 'good'}">$${game.profit}</b><br>Seats free <b>${free}/${seats.length}</b><br>Guests <b>${game.guests.filter(g => g.state !== 'leave').length}</b> · served <b>${game.servedCount}</b> · lost <b>${game.lostCount}</b>`;
    }
    // rush hour and the combo (rush.js)
    const ru = game.rushInfo ? game.rushInfo() : {}, rush = ru.left > 0;
    const rk2 = [ru.left, ru.n, ru.tier, ru.sec, ru.tip].join('|');
    if (rk2 !== this.rushKey) {
      const grew = ru.n > (this.comboN || 0); this.comboN = ru.n; this.rushKey = rk2;
      $('rush').hidden = !rush; if (rush) $('rush-left').textContent = ru.left + 's';
      const c = $('combo'); c.hidden = !(ru.n > 1);
      if (ru.n > 1) {
        c.className = 'combo t' + ru.tier;
        $('combo-x').textContent = ru.tier > 1 ? 'x' + ru.tier : ru.n;
        $('combo-text').textContent = ru.tier > 1 ? `${ru.n} dishes · +$${ru.tip} each` : 'dishes in a row';
        $('combo-bar').style.width = Math.round(Math.min(1, ru.sec / T.combo.seconds) * 100) + '%';
        if (grew) { c.classList.remove('grew'); void c.offsetWidth; c.classList.add('grew'); }
      }
    }
    // the clock: game time, day number, open or closed
    if (game.clock != null) {
      const t = clockText(game.clock), open = game.isOpenNow;
      const state = game.pendingNextDay ? 'Day over' : open ? 'OPEN' : game.signOpen ? 'Opening soon' : 'CLOSED';
      const key = t + state + game.day;
      if (key !== this.clockKey) {
        this.clockKey = key;
        $('ck-time').textContent = t;
        $('ck-day').textContent = `Day ${game.day}`;
        const s = $('ck-state'); s.textContent = state; s.className = 'ck-state ' + (open ? 'open' : 'closed');
        const h = game.hours, frac = Math.max(0, Math.min(1, (game.clock - h.open * 60) / ((h.close - h.open) * 60)));
        $('ck-bar').style.width = Math.round(frac * 100) + '%';
      }
    }
    // tickets: dish, table, recipe steps with the current one marked
    const open = game.orders.filter(o => o.status === 'queued' || o.status === 'active' || o.status === 'ready');
    const key = open.map(o => o.id + o.status + o.stepIdx).join('|');
    if (key !== this.ticketKey) {
      this.ticketKey = key;
      $('tickets').innerHTML = open.slice(0, 5).map(o => `<div class="ticket ${o.status}"><img src="${dishIconUrl(o.dish, 64)}" alt=""><div><b>#${o.id} ${esc(o.dish.name)} · ${typeof o.table.number === 'number' ? 'T' + o.table.number : o.table.number}</b><div class="chips">${o.steps.map((s, i) => `<span class="chip ${i < o.stepIdx ? 'done' : i === o.stepIdx && o.status !== 'ready' ? 'now' : ''}">${STEP_LABEL[s]}</span>`).join('')}${o.status === 'ready' ? '<span class="chip now">Serve</span>' : ''}</div></div></div>`).join('');
    }
    // small goals with their reward (after the tutorial)
    {
      const list = game.tutorialActive || !game.activeGoals ? [] : game.activeGoals();
      const gk = list.map(g => g.id + ':' + Math.min(g.n, game.goalValue(g))).join('|');
      if (gk !== this.goalsKey) {
        this.goalsKey = gk;
        const box = $('goals'); box.hidden = !list.length;
        box.innerHTML = list.length ? '<h4>Goals</h4>' + list.map(g => { const v = Math.min(g.n, game.goalValue(g)); return `<div class="goal"><span>${esc(g.text)}</span><small>${g.n > 1 ? v.toLocaleString('en-US') + '/' + g.n.toLocaleString('en-US') + ' · ' : ''}+$${g.reward.toLocaleString('en-US')}</small><i style="width:${Math.round(v / g.n * 100)}%"></i></div>`; }).join('') : '';
      }
    }
    // tutorial card: a title plus one line of detail, wrapped
    const tu = $('tutorial');
    tu.hidden = !info.tutorial;
    if (info.tutorial) {
      if ($('tu-title').textContent !== info.tutorial.title) $('tu-title').textContent = info.tutorial.title;
      if ($('tu-detail').textContent !== info.tutorial.detail) $('tu-detail').textContent = info.tutorial.detail;
    }
    // one fixed slot for the context prompt, above the action button (never over the toolbar)
    const btn = $('action'), prompt = $('prompt');
    const holdMode = !!(info.holdStation && info.holdStation.order);
    const label = holdMode ? `Hold to ${STEP_LABEL[info.holdStation.order.steps[info.holdStation.order.stepIdx]].toLowerCase()} ${info.holdStation.order.dish.name}` : info.action;
    btn.hidden = !label || label === 'Hands full';
    prompt.hidden = !label;
    if (label && prompt.textContent !== label) prompt.textContent = label;
    btn.classList.toggle('hold', holdMode);
    $('action-text').textContent = holdMode ? 'HOLD' : 'USE';
  }

  // ---------------------------------------------------------------- panels (the game pauses while one is open)
  openPanel(kind, game) {
    this.panelKind = kind; this.game = game;
    $('panel-title').textContent = { menu: 'Menu and profit', staff: 'Staff', shop: 'Shop', settings: 'Settings', hours: 'Opening hours', reviews: 'Guest reviews', day: `Day ${game && game.lastReport ? game.lastReport.day : game ? game.day : ''} is over` }[kind];
    $('panel').querySelector('.panel').classList.toggle('report', kind === 'day');
    this.renderPanel();
    $('panel').hidden = false; this.panelOpen = true; this.onPanelChange(true);
    Sound.play('click');
  }
  closePanel() {
    if (!this.panelOpen) return;
    $('panel').hidden = true; this.panelOpen = false;
    $('panel').querySelector('.panel').classList.remove('report');
    if (this.panelKind === 'day' && this.game && this.game.pendingNextDay) this.game.startNextDay();
    this.onPanelChange(false);
  }

  // ---------------------------------------------------------------- how to play: a few cards, different for a phone and a PC
  showHowTo(force, onDone) {
    const touch = this.inputMode === 'touch';
    if (!force && this.settings && this.settings['howto_' + (touch ? 'touch' : 'keys')]) { if (onDone) onDone(); return; }
    const name = this.game ? esc(this.game.name) : 'your restaurant';
    const key = k => `<span class="keycap">${k}</span>`;
    const hrs = this.game ? this.game.hours : { open: T.day.openHour, close: T.day.closeHour };
    // short version (new, proposed): two cards, then straight into the game; the yellow card at the top teaches the rest
    const pages = [
      { t: 'Welcome to your new restaurant', art: '<div class="ht-city"><i class="moon"></i><b></b><b></b><b></b><b></b><b></b><b></b><b></b></div>',
        p: `Welcome to <em>${name}</em>! Cook the food of your country, serve your guests and grow from 2 tables to a busy restaurant. The yellow card at the top always tells you what to do next.` },
      touch
        ? { t: 'Controls', art: '<div class="ht-joy"><i></i></div>', p: 'The <em>joystick</em> at the bottom left walks. Drag the screen to look around. Walk up to a guest or a station and press the big <em>USE</em> button.' }
        : { t: 'Controls', art: `<div class="ht-keys"><div>${key('W')}</div><div>${key('A')}${key('S')}${key('D')}</div></div>`, p: `Walk with ${key('W')}${key('A')}${key('S')}${key('D')}. Click the game, then move the mouse to look (${key('Tab')} gives the mouse back). Walk up to a guest or a station and press ${key('E')}. ${key('V')} switches 1st / 3rd person.` },
    ];
    const longPages = [
      touch
        ? { t: 'Walking', art: '<div class="ht-joy"><i></i></div>', p: 'Use the <em>joystick</em> at the bottom left to walk. Push it a little to walk slowly, all the way to walk fast.' }
        : { t: 'Walking', art: `<div class="ht-keys"><div>${key('W')}</div><div>${key('A')}${key('S')}${key('D')}</div></div>`, p: `Walk with ${key('W')}${key('A')}${key('S')}${key('D')} or the arrow keys. ${key('W')} always walks away from the camera.` },
      touch
        ? { t: 'Look around', art: '<div class="ht-swipe">&#9757;&#65039;</div>', p: 'Drag anywhere on the screen to turn the camera. Pinch to zoom. The <em>camera button</em> switches between 1st and 3rd person.' }
        : { t: 'Look around', art: '<div class="ht-mouse"><i></i></div>', p: `Click the game once, then just move the mouse to look around (no button to hold). ${key('Tab')} gives the mouse back. Scroll to zoom, ${key('V')} switches between 1st and 3rd person.` },
      touch
        ? { t: 'Use things', art: '<div class="ht-use">USE</div>', p: 'Walk up to a guest, a cooking station or a sign, then press the big <em>USE</em> button. Some stations need you to hold it.' }
        : { t: 'Use things', art: `<div class="ht-keys">${key('E')}</div>`, p: `Walk up to a guest, a cooking station or a sign, then press ${key('E')} or the left mouse button. Some stations need you to hold it. ${key('1')}-${key('4')} open the menus.` },
      { t: 'Your working day', art: `<div class="ht-sign"><b>OPEN</b><span>${String(hrs.open).padStart(2, '0')}:00<br>to<br>${String(hrs.close).padStart(2, '0')}:00</span></div>`,
        p: `One real minute is ${+(60 / T.day.realSecondsPerHour).toFixed(1)} game hours. Turn the card in the front window to <em>OPEN</em> and guests come between the hours on the board outside. When the day ends you see what you earned and spent.` },
      { t: 'Follow the steps', art: '<div class="ht-goal">&#9733;</div>', p: 'At the start, the yellow card at the top tells you what to do next, and an arrow points the way. Have fun!' },
    ];
    // starting a restaurant: the two short cards; "How to play" in the menus: the full guide
    if (!onDone) pages.splice(0, pages.length, ...longPages);
    let i = 0;
    const box = $('howto'), card = box.querySelector('.ht-card');
    const draw = () => {
      const pg = pages[i];
      card.innerHTML = `<h2>${pg.t}</h2><div class="ht-art">${pg.art}</div><p>${pg.p}</p>
        <div class="ht-dots">${pages.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div>
        <div class="ht-next">${i < pages.length - 1 ? (touch ? 'TAP' : 'CLICK') + ' FOR NEXT...' : (touch ? 'TAP' : 'CLICK') + ' TO PLAY!'}</div>
        <button class="ht-skip" type="button">Skip</button>`;
      card.querySelector('.ht-skip').onclick = e => { e.stopPropagation(); close(); };
    };
    const close = () => {
      box.hidden = true; box.onclick = null; this.panelOpen = false; this.onPanelChange(false);
      if (this.settings) { this.settings['howto_' + (touch ? 'touch' : 'keys')] = true; this.onSettings && this.onSettings(); }
      if (onDone) onDone();
    };
    box.onclick = () => { Sound.play('click'); if (++i >= pages.length) close(); else draw(); };
    draw(); box.hidden = false; this.panelOpen = true; this.onPanelChange(true);
  }

  // ---------------------------------------------------------------- rename: the camera looks at the real sign, you type on it
  openRename(game) {
    this.game = game;
    const box = $('rename'), input = $('rn-input');
    input.value = game.name; input.style.background = game.accent;
    box.hidden = false; this.panelOpen = true; this.onPanelChange(true);
    document.body.classList.add('renaming');
    this.world.cinematic = { pos: new THREE.Vector3(0, 3.6, 13.2), look: new THREE.Vector3(0, 4.1, 8.2) };
    setTimeout(() => { input.focus(); input.select(); }, 60);
    input.oninput = () => this.world.setName(input.value.trim() || game.name);
    const done = () => {
      box.hidden = true; this.panelOpen = false; this.world.cinematic = null; document.body.classList.remove('renaming');
      const v = input.value.trim();
      if (v) game.rename(v); else this.world.setName(game.name);
      this.onPanelChange(false); Sound.play('click');
    };
    $('rn-done').onclick = done;
    input.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') done(); };
    Sound.play('click');
  }
  // a new restaurant: pick one of the looks with the arrows, seen live in the dining room
  openDesign(game, onDone) {
    const box = $('design'), name = $('dg-name');
    box.hidden = false; this.panelOpen = true; this.onPanelChange(true);
    document.body.classList.add('renaming');
    // the game waits, and nobody stands in the way: the chef and any guest are hidden while you choose
    const wasPaused = game.paused; game.paused = true;
    const people = [game.player.obj, ...game.guests.map(x => x.obj), ...game.staff.map(x => x.obj), ...(game.walkers || []).map(x => x.obj)].filter(Boolean);
    people.forEach(o => { o.userData._dzVis = o.visible; o.visible = false; });
    // two shots: the dining room from the front corner, and the outside from across the road (◀ ▶ also swap them)
    const shots = [
      { pos: new THREE.Vector3(-0.2, 2.4, 7.2), look: new THREE.Vector3(-3.0, 0.9, -1.5) },
      { pos: new THREE.Vector3(0, 2.6, 22.5), look: new THREE.Vector3(0, 1.3, 8) },
    ];
    // the camera jumps to each shot (gliding would pass through the front wall)
    const snap = s => { this.world.cinematic = s; this.world.camera.position.copy(s.pos); this.world.camera.lookAt(s.look); this.world._cineLook = s.look.clone(); };
    let shot = 0; snap(shots[0]);
    const show = () => { name.textContent = `${game.design + 1} / ${this.world.designCount()} · ${this.world.designName()}`; $('dg-view').textContent = shot ? 'See inside' : 'See outside'; };
    const step = d => { game.setDesign(game.design + d); show(); Sound.play('click'); };
    $('dg-prev').onclick = () => step(-1); $('dg-next').onclick = () => step(1);
    $('dg-view').onclick = () => { shot = 1 - shot; snap(shots[shot]); show(); Sound.play('click'); };
    show();
    $('dg-done').onclick = () => {
      people.forEach(o => { o.visible = o.userData._dzVis !== false; });
      game.paused = wasPaused;
      box.hidden = true; this.panelOpen = false; this.world.cinematic = null; document.body.classList.remove('renaming');
      this.onPanelChange(false); Sound.play('click'); game.save(); if (onDone) onDone();
    };
  }
  // looks: your own chef, the waiters' uniform, the cooks' uniform (free, any time)
  looksHtml(g) {
    if (!g.looks) return '';
    const who = this.lookWho || 'player', c = g.looks[who];
    const show = (k, v) => /^#/.test(String(v)) ? `<i class="lk-swatch" style="background:${v}"></i>`
      : k === 'apron' || k === 'glasses' ? (v ? 'Yes' : 'No') : k === 'body' ? { m: 'Man', f: 'Woman', big: 'Big' }[v]
      : k === 'hat' ? { chef: "Chef's hat", none: 'No hat', cap: 'Cap' }[v] : esc(String(v)[0].toUpperCase() + String(v).slice(1));
    const tabs = [['player', 'You'], ['waiter', 'Waiters'], ['chef', 'Chefs']]
      .map(([k, t]) => `<button class="btn${k === who ? ' primary' : ''}" data-lk-who="${k}">${t}</button>`).join('');
    const rows = LOOK_KEYS[who].map(k => `<div class="lk-row"><span>${LOOK_LABEL[k]}</span><button class="btn" data-lk-key="${k}" data-lk-d="-1">◀</button><b>${show(k, c[k])}</b><button class="btn" data-lk-key="${k}" data-lk-d="1">▶</button></div>`).join('');
    return `<h3 class="shop-head">Looks</h3><p class="muted">Change how you${who === 'player' ? '' : ' and your staff'} look, for free.${who === 'player' ? '' : ' Each one keeps their own face and hair.'}</p><div class="lk-tabs">${tabs}</div><div class="lk-grid">${rows}</div>`;
  }
  // chefs from other countries: the ones you have, and the next one (pick the country, then hire)
  foreignChefsHtml(g) {
    const F = T.foreignChefs, have = g.foreign || [], all = g.constructor.allCuisines || [];
    const name = iso => (all.find(c => c.iso3 === iso) || {}).country || iso;
    let h = `<h3 class="shop-head">Chefs from other countries</h3><p class="muted">Each one brings their country's dishes to your menu. Up to ${F.levels.length}: one more at level ${F.levels.join(', ')}.</p>`;
    h += have.map(iso => `<div class="list-item owned"><div class="big-portrait">🌍</div><div class="grow"><b>Chef from ${esc(name(iso))}</b><small>${(all.find(c => c.iso3 === iso)?.dishes || []).map(d => esc(d.name)).join(', ')}</small></div><span class="muted">Hired ✓</span></div>`).join('');
    const i = have.length;
    if (i >= F.levels.length) return h;
    if (g.level < F.levels[i]) return h + `<div class="list-item"><div class="big-portrait">🔒</div><div class="grow"><b>Chef from abroad</b><small>Reach level ${F.levels[i]} to hire (you are level ${g.level}).</small></div></div>`;
    const opts = all.filter(c => c.iso3 !== g.cuisine.iso3 && !have.includes(c.iso3)).sort((a, b) => a.country.localeCompare(b.country))
      .map(c => `<option value="${c.iso3}">${esc(c.country)}</option>`).join('');
    return h + `<div class="list-item"><div class="big-portrait">🌍</div><div class="grow"><b>Chef from abroad</b><small>Choose the country:</small><select id="fc-country" class="fc-select">${opts}</select></div><button class="btn primary" data-foreign="1" ${g.cash < F.costs[i] ? 'disabled' : ''}>Hire $${F.costs[i]}</button></div>`;
  }
  renderPanel() {
    const g = this.game, body = $('panel-body');
    if (this.panelKind === 'menu') {
      const course = (d, label) => d ? `<div class="list-item"><img src="${dishIconUrl(d, 112)}" alt=""><div class="grow"><b>${esc(d.name)}</b> <span class="chip">${label}</span><small>Sells for $${d.price} · ingredients $${ingredientCost(d)} (${d.ingredients.map(i => esc(i.name)).join(', ')})</small><div class="chips" style="justify-content:flex-start">${stepsFor(d).map(s => `<span class="chip">${STEP_LABEL[s]}</span>`).join('<span class="muted">›</span>')}</div></div><div class="good">+$${margin(d)}</div></div>` : '';
      body.innerHTML = `<p class="muted">Every guest eats a meal: <b>starter</b>, then a <b>main dish</b>, then a <b>drink</b>, then a <b>sweet</b>. Each course is ordered, cooked and served on its own, and they pay for all of it at the end. <span class="good">Green</span> is your profit per dish: price minus ingredients (paid when cooking starts).</p>` +
        course(g.cuisine.starter, 'Starter') + course(g.cuisine.sweet, 'Sweet') +
        g.menuDishes().map(d => `<div class="list-item"><img src="${dishIconUrl(d, 112)}" alt=""><div class="grow"><b>${esc(d.name)}</b><small>Sells for $${d.price} · ingredients $${ingredientCost(d)} (${d.ingredients.map(i => esc(i.name)).join(', ')})</small><div class="chips" style="justify-content:flex-start">${stepsFor(d).map(s => `<span class="chip">${STEP_LABEL[s]}</span>`).join('<span class="muted">›</span>')}</div></div><div class="good">+$${margin(d)}</div></div>`).join('') +
        (g.cuisine.extraDishes || []).filter(d => g.level < d.unlock).map(d => `<div class="list-item locked"><img src="${dishIconUrl(d, 112)}" alt=""><div class="grow"><b>${esc(d.name)}</b><small>Sells for $${d.price} · comes to your menu at level ${d.unlock}</small></div><span class="muted">🔒 Lv ${d.unlock}</span></div>`).join('');
    } else if (this.panelKind === 'staff') {
      const row = (role, emoji, what) => {
        const n = g.staffCount ? g.staffCount(role) : g.staff.filter(s => s.role === role).length, cost = g.hireCost(role);
        return `<div class="list-item"><div class="big-portrait">${emoji}</div><div class="grow"><b>${role === 'waiter' ? 'Waiter' : 'Chef'} <span class="muted">(you have ${n})</span></b><small>${what}</small></div>${cost == null ? `<span class="muted">${g.capHint ? g.capHint(role) : 'Max'}</span>` : `<button class="btn primary" data-hire="${role}" ${g.cash < cost ? 'disabled' : ''}>Hire $${cost}</button>`}</div>`;
      };
      body.innerHTML = (g.staff.length ? '' : `<p class="muted">You run the restaurant alone. Until your first hire, guests arrive slower and wait longer.</p>`) +
        row('waiter', '🤵', 'Hands out menus, takes orders, serves dishes from the pass and clears tables.') +
        row('chef', '👨‍🍳', 'Cooks tickets in order and puts finished dishes on the pass.') +
        this.foreignChefsHtml(g) +
        this.looksHtml(g) +
        `<p class="muted">You have $${g.cash}.</p>`;
      body.querySelectorAll('[data-lk-who]').forEach(b => b.onclick = () => { this.lookWho = b.dataset.lkWho; this.renderPanel(); });
      body.querySelectorAll('[data-lk-key]').forEach(b => b.onclick = () => { g.stepLook(this.lookWho || 'player', b.dataset.lkKey, +b.dataset.lkD); Sound.play('click'); this.renderPanel(); });
      body.querySelectorAll('[data-hire]').forEach(b => b.onclick = () => { g.addStaff(b.dataset.hire, false); this.renderPanel(); });
      body.querySelectorAll('[data-foreign]').forEach(b => b.onclick = () => {
        const sel = body.querySelector('#fc-country'); if (sel && sel.value) { g.hireForeignChef(sel.value); this.renderPanel(); }
      });
      const fcSel = body.querySelector('#fc-country'); if (fcSel) fcSel.onkeydown = e => e.stopPropagation();
    } else if (this.panelKind === 'shop') {
      const cost = g.tableCost();
      body.innerHTML = `<div class="list-item"><div class="big-portrait">🍽️</div><div class="grow"><b>Extra table + 2 chairs</b><small>More seats, more guests at once. You have ${g.tablesOwned} tables.</small></div>${cost == null ? '<span class="muted">Full</span>' : `<button class="btn primary" id="buy-table" ${g.cash < cost ? 'disabled' : ''}>Buy $${cost}</button>`}</div>` +
        (() => {   // the decor update: table settings (one tier after another) and outdoor seating
          const tiers = T.shop.tableTiers, next = tiers[g.tableTier], have = tiers[g.tableTier - 1], p = T.shop.patio;
          return `<div class="list-item${next ? '' : ' owned'}"><div class="big-portrait">${(next || have).icon}</div><div class="grow"><b>${next ? next.name : have.name} <span class="muted">(table settings ${Math.min(g.tableTier + 1, tiers.length)} of ${tiers.length})</span></b><small>${next ? `On every table. Guests pay ${Math.round(next.tip * 100)}% more for each dish.` : `Every table is set. Guests pay ${Math.round(have.tip * 100)}% more for each dish.`}</small></div>${next ? `<button class="btn primary" id="buy-tier" ${g.cash < next.cost ? 'disabled' : ''}>Buy $${next.cost}</button>` : '<span class="muted">Done ✓</span>'}</div>
            <div class="list-item${g.patio ? ' owned' : ''}"><div class="big-portrait">${p.icon}</div><div class="grow"><b>${p.name}</b><small>${p.about}</small></div>${g.patio ? '<span class="muted">Built ✓</span>' : `<button class="btn primary" id="buy-patio" ${g.cash < p.cost ? 'disabled' : ''}>Build $${p.cost}</button>`}</div>
            <div class="list-item${g.lounge ? ' owned' : ''}"><div class="big-portrait">${T.shop.family.icon}</div><div class="grow"><b>${T.shop.family.name}</b><small>${T.shop.family.about}</small></div>${g.lounge ? '<span class="muted">Built ✓</span>' : !g.renoOwned('annex') ? `<span class="muted">After ${T.reno.items.find(x => x.id === 'annex').name}</span>` : `<button class="btn primary" id="buy-lounge" ${g.cash < T.shop.family.cost ? 'disabled' : ''}>Build $${T.shop.family.cost}</button>`}</div>`;
        })() + `
        <h3 class="shop-head">Kitchen equipment</h3><p class="muted">Faster cooking for you and your chefs.</p>` +
        T.equipment.map(e => {
          const own = g.equipOwned.includes(e.id);
          return `<div class="list-item${own ? ' owned' : ''}"><div class="big-portrait">${e.icon}</div><div class="grow"><b>${e.name}</b><small>${e.about}</small></div>${own ? '<span class="muted">In the kitchen ✓</span>' : `<button class="btn primary" data-equip="${e.id}" ${g.cash < e.cost ? 'disabled' : ''}>Buy $${e.cost}</button>`}</div>`;
        }).join('') + `
        <h3 class="shop-head">Make it bigger</h3><p class="muted">More room, more tables and more guests at once.</p>` +
        T.reno.items.map(r => {
          const own = g.renoOwned(r.id), missing = [].concat(r.needs || []).filter(n => !g.renoOwned(n)), locked = missing.length > 0;
          const need = missing.map(n => T.reno.items.find(x => x.id === n).name).join(' and ');
          const right = own ? '<span class="muted">Built ✓</span>' : locked ? `<span class="muted">After ${need}</span>` : `<button class="btn primary" data-reno="${r.id}" ${g.cash < r.cost ? 'disabled' : ''}>Build $${r.cost}</button>`;
          return `<div class="list-item${own ? ' owned' : ''}"><div class="big-portrait">${r.icon}</div><div class="grow"><b>${r.name}</b><small>${r.about}</small></div>${right}</div>`;
        }).join('') + `
        <h3 class="shop-head">Sell more</h3>` +
        T.services.items.map(r => {
          const own = g.services && g.services[r.id];
          return `<div class="list-item${own ? ' owned' : ''}"><div class="big-portrait">${r.icon}</div><div class="grow"><b>${r.name}</b><small>${r.about}</small></div>${own ? '<span class="muted">Built ✓</span>' : `<button class="btn primary" data-service="${r.id}" ${g.cash < r.cost ? 'disabled' : ''}>Build $${r.cost}</button>`}</div>`;
        }).join('') + `
        <h3 class="shop-head">Restaurant look</h3><p class="muted">Change the look any time, for free. Everything you built stays.</p>
        <div class="design-pick"><button class="btn" id="dz-prev">◀</button><span id="dz-name">${esc(g.world.designName())}</span><button class="btn" id="dz-next">▶</button></div>
        <h3 class="shop-head">Renovation</h3><p class="muted">Each piece makes guests wait ${Math.round(T.decor.patiencePerPiece * 100)}% longer before they leave. You have ${g.decorOwned.length} of ${T.decor.items.length}.</p>` +
        T.decor.items.map(d => {
          const own = g.decorOwned.includes(d.id);
          return `<div class="list-item${own ? ' owned' : ''}"><div class="big-portrait">${d.icon}</div><div class="grow"><b>${esc(g.decorName(d))}${d.regional != null ? ` <span class="muted">(${REGION_NAMES[g.world.region] || 'European'})</span>` : ''}</b><small>${d.about}</small></div>${own ? '<span class="muted">Built ✓</span>' : `<button class="btn primary" data-decor="${d.id}" ${g.cash < d.cost ? 'disabled' : ''}>Build $${d.cost}</button>`}</div>`;
        }).join('') + `<p class="muted">You have $${g.cash}.</p>`;
      const b = $('buy-table'); if (b) b.onclick = () => { g.buyTable(); this.renderPanel(); };
      const bt = $('buy-tier'); if (bt) bt.onclick = () => { g.buyTableTier(); this.renderPanel(); };
      const bp = $('buy-patio'); if (bp) bp.onclick = () => g.buyPatio();
      const bl = $('buy-lounge'); if (bl) bl.onclick = () => g.buyLounge();
      body.querySelectorAll('[data-equip]').forEach(btn => btn.onclick = () => { g.buyEquipment(btn.dataset.equip); this.renderPanel(); });
      body.querySelectorAll('[data-decor]').forEach(btn => btn.onclick = () => g.buyDecor(btn.dataset.decor));
      body.querySelectorAll('[data-reno]').forEach(btn => btn.onclick = () => g.buyReno(btn.dataset.reno));
      body.querySelectorAll('[data-service]').forEach(btn => btn.onclick = () => g.buyService(btn.dataset.service));
      const dz = d => { g.setDesign(g.design + d); $('dz-name').textContent = g.world.designName(); };
      $('dz-prev').onclick = () => dz(-1); $('dz-next').onclick = () => dz(1);
    } else if (this.panelKind === 'hours') {
      const h = g.hours, hh = v => String(v % 24).padStart(2, '0') + ':00';
      const stepper = (which, v) => `<div class="stepper"><button class="btn icon" data-h="${which}" data-d="-1">&minus;</button><b>${hh(v)}</b><button class="btn icon" data-h="${which}" data-d="1">+</button></div>`;
      body.innerHTML = `<div class="hours-board"><span>OPEN</span>${stepper('open', h.open)}<em>to</em>${stepper('close', h.close)}</div>
        <p class="muted">Guests only come in between these hours, and only while the sign in the window says OPEN. One real minute is ${+(60 / T.day.realSecondsPerHour).toFixed(1)} game hours, so ${h.close - h.open} open hours take about ${+((h.close - h.open) * T.day.realSecondsPerHour / 60).toFixed(1)} real minutes.</p>
        <p class="muted">The new hours start now. It is ${clockText(g.clock)} on day ${g.day}.</p>`;
      body.querySelectorAll('[data-h]').forEach(b => b.onclick = () => {
        const d = +b.dataset.d;
        if (b.dataset.h === 'open') g.setHours(h.open + d, h.close); else g.setHours(h.open, h.close + d);
        Sound.play('click'); this.renderPanel();
      });
    } else if (this.panelKind === 'reviews') {
      const V = T.reviews, n = g.stars.length, enough = n >= V.minReviews;
      const bars = [5, 4, 3, 2, 1].map(s => { const k = g.stars.filter(x => x === s).length; return `<div class="rv-bar"><span>${s} ★</span><div><i style="width:${n ? Math.round(k / n * 100) : 0}%"></i></div><small>${k}</small></div>`; }).join('');
      const pct = Math.round((1 / g.ratingRush() - 1) * 100);
      const effect = !enough ? `After ${V.minReviews} reviews your stars decide how many guests come.` : pct > 0 ? `<span class="good">Your stars bring about ${pct}% more guests.</span>` : pct < 0 ? `<span class="bad">Your stars keep about ${-pct}% of the guests away.</span>` : 'Your stars bring the usual number of guests.';
      body.innerHTML = `<div class="rv-top"><div class="rv-avg"><b>${n ? g.rating.toFixed(1) : '-'}</b>${starRow(g.rating)}<small>${g.reviewCount} review${g.reviewCount === 1 ? '' : 's'}</small></div><div class="rv-bars">${bars}</div></div>
        <p class="muted">${effect} The rating counts your last ${V.remember} reviews.</p>` +
        (g.reviews.length ? g.reviews.map(r => `<div class="list-item rv"><div class="grow"><b>${esc(r.n)}</b> ${starRow(r.s)}<small>${esc(r.t)}</small></div><span class="muted">Day ${+r.d || 1}</span></div>`).join('')
          : '<p class="muted">No reviews yet. Every guest writes one when they leave.</p>') +
        '<p class="muted">For 5 stars: be quick with the menu, the order and every course, and do not burn the food.</p>';
    } else if (this.panelKind === 'day') {
      const r = g.lastReport, sign = v => (v < 0 ? '-$' : '$') + Math.abs(v);
      const verdict = r.profit > 0 ? `<div class="verdict good">You earned more than you spent: <b>${sign(r.profit)} profit</b></div>`
        : r.profit < 0 ? `<div class="verdict bad">You spent more than you earned: <b>${sign(r.profit)}</b></div>`
        : `<div class="verdict">You broke even today.</div>`;
      // playing with friends: the best chef of the day (friends.js)
      const C = Array.isArray(r.chefs) && r.chefs.length > 1 ? r.chefs : null, won = C && C[0].points > 0 ? C[0] : null;
      const best = !C ? '' : `<div class="best-chef"><span>🏆</span><div><small>Best chef of the day</small><b>${won ? esc(won.name) : 'Nobody yet: serve some guests!'}</b></div></div>
        <table class="report-table chefs"><tr><th>Chef</th><th>Cooked</th><th>Served</th><th>Tables</th><th>Points</th></tr>${C.map(c => `<tr class="${c === won ? 'won' : ''}"><td>${esc(c.name)}</td><td>${+c.cook}</td><td>${+c.serve}</td><td>${c.menu + c.order + c.clear}</td><td><b>${+c.points}</b></td></tr>`).join('')}</table>`;
      body.innerHTML = best + verdict + `<table class="report-table">
        <tr><td>Income from guests</td><td class="good">+$${r.revenue}</td></tr>
        <tr><td>Ingredients</td><td class="bad">-$${r.ingredients}</td></tr>
        <tr><td>Staff and furniture bought</td><td class="bad">-$${r.purchases}</td></tr>
        <tr class="sum"><td>Profit for the day</td><td class="${r.profit < 0 ? 'bad' : 'good'}">${sign(r.profit)}</td></tr>
        <tr><td>Guests served</td><td>${r.served}</td></tr>
        <tr><td>Guests who left unhappy</td><td>${r.lost}</td></tr>
        <tr><td>New reviews today</td><td>${r.reviews ? `${r.reviews} (average ${(r.starSum / r.reviews).toFixed(1)} ★)` : 'None'}</td></tr>
        ${r.rush && r.rush.served ? `<tr><td>🔥 Rush hour: guests served</td><td>${+r.rush.served} (bonus $${+r.rush.bonus})</td></tr>` : ''}
        ${r.combo && r.combo.best > 1 ? `<tr><td>Best combo</td><td>${+r.combo.best} dishes (tips $${+r.combo.tips})</td></tr>` : ''}
        ${r.specials ? `<tr><td>Happy special guests</td><td>${r.specials}</td></tr>` : ''}
        <tr><td>Cash at the start of the day</td><td>$${r.cashStart}</td></tr>
        <tr><td>Cash now</td><td><b>$${r.cashEnd}</b></td></tr></table>
        <button class="btn primary wide" id="next-day">Start day ${r.day + 1}</button>`;
      $('next-day').onclick = () => this.closePanel();
    } else if (this.panelKind === 'settings') {
      const S = this.settings;
      const seg = (name, opts, cur) => `<div class="seg">${opts.map(([v, l]) => `<button class="btn ${cur === v ? 'on' : ''}" data-set="${name}" data-val="${v}">${l}</button>`).join('')}</div>`;
      body.innerHTML = `<b>Graphics</b>${seg('quality', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], S.quality)}
        <b>Sound effects</b>${seg('sound', [[true, 'On'], [false, 'Off']], S.sound)}
        <b>Music</b>${seg('music', [[true, 'On'], [false, 'Off']], S.music !== false)}
        <b>Effects</b>${seg('reducedFx', [[false, 'Full'], [true, 'Reduced']], S.reducedFx)}
        <p class="muted">Now using: ${this.qualityNow || '-'} quality. Your restaurant saves by itself every few seconds.</p>
        <button class="btn wide" id="show-howto">How to play</button>
        ${g && this.net ? this.net.settingsHtml(g) : ''}
        ${g ? `<button class="btn wide" id="rename-btn">Rename the restaurant</button><button class="btn wide" id="exit-title">${this.net && this.net.role === 'client' ? 'Leave and go to the main menu' : 'Save and go to the main menu'}</button>` : ''}`;
      if (g && this.net) this.net.bindSettings(body, () => this.renderPanel());
      body.querySelectorAll('[data-set]').forEach(b => b.onclick = () => { const v = b.dataset.val; S[b.dataset.set] = v === 'true' ? true : v === 'false' ? false : v; this.onSettings(); this.renderPanel(); });
      if (g) {
        $('exit-title').onclick = () => { this.closePanel(); this.onExit(); };
        $('rename-btn').onclick = () => { this.closePanel(); this.openRename(g); };
      }
      $('show-howto').onclick = () => { this.closePanel(); this.showHowTo(true); };
    }
  }

  confirm(text) {
    return new Promise(res => {
      $('confirm-text').textContent = text; $('confirm').hidden = false;
      const done = v => { $('confirm').hidden = true; res(v); };
      $('confirm-yes').onclick = () => done(true); $('confirm-no').onclick = () => done(false);
    });
  }
}

export { T };
