// Looks: the owner can dress their own chef (the player) and choose the uniform of the waiters and of the cooks.
// (asked for by the owner: "change our appearance, hair, clothes, hat, and the waiters' too")
// The player's look is complete (skin, hair, clothes, hat, glasses, beard...). Staff keep their own face, skin and
// hair; the uniform (shirt, trousers, hat, apron) is chosen per role. Everything is saved with the game.
import { makeCharacter } from './world.js';
import { PALETTE, setHeadVisible } from './people.js';

const WHITE = '#f7f5f0', BLACK = '#1f2326';
export const LOOK_OPTIONS = {
  body: ['m', 'f', 'big'],
  skin: PALETTE.skin,
  hair: ['short', 'spiky', 'curly', 'side', 'long', 'bun', 'ponytail', 'none'],
  hairColor: [...PALETTE.hair, ...PALETTE.grey],
  shirt: [WHITE, BLACK, ...PALETTE.shirt],
  pants: ['#333333', BLACK, WHITE, ...PALETTE.pants],
  hat: ['chef', 'none', 'cap'],
  capColor: PALETTE.cap,
  apron: [true, false],
  glasses: [false, true],
  face: ['none', 'beard', 'moustache'],
};
export const LOOK_LABEL = { body: 'Body', skin: 'Skin', hair: 'Hair', hairColor: 'Hair colour', shirt: 'Shirt', pants: 'Trousers', hat: 'Hat', capColor: 'Cap colour', apron: 'Apron', glasses: 'Glasses', face: 'Face' };
export const LOOK_KEYS = { player: ['body', 'skin', 'hair', 'hairColor', 'shirt', 'pants', 'hat', 'capColor', 'apron', 'glasses', 'face'], waiter: ['shirt', 'pants', 'hat', 'capColor', 'apron'], chef: ['shirt', 'pants', 'hat', 'capColor', 'apron'] };
const DEFAULTS = {
  player: { body: 'm', skin: '#e0ac69', hair: 'short', hairColor: '#3b2a1a', shirt: '#ffffff', pants: '#333333', hat: 'chef', capColor: '#c0392b', apron: true, glasses: false, face: 'none' },
  waiter: { shirt: BLACK, pants: BLACK, hat: 'none', capColor: '#111111', apron: true },
  chef: { shirt: WHITE, pants: '#3d3d3d', hat: 'chef', capColor: '#c0392b', apron: false },
};

// a choice -> the look people.js draws
function toPersonLook(base, c) {
  const l = { ...base };
  if (c.body) l.torso = c.body;
  for (const k of ['skin', 'hairColor', 'shirt', 'pants']) if (c[k]) l[k] = c[k];
  if (c.hair) l.hair = c.hair;
  l.chefHat = c.hat === 'chef'; l.cap = c.hat === 'cap' ? c.capColor : null;
  l.apron = !!c.apron; l.skirt = false; l.sleeves = true;
  if ('glasses' in c) l.glasses = !!c.glasses;
  if ('face' in c) { l.beard = c.face === 'beard'; l.moustache = c.face === 'moustache'; }
  if (!l.hair || (l.hair === 'none' && l.cap)) l.hair = l.hair || 'short';
  return l;
}

export function installLooks(Game) {
  Object.assign(Game.prototype, {
    initLooks(s) {
      const sv = (s && s.looks) || {};
      this.looks = { player: { ...DEFAULTS.player, ...sv.player }, waiter: { ...DEFAULTS.waiter, ...sv.waiter }, chef: { ...DEFAULTS.chef, ...sv.chef } };
      this.redress(this.player, this.playerLook());
    },
    playerLook() { return toPersonLook({ torso: 'm', height: 1, shoe: '#1a1a1a' }, this.looks.player); },
    // a staff member's own face and hair, in the uniform of their role
    staffDress(role, own) { return toPersonLook(own, (this.looks || DEFAULTS)[role] || {}); },
    // swap a person's body for one in the new look, in the same place, holding the same things
    redress(m, look) {
      const old = m.obj, scene = this.world.scene;
      const obj = makeCharacter({ look });
      obj.position.copy(old.position); obj.rotation.copy(old.rotation); obj.visible = old.visible;
      const from = old.userData.carry, to = obj.userData.carry;
      if (from && to) while (from.children.length) to.add(from.children[0]);
      scene.remove(old); scene.add(obj);
      m.obj = obj; m.pos = obj.position;
      if (m === this.player && this._fp) setHeadVisible(obj, false);
    },
    // step one choice of `who` (player, waiter, chef) forward or back, and dress everyone it touches
    stepLook(who, key, d) {
      const opts = LOOK_OPTIONS[key], c = this.looks[who];
      const i = opts.findIndex(v => v === c[key]);
      c[key] = opts[((i < 0 ? 0 : i) + d + opts.length) % opts.length];
      if (key === 'capColor' && c.hat !== 'cap') c.hat = 'cap';           // picking a cap colour puts the cap on
      if (who === 'player') this.redress(this.player, this.playerLook());
      else for (const s of this.staff) if (s.role === who && s.own) this.redress(s, this.staffDress(who, s.own));
      this.save();
    },
  });
}
