import { Platform, Saves, Settings } from './platform.js';
import { World } from './world.js';
import { Game, accentFor } from './game.js';
import { UI, MapView, showScreen } from './ui.js';
import { dishIconUrl, stepsFor, margin, STEP_LABEL } from './food.js';
import { Sound } from './sound.js';
import { loadAllModels } from './models.js';
import { loadTextures } from './textures.js';
import { TUNING as T } from './tuning.js';
import { Net, netErrorText } from './net.js';
import { EMOTES } from './friends.js';
import { Chat } from './chat.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const progress = (k, text) => { $('loadbar').style.width = Math.round(k * 100) + '%'; if (text) $('loadtext').textContent = text; };

let world, ui, game = null, map = null;
let cuisines = [], byIso = new Map(), countries = [];
let pendingSlot = 0, chosen = null;
const settings = Settings.load();

// ---------------------------------------------------------------- start-up
async function boot() {
  // Unity 6 and three.js both need WebGL 2: check first and explain instead of showing a blank page
  const test = document.createElement('canvas');
  if (!test.getContext('webgl2')) { showScreen('unsupported'); return; }
  // phones and tablets play too (asked for by the owner: landscape only). Held upright, a "turn your phone" card
  // covers the game (css #rotate). The old "play on a computer" screen stays in index.html, unused; ?desktoponly=1 shows it.
  const touchOnly = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
  document.body.classList.toggle('touch-device', touchOnly || /[?&]mobile=1/.test(location.search));
  if (/[?&]desktoponly=1/.test(location.search)) { showScreen('desktoponly'); return; }

  progress(0.1, 'Starting...');
  await waitForSdkScript();
  await Platform.init();
  Platform.loadingStart();

  progress(0.3, 'Loading the world map...');
  const [json, csv, img] = await Promise.all([
    // ?v=2: the fixed file is fetched anew, not from the browser's cache
    fetch('data/cuisines.json?v=' + (window.WRT_V || 2)).then(r => r.json()).then(async cs => {
      // the dishes unlocked by level: "Name|Method|icon|price|ingredient,ingredient;..." per country
      const extra = await fetch('data/dishes_extra.json?v=' + (window.WRT_V || 2)).then(r => r.ok ? r.json() : {}).catch(() => ({}));
      // each country's starter and sweet (courses, asked for by the owner): "starter;sweet", same format
      const courses = await fetch('data/courses.json?v=' + (window.WRT_V || 2)).then(r => r.ok ? r.json() : {}).catch(() => ({}));
      const PALETTE = ['#f2b179', '#79c4f2', '#f29379', '#a3e07a', '#f2d479', '#c79af2'];
      const MEAT = /beef|lamb|chicken|pork|fish|goat|mutton|veal|duck|shrimp|prawn|octopus|squid|conch|salmon|tuna|reindeer|musk|turkey|oyster|mussels|kingfish|saltfish|sausage|ham|bacon/i;
      for (const c of cs) {
        const lv = T.dishes.unlockLevels;
        c.extraDishes = (extra[c.iso3] || '').split(';').filter(Boolean).map((s, i) => {
          const [name, method, icon, price, ings] = s.split('|');
          return { name, method, icon, price: +price, prepTime: Math.round(+price * T.dishes.prepPerDollar * 10) / 10, drink: false, steps: [],
            plate: PALETTE[(i + c.iso3.charCodeAt(0)) % PALETTE.length], unlock: lv[i] ?? lv[lv.length - 1],
            ingredients: ings.split(',').map(n => ({ name: n, cost: MEAT.test(n) ? 2 : 1, amount: 1 })) };
        });
        const [st, sw] = (courses[c.iso3] || '').split(';').map((s, i) => {
          if (!s) return null;
          const [name, method, icon, price, ings] = s.split('|');
          return { name, method, icon, price: +price, prepTime: Math.max(3, Math.round(+price * T.dishes.prepPerDollar * 10) / 10), drink: false, steps: [],
            plate: PALETTE[(i + 3 + c.iso3.charCodeAt(1)) % PALETTE.length], course: i ? 'sweet' : 'starter',
            ingredients: ings.split(',').map(n => ({ name: n, cost: MEAT.test(n) ? 2 : 1, amount: 1 })) };
        });
        c.starter = st || null; c.sweet = sw || null;
      }
      return cs;
    }),
    fetch('data/countries.csv').then(r => r.text()),
    loadImage('data/worldmap.png'),
    loadTextures(),      // Poly Haven textures (assets/textures)
    loadAllModels(),     // Blender models (kitchen, building, street, people); simple shapes are used if one fails
  ]);
  cuisines = json; byIso = new Map(cuisines.map(c => [c.iso3, c])); Game.allCuisines = cuisines;
  countries = csv.trim().split(/\r?\n/).map(l => { const p = l.split(','); return { id: +p[0], iso3: p[1], name: p[2], lon: +p[3], lat: +p[4] }; });
  progress(0.7, 'Setting the tables...');

  ui = new UI();
  ui.settings = settings;
  Sound.enabled = settings.sound; Sound.musicOn = settings.music !== false;
  ui.reducedFx = settings.reducedFx;
  world = new World($('view'));
  world.camMode = settings.camera === 'fp' ? 'fp' : '3d';
  showViewLabel();
  ui.world = world;
  applyQuality();
  map = new MapView(img, countries, byIso, c => selectCountry(c));

  // (playing with friends: a popup never stops the game, the others keep playing)
  ui.onPanelChange = open => { if (ui.onPanelChangeExtra) ui.onPanelChangeExtra(open); if (game) { game.paused = open && !Net.role; Platform.setPlaying(!open); } };
  ui.net = Net;
  Net.init({ ui, world, settings, saveSettings: () => Settings.save(), game: () => game, cuisine: iso => byIso.get(iso), startClient: (save, cu) => startClientGame(save, cu), toTitle: why => { exitToTitle(); if (why) showJoinMessage(why); } });
  ui.onSettings = () => { Settings.save(); Sound.enabled = settings.sound; Sound.musicOn = settings.music !== false; Sound.updateMusic(); ui.reducedFx = settings.reducedFx; applyQuality(); showSoundButton(); };
  ui.onExit = () => exitToTitle();

  bindInput();
  bindScreens();
  window.addEventListener('resize', () => world.resize());
  progress(1, 'Ready');
  Platform.loadingStop();
  showTitle();
  requestAnimationFrame(loop);
}

