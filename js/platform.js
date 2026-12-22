// CrazyGames SDK v3 (HTML5) and saving.
// The SDK script is loaded in index.html. Everything here also works without it (local file, other sites):
// then saves stay in localStorage and the gameplay events are simply skipped.
// API names from https://docs.crazygames.com/sdk/intro/, /sdk/game/, /sdk/data/ (checked Dec 2026).

import { Sound } from './sound.js';

let sdk = null;        // window.CrazyGames.SDK once init() resolved and the environment can be used
let playing = false;
let loading = false;

export const Platform = {
  env: 'none',

  async init() {
    const S = window.CrazyGames && window.CrazyGames.SDK;
    if (!S) { this.env = 'none'; return; }
    try {
      // on other domains init() waits about 7 s before it resolves; do not hold the game for that long
      await Promise.race([S.init(), new Promise(r => setTimeout(r, 4000))]);
      this.env = S.environment || 'uninitialized';
      if (this.env === 'crazygames' || this.env === 'local') {
        sdk = S;
        Saves.migrateLocal();
        // the site's own mute button (CrazyGames menu): follow it now and whenever it changes
        safe(() => { const st = sdk.game.settings; if (st) Sound.setPlatformMute(st.muteAudio); });
        safe(() => sdk.game.addSettingsChangeListener(st => Sound.setPlatformMute(st && st.muteAudio)));
      }
    } catch (e) {
      console.warn('[WRT] CrazyGames SDK not available:', e);
      this.env = 'error';
    }
  },

  loadingStart() { if (sdk && !loading) { loading = true; safe(() => sdk.game.loadingStart()); } },
  loadingStop() { if (sdk && loading) { loading = false; safe(() => sdk.game.loadingStop()); } },

  // true while the player is actually running the restaurant (not on a menu, the map or a panel)
  setPlaying(on) {
    if (on === playing) return;
    playing = on;
    if (sdk) safe(() => on ? sdk.game.gameplayStart() : sdk.game.gameplayStop());
  },

  // the player's country (two letters, e.g. "IT"), from the SDK's system info; null if unknown
  countryCode() { return sdk ? safe(() => sdk.user && sdk.user.systemInfo && sdk.user.systemInfo.countryCode) || null : null; },

  happyTime() { if (sdk) safe(() => sdk.game.happytime()); },

  // hook for a later rewarded ad; no ads in this version (not allowed in Basic launch)
  rewardedAd(done) { done(false); },

  get cloud() { return !!sdk; },
};

function safe(fn) { try { return fn(); } catch (e) { console.warn('[WRT] SDK call failed:', e); return null; } }

// ---------------------------------------------------------------- saves: 5 slots
const KEY = i => 'wrt_html5_world_' + i;

function store() { return sdk ? sdk.data : window.localStorage; }

export const Saves = {
  slots: 5,
  load(i) {
    try {
      const s = store().getItem(KEY(i));
      return s ? JSON.parse(s) : null;
    } catch (e) { console.warn('[WRT] could not read save', i, e); return null; }
  },
  save(i, data) {
    data.lastPlayed = Date.now();
    try { store().setItem(KEY(i), JSON.stringify(data)); }
    catch (e) { console.warn('[WRT] could not save', i, e); }
  },
  remove(i) {
    try { store().removeItem(KEY(i)); } catch (e) { /* ignore */ }
    try { window.localStorage.removeItem(KEY(i)); } catch (e) { /* ignore */ }
  },
  // once, when the SDK data module is reachable: copy worlds saved in this browser into it, never lose them
  migrateLocal() {
    if (!sdk) return;
    for (let i = 0; i < this.slots; i++) {
      try {
        const local = window.localStorage.getItem(KEY(i));
        if (local && !sdk.data.getItem(KEY(i))) sdk.data.setItem(KEY(i), local);
      } catch (e) { /* keep the local copy */ }
    }
  },
};

export const Settings = {
  data: { quality: 'auto', sound: true, music: true, reducedFx: false },
  load() {
    try { Object.assign(this.data, JSON.parse(localStorage.getItem('wrt_html5_settings') || '{}')); } catch (e) { /* defaults */ }
    return this.data;
  },
  save() { try { localStorage.setItem('wrt_html5_settings', JSON.stringify(this.data)); } catch (e) { /* ignore */ } },
};