function waitForSdkScript() {
  // the SDK script loads async from sdk.crazygames.com; give it a moment, but never block the game on it
  return new Promise(res => {
    if (window.CrazyGames) return res();
    const t0 = performance.now();
    const iv = setInterval(() => { if (window.CrazyGames || performance.now() - t0 > 2500) { clearInterval(iv); res(); } }, 50);
  });
}
function loadImage(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); }

// ---------------------------------------------------------------- title and save slots
// the most recently played restaurant (for PLAY), and the first empty slot (for NEW RESTAURANT)
function lastSave() {
  let best = null;
  for (let i = 0; i < Saves.slots; i++) { const s = Saves.load(i); if (s && byIso.get(s.iso3) && (!best || (s.lastPlayed || s.created || 0) > (best.s.lastPlayed || best.s.created || 0))) best = { i, s }; }
  return best;
}
function firstEmpty() { for (let i = 0; i < Saves.slots; i++) if (!Saves.load(i)) return i; return -1; }

function showTitle() {
  Platform.setPlaying(false);
  showScreen('title');
  $('mm-sheet').hidden = true;
  $('cloudnote').textContent = Platform.env === 'crazygames' ? 'Progress is saved to your CrazyGames account.' : Platform.env === 'local' ? 'CrazyGames SDK: local test mode.' : 'Progress is saved in this browser.';
  showSoundButton();
  const last = lastSave();
  $('mm-play-sub').textContent = last ? `Continue: ${last.s.name} · Day ${last.s.day || 1} · $${last.s.cash}` : 'Open your first restaurant';
  buildMenuScene(last ? byIso.get(last.s.iso3) : null, last ? last.s.name : null);
  renderSlots();
}

// the live street behind the menu: your last restaurant (or a Japanese one), a slow camera along the street
function buildMenuScene(cu, name) {
  cu = cu || byIso.get('JPN') || cuisines[0];
  world.clear();
  world.build(cu, name || `${cu.country} Kitchen`, accentFor(cu));
  world.addTable(0, 1); world.addTable(1, 2);
  world.buildDesignExterior();          // the country's regional roof and front, behind the menu too
  world.setDoorSign(true); world.doorSign.swing = 0;
  world.menuTime = 0;
}

function renderSlots() {
  const box = $('slots'); box.innerHTML = '';
  for (let i = 0; i < Saves.slots; i++) {
    const s = Saves.load(i), c = s && byIso.get(s.iso3);
    const el = document.createElement('div'); el.className = 'slot';
    if (s && c) {
      const when = new Date(s.lastPlayed || s.created).toLocaleDateString();
      el.innerHTML = `<div class="num">${i + 1}</div><div class="info"><b>${esc(s.name)}</b><small>${esc(c.country)} · Day ${s.day || 1} · Level ${s.level} · $${s.cash} · ${when}</small></div><button class="btn small ghost" data-del>Delete</button><button class="btn primary" data-play>Play</button>`;
      el.querySelector('[data-play]').onclick = () => startGame(i, c, s);
      el.querySelector('[data-del]').onclick = async () => { if (await ui.confirm(`Delete "${s.name}"? This cannot be undone.`)) { Saves.remove(i); showTitle(); $('mm-sheet').hidden = false; } };
    } else {
      el.innerHTML = `<div class="num">${i + 1}</div><div class="info"><b>Empty slot</b><small>Start a new restaurant</small></div><button class="btn primary" data-new>New</button>`;
      el.querySelector('[data-new]').onclick = () => { pendingSlot = i; showCountries(); };
    }
    box.appendChild(el);
  }
}
function showSoundButton() {
  const b = $('btn-sound-title'); b.classList.toggle('off', !settings.sound); b.title = 'Sound: ' + (settings.sound ? 'on' : 'off');
}

// the first restaurant's country: the player's own (CrazyGames system info, else the browser's language region)
// when this game has its food, else Italy
function guessCuisine() {
  const fallback = byIso.get('ITA') || cuisines[0];
  let cc = null;
  try { cc = Platform.countryCode(); } catch (e) { /* none */ }
  if (!cc) { const m = /[-_]([A-Za-z]{2})\b/.exec(navigator.language || ''); cc = m && m[1]; }
  if (!cc) return fallback;
  cc = cc.toUpperCase();
  // countries whose English name differs from the one in cuisines.json
  const ISO3 = { US: 'USA', GB: 'GBR', CD: 'COD', CG: 'COG', KR: 'KOR', KP: 'PRK', CZ: 'CZE', TR: 'TUR', MM: 'MMR', BA: 'BIH', CI: 'CIV', AE: 'ARE',
    RU: 'RUS', IR: 'IRN', SY: 'SYR', VN: 'VNM', LA: 'LAO', BO: 'BOL', VE: 'VEN', TZ: 'TZA', MK: 'MKD', MD: 'MDA', PS: 'PSE', TW: 'TWN', CV: 'CPV',
    SZ: 'SWZ', DO: 'DOM', CF: 'CAF', GQ: 'GNQ', SS: 'SSD', TL: 'TLS', NL: 'NLD', DE: 'DEU', IN: 'IND', PK: 'PAK', FR: 'FRA', ES: 'ESP', IT: 'ITA', BR: 'BRA', MX: 'MEX' };
  if (ISO3[cc] && byIso.get(ISO3[cc])) return byIso.get(ISO3[cc]);
  let name = null;
  try { name = new Intl.DisplayNames(['en'], { type: 'region' }).of(cc.toUpperCase()); } catch (e) { return fallback; }
  if (!name) return fallback;
  const n = name.toLowerCase();
  const hit = cuisines.find(c => c.country.toLowerCase() === n) || cuisines.find(c => c.country.toLowerCase().startsWith(n) || n.startsWith(c.country.toLowerCase()));
  return hit || fallback;
}

// ---------------------------------------------------------------- country select
function showCountries() {
  showScreen('countries');           // the title screen is hidden completely, nothing shows through
  $('cs-input').value = ''; $('cs-results').innerHTML = '';
  requestAnimationFrame(() => map.fit());
  if (chosen) selectCountry(chosen);
}

function selectCountry(c) {
  const cu = byIso.get(c.iso3); if (!cu) return;
  chosen = c; map.select(c);
  $('sheet-empty').hidden = true; $('sheet-full').hidden = false;
  $('sh-name').textContent = cu.country; $('sh-count').textContent = `${cu.dishes.length} dishes` + (cu.extraDishes?.length ? ` + ${cu.extraDishes.length} to unlock` : '');
  const accent = cu.dishes[0]?.plate || '#e0a050';
  $('sh-dot').style.background = accent;
  $('sh-dishes').innerHTML = cu.dishes.map(d => `<div class="dish"><img src="${dishIconUrl(d, 128)}" alt=""><b>${esc(d.name)}</b><div class="price">$${d.price}</div><div class="margin">+$${margin(d)} profit</div><div class="chips">${stepsFor(d).map(s => `<span class="chip">${STEP_LABEL[s]}</span>`).join('')}</div></div>`).join('') +
    (cu.extraDishes || []).map(d => `<div class="dish locked"><img src="${dishIconUrl(d, 128)}" alt=""><b>${esc(d.name)}</b><div class="price">$${d.price}</div><div class="margin">🔒 Level ${d.unlock}</div></div>`).join('');
  $('sh-rname').value = `${cu.country} Kitchen`.slice(0, 24);
  $('sh-open').textContent = `Open restaurant in ${cu.country}`;
}

function bindScreens() {
  $('cs-back').onclick = () => showTitle();
  $('btn-sound-title').onclick = () => { settings.sound = !settings.sound; settings.music = settings.sound; ui.onSettings(); Sound.unlock(); Sound.play('click'); };
  // main menu
  $('mm-play').onclick = () => {
    Sound.unlock(); Sound.play('click');
    const last = lastSave();
    if (last) { startGame(last.i, byIso.get(last.s.iso3), last.s); return; }
    // a first-time player goes straight into the game with this one click (CrazyGames: land new players in
    // gameplay, at most 1 click). The country is the player's own if we know it; other countries come from NEW RESTAURANT.
    const cu = guessCuisine();
    startGame(Math.max(0, firstEmpty()), cu, null, `${cu.country} Kitchen`.slice(0, 24), true);
  };
  $('mm-load').onclick = () => { Sound.unlock(); Sound.play('click'); renderSlots(); $('mm-sheet').hidden = false; };
  $('mm-sheet-close').onclick = () => { $('mm-sheet').hidden = true; };
  $('mm-sheet').addEventListener('pointerdown', e => { if (e.target.id === 'mm-sheet') $('mm-sheet').hidden = true; });
  $('mm-new').onclick = () => {
    Sound.unlock(); Sound.play('click');
    const i = firstEmpty();
    if (i < 0) { renderSlots(); $('mm-sheet').hidden = false; ui.toast(`All ${Saves.slots} save slots are in use. Delete one to start a new restaurant.`, 'info'); return; }
    pendingSlot = i; showCountries();
  };
  $('mm-howto').onclick = () => { Sound.unlock(); ui.showHowTo(true); };
  $('mm-settings').onclick = $('mm-more').onclick = () => { Sound.unlock(); ui.openPanel('settings', null); };
  // playing with friends: join with the host's room code
  const joinMsg = t => { $('join-msg').textContent = t; };
  $('mm-join').onclick = () => { Sound.unlock(); Sound.play('click'); joinMsg(''); $('join-name').value = Net.myName; $('join-go').disabled = false; $('join-sheet').hidden = false; setTimeout(() => $('join-code').focus(), 50); };
  $('join-close').onclick = () => { $('join-sheet').hidden = true; };
  $('join-code').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') $('join-go').click(); });
  $('join-name').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') $('join-code').focus(); });
  $('join-code').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5); });
  $('join-go').onclick = async () => {
    const code = $('join-code').value;
    if (code.length !== 5) { joinMsg('The code has 5 letters and numbers.'); return; }
    Net.setMyName($('join-name').value);
    $('join-go').disabled = true; joinMsg('Connecting...');
    try { await Net.join(code); $('join-sheet').hidden = true; }
    catch (e) { showJoinMessage(netErrorText(e)); }
  };
  $('cs-input').addEventListener('input', e => {
    const q = e.target.value.trim().toLowerCase(), box = $('cs-results');
    if (!q) { box.innerHTML = ''; return; }
    const list = countries.filter(c => byIso.has(c.iso3) && c.name.toLowerCase().includes(q)).slice(0, 8);
    box.innerHTML = list.length ? list.map(c => `<button data-iso="${c.iso3}">${esc(c.name)} <small>${byIso.get(c.iso3).dishes.map(d => esc(d.name)).slice(0, 3).join(', ')}</small></button>`).join('') : '<button disabled>No country found</button>';
    box.querySelectorAll('[data-iso]').forEach(b => b.onclick = () => { const c = countries.find(x => x.iso3 === b.dataset.iso); box.innerHTML = ''; $('cs-input').value = ''; $('cs-input').blur(); map.zoom = 2; map.fit(); selectCountry(c); map.centerOn(c); });
  });
  $('sh-open').onclick = () => {
    const cu = byIso.get(chosen.iso3);
    const name = ($('sh-rname').value || '').trim().slice(0, 24) || `${cu.country} Kitchen`;
    startGame(pendingSlot, cu, null, name);
  };
  $('tu-skip').onclick = () => game && game.skipTutorial();
  document.querySelectorAll('.tool[data-panel]').forEach(b => b.onclick = () => game && ui.openPanel(b.dataset.panel, game));
  $('btn-view').onclick = () => toggleView();
  // emotes (playing with friends): the button or B opens the row, then click one or press 1 to 4
  $('emotes').innerHTML = EMOTES.map((e, i) => `<button data-emote="${e.id}" aria-label="${e.name}"><span>${e.icon}</span><small>${e.name}</small><kbd>${i + 1}</kbd></button>`).join('');
  $('emotes').querySelectorAll('[data-emote]').forEach(b => b.onclick = () => doEmote(b.dataset.emote));
  $('btn-emote').onclick = () => showEmotes($('emotes').hidden);
  // chat: on a phone the ready-made messages are shown first, the keyboard comes when the text field is tapped
  Chat.init(s => Net.say(s));
  $('btn-chat').onclick = () => { showEmotes(false); Chat.show(!Chat.open, !document.body.classList.contains('input-touch')); };
}
let emoteTimer = 0;
function showEmotes(on) {
  $('emotes').hidden = !(on && game && Net.role); clearTimeout(emoteTimer);
  if (!$('emotes').hidden) emoteTimer = setTimeout(() => showEmotes(false), 8000);
}
function doEmote(id) { if (game && Net.role && !game.paused) game.playEmote(id); showEmotes(false); }

// third person (default) or first person; the button shows the view you would switch to
function toggleView() {
  world.camMode = world.camMode === 'fp' ? '3d' : 'fp';
  if (world.camMode === 'fp') world.fpPitch = -0.12;
  settings.camera = world.camMode; Settings.save();
  showViewLabel();
  if (game) ui.toast(world.camMode === 'fp' ? 'First person: you see through the chef\'s eyes. Drag to look around.' : 'Third person: drag to look around, pinch or scroll to zoom.', 'info');
  Sound.play('click');
}
function showViewLabel() { $('btn-view-label').textContent = world.camMode === 'fp' ? '3rd person' : '1st person'; }

// ---------------------------------------------------------------- playing
function startGame(slot, cuisine, save, name, quick = false) {
  if (game) { game.dispose(); game = null; }
  Sound.unlock(); sessionT = 0;
  const s = save || { name };
  game = new Game(world, ui, cuisine, slot, s);
  if (!save) { game.startOutside(); settings.camera = 'fp'; Settings.save(); showViewLabel(); }   // a new restaurant: start on the pavement, in first person
  applyQuality();
  if (!save) game.save();
  showScreen('hud');
  game.paused = false;
  Platform.setPlaying(true);
  ui.game = game;
  // no how-to cards before playing any more: the controls overlay and the yellow card teach while you play
  // (CrazyGames quality guidelines: onboarding built into gameplay, little text). "How to play" stays in the menus.
  if (!save && quick) { ui.toast(`${cuisine.country} food tonight!`, 'level'); return; }   // first restaurant: play at once
  if (!save) ui.openDesign(game, () => ui.toast(`${cuisine.country} food tonight!`, 'level'));   // a restaurant the player set up
}

// a friend's restaurant (multiplayer): built from the host's save, never saved here
function startClientGame(save, cuisine) {
  if (game) { game.dispose(); game = null; }
  Sound.unlock(); sessionT = 0;
  game = new Game(world, ui, cuisine, null, save);
  game.tutorialDone = true;
  applyQuality();
  showScreen('hud');
  game.paused = false;
  Platform.setPlaying(true);
  ui.game = game;
  if (ui.panelOpen) { if (ui.panelKind === 'day') dropPanel(); else ui.renderPanel(); }      // (the host sends the day report again)
  return game;
}

// put a popup away without what closing it normally does (closing the day report starts the next day)
function dropPanel() { ui.panelKind = ''; ui.closePanel(); }

// why a friend's game did not open or ended: written in the join window, where it stays until it is read
function showJoinMessage(why) { $('join-msg').textContent = why; $('join-go').disabled = false; $('join-sheet').hidden = false; }

function exitToTitle() {
  Net.stop();
  if (document.pointerLockElement) document.exitPointerLock();
  if (ui.panelOpen) dropPanel();                             // the game ended with a popup open (a friend's connection broke)
  if (game) { game.dispose(); game = null; }
  showTitle();
}

// ---------------------------------------------------------------- input: tap/click to walk and use; WASD + E on keyboards
const keys = new Set();
const input = { dx: 0, dz: 0, hold: false, use: false };
let btnHold = false, keyHold = false, mouseHold = false, lockToggle = null;

function bindInput() {
  const cv = $('view');
  let down = null; const touches = new Map(); let pinch = null;
  // no browser right-click menu over the game
  document.addEventListener('contextmenu', e => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });

  // PC: click the game once and the mouse turns the camera by itself (no button to hold). Tab frees the mouse.
  // While it is locked: left click = USE (hold it to chop or mix).
  const locked = () => document.pointerLockElement === cv;
  // some browsers and embedded frames refuse to lock the mouse. Then the mouse plays like a finger: drag to look
  // around, click a guest, table or station next to the chef to use it (reported by the owner: "mouse is not locking up")
  let lockFailed = false, lockTries = 0, everLocked = false, lastRefusal = 0;
  const noLock = () => {
    // one refusal arrives twice (the pointerlockerror event and the failed promise): count it once
    const now = performance.now(); if (now - lastRefusal < 300) return; lastRefusal = now;
    // once the mouse has locked here, a refusal only means "too soon after Esc" (Chrome waits about a second):
    // never give up on locking then, just say to try again (reported by the owner: after Esc it would not lock again)
    if (everLocked) { $('mouse-hint').innerHTML = 'Click again (or press <kbd>U</kbd>) to lock the mouse'; return; }
    if (++lockTries < 2) return;                         // (a second click right after Esc is refused once by Chrome)
    lockFailed = true; document.body.classList.add('no-lock');
    $('mouse-hint').innerHTML = 'Drag to look around &middot; click a guest, table or station to use it &middot; <kbd>E</kbd> uses too';
  };
  document.addEventListener('pointerlockerror', noLock);
  cv.addEventListener('mousedown', e => {
    if (!game || ui.panelOpen || e.button > 2) return;
    if (!locked()) {
      if (e.button === 0 && !lockFailed) { try { const p = cv.requestPointerLock(); if (p && p.catch) p.catch(noLock); } catch (err) { noLock(); } }
      if (e.button === 0 && lockFailed) mouseHold = true;   // holding the button works at the prep table and drinks
      return;
    }
    if (e.button === 0) { input.use = true; mouseHold = true; }
  });
  window.addEventListener('mouseup', e => { if (e.button === 0) mouseHold = false; });
  document.addEventListener('mousemove', e => { if (locked() && game && !ui.panelOpen) world.rotateBy(e.movementX * 0.55, e.movementY * 0.55); });
  document.addEventListener('pointerlockchange', () => {
    document.body.classList.toggle('mouse-locked', locked());
    if (!locked()) { mouseHold = false; return; }
    lockTries = 0; everLocked = true;
    if (lockFailed) { lockFailed = false; document.body.classList.remove('no-lock'); }
    $('mouse-hint').innerHTML = '🖱️ Click to look around';
  });
  // U locks and frees the mouse (asked for by the owner); it also retries after the browser refused a lock
  lockToggle = () => {
    if (!game || ui.panelOpen) return;
    if (locked()) { document.exitPointerLock(); return; }
    try { const p = cv.requestPointerLock(); if (p && p.catch) p.catch(noLock); } catch (err) { noLock(); }
  };
  ui.onPanelChangeExtra = open => { if (open && locked()) document.exitPointerLock(); };

  cv.addEventListener('pointerdown', e => {
    ui.setInputMode(e.pointerType === 'touch' ? 'touch' : 'mouse'); Sound.unlock();
    if (locked()) return;
    // each finger on the game view is tracked by itself, so one thumb can walk (joystick) while the other turns the camera
    if (e.pointerType === 'touch') { try { cv.setPointerCapture(e.pointerId); } catch (err) { /* keep going */ } }
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: world.zoom }; down = null; return; }
    down = { x: e.clientX, y: e.clientY, t: performance.now(), lx: e.clientX, ly: e.clientY, drag: false };
  });
  cv.addEventListener('pointermove', e => {
    if (!touches.has(e.pointerId)) return; touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && touches.size === 2) { const [a, b] = [...touches.values()]; world.zoom = Math.min(1.6, Math.max(0.55, pinch.z * pinch.d / Math.hypot(a.x - b.x, a.y - b.y))); return; }
    // drag = look around (a short tap on a table or station next to the chef uses it; the chef never walks by himself)
    if (down && world.camMode !== 'top') {
      if (!down.drag && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 12) down.drag = true;
      // a finger turns the camera about as far across a phone as across a tablet (T.mobile.lookSpeed, new, proposed)
      const k = e.pointerType === 'touch' ? T.mobile.lookSpeed * Math.min(1.35, Math.max(0.75, 860 / Math.max(innerWidth, innerHeight))) : 1;
      if (down.drag) world.rotateBy((e.clientX - down.lx) * k, (e.clientY - down.ly) * k);
      down.lx = e.clientX; down.ly = e.clientY;
    }
  });
  const up = e => {
    touches.delete(e.pointerId); if (touches.size < 2) pinch = null;
    if (!down || !game || ui.panelOpen || locked() || (e.pointerType === 'mouse' && !lockFailed)) { down = null; return; }
    if (!down.drag && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 14 && performance.now() - down.t < 600) game.onTap(world.pick(e.clientX, e.clientY));
    down = null;
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', e => { touches.delete(e.pointerId); down = null; pinch = null; });
  cv.addEventListener('lostpointercapture', e => { if (e.pointerType === 'touch' && touches.has(e.pointerId)) { touches.delete(e.pointerId); if (touches.size < 2) pinch = null; } });
  cv.addEventListener('wheel', e => { e.preventDefault(); world.zoom = Math.min(1.5, Math.max(0.6, world.zoom * (e.deltaY > 0 ? 1.1 : 0.9))); }, { passive: false });

  // the walking joystick: drag the knob; how far it is pushed sets the speed
  const joy = $('joy'), knob = $('joy-knob');
  let joyId = null;
  const joyMove = e => {
    const r = joy.getBoundingClientRect(), R = r.width / 2;
    let x = e.clientX - (r.left + R), y = e.clientY - (r.top + R);
    const d = Math.hypot(x, y), max = R * 0.62;
    if (d > max) { x *= max / d; y *= max / d; }
    knob.style.transform = `translate(${x}px, ${y}px)`;
    const k = Math.min(1, d / max), dead = 0.12;
    const m = k < dead ? 0 : Math.min(1, (k - dead) / (T.mobile.fullAt - dead));
    // a thumb is never exactly straight: close to up, down, left or right counts as straight (else the chef drifts
    // sideways and the camera keeps turning after them, so they walk in circles)
    const Q = Math.PI / 2, s = T.mobile.straightDeg * Math.PI / 180, a = Math.atan2(y, x), ax = Math.round(a / Q) * Q, o = a - ax;
    const b = ax + Math.sign(o) * Math.max(0, Math.abs(o) - s) * (Q / 2) / (Q / 2 - s);
    joyInput.x = Math.cos(b) * m; joyInput.z = Math.sin(b) * m;
    if (Math.abs(joyInput.x) < 1e-6) joyInput.x = 0; if (Math.abs(joyInput.z) < 1e-6) joyInput.z = 0;
  };
  joy.addEventListener('pointerdown', e => {
    e.preventDefault(); ui.setInputMode(e.pointerType === 'touch' ? 'touch' : 'mouse'); Sound.unlock();
    joyId = e.pointerId; try { joy.setPointerCapture(e.pointerId); } catch (err) { /* keep going */ }
    joy.classList.add('active'); joyMove(e);
  });
  joy.addEventListener('pointermove', e => { if (e.pointerId === joyId) joyMove(e); });
  const joyEnd = e => { if (e.pointerId !== joyId) return; joyId = null; joy.classList.remove('active'); knob.style.transform = ''; joyInput.x = joyInput.z = 0; };
  joy.addEventListener('pointerup', joyEnd); joy.addEventListener('pointercancel', joyEnd); joy.addEventListener('lostpointercapture', joyEnd);
  // a tablet sometimes loses the "finger lifted" of the joystick (a popup, the finger slid off the screen edge):
  // then the stick stayed pushed. Any finger lifted anywhere is checked, and when no finger is left on the
  // joystick it lets go.
  const joyRelease = () => { if (joyId === null) return; joyId = null; joy.classList.remove('active'); knob.style.transform = ''; joyInput.x = joyInput.z = 0; };
  window.addEventListener('pointerup', e => { if (e.pointerId === joyId) joyRelease(); }, true);
  window.addEventListener('pointercancel', e => { if (e.pointerId === joyId) joyRelease(); }, true);
  const joyTouchCheck = e => {
    if (joyId === null) return;
    // (a touch belongs to where it started, however far the thumb has slid since)
    if (![...e.touches].some(t => joy.contains(t.target))) joyRelease();
  };
  window.addEventListener('touchend', joyTouchCheck, true); window.addEventListener('touchcancel', joyTouchCheck, true);
  window.addEventListener('blur', joyRelease);
  document.addEventListener('visibilitychange', () => { if (document.hidden) joyRelease(); });

  // the big action button: tap = use, press and hold = work at the prep table / drinks
  const act = $('action');
  act.addEventListener('pointerdown', e => { e.preventDefault(); try { act.setPointerCapture(e.pointerId); } catch (err) { /* keep going */ } btnHold = true; act.classList.add('pressed'); if (!act.classList.contains('hold')) input.use = true; });
  const rel = () => { btnHold = false; act.classList.remove('pressed'); };
  act.addEventListener('pointerup', rel); act.addEventListener('pointercancel', rel); act.addEventListener('lostpointercapture', rel);

  window.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    // arrows and space never scroll the page the game sits in
    if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
    ui.setInputMode('keys'); Sound.unlock();
    // Escape is left to the browser (it leaves fullscreen on CrazyGames); Tab gives the mouse back instead
    if (k === 'tab') { e.preventDefault(); if (document.pointerLockElement) document.exitPointerLock(); return; }
    if (game && Net.role && k === 'b' && !e.repeat && !ui.panelOpen) { showEmotes($('emotes').hidden); return; }
    if (game && Net.role && k === 't' && !e.repeat && !ui.panelOpen) { e.preventDefault(); showEmotes(false); Chat.show(true); return; }
    if (!$('emotes').hidden && EMOTES[+k - 1]) { doEmote(EMOTES[+k - 1].id); return; }
    if (game && ['1', '2', '3', '4'].includes(k)) { const p = ['menu', 'staff', 'shop', 'settings'][+k - 1]; if (ui.panelOpen && ui.panelKind === p) ui.closePanel(); else ui.openPanel(p, game); return; }
    if (k === 'v' && game && !e.repeat) { toggleView(); return; }
    if (k === 'u' && game && !e.repeat && lockToggle) { lockToggle(); return; }
    if ((k === 'e' || k === ' ') && !e.repeat) { input.use = true; keyHold = true; e.preventDefault(); }
    keys.add(k);
  });
  window.addEventListener('keyup', e => { const k = e.key.toLowerCase(); keys.delete(k); if (k === 'e' || k === ' ') keyHold = false; });
  window.addEventListener('blur', () => { keys.clear(); keyHold = btnHold = false; });
}

const joyInput = { x: 0, z: 0 };
function readInput() {
  input.dx = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('q') || keys.has('arrowleft') ? 1 : 0);
  input.dz = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('z') || keys.has('arrowup') ? 1 : 0);
  const stick = !input.dx && !input.dz && (joyInput.x || joyInput.z);
  if (stick) { input.dx = joyInput.x; input.dz = joyInput.z; }
  if (world) world.camSwing = stick ? T.mobile.camSwing : undefined;
  input.hold = btnHold || keyHold || mouseHold;
}

// ---------------------------------------------------------------- graphics quality, with an automatic step down
let qualityNow = null, autoPick = null, fpsAcc = 0, fpsFrames = 0, lowFor = 0;
function applyQuality() {
  if (!world) return;
  const mobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
  if (!autoPick) autoPick = mobile ? 'medium' : 'high';     // the default suits a mid-range phone
  qualityNow = settings.quality === 'auto' ? autoPick : settings.quality;
  world.setQuality(qualityNow); ui.qualityNow = qualityNow;
}
function autoQuality(dt) {
  if (settings.quality !== 'auto' || !game || game.paused) return;
  fpsAcc += dt; fpsFrames++;
  if (fpsAcc < 2) return;
  const fps = fpsFrames / fpsAcc; fpsAcc = 0; fpsFrames = 0;
  lowFor = fps < 40 ? lowFor + 1 : 0;
  if (lowFor >= 2 && qualityNow !== 'low') {
    qualityNow = autoPick = qualityNow === 'high' ? 'medium' : 'low'; lowFor = 0;
    world.setQuality(qualityNow); ui.qualityNow = qualityNow;
    console.info('[WRT] frame rate low (' + fps.toFixed(0) + ' fps): graphics set to ' + qualityNow);
  }
}

// ---------------------------------------------------------------- main loop
let last = performance.now(), sessionT = 0;
const portraitMQ = matchMedia('(orientation: portrait)');
function loop(now) {
  // up to 0.1 s a frame: on a slow computer the game keeps its real speed (walking is done in smaller steps)
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  // a phone or tablet held upright shows the "turn your phone" card: the day waits (guests do not run out of patience)
  if (game && document.body.classList.contains('touch-device') && portraitMQ.matches) { requestAnimationFrame(loop); return; }
  if (game) {
    readInput();
    const info = game.update(dt, input) || { tutorial: null, holdStation: null, action: null };
    input.use = false;
    Net.tick(dt);                       // playing with friends: the host sends what everyone sees
    if ($('btn-emote').hidden === !!Net.role) { $('btn-emote').hidden = $('btn-chat').hidden = $('chat').hidden = !Net.role; showEmotes(false); Chat.show(false); }
    ui.update(game, info);              // also while paused, so cash and the clock are right behind a popup
    sessionT += dt;
    document.body.classList.toggle('show-controls', !game.paused && (game.tutorialActive || sessionT < 45));
    world.updateDayNight(dt, game.pendingNextDay ? null : game.clock / 60);
    world.updateCinematic(dt);
    world.render();
    autoQuality(dt);
  } else if ($('title').classList.contains('show') && world.scene.children.length > 3) {
    world.updateDayNight(dt, 17.3);     // behind the menu: the late-afternoon look
    world.updateMenuCamera(dt);
    world.updateFx(dt);
    world.render();
  }
  requestAnimationFrame(loop);
}

// playing with friends: the host's restaurant keeps running while the host's tab is hidden (another tab, minimised).
// A hidden tab gets no frames, so a small worker's timer (not slowed down in hidden tabs) runs the game instead,
// without drawing it. Otherwise the friends' game would stand still.
let bgWorker = null;
const idleInput = { dx: 0, dz: 0, hold: false, use: false };
function bgTick() {
  if (!document.hidden || !game || Net.role !== 'host') return;
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
  try { game.update(dt, idleInput); world.scene.updateMatrixWorld(); Net.tick(dt); } catch (e) { console.warn(e); }
}
function hostBackground() {
  const want = document.hidden && !!game && Net.role === 'host';
  if (want && !bgWorker) {
    try {
      bgWorker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 50);'], { type: 'text/javascript' })));
      bgWorker.onmessage = bgTick;
    } catch (e) { bgWorker = null; }
  } else if (!want && bgWorker) { bgWorker.terminate(); bgWorker = null; last = performance.now(); }
}

window.addEventListener('beforeunload', () => game && game.save());
document.addEventListener('visibilitychange', () => { if (document.hidden && game) game.save(); hostBackground(); });
boot().catch(e => { console.error(e); $('loadtext').textContent = 'Something went wrong while loading. Please reload the page.'; });

// for testing in the browser console
window.WRT = { get game() { return game; }, get world() { return world; }, get hostInBackground() { return !!bgWorker; } };
// testing on this computer only (localhost): WRT.play('ITA') opens a throw-away restaurant straight away, never saved
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) WRT.play = (iso3, save) => {
  Saves.save = () => {}; Sound.setPlatformMute(true);
  startGame(4, byIso.get(iso3), save || null, 'Test Kitchen');
  document.getElementById('dg-done')?.click();
  const h = document.getElementById('howto'); if (h && !h.hidden) h.querySelector('.ht-skip')?.click();
  game.skipTutorial();
  return game;
};
