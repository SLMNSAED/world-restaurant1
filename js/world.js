import * as THREE from './vendor/three.module.min.js';
import { mat, drawDish, lookFor, makeDish, makeRaw } from './food.js';
import { getModel, getModelOwnMaterials, hasModel, TOWN } from './models.js';
import { makePerson, animatePerson, peopleReady } from './people.js';
import { texturize, boxUV, tex } from './textures.js';
import { DayNight } from './daynight.js';
import { TUNING as TUNE } from './tuning.js';

const SUN_DEFAULT = new THREE.Vector3(14, 11, 12).normalize();   // the late-afternoon sun, before the sky is built

// ---------------------------------------------------------------- layout (metres). Door at the bottom (+z), kitchen at the top (-z).
export const LAYOUT = {
  minX: -7, maxX: 7, minZ: -8, maxZ: 8,
  door: { x: 0, z: 8, half: 1.3 },
  spawn: new THREE.Vector3(0, 0, 11.5),
  counterZ: -3.4, counterFromX: -7, counterToX: 3,              // the pass separates kitchen and dining; walk-through on the right
  stations: [
    // three each side of the middle of the back wall, where the drive-thru's PAY window goes (x -1.0 .. 1.0)
    { id: 'prep', label: 'Prep table', steps: ['Chop', 'Mix'], x: -5.9, hold: true },
    { id: 'stove', label: 'Stove', steps: ['Boil'], x: -4.0 },
    { id: 'fryer', label: 'Fryer', steps: ['Fry'], x: -2.1 },
    { id: 'grill', label: 'Grill', steps: ['Grill'], x: 2.1 },
    { id: 'oven', label: 'Oven', steps: ['Bake'], x: 4.0 },
    { id: 'drinks', label: 'Drinks', steps: ['Pour', 'Fridge'], x: 5.9, hold: true },
  ],
  stationZ: -7.3,
  tableSlots: [[-4.3, 0.4], [0, 0.4], [-4.3, 4.4], [0, 4.4], [4.4, 4.4]],
  annexSlots: [[9.4, -0.2], [12.9, -0.2], [9.4, 3.6], [12.9, 3.6]],                  // the bigger restaurant (next door)
  annexLSlots: [[-12.4, -0.2], [-9.4, -0.2], [-12.4, 3.6], [-9.4, 3.6]],             // ... and on the left
  floorSlots: [[-3.4, -4.6], [1.0, -4.6], [5.0, -4.6], [-3.4, -0.4], [1.0, -0.4], [5.0, -0.4]],   // each upper floor
  patioSlots: [[-5.5, 9.9], [5.5, 9.9]],                                               // outdoor seating (new, proposed)
  patioFirst: 41,                                                                      // their slot numbers: 41, 42
  // the family lounge (places new, proposed): four long tables in their own room past the right room, slot numbers
  // 43-46; seats [x, z, facing] from the middle of a table that lies along x, every table is then turned by ry
  family: { slots: [[16.75, -0.4], [19.75, -0.4], [16.75, 4.2], [19.75, 4.2]], ry: -Math.PI / 2, slot: 43, seats: [[-0.5, -0.8, 0], [0.5, -0.8, 0], [-0.5, 0.8, Math.PI], [0.5, 0.8, Math.PI], [1.3, 0, -Math.PI / 2]] },
  passX: -1.5,
  ticketStand: { x: 1.65, z: -3.4 },   // on the counter, right of the pass
};
// every table place: [x, z, floor]. 0-4 the dining room, 5-8 next door, 9-14 floor 2, 15-20 floor 3
export function tableSlot(i) {
  const L = LAYOUT, n = L.tableSlots.length, a = L.annexSlots.length, f = L.floorSlots.length;
  if (i >= L.patioFirst) return [...L.patioSlots[i - L.patioFirst], 0];
  if (i < n) return [...L.tableSlots[i], 0];
  if (i < n + a) return [...L.annexSlots[i - n], 0];
  if (i < n + a + 2 * f) { const k = Math.floor((i - n - a) / f); return [...L.floorSlots[(i - n - a) % f], k + 1]; }
  // 21-24 the left room, 25-28 right room floor 2, 29-32 left room floor 2, 33-36 right floor 3, 37-40 left floor 3
  const j = i - (n + a + 2 * f), blk = Math.floor(j / 4), m = j % 4;
  const floor = blk === 0 ? 0 : Math.ceil(blk / 2), left = blk === 0 || blk % 2 === 0;
  return [...(left ? L.annexLSlots : L.annexSlots)[m], floor];
}
// which part of the bigger restaurant a renovation id builds: level 0 = ground, 1 = floor 2, 2 = floor 3;
// side 0 = the room on the right, 1 = on the left, null = the restaurant's own new floor
export function renoTarget(id) {
  const T = { annex: [0, 0], groundL: [0, 1], floor2: [1, null], floor2R: [1, 0], floor2L: [1, 1], floor3: [2, null], floor3R: [2, 0], floor3L: [2, 1] }[id];
  return T ? { level: T[0], side: T[1] } : { level: 0, side: null };
}
// the rooms either side of the restaurant, on each floor: the boxes the camera may be in, the opening, the models
export const SIDES = [
  { s: 1, box: [7.4, -2.25, 14.65, 7.8], door: [6.6, -1.45, 7.6, 5.25], op: [-1.6, 5.4], room: [7.5, -2.4, 14.75, 7.9], cx: 11.1, w: 7.8,
    ground: ['ann_walls', 'ann_ceiling'], wallOpen: 'bld_right_open', cap: 'ann_upper', storey: 'ann_storey', slab: 'ann_slab', ceil: 'ann_ceiling', roof: 'ann_roof', scaff: [9.3, 12.8] },
  { s: -1, box: [-13.75, -2.25, -7.4, 7.8], door: [-7.6, -1.45, -6.6, 3.05], op: [-1.6, 3.2], room: [-13.85, -2.4, -7.5, 7.9], cx: -10.6, w: 6.8,
    ground: ['annl_walls', 'annl_ceiling'], wallOpen: 'bld_left_open', cap: 'annl_upper', storey: 'annl_storey', slab: 'annl_slab', ceil: 'annl_ceiling', roof: 'annl_roof', scaff: [-12.4, -9.0] },
];
// the family lounge: the camera's box and the opening's, the walkable room, and what stands in it (play corner, planter)
const LOUNGE = { box: [15.25, -2.25, 21.6, 7.8], door: [14.5, -1.45, 15.4, 5.25], op: [-1.5, 5.4], room: [15.5, -2.4, 21.5, 7.9],
  blocks: [[19.3, 7.0, 21.7, 8.0], [15.3, 7.4, 17.1, 8.0]] };
// floors are 3.1 m apart. The stairs run along the left wall in two lanes (see tools/blender/make_building.py):
// flight f joins floor f and floor f + 1; even flights use lane A and climb toward the front, odd ones lane B and climb back.
export const FH = 3.1;
export const STAIRS = { laneX: [-6.5, -5.5], half: 0.5, z0: 3.5, z1: 7.0 };
export function flightOf(f) {
  const lane = f % 2, S = STAIRS;
  return { f, lane, x: S.laneX[lane], zb: lane ? S.z1 : S.z0, zt: lane ? S.z0 : S.z1 };
}
// the restaurant looks a player can choose (asked for by the owner: 5 designs, picked with arrows; colours new, proposed)
// wall = plaster inside, panel = the wood panelling, floor = the two dining-floor tile colours, table = table top tint
export const DESIGNS = [
  { name: 'Classic', wall: '#f1e4cf', panel: '#a8774c', floor: ['#d9c3a0', '#cbb18a'], cloth: '#f4efe6', table: '#ffffff', facade: '#ece6dc', upper: '#d9cdb8', upFloor: '#b98a5e', ceiling: '#f6efe2',
    roof: '#6d6a66', frame: '#3b2a20', base: '#5b4636', stripe: '#f4efe6',
    floorTex: 'herringbone_parquet', floorTile: 2.2, tex: { wall: ['painted_plaster_wall', 2.5], facade: ['brick_wall_001', 2.0], roof: ['clay_roof_tiles', 2], panel: ['kitchen_wood', 1.2], frame: ['dark_wood', 1], upFloor: ['herringbone_parquet', 2.2], base: ['grey_plaster', 1.5] } },
  { name: 'Modern', wall: '#eceff1', panel: '#37474f', floor: ['#d5dade', '#b8c1c7'], cloth: '#ffffff', table: '#8d8d8d', facade: '#cfd8dc', upper: '#9aa6ac', upFloor: '#8a949b', ceiling: '#fafafa',
    roof: '#2f3a40', frame: '#1f2529', base: '#2f3a40', stripe: '#37474f',
    floorTex: 'marble_tiles', floorTile: 7, floorTint: '#e4e8ea', tex: { wall: ['painted_plaster_wall', 2.5], facade: ['concrete_tile_facade', 3.0], upper: ['concrete_tile_facade', 3.0], roof: ['grey_roof_tiles', 2], upFloor: ['marble_tiles', 2.4] } },
  { name: 'Garden', wall: '#e6f0d6', panel: '#5f7f3d', floor: ['#cdb98f', '#ae9a70'], cloth: '#fff8e1', table: '#d8c3a0', facade: '#e1ebd0', upper: '#bfd2a6', upFloor: '#9c7b4f', ceiling: '#f4f8ec',
    roof: '#7a5a3a', frame: '#4f6b2f', base: '#6b5a3a', stripe: '#e9f5d4',
    floorTex: 'brick_pavement_02', floorTile: 2.4, floorTint: '#f2e6d2', tex: { wall: ['painted_plaster_wall', 2.5], facade: ['grey_plaster', 2.5], roof: ['clay_roof_tiles', 2], panel: ['kitchen_wood', 1.2], frame: ['kitchen_wood', 1], upFloor: ['herringbone_parquet', 2.2], base: ['brick_wall_001', 1.5] } },
  { name: 'Diner', wall: '#fde9ee', panel: '#b23a48', floor: ['#f7f7f7', '#262626'], cloth: '#e84a5f', table: '#e0e0e0', facade: '#fbe1e7', upper: '#f6f6f6', upFloor: '#b0303f', ceiling: '#fff5f7',
    roof: '#b23a48', frame: '#c9d1d6', base: '#d7dde1', stripe: '#ffffff',
    tex: { wall: ['painted_plaster_wall', 2.5], facade: ['grey_plaster', 2.5], roof: ['clay_roof_tiles', 2], frame: ['metal_plate', 1], base: ['metal_plate', 1] } },
  { name: 'Royal', wall: '#f2e5cf', panel: '#4a2c1d', floor: ['#8b5a3c', '#6c442c'], cloth: '#d9b44a', table: '#7a4a30', facade: '#e6d8bf', upper: '#d9c7a3', upFloor: '#5e3a26', ceiling: '#f7edd9',
    roof: '#3e3a5e', frame: '#5a3520', base: '#8a7a64', stripe: '#d9b44a',
    floorTex: 'marble_tiles', floorTile: 7, floorTint: '#f3e2c8', tex: { wall: ['painted_plaster_wall', 2.5], facade: ['marble_tiles', 5.0], roof: ['grey_roof_tiles', 2], panel: ['dark_wood', 1], frame: ['dark_wood', 1], upFloor: ['marble_tiles', 4.5], base: ['marble_tiles', 3] } },
];
// ---------------------------------------------------------------- country-wise restaurants (asked for by the owner):
// every country belongs to one of 8 regions, and the restaurant gets that region's roof, upper-floor front, a frieze
// inside the front wall, a piece in each front corner and one on the right wall (tools/blender/make_regions.py)
const REGION_OF = {};
for (const [r, list] of Object.entries({
  eastasia: 'CHN JPN KOR PRK MNG TWN VNM THA LAO KHM MMR MYS BRN IDN PHL TLS',
  southasia: 'IND PAK BGD NPL BTN LKA',
  middleeast: 'AFG IRN IRQ SYR JOR LBN ISR PSX SAU ARE QAT KWT OMN YEM TUR EGY LBY TUN DZA MAR SAH KAZ KGZ TJK TKM UZB AZE',
  africa: 'CIV AGO BEN BWA BFA BDI CMR CAF TCD COG COD DJI GNQ ERI SWZ ETH GAB GMB GHA GIN GNB KEN LSO LBR MDG MWI MLI MRT MOZ NAM NER NGA RWA SDS SEN SLE SOM SOL ZAF SDN TZA TGO UGA ZMB ZWE',
  latam: 'ARG BLZ BOL BRA CHL COL CRI CUB DOM ECU SLV GTM GUY HTI HND MEX NIC PAN PRY PER PRI SUR URY VEN',
  namerica: 'USA CAN GRL AUS NZL',
  islands: 'BHS JAM TTO FJI NCL PNG SLB VUT ATF FLK',
})) for (const iso of list.split(' ')) REGION_OF[iso] = r;
export function regionOf(iso3) { return REGION_OF[iso3] || 'europe'; }      // everything else: Europe
export const REGION_NAMES = { eastasia: 'East Asian', southasia: 'South Asian', middleeast: 'Middle Eastern', europe: 'European', africa: 'African', latam: 'Latin American', namerica: 'North American', islands: 'Island' };
// how high each region's roof sits above the top of the walls (so the flat roof's low parapet stays hidden)
const REGION_ROOF_LIFT = { eastasia: 0.05, southasia: 0.45, middleeast: 0.45, europe: 0.45, africa: 0, latam: 0.5, namerica: 0.16, islands: 0.1 };
// where the region pieces stand inside (new, proposed): front-left corner, front-right corner, right wall by the counter
const REGION_SPOTS = { corners: [[-6.45, 7.45], [6.5, 6.1]], wall: { at: [6.98, 2.15, -2.45], ry: -Math.PI / 2 } };
// Poly Haven textures for the region materials (by Blender material name)
const REGION_TEX = {
  RgSlate: { tex: 'grey_roof_tiles', tile: 1.2, color: '#9aa6b0' }, RgClayTile: { tex: 'clay_roof_tiles', tile: 1.6, color: '#c8826a' },
  RgThatch: { tex: 'grey_plaster', tile: 0.8, color: '#d8bd7c' }, RgAdobe: { tex: 'grey_plaster', tile: 2, color: '#d89464' },
  RgStucco: { tex: 'painted_plaster_wall', tile: 2, color: '#f2dfba' }, RgSandstone: { tex: 'grey_plaster', tile: 2, color: '#e6ac74' },
  RgDarkWood: { tex: 'dark_wood', tile: 1 }, RgTimber: { tex: 'dark_wood', tile: 1, color: '#6e5848' }, RgOak: { tex: 'kitchen_wood', tile: 0.8 },
  RgBrick: { tex: 'brick_wall_001', tile: 1.5 }, RgBeam: { tex: 'dark_wood', tile: 0.8, color: '#a07a5a' },
  RgCream: { tex: 'painted_plaster_wall', tile: 2.5, color: '#f5ead2' }, RgWhitewash: { tex: 'painted_plaster_wall', tile: 2.5, color: '#fbf4e8' },
  RgMarble: { tex: 'marble_tiles', tile: 2, color: '#ffffff' }, RgTankWood: { tex: 'kitchen_wood', tile: 1, color: '#c09a7a' },
  RgWalnut: { tex: 'dark_wood', tile: 0.6, color: '#c08060' }, RgBambooPole: { tex: 'fine_grained_wood', tile: 0.5, color: '#f0d49a' },
};

// the small kitchen's counter line, and the island the bigger kitchen adds (new, proposed positions)
const KITCHEN0 = { counterZ: -3.4, standZ: -3.4 };
export const KITCHEN_BIG = {
  grow: 1.3,                                             // the counter moves this far toward the dining room
  island: [
    { id: 'prep2', kind: 'prep', label: 'Prep table 2', steps: ['Chop', 'Mix'], x: -3.6, z: -4.75, hold: true, island: true },
    { id: 'stove2', kind: 'stove', label: 'Stove 2', steps: ['Boil'], x: 0.1, z: -4.75, island: true },
  ],
  // the second island (kitchen upgrade 2), right of the first, with a gap between them to walk through
  island2: [
    { id: 'fryer2', kind: 'fryer', label: 'Fryer 2', steps: ['Fry'], x: 2.95, z: -4.75, island: true },
    { id: 'grill2', kind: 'grill', label: 'Grill 2', steps: ['Grill'], x: 4.95, z: -4.75, island: true },
  ],
};
// the kitchen extensions (asked for by the owner: "kitchen size increases and more stations and space"; new, proposed):
// tier 4 the right one behind the right room, tier 5 the left one behind the left room. Each has three more stations
// along its back wall and a doorway from the kitchen (z -6.65 .. -5.15). Blender: kx_r / kx_l in make_building.py.
export const KITCHEN_EXT = [
  { model: 'kx_r', x0: 7.2, x1: 15.0, door: [6.9, 7.5], stations: [
    { id: 'oven2', kind: 'oven', label: 'Oven 2', steps: ['Bake'], x: 9.0, z: -7.3 },
    { id: 'drinks2', kind: 'drinks', label: 'Drinks 2', steps: ['Pour', 'Fridge'], x: 11.1, z: -7.3, hold: true },
    { id: 'prep3', kind: 'prep', label: 'Prep table 3', steps: ['Chop', 'Mix'], x: 13.2, z: -7.3, hold: true } ] },
  { model: 'kx_l', x0: -14.0, x1: -7.2, door: [-7.5, -6.9], stations: [
    { id: 'stove3', kind: 'stove', label: 'Stove 3', steps: ['Boil'], x: -12.6, z: -7.3 },
    { id: 'fryer3', kind: 'fryer', label: 'Fryer 3', steps: ['Fry'], x: -10.6, z: -7.3 },
    { id: 'grill3', kind: 'grill', label: 'Grill 3', steps: ['Grill'], x: -8.6, z: -7.3 } ] },
];
// the room boxes the camera may move in (x0, z0, x1, z1)
const ROOM = [-6.8, -7.8, 6.8, 7.8], ANNEX = [7.4, -2.25, 14.65, 7.8], ANNEX_DOOR = [6.6, -1.45, 7.6, 5.25];

// renovation pieces: where each one goes in the dining room (at = its base, ry = facing), the grid cells it blocks,
// and where the camera watches it being built from. Wall pieces are built from scaffolding in front of the wall.
// Every spot is on plain wall or floor: never over a window, never in the opening to the room next door (right wall
// z -1.6 .. 5.4) and never on the stairs' path (left wall, z 3.5 .. 7.0; the screen stands under the stairs).
const DECOR_SPOTS = {
  painting:   { at: [-6.86, 1.7, 1.6], ry: Math.PI / 2, wall: true, scale: 1.25, cam: [-3.0, 1.9, 3.4] },             // between the two left windows
  paintingLeftRoom: { at: [-10.6, 1.7, -2.44], ry: 0, wall: true, scale: 1.25, cam: [-10.6, 1.9, 1.6] },            // (once the left room is built)
  plant:      { at: [6.3, 0, 7.3], block: [5.95, 6.95, 6.65, 7.65], small: true, cam: [3.4, 2.0, 4.6], lookUp: 0.9 },
  screen:     { at: [-6.55, 0, 6.1], ry: Math.PI / 2, scale: 0.85, block: [-6.85, 5.4, -6.25, 6.8], cam: [-3.4, 2.0, 4.4], lookUp: 0.9 },
  rug:        { at: [-2.15, 0.003, 2.4], flat: true, cam: [-2.15, 3.4, 7.3] },
  shelf:      { at: [-6.86, 1.6, -2.5], ry: Math.PI / 2, wall: true, scale: 0.85, cam: [-3.4, 1.9, -0.6] },           // above the end of the counter
  lanterns:   { at: [-2.15, 2.8, 2.4], cam: [-2.15, 1.7, 7.3], lookUp: -0.5 },
  aquarium:   { at: [6.35, 0, -2.5], ry: -Math.PI / 2, block: [6.0, -3.25, 6.75, -1.75], cam: [3.0, 2.1, 0.4], lookUp: 1.0 },
  chandelier: { at: [4.4, 2.85, 4.4], cam: [2.6, 1.6, 7.3], lookUp: -0.7 },
  // regional pieces (tools/blender/make_decor2.py; new, proposed spots): the free floor where a 6th table would go,
  // the ceiling between the middle tables, and both sides of the front door outside
  rgCenter:   { at: [4.6, 0, 0.5], ry: -Math.PI / 4, block: [4.15, 0.05, 5.05, 0.95], cam: [1.6, 2.0, 3.4], lookUp: 0.9 },
  rgCeiling:  { at: [2.3, 2.88, 1.6], cam: [0.6, 1.6, 5.2], lookUp: -0.4 },
  rgDoor:     { at: [0, 0, 8.6], pair: [[-1.7, 0], [1.7, 0]], block: [-2.0, 8.3, -1.4, 8.9], block2: [1.4, 8.3, 2.0, 8.9], cam: [0, 1.7, 12.5], lookUp: 0.8 },
};
// the three regional pieces: the model's part name
const RG_PART = { rgCenter: 'center', rgCeiling: 'ceiling', rgDoor: 'door' };

// ---------------------------------------------------------------- path grid (0.5 m cells) with A*
class Grid {
  constructor(w = 80) {
    // x -14.5 .. 25.5: the restaurant, the shops either side of it (the bigger restaurant takes them over) and the
    // footpath out to the drive-thru booth
    this.cell = 0.5; this.x0 = -14.5; this.z0 = -8.5; this.w = w; this.h = 42;
    this.block = new Uint8Array(this.w * this.h);
  }
  clearRect(x1, z1, x2, z2) {
    for (let i = this.ix(x1); i <= this.ix(x2 - 0.001); i++) for (let j = this.iz(z1); j <= this.iz(z2 - 0.001); j++)
      if (i >= 0 && j >= 0 && i < this.w && j < this.h) this.block[j * this.w + i] = 0;
  }
  ix(x) { return Math.floor((x - this.x0) / this.cell); }
  iz(z) { return Math.floor((z - this.z0) / this.cell); }
  blockRect(x1, z1, x2, z2) {
    for (let i = this.ix(x1); i <= this.ix(x2 - 0.001); i++) for (let j = this.iz(z1); j <= this.iz(z2 - 0.001); j++)
      if (i >= 0 && j >= 0 && i < this.w && j < this.h) this.block[j * this.w + i] = 1;
  }
  free(i, j) { return i >= 0 && j >= 0 && i < this.w && j < this.h && !this.block[j * this.w + i]; }
  walkable(x, z) { return this.free(this.ix(x), this.iz(z)); }
  center(i, j) { return new THREE.Vector3(this.x0 + (i + 0.5) * this.cell, 0, this.z0 + (j + 0.5) * this.cell); }
  nearestFree(x, z) {
    let bi = this.ix(x), bj = this.iz(z);
    if (this.free(bi, bj)) return [bi, bj];
    for (let r = 1; r < 8; r++) {
      let best = null, bd = 1e9;
      for (let i = bi - r; i <= bi + r; i++) for (let j = bj - r; j <= bj + r; j++) {
        if (!this.free(i, j)) continue;
        const c = this.center(i, j), d = (c.x - x) ** 2 + (c.z - z) ** 2;
        if (d < bd) { bd = d; best = [i, j]; }
      }
      if (best) return best;
    }
    return [bi, bj];
  }
  path(from, to) {
    const [si, sj] = this.nearestFree(from.x, from.z), [ti, tj] = this.nearestFree(to.x, to.z);
    const W = this.w, start = sj * W + si, goal = tj * W + ti;
    const g = new Float32Array(W * this.h).fill(Infinity), came = new Int32Array(W * this.h).fill(-1);
    const open = [start]; g[start] = 0;
    const hfn = k => Math.hypot((k % W) - ti, Math.floor(k / W) - tj);
    const inOpen = new Uint8Array(W * this.h); inOpen[start] = 1;
    while (open.length) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (g[open[k]] + hfn(open[k]) < g[open[bi]] + hfn(open[bi])) bi = k;
      const cur = open.splice(bi, 1)[0]; inOpen[cur] = 0;
      if (cur === goal) break;
      const ci = cur % W, cj = Math.floor(cur / W);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const ni = ci + di, nj = cj + dj;
        if (!this.free(ni, nj)) continue;
        if (di && dj && (!this.free(ci + di, cj) || !this.free(ci, cj + dj))) continue;   // no corner cutting
        const nk = nj * W + ni, ng = g[cur] + (di && dj ? 1.414 : 1);
        if (ng < g[nk]) { g[nk] = ng; came[nk] = cur; if (!inOpen[nk]) { open.push(nk); inOpen[nk] = 1; } }
      }
    }
    if (came[goal] === -1 && goal !== start) return [to.clone()];
    const cells = []; for (let k = goal; k !== -1 && k !== start; k = came[k]) cells.push(k);
    cells.reverse();
    // drop points on straight lines
    const pts = [];
    for (let n = 0; n < cells.length; n++) {
      const k = cells[n];
      if (n > 0 && n < cells.length - 1) {
        const a = cells[n - 1], b = cells[n + 1];
        if ((k % W) - (a % W) === (b % W) - (k % W) && Math.floor(k / W) - Math.floor(a / W) === Math.floor(b / W) - Math.floor(k / W)) continue;
      }
      pts.push(this.center(k % W, Math.floor(k / W)));
    }
    pts.push(new THREE.Vector3(to.x, 0, to.z));
    return pts;
  }
}

// ---------------------------------------------------------------- small canvas sprites (bubbles, labels, rings)
export class CanvasSprite {
  constructor(size = 128, worldSize = 1, aspect = 1) {        // aspect: width / height (name labels are wide)
    this.canvas = document.createElement('canvas'); this.canvas.width = size * aspect; this.canvas.height = size;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, transparent: true, depthWrite: false }));
    this.sprite.scale.set(worldSize * aspect, worldSize, 1);
    this.sprite.renderOrder = 10;
    this.key = '';
    this.sprite.userData.net = ['sprite', size, worldSize, aspect];     // multiplayer: how to make it again on a friend's screen
    Object.defineProperty(this.sprite.userData, 'cs', { value: this, enumerable: false });   // (not copied by clone)
  }
  // recipe: what was drawn, as plain data (['bubble', kind, dish, ring] or ['gauge', dish, progress, phase]),
  // so a friend's game can draw the same picture (multiplayer)
  draw(key, fn, recipe = null) {
    if (key === this.key) return;
    this.key = key; this.sprite.userData.netDraw = recipe;
    const c = this.ctx; c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    fn(c, this.canvas.width);
    this.tex.needsUpdate = true;
  }
  set visible(v) { this.sprite.visible = v; }
}

// a name over someone's head (special guests, players): a coloured pill as wide as its text.
// what: ['label', text, colour, player number or 0] (this is also what a friend's game gets)
export function makeLabel(text, color, player = 0) {
  const cs = new CanvasSprite(96, 0.4, 5); cs.sprite.renderOrder = 11;
  setLabel(cs, text, color, player); return cs;
}
export function setLabel(cs, text, color, player = 0) {
  cs.draw(text + color, c => drawLabel(c, text, color), ['label', text, color, player]);
}
export function drawLabel(c, text, color) {
  const w = c.canvas.width, h = c.canvas.height, font = n => `900 ${n}px system-ui, 'Segoe UI', sans-serif`;
  let n = Math.round(h * 0.56); c.font = font(n);
  let tw = c.measureText(text).width; const most = w - h * 0.75;
  if (tw > most) { n = Math.floor(n * most / tw); c.font = font(n); tw = c.measureText(text).width; }
  const bw = tw + h * 0.6, x = (w - bw) / 2, y = h * 0.08, bh = h * 0.84;
  c.fillStyle = color; c.strokeStyle = '#ffffff'; c.lineWidth = h * 0.06;
  c.beginPath(); c.roundRect(x, y, bw, bh, bh / 2); c.fill(); c.stroke();
  c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, h * 0.53);
}

function bubbleBase(c, s, ring, ringColor) {
  const cx = s / 2, cy = s / 2 - 4, r = s * 0.36;
  c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.arc(cx + 2, cy + 3, r, 0, 7); c.fill();
  c.fillStyle = '#fffdf8'; c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fill();
  c.beginPath(); c.moveTo(cx - 8, cy + r - 3); c.lineTo(cx, cy + r + 12); c.lineTo(cx + 8, cy + r - 3); c.fill();
  if (ring != null) {
    c.lineWidth = s * 0.075; c.lineCap = 'round';
    c.strokeStyle = 'rgba(0,0,0,0.15)'; c.beginPath(); c.arc(cx, cy, r + s * 0.06, 0, 7); c.stroke();
    c.strokeStyle = ringColor; c.beginPath(); c.arc(cx, cy, r + s * 0.06, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ring); c.stroke();
  }
  return { cx, cy, r };
}
export const ringColor = k => k > 0.5 ? '#3fbf5a' : k > 0.25 ? '#f2c230' : '#e5483b';

// the symbol in a guest's bubble: what they need from you
// badge: a small picture in the corner for special guests (special.js); kind 'badge' shows it big
export function drawBubble(c, s, kind, dish, ring, badge = null) {
  const { cx, cy, r } = bubbleBase(c, s, ring, ringColor(ring ?? 1));
  c.save();
  if (/^stars/.test(kind)) {   // the stars a guest gave on the way out
    const n = +kind.slice(5); c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = n >= 4 ? '#f2a900' : n === 3 ? '#b08a3a' : '#e5483b';
    c.font = `bold ${Math.round(r * 1.05)}px sans-serif`; c.fillText(n + '\u2605', cx, cy + 3);
  }
  switch (kind) {
    case 'menu': // a menu card
      c.fillStyle = '#b5452c'; c.fillRect(cx - r * 0.45, cy - r * 0.6, r * 0.9, r * 1.15);
      c.fillStyle = '#fff3dc'; for (let i = 0; i < 3; i++) c.fillRect(cx - r * 0.3, cy - r * 0.35 + i * r * 0.3, r * 0.6, r * 0.1);
      break;
    case 'dots': c.fillStyle = '#777'; for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(cx + (i - 1) * r * 0.45, cy, r * 0.12, 0, 7); c.fill(); } break;
    case 'order': // a notepad, with the dish small
      c.fillStyle = '#f7e27a'; c.fillRect(cx - r * 0.6, cy - r * 0.65, r * 0.75, r * 1.2);
      c.fillStyle = '#8a7a2a'; for (let i = 0; i < 3; i++) c.fillRect(cx - r * 0.5, cy - r * 0.4 + i * r * 0.28, r * 0.55, r * 0.07);
      if (dish) drawDish(c, lookFor(dish), cx + r * 0.35, cy + r * 0.25, r * 0.95);
      break;
    case 'food': if (dish) drawDish(c, lookFor(dish), cx, cy + 2, r * 1.6); break;
    case 'coin':
      c.fillStyle = '#f2c230'; c.beginPath(); c.arc(cx, cy, r * 0.55, 0, 7); c.fill();
      c.fillStyle = '#9a7412'; c.font = `bold ${Math.round(r * 0.7)}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('$', cx, cy + 1);
      break;
    case 'dirty':
      c.fillStyle = '#e8e4dc'; c.beginPath(); c.ellipse(cx, cy + 3, r * 0.65, r * 0.4, 0, 0, 7); c.fill();
      c.fillStyle = '#9c7b55'; for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(cx + (i - 1.5) * r * 0.25, cy + (i % 2) * 6, r * 0.09, 0, 7); c.fill(); }
      c.fillStyle = '#f2c230'; c.beginPath(); c.arc(cx + r * 0.5, cy - r * 0.35, r * 0.25, 0, 7); c.fill();
      break;
    case 'badge': c.fillStyle = '#000'; c.font = `${Math.round(r * 1.15)}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(badge || '', cx, cy + 4); break;
    case 'angry': c.fillStyle = '#e5483b'; c.font = `bold ${Math.round(r)}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('!', cx, cy + 2); break;
  }
  if (badge && kind !== 'badge') {
    const bx = cx + r * 0.85, by = cy - r * 0.8, br = r * 0.5;
    c.fillStyle = '#ffcf4a'; c.beginPath(); c.arc(bx, by, br, 0, 7); c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
    c.fillStyle = '#000'; c.font = `${Math.round(br * 1.2)}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(badge, bx, by + 1);
  }
  c.restore();
}

// the gauge over a station: dish picture plus a progress ring, green when ready, red when burning
export function drawGauge(c, s, dish, progress, phase) {
  const col = phase === 'ready' ? '#3fbf5a' : phase === 'burning' ? '#e5483b' : phase === 'burnt' ? '#5a2a20' : '#4aa3df';
  const { cx, cy, r } = bubbleBase(c, s, phase === 'ready' ? 1 : progress, col);
  if (dish) drawDish(c, lookFor(dish), cx, cy + 2, r * 1.5);
  if (phase === 'ready' || phase === 'burning' || phase === 'burnt') {
    c.fillStyle = col; c.font = `bold ${Math.round(s * 0.13)}px sans-serif`; c.textAlign = 'center';
    c.fillText(phase === 'ready' ? 'READY' : phase === 'burning' ? 'HOT!' : 'BURNT', cx, s * 0.12);
  }
}

// ---------------------------------------------------------------- characters (low poly)
// shared geometry for all characters (built once)
const CG = {
  leg: new THREE.CapsuleGeometry(0.085, 0.5, 4, 10), shoe: new THREE.SphereGeometry(0.1, 10, 8),
  torso: new THREE.CapsuleGeometry(0.23, 0.36, 6, 14), arm: new THREE.CapsuleGeometry(0.065, 0.4, 4, 8),
  hand: new THREE.SphereGeometry(0.075, 10, 8), head: new THREE.SphereGeometry(0.21, 18, 14),
  hair: new THREE.SphereGeometry(0.222, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), eye: new THREE.SphereGeometry(0.028, 8, 6),
  nose: new THREE.SphereGeometry(0.035, 8, 6), ear: new THREE.SphereGeometry(0.05, 8, 6), neck: new THREE.CylinderGeometry(0.08, 0.09, 0.12, 10),
  apron: new THREE.CylinderGeometry(0.245, 0.27, 0.5, 14, 1, true, -0.9, 1.8),
  hatBand: new THREE.CylinderGeometry(0.2, 0.2, 0.16, 16), hatTop: new THREE.SphereGeometry(0.27, 16, 10),
};

// people come from the Blender parts (js/people.js); the simple shapes below are only a fallback
export function makeCharacter(opts = {}) {
  const o = peopleReady() ? makePerson(opts) : makeSimpleCharacter(opts);
  o.userData.net = ['char', opts];                            // multiplayer: friends build the same person
  return o;
}

function makeSimpleCharacter({ shirt = '#3a6ea5', skin = '#e0ac69', hair = '#3b2a1a', pants = '#2d2d3a', hat = false, apron = false }) {
  if (typeof hair !== 'string' || !hair.startsWith('#')) hair = '#3b2a1a';
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const part = (g, m, x, y, z, parent = body, sx = 1, sy = 1, sz = 1) => { const o = new THREE.Mesh(g, mat(m)); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.castShadow = true; parent.add(o); return o; };
  const legL = new THREE.Group(), legR = new THREE.Group(); legL.position.set(-0.11, 0.8, 0); legR.position.set(0.11, 0.8, 0); body.add(legL, legR);
  for (const leg of [legL, legR]) { part(CG.leg, pants, 0, -0.36, 0, leg); part(CG.shoe, '#2b2420', 0, -0.74, 0.05, leg, 1, 0.6, 1.5); }
  part(CG.torso, shirt, 0, 1.1, 0, body, 1, 1, 0.82);
  part(CG.neck, skin, 0, 1.45, 0);
  if (apron) part(CG.apron, '#f4f1ea', 0, 0.98, 0, body, 1, 1, 0.85).material = mat('#f4f1ea', { side: THREE.DoubleSide });
  const armL = new THREE.Group(), armR = new THREE.Group(); armL.position.set(-0.3, 1.36, 0); armR.position.set(0.3, 1.36, 0); body.add(armL, armR);
  armL.rotation.z = 0.12; armR.rotation.z = -0.12;
  for (const arm of [armL, armR]) { part(CG.arm, shirt, 0, -0.24, 0, arm); part(CG.hand, skin, 0, -0.52, 0, arm); }
  part(CG.head, skin, 0, 1.66, 0);
  part(CG.hair, hair, 0, 1.69, -0.02, body).rotation.x = -0.3;
  part(CG.ear, skin, -0.2, 1.65, 0); part(CG.ear, skin, 0.2, 1.65, 0);
  part(CG.eye, '#1a1a1a', -0.075, 1.69, 0.185); part(CG.eye, '#1a1a1a', 0.075, 1.69, 0.185);
  part(CG.nose, skin, 0, 1.64, 0.205, body, 1, 1, 0.8);
  if (hat) {
    part(CG.hatBand, '#ffffff', 0, 1.88, 0);
    part(CG.hatTop, '#ffffff', 0, 2.02, 0, body, 1, 0.65, 1);
  }
  // soft blob shadow: keeps characters grounded even on Low quality (no real-time shadows)
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.38, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.012; root.add(blob);
  const carry = new THREE.Group(); carry.position.set(0, 1.12, 0.42); body.add(carry);
  root.userData = { body, legL, legR, armL, armR, carry, blob, phase: Math.random() * 6 };
  return root;
}

export function animateCharacter(ch, speed, dt, opts = {}) {
  ch.userData.netAnim = [speed, opts];                        // multiplayer: friends play the same animation
  if (ch.userData.rig === 'person') return animatePerson(ch, speed, dt, opts);
  const { seated = false, carrying = false, working = false } = opts;
  const u = ch.userData;
  u.phase += dt * (speed > 0.05 ? 9 : 2);
  const sw = speed > 0.05 ? Math.sin(u.phase) * 0.6 : 0;
  if (seated) {
    u.body.position.y = -0.3; u.legL.rotation.x = u.legR.rotation.x = -1.45; u.blob.visible = false;
    u.armL.rotation.x = u.armR.rotation.x = -0.6;
  } else {
    u.body.position.y = speed > 0.05 ? Math.abs(Math.sin(u.phase)) * 0.05 : 0; u.blob.visible = true;
    u.legL.rotation.x = sw; u.legR.rotation.x = -sw;
    if (carrying) { u.armL.rotation.x = u.armR.rotation.x = -1.3; }
    else if (working) { u.armR.rotation.x = -1.0 + Math.sin(u.phase * 3) * 0.5; u.armL.rotation.x = -0.8; }
    else { u.armL.rotation.x = -sw * 0.7; u.armR.rotation.x = sw * 0.7; }
  }
}

// ---------------------------------------------------------------- textures made in code (no image files: tiny download)
// an order ticket: number, table, a picture of the dish and its steps, handwritten-looking
// an order as plain data (no guest or table objects): what a ticket shows, for a friend's screen (multiplayer)
export function orderLite(o) {
  return { id: o.id, dish: o.dish, steps: o.steps, stepIdx: o.stepIdx, status: o.status, table: { number: o.table ? o.table.number : '' } };
}
export function ticketTexture(o) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 186; const x = c.getContext('2d');
  x.fillStyle = '#fffdf6'; x.fillRect(0, 0, 128, 186);
  x.fillStyle = '#e9e1cf'; for (let i = 0; i < 128; i += 8) { x.beginPath(); x.arc(i + 4, 186, 4, Math.PI, 0); x.fill(); }   // torn edge
  x.fillStyle = '#c8202a'; x.fillRect(0, 0, 128, 26);
  x.fillStyle = '#fff'; x.font = 'bold 17px sans-serif'; x.textAlign = 'center'; x.fillText(`#${o.id}  ·  ${typeof o.table.number === 'number' ? 'T' + o.table.number : o.table.number}`, 64, 19);
  try { drawDish(x, lookFor(o.dish), 64, 70, 70); } catch (e) { /* no picture */ }
  x.fillStyle = '#23324f'; x.font = 'italic bold 15px Georgia, serif';
  const name = o.dish.name.length > 14 ? o.dish.name.slice(0, 13) + '.' : o.dish.name;
  x.fillText(name, 64, 124);
  x.font = 'italic 12px Georgia, serif'; x.fillStyle = '#3d4a66';
  x.fillText(o.steps.join(' > '), 64, 145);
  x.strokeStyle = '#9fb4d6'; x.lineWidth = 1; for (const y of [152, 166]) { x.beginPath(); x.moveTo(12, y); x.lineTo(116, y); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// a Poly Haven texture repeated su x sv times on a plane (its own copy, so other users keep their repeat)
function repeated(name, su, sv) { const t = tex(name); if (!t) return null; const c = t.clone(); c.repeat.set(su, sv); c.needsUpdate = true; return c; }
// the town's Blender materials that get a Poly Haven texture: the road, the footpaths, and each shop's walls
// (the shops take turns: brick, plaster, painted plaster, concrete panels; the tint keeps each shop's own colour)
const TOWN_TEX = {
  Asphalt: { tex: 'asphalt_02', tile: 4, color: '#8d9095' }, Paving: { tex: 'brick_pavement_02', tile: 1.8, color: '#efe4d6' },
  PavingJoint: { tex: 'brick_pavement_02', tile: 1.8, color: '#d8ccbc' }, Kerb: { tex: 'grey_plaster', tile: 1.2, color: '#eeebe4' },
  Concrete: { tex: 'grey_plaster', tile: 1.2, color: '#d6d2ca' }, ShopTrim: { tex: 'grey_plaster', tile: 1.2, color: '#f6f0e4' },
  Shop0: { tex: 'brick_wall_001', tile: 2, color: '#f3e3d3' }, Shop1: { tex: 'grey_plaster', tile: 2.5, color: '#e2ddd6' },
  Shop2: { tex: 'painted_plaster_wall', tile: 2.5, color: '#ecdfc9' }, Shop3: { tex: 'concrete_tile_facade', tile: 3, color: '#d5dde0' },
  Shop4: { tex: 'brick_wall_001', tile: 2, color: '#e8c8b0' }, Shop5: { tex: 'grey_plaster', tile: 2.5, color: '#cdc7be' },
  Shop6: { tex: 'painted_plaster_wall', tile: 2.5, color: '#eae6de' }, Shop7: { tex: 'brick_wall_001', tile: 2, color: '#d9c2a8' },
};
// the kitchen stations' Blender materials that get a Poly Haven texture (metres per repeat)
const STATION_TEX = {
  // (steel stays plain: Poly Haven's metal_plate is a tread plate, which looked dirty on the cookers)
  Board: { tex: 'fine_grained_wood', tile: 1.0, color: '#d8c8b4' }, Peel: { tex: 'fine_grained_wood', tile: 0.5, color: '#e8c9a0' },
  Stone: { tex: 'marble_tiles', tile: 1.2, color: '#5a5552' }, OvenBrick: { tex: 'brick_wall_001', tile: 0.9, color: '#ffffff' },
  CabinetBlue: { tex: 'kitchen_wood', tile: 0.8, color: '#cfe0e8' },
};
function tileTexture(a, b, n = 8) {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  const s = 256 / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    x.fillStyle = (i + j) % 2 ? a : b; x.fillRect(i * s, j * s, s, s);
    x.fillStyle = 'rgba(255,255,255,0.05)'; x.fillRect(i * s + 2, j * s + 2, s - 4, 3);
  }
  x.strokeStyle = 'rgba(0,0,0,0.12)'; x.lineWidth = 2;
  for (let i = 0; i <= n; i++) { x.beginPath(); x.moveTo(i * s, 0); x.lineTo(i * s, 256); x.stroke(); x.beginPath(); x.moveTo(0, i * s); x.lineTo(256, i * s); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function woodTexture(base) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
  x.fillStyle = base; x.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 40; i++) { x.strokeStyle = `rgba(60,30,10,${0.05 + Math.random() * 0.1})`; x.lineWidth = 1 + Math.random() * 2; x.beginPath(); const y = Math.random() * 64; x.moveTo(0, y); x.bezierCurveTo(80, y + 6, 170, y - 6, 256, y + 2); x.stroke(); }
  for (let i = 0; i < 4; i++) { x.fillStyle = 'rgba(0,0,0,0.18)'; x.fillRect(0, i * 16, 256, 1.5); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function signTexture(title, sub, accent) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const x = c.getContext('2d');
  x.fillStyle = '#2b1d14'; x.fillRect(0, 0, 512, 128);
  x.fillStyle = accent; x.fillRect(0, 0, 512, 10); x.fillRect(0, 118, 512, 10);
  x.fillStyle = '#ffe9b8'; x.textAlign = 'center'; x.textBaseline = 'middle';
  let fs = 52; x.font = `bold ${fs}px Georgia, serif`; while (x.measureText(title).width > 480 && fs > 20) { fs -= 2; x.font = `bold ${fs}px Georgia, serif`; }
  x.fillText(title, 256, 56);
  x.font = '22px sans-serif'; x.fillStyle = '#f2c27a'; x.fillText(sub, 256, 98);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// the card that hangs in the front window: OPEN (green) or SORRY WE'RE CLOSED (red), on a light board in a frame
function doorSignTexture(open, tex) {
  const c = tex ? tex.image : document.createElement('canvas'); c.width = 320; c.height = 200; const x = c.getContext('2d');
  const ink = open ? '#1f7a3a' : '#b3261e';
  x.fillStyle = '#7a2a22'; x.fillRect(0, 0, 320, 200);
  x.fillStyle = '#e4eef2'; x.fillRect(12, 12, 296, 176);
  x.fillStyle = 'rgba(255,255,255,.55)'; x.beginPath(); x.moveTo(12, 12); x.lineTo(120, 12); x.lineTo(12, 110); x.fill();
  x.fillStyle = ink; x.textAlign = 'center'; x.textBaseline = 'middle';
  if (open) {
    x.font = 'bold 34px Arial, sans-serif'; x.fillText('COME IN, WE\'RE', 160, 62);
    x.font = 'bold 86px Arial Black, Arial, sans-serif'; x.fillText('OPEN', 160, 130);
  } else {
    x.font = 'bold 32px Arial, sans-serif'; x.fillText('SORRY WE\'RE', 160, 58);
    x.font = 'bold 74px Arial Black, Arial, sans-serif'; x.fillText('CLOSED', 160, 128);
  }
  if (tex) { tex.needsUpdate = true; return tex; }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// the standing board on the footpath with the opening hours
function hoursTexture(open, close, tex) {
  const c = tex ? tex.image : document.createElement('canvas'); c.width = 256; c.height = 320; const x = c.getContext('2d');
  x.fillStyle = '#2a4a63'; x.fillRect(0, 0, 256, 320);
  x.fillStyle = '#3b6585'; x.beginPath(); x.moveTo(0, 0); x.lineTo(256, 0); x.lineTo(256, 40); x.lineTo(0, 100); x.fill();
  x.strokeStyle = '#1c3245'; x.lineWidth = 10; x.strokeRect(5, 5, 246, 310);
  x.fillStyle = '#d8e6f0'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = 'bold 54px Arial Black, Arial, sans-serif'; x.fillText('OPEN', 128, 56);
  x.fillStyle = '#ffffff'; x.font = 'bold 60px Arial, sans-serif';
  const hh = h => String(h % 24).padStart(2, '0') + ':00';
  x.fillText(hh(open), 128, 150); x.font = 'bold 40px Arial, sans-serif'; x.fillText('to', 128, 204); x.font = 'bold 60px Arial, sans-serif'; x.fillText(hh(close), 128, 262);
  if (tex) { tex.needsUpdate = true; return tex; }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// ---------------------------------------------------------------- the world
export class World {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // the cartoon look keeps colours bright and clean (neutral tone mapping); the filmic one greyed them out
    const LK = TUNE.look || {};
    this.renderer.toneMapping = LK.toneMapping === 'neutral' ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = LK.toneMapping === 'neutral' ? (LK.exposure ?? 1) : 1.15;
    this.camMode = '3d';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#bfe3f2');
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.5, 120);
    this.zoom = 1; this.camTarget = new THREE.Vector3(0, 0, 0); this.camFocus = new THREE.Vector3(0, 0, 0);
    this.grid = new Grid(); this.grids = [this.grid];
    this.pickables = [];
    this.tables = [];
    this.stations = {};
    this.fx = [];
    this.raycaster = new THREE.Raycaster();
    this.quality = 'high';
    this.lights();
  }

  // a late-afternoon sky: blue overhead, warm peach toward the horizon (a big sphere with vertex colours)
  buildSky() {
    if (this.sky) return;
    const geo = new THREE.SphereGeometry(110, 32, 16), pos = geo.attributes.position, col = [];
    const stops = [[-0.2, '#d9c2a5'], [0, '#ffd9ad'], [0.08, '#ffcf9e'], [0.25, '#f2c7a8'], [0.5, '#a9c6e3'], [1, '#6f9fd4']];
    const c = new THREE.Color(), a = new THREE.Color(), b = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 110;
      let j = 0; while (j < stops.length - 2 && y > stops[j + 1][0]) j++;
      const [y0, c0] = stops[j], [y1, c1] = stops[j + 1], t = THREE.MathUtils.clamp((y - y0) / (y1 - y0), 0, 1);
      c.copy(a.set(c0)).lerp(b.set(c1), t); col.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    this.sky.renderOrder = -1;
    this.scene.add(this.sky);
    this.scene.fog = new THREE.Fog('#f1d3b4', 40, 105);
    this.dayNight = new DayNight(this, this.sky);      // colours above are the start; the clock takes over from here
  }

  // every frame: sky, sun, moon and lights follow `hour` (null: stay as it is); the nightfall shot takes the camera
  updateDayNight(dt, hour) {
    const d = this.dayNight; if (!d) return;
    d.update(dt, hour);
    const shot = d.nightfallShot();
    if (shot && !this._nightCam) {      // cut straight outside (gliding there would pass through the walls)
      this.camera.position.copy(shot.pos); this.camera.lookAt(shot.look); this._cineLook = shot.look.clone();
    }
    if (shot) { this.cinematic = shot; this._nightCam = true; }
    else if (this._nightCam) { this._nightCam = false; this.cinematic = null; }
  }

  // the sun (or moon) shines from dayNight's direction onto the spot (x, z)
  aimSun(x, z) {
    const d = this.dayNight ? this.dayNight.dir : SUN_DEFAULT;
    this.sun.position.set(x + d.x * 20, d.y * 20, z + d.z * 20); this.sun.target.position.set(x, 0, z);
  }

  lights() {
    this.hemi = new THREE.HemisphereLight('#ffe9d2', '#7d6a58', 1.45); this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight('#ffd6a6', 2.3);      // a low, warm sun: long soft shadows across the street
    sun.position.set(14, 11, 12); sun.target.position.set(0, 0, 0);
    sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera; sc.left = -12; sc.right = 12; sc.top = 14; sc.bottom = -14; sc.near = 1; sc.far = 40;
    sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.03;
    this.scene.add(sun, sun.target); this.sun = sun;
  }

  setQuality(q) {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    const ratio = q === 'low' ? Math.min(dpr, 1) * 0.8 : q === 'medium' ? Math.min(dpr, 1.5) : Math.min(dpr, 2);
    this.renderer.setPixelRatio(ratio);
    this.renderer.shadowMap.enabled = q !== 'low';
    this.sun.castShadow = q !== 'low';
    this.sun.shadow.mapSize.set(q === 'high' ? 2048 : 1024, q === 'high' ? 2048 : 1024);
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    this.scene.traverse(o => { if (o.material) o.material.needsUpdate = true; });
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- build the restaurant
  build(cuisine, name, accent) {
    const S = this.scene, L = LAYOUT, G = this.grid;
    this.region = regionOf(cuisine.iso3); this.regionParts = [];
    const add = (geo, m, x, y, z, sx = 1, sy = 1, sz = 1, shadow = true) => {
      const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz);
      o.castShadow = shadow; o.receiveShadow = true; S.add(o); return o;
    };
    const B = new THREE.BoxGeometry(1, 1, 1);

    // ground, street, floors
    const useTown = !!TOWN && hasModel('town_ground');
    this.town = useTown ? TOWN : null;
    add(new THREE.PlaneGeometry(240, 240), mat(useTown || hasModel('street_ground') ? '#b8ae9c' : '#8fbf6a'), 0, -0.25, 0, 1, 1, 1, false).rotation.x = -Math.PI / 2;
    if (useTown) {                       // level ground inside the blocks (under the restaurant and the shops)
      add(B, mat('#a79f8f'), 0, -0.13, -3.9, 60, 0.24, 24.2, false);
    } else if (hasModel('street_ground')) {     // level ground behind the restaurant and across the road (the road itself is lower)
      add(B, mat('#a79f8f'), 0, -0.13, -24, 130, 0.24, 32.2, false);
      add(B, mat('#a79f8f'), 0, -0.13, 32, 130, 0.24, 17, false);
    } else {
      add(B, mat('#b8b2a7'), 0, -0.01, 10.5, 30, 0.02, 4, false);
      add(B, mat('#555b63'), 0, -0.015, 15, 60, 0.02, 5, false);
    }
    const dining = tileTexture('#d9c3a0', '#cbb18a', 8); dining.repeat.set(3.5, 2.75);
    this.diningFloor = add(new THREE.PlaneGeometry(14, 11), new THREE.MeshLambertMaterial({ map: dining }), 0, 0.005, 2.5, 1, 1, 1, false); this.diningFloor.rotation.x = -Math.PI / 2;
    this.sideFloors = []; this.design = 0;
    this.clothMat = new THREE.MeshLambertMaterial({ color: DESIGNS[0].cloth }); this.tableWoodMat = new THREE.MeshLambertMaterial({ map: woodTexture('#a8703f') });
    // the kitchen floor: Poly Haven floor tiles (floor_tiles_02), the drawn tiles if that file is missing
    const kitchen = repeated('floor_tiles_02', 14 / 1.4, 5 / 1.4) || tileTexture('#eef2f3', '#c9d6dc', 10); if (!tex('floor_tiles_02')) kitchen.repeat.set(3.5, 1.25);
    add(new THREE.PlaneGeometry(14, 5), new THREE.MeshLambertMaterial({ map: kitchen, color: tex('floor_tiles_02') ? '#e9ecea' : '#ffffff' }), 0, 0.006, -5.5, 1, 1, 1, false).rotation.x = -Math.PI / 2;

    // walls: full height with windows. When the chef is inside, a wall between the camera and the chef fades out
    // (a "cutaway") and the upper floor and roof are hidden, so the camera always sees the chef.
    const fl = L.door.half, H = 2.9;
    this.fadeWalls = []; this.hideWhenInside = []; this.firstPersonOnly = [];
    const useBuilding = hasModel('bld_front') && hasModel('bld_upper');
    const accentise = g => g.traverse(m => { if (m.isMesh && /^Accent/.test(m.material.name)) { m.material = m.material.clone(); m.material.color.set(accent); } });
    this.accentise = accentise; this.bld = {}; this.accentColor = accent;
    this.reno = { floors: 0, sides: [[false, false], [false, false], [false, false]] }; this.upper = []; this.flyers = []; this.grids = [G];
    this.groundLeft = null; this.designExt = null; this.upSideWall = []; this.sideCap = []; this.sideRoof = []; this.upCeil = []; this.roof = null;
    // the kitchen starts small every time (the bigger-kitchen renovation moves these forward again)
    L.counterZ = KITCHEN0.counterZ; L.ticketStand.z = KITCHEN0.standZ; this.kitchenBig = false; this.kitchenExtra = [];
    this.kitchenTier = 0; this.kext = null; this.sideWall = null; this.lounge = false; this.annexWalls = null; this.backDrive = null;   // (left over from the last restaurant, they kept its upgrades from being built again)
    G.blockRect(7.5, -8.5, 15.5, 8.6);           // the shop next door (until the restaurant takes it over)
    G.blockRect(15.5, -8.5, 25.5, 8.6);          // the shops past it (never taken over; only their footpath is walked)
    G.blockRect(-14.5, -8.5, -7.5, 8.6);         // and the one on the left
    this.nextdoorLeft = null;
    if (useBuilding) {
      for (const [name, test] of [['bld_back', c => c.z < -7.4], ['bld_left', c => c.x < -6.4], ['bld_right', c => c.x > 6.4], ['bld_front', c => c.z > 7.4]]) {
        const g = getModelOwnMaterials(name); accentise(g); S.add(g); this.bld[name] = g;
        const meshes = []; g.traverse(m => { if (m.isMesh) { m.userData.baseOpacity = m.material.opacity; meshes.push(m); } });
        this.fadeWalls.push({ name, test, meshes, k: 1 });
      }
      const upper = getModel('bld_upper'); accentise(upper); S.add(upper); this.hideWhenInside.push(upper); this.bld.upper = upper;
      const ceiling = getModel('bld_ceiling'); if (ceiling) { S.add(ceiling); ceiling.visible = false; this.firstPersonOnly.push(ceiling); this.bld.ceiling = ceiling; }
    }
    if (!useBuilding) {
    const fadeMat = (color, map) => new THREE.MeshLambertMaterial({ color, map: map || null, transparent: true, opacity: 1 });
    const side = (name, test) => { const g = { name, test, meshes: [], k: 1 }; this.fadeWalls.push(g); return g; };
    const part = (g, x, y, z, sx, sy, sz, color = '#f1e4cf', glass = false) => {
      const m = glass ? new THREE.MeshLambertMaterial({ color: '#bfe6ff', transparent: true, opacity: 0.35, depthWrite: false }) : fadeMat(color);
      const o = add(B, m, x, y, z, sx, sy, sz, !glass); o.userData.baseOpacity = m.opacity; g.meshes.push(o); return o;
    };
    // a wall line along x (front/back) or z (sides), with optional windows between a and b
    const wallLine = (g, axis, fixed, from, to, windows) => {
      const seg = (a, b, y0, y1, color, glass) => {
        const c = (a + b) / 2, len = b - a, cy = (y0 + y1) / 2, hy = y1 - y0;
        if (len <= 0.01) return;
        if (axis === 'x') part(g, c, cy, fixed, len, hy, glass ? 0.06 : 0.2, color, glass);
        else part(g, fixed, cy, c, glass ? 0.06 : 0.2, hy, len, color, glass);
      };
      let cur = from;
      for (const [a, b] of windows) {
        seg(cur, a, 0, H, '#f1e4cf');
        seg(a, b, 0, 0.95, '#c9a77c'); seg(a, b, 0.95, 2.15, null, true); seg(a, b, 2.15, H, '#f1e4cf');
        seg(a, b, 0.92, 0.98, accent);   // window sill in the country colour
        cur = b;
      }
      seg(cur, to, 0, H, '#f1e4cf');
      // skirting in the country colour
      if (axis === 'x') part(g, (from + to) / 2, 0.12, fixed + (fixed > 0 ? -0.11 : 0.11), to - from, 0.24, 0.03, accent);
      else part(g, fixed + (fixed > 0 ? -0.11 : 0.11), 0.12, (from + to) / 2, 0.03, 0.24, to - from, accent);
    };
    const back = side('back', c => c.z < -7.4), left = side('left', c => c.x < -6.4), right = side('right', c => c.x > 6.4), front = side('front', c => c.z > 7.4);
    wallLine(back, 'x', -8.1, -7.2, 7.2, []);
    wallLine(left, 'z', -7.1, -8.2, 8.2, [[-1.8, 0.8], [2.4, 5.6]]);
    wallLine(right, 'z', 7.1, -8.2, 8.2, [[-1.8, 0.8], [2.4, 5.6]]);
    wallLine(front, 'x', 8.1, -7.2, -fl, [[-5.6, -2.6]]);
    wallLine(front, 'x', 8.1, fl, 7.2, [[2.6, 5.6]]);
    part(front, 0, 2.5, 8.1, fl * 2, 0.8, 0.2);                       // above the door
    for (const sx of [-fl, fl]) part(front, sx, 1.1, 8.1, 0.24, 2.2, 0.28, accent);   // door frame
    // a flat roof edge you only see from outside, in the country colour
    for (const [x, z, sx, sz, g] of [[0, -8.1, 14.6, 0.4, back], [-7.1, 0, 0.4, 16.6, left], [7.1, 0, 0.4, 16.6, right], [0, 8.1, 14.6, 0.4, front]]) part(g, x, H + 0.08, z, sx, 0.16, sz, accent);
    }
    G.blockRect(-7.5, -8.5, 7.5, -7.9); G.blockRect(-7.5, -8.5, -6.9, 8.3); G.blockRect(6.9, -8.5, 7.5, 8.3);
    G.blockRect(-7.5, 7.9, -fl, 8.3); G.blockRect(fl, 7.9, 7.5, 8.3);

    // the street outside (Blender: footpath, guard rail, poles and cables, shops, buildings across the road)
    const useStreet = useTown || hasModel('street_ground');
    const parts = useTown ? ['town_ground', 'town_rail', 'town_poles', 'town_shops', 'town_nextdoor', 'town_nextdoor_left', 'town_lot', 'town_lot_left', 'town_right'] : ['street_ground', 'street_rail', 'street_poles', 'street_shops', 'street_far'];
    if (useStreet) for (const n of parts) {
      const g = getModel(n); if (!g) continue;
      texturize(g, TOWN_TEX);                                // Poly Haven: asphalt, brick paving, brick and plaster shop walls
      if (n === 'town_nextdoor') this.nextdoor = g;
      if (n === 'town_nextdoor_left') this.nextdoorLeft = g;
      if (n === 'town_lot') this.townLot = g;           // the shop the family lounge takes over
      if (n === 'town_right') this.townRight = g;       // the shops that make way for the drive-thru
      if (n === 'town_lot_left') this.townLotLeft = g;
      // thin poles, cables and rails would throw stripes of shadow across the dining room: they cast none
      if (!/_shops$/.test(n)) g.traverse(m => { if (m.isMesh) m.castShadow = false; });
      g.traverse(m => { if (m.isMesh) m.receiveShadow = true; });
      S.add(g);
    }
    // what the camera may not pass through out in the town: the shops and poles, and the restaurant itself
    this.solids = [...(useTown ? TOWN.solids : []), [-7.15, -8.25, 7.15, 8.25, 6.2]];
    this.walkSolids = useTown ? TOWN.solids : [];
    this.buildSky();
    if (!useStreet) {
    const houseCols = ['#e8c39e', '#c9d6df', '#f2d0a4', '#d4a5a5', '#b8d8ba', '#e6d3a3'];
    for (let i = 0; i < 8; i++) {
      const left = i < 4, k = i % 4, x = left ? -12.5 - (k % 2) * 0.5 : 12.5 + (k % 2) * 0.5, z = -9 + k * 5.2, h = 3.5 + ((i * 7) % 4);
      add(B, mat(houseCols[i % houseCols.length]), x, h / 2, z, 6, h, 4.6);
      add(new THREE.ConeGeometry(4.2, 1.6, 4), mat(i % 2 ? '#9c4a3a' : '#6d4c41'), x, h + 0.8, z, 1, 1, 0.8).rotation.y = Math.PI / 4;
      for (let w = 0; w < 2; w++) for (let f = 0; f < Math.floor(h / 1.7); f++) add(B, mat('#5a7c94', { emissive: '#1d2b36' }), x + (left ? 3.02 : -3.02), 1.2 + f * 1.6, z - 1 + w * 2, 0.05, 0.8, 0.9, false);
    }
    for (const [x, z] of [[-9, 10.5], [9, 10.5], [-9, -2], [9, -2], [-9, 4], [9, 4], [-4.5, 11.2], [6.5, 11.4]]) {
      add(new THREE.CylinderGeometry(0.12, 0.16, 1.4, 8), mat('#6b4a2b'), x, 0.7, z);
      add(new THREE.IcosahedronGeometry(0.9, 0), mat('#4f9a4a'), x, 1.9, z).rotation.y = x;
      add(new THREE.IcosahedronGeometry(0.6, 0), mat('#5fae55'), x + 0.3, 2.5, z - 0.2);
    }
    add(new THREE.BoxGeometry(60, 0.02, 30), mat('#a7c97f'), 0, -0.015, -24, 1, 1, 1, false);
    }

    // the restaurant sign: on the shop front above the awning when the building model is there, otherwise a standing board
    const signMat = new THREE.MeshBasicMaterial({ map: signTexture(name, cuisine.country + ' cuisine', accent), fog: false });
    let sign;
    if (useBuilding) { sign = add(new THREE.PlaneGeometry(5.0, 1.05), signMat, 0, H + 1.25, 8.265, 1, 1, 1, false); this.hideWhenInside.push(sign); }
    else {
      for (const sx of [2.05, 4.95]) add(B, mat('#5a3b24'), sx, 0.6, 9.3, 0.12, 1.2, 0.12);
      sign = add(new THREE.PlaneGeometry(3.2, 0.8), signMat, 3.5, 1.05, 9.36, 1, 1, 1, false); sign.rotation.x = -0.5;
    }
    this.signMesh = sign; this.accent = accent; this.cuisine = cuisine; this.signMat = signMat;

    // things the chef can use out front: the OPEN/CLOSED card in the window, the hours board, the name sign
    this.props = [];
    const dark = mat('#3a2a20');
    {   // the window card hangs on two strings, readable from the street and from inside
      const tex = doorSignTexture(false), m = new THREE.MeshBasicMaterial({ map: tex });
      const g = new THREE.Group(); g.position.set(-3.0, 1.55, 7.86);
      const f = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.6), m); f.position.z = 0.005;
      const b = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.6), m); b.rotation.y = Math.PI; b.position.z = -0.005;
      g.add(f, b);
      for (const sx of [-0.3, 0.3]) { const s = new THREE.Mesh(B, dark); s.scale.set(0.01, 0.55, 0.01); s.position.set(sx * 0.7, 0.55, 0); s.rotation.z = -sx * 0.5; g.add(s); }
      S.add(g); this.doorSign = { group: g, tex, swing: 0 };
      this.props.push({ type: 'doorSign', approach: [new THREE.Vector3(-3.0, 0, 7.15), new THREE.Vector3(-3.0, 0, 9.0)] });
    }
    {   // the A-frame hours board on the footpath, to the right of the door
      const tex = hoursTexture(12, 20), m = new THREE.MeshLambertMaterial({ map: tex });
      const g = new THREE.Group(); g.position.set(3.1, 0, 9.45); g.rotation.y = -0.25;
      for (const s of [1, -1]) {
        // each side leans in at the top, like a real A-frame board
        const p = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.84), m);
        if (s < 0) p.rotation.y = Math.PI;
        p.rotation.x = -s * 0.21; p.position.set(0, 0.62, s * 0.2);
        const fr = new THREE.Mesh(B, dark); fr.scale.set(0.7, 0.92, 0.03); fr.position.set(0, 0.6, s * 0.17); fr.rotation.x = -s * 0.21; fr.castShadow = true;
        g.add(fr, p);
      }
      S.add(g); this.hoursBoard = { group: g, tex };
      G.blockRect(2.7, 9.15, 3.5, 9.75);
      this.props.push({ type: 'hoursBoard', approach: [new THREE.Vector3(3.1, 0, 10.35), new THREE.Vector3(2.1, 0, 9.4)] });
    }
    {   // the star rating board, left of the door (Blender: make_reviews.py): five stars on top, the number and the newest review
      const g = getModel('rev_board') || new THREE.Group(), tex = new THREE.CanvasTexture(document.createElement('canvas'));
      tex.image.width = 512; tex.image.height = 456; tex.colorSpace = THREE.SRGBColorSpace;
      const face = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 1.1), new THREE.MeshBasicMaterial({ map: tex }));
      face.position.set(0, 1.4, 0.046); g.add(face); this.region && this.accentTo(g, accent);
      const grey = new THREE.MeshLambertMaterial({ color: '#5d5148' }), gold = new THREE.MeshBasicMaterial({ color: '#ffc53d' }), stars = [];
      for (let i = 0; i < 5; i++) {
        const s = getModel('rev_star'), h = getModel('rev_half'); if (!s || !h) break;
        h.traverse(m => { if (m.isMesh) m.material = gold; });
        for (const o of [s, h]) { o.position.set((i - 2) * 0.25, 2.12, 0.05); o.scale.setScalar(1.1); g.add(o); }
        stars.push({ s, h });
      }
      texturize(g, { FtWalnut: { tex: 'dark_wood', tile: 0.7, color: '#a5806a' }, FtOak: { tex: 'fine_grained_wood', tile: 0.8, color: '#d9b48c' } });
      g.position.set(-1.62, 0, 8.68); g.scale.setScalar(0.64); S.add(g);
      this.reviewBoard = { group: g, face, tex, stars, grey, gold }; this.setRating(0, 0, null);
      G.blockRect(-2.0, 8.5, -1.2, 8.95);
      this.props.push({ type: 'reviewBoard', approach: [new THREE.Vector3(-1.62, 0, 9.4)] });
    }
    this.props.push({ type: 'nameSign', approach: [new THREE.Vector3(-1.2, 0, 10.6)] });
    // phones: tap the name sign, the window card or the hours board to use them (asked for by the owner: tap the sign
    // to rename). Each carries where the chef stands to use it; the name sign works from anywhere.
    for (const pr of this.props) {
      const meshes = pr.type === 'nameSign' ? [sign] : pr.type === 'doorSign' ? this.doorSign.group.children.slice(0, 2)
        : pr.type === 'reviewBoard' ? [this.reviewBoard.face]
        : pr.type === 'hoursBoard' ? this.hoursBoard.group.children.filter(o => o.geometry && o.geometry.type === 'PlaneGeometry') : [];
      for (const m of meshes) { m.userData.target = { type: pr.type, approach: pr.approach }; this.pickables.push(m); }
    }
    // a door mat (and door posts when there is no building model)
    add(B, mat(accent), 0, 0.01, 8.75, 2.2, 0.02, 0.7, false);
    if (!useBuilding) for (const sx of [-fl, fl]) add(B, mat(accent), sx, 0.7, 8.1, 0.22, 1.4, 0.26);
    this.useStreet = useStreet;

    // back wall decoration: shelves with jars, a menu board in the country's colour
    add(B, mat('#7a5230'), -4, 2.0, -7.85, 5, 0.08, 0.35); add(B, mat('#7a5230'), 4, 2.0, -7.85, 5, 0.08, 0.35);
    const jarCols = ['#d1482c', '#e9c46a', '#57a639', '#f4a261', '#8d5524', '#efe9dc'];
    for (let i = 0; i < 10; i++) {
      const x = (i < 5 ? -6 : 2) + (i % 5) * 0.9 + 0.3;
      add(new THREE.CylinderGeometry(0.12, 0.12, 0.3, 8), mat(jarCols[i % 6]), x, 2.19, -7.8);
    }
    const board = document.createElement('canvas'); board.width = 256; board.height = 128; const bx = board.getContext('2d');
    bx.fillStyle = '#20302a'; bx.fillRect(0, 0, 256, 128); bx.strokeStyle = accent; bx.lineWidth = 8; bx.strokeRect(4, 4, 248, 120);
    bx.fillStyle = '#f5efe0'; bx.font = 'bold 30px Georgia'; bx.textAlign = 'center'; bx.fillText('KITCHEN', 128, 55); bx.font = '20px sans-serif'; bx.fillText(cuisine.country, 128, 92);
    const bt = new THREE.CanvasTexture(board); bt.colorSpace = THREE.SRGBColorSpace;
    add(new THREE.PlaneGeometry(1.4, 0.7), new THREE.MeshBasicMaterial({ map: bt }), 0, 2.45, -7.98, 1, 1, 1, false);   // above the PAY window

    // the pass (counter between kitchen and dining room); dishes waiting for a waiter sit on it.
    // Everything from here to the ticket stand goes into one group, so the bigger kitchen can move the counter forward.
    const counterFrom = S.children.length;
    const counterW = L.counterToX - L.counterFromX, ccx = (L.counterToX + L.counterFromX) / 2;
    add(B, repeated('dark_wood', counterW / 1.2, 1) ? new THREE.MeshLambertMaterial({ map: repeated('dark_wood', counterW / 1.2, 1), color: '#b08068' }) : mat('#8a5a3b'), ccx, 0.5, L.counterZ, counterW, 1.0, 0.7);
    const topTex = repeated('kitchen_wood', counterW / 1.2, 0.7) || woodTexture('#b07a4f'); if (!tex('kitchen_wood')) topTex.repeat.set(4, 1);
    add(B, new THREE.MeshLambertMaterial({ map: topTex }), ccx, 1.03, L.counterZ, counterW + 0.1, 0.06, 0.8);
    G.blockRect(L.counterFromX, L.counterZ - 0.4, L.counterToX, L.counterZ + 0.4);
    const passHit = add(B, new THREE.MeshBasicMaterial({ visible: false }), L.passX, 1, L.counterZ, 3, 1.6, 1.4, false);
    this.pass = { pos: new THREE.Vector3(L.passX, 1.08, L.counterZ), approachKitchen: new THREE.Vector3(L.passX, 0, L.counterZ - 1.0), approachDining: new THREE.Vector3(L.passX, 0, L.counterZ + 1.0), slots: [] };
    passHit.userData.target = { type: 'pass' }; this.pickables.push(passHit);
    // the pass: a thin chrome shelf on two posts with two warm heat lamps
    const chrome = mat('#dfe5ea');
    for (const dx of [-1.45, 1.45]) add(new THREE.CylinderGeometry(0.025, 0.025, 0.95, 8), chrome, L.passX + dx, 1.53, L.counterZ, 1, 1, 1, false);
    add(B, chrome, L.passX, 2.01, L.counterZ, 3.0, 0.03, 0.34);
    for (const dx of [-0.75, 0.75]) {
      add(new THREE.CylinderGeometry(0.09, 0.16, 0.14, 14, 1, true), mat('#9a2f24', { side: THREE.DoubleSide }), L.passX + dx, 1.93, L.counterZ, 1, 1, 1, false);
      add(new THREE.SphereGeometry(0.07, 10, 8), mat('#ffb347', { emissive: '#ff8a1e' }), L.passX + dx, 1.88, L.counterZ, 1, 1, 1, false);
    }

    // the ticket stand on the counter: written orders hang here until a cook takes one (Blender: ck_ticketstand)
    const TS = L.ticketStand;
    const stand = getModel('ck_ticketstand'); if (stand) { stand.position.set(TS.x, 1.06, TS.z); stand.traverse(m => { if (m.isMesh) m.castShadow = true; }); S.add(stand); }
    const tsHit = add(B, new THREE.MeshBasicMaterial({ visible: false }), TS.x, 1.3, TS.z, 1.3, 1.0, 1.2, false);
    tsHit.userData.target = { type: 'ticketStand' }; this.pickables.push(tsHit);
    this.ticketStand = { pos: new THREE.Vector3(TS.x, 1.06, TS.z), approachKitchen: new THREE.Vector3(TS.x, 0, TS.z - 1.0), approachDining: new THREE.Vector3(TS.x, 0, TS.z + 1.0), hung: [] };
    this.counterGroup = new THREE.Group();
    for (const o of S.children.slice(counterFrom)) this.counterGroup.add(o);
    S.add(this.counterGroup);

    // stations
    for (const st of L.stations) this.buildStation(st, add, B);

    // plants and lamps for warmth
    for (const [x, z] of [[-6.4, 7.3]]) {                 // (the other corners are kept for renovation pieces)
      add(new THREE.CylinderGeometry(0.28, 0.22, 0.5, 10), mat('#a0522d'), x, 0.25, z);
      add(new THREE.SphereGeometry(0.45, 10, 8), mat('#3f8f4a'), x, 0.85, z);
      G.blockRect(x - 0.35, z - 0.35, x + 0.35, z + 0.35);
    }
    // outside: a lamp post and a bench
    if (!this.useStreet) { add(new THREE.CylinderGeometry(0.06, 0.06, 3, 8), mat('#333'), 3.2, 1.5, 9.8); add(new THREE.SphereGeometry(0.2, 8, 8), mat('#fff2b0', { emissive: '#6b5a20' }), 3.2, 3.05, 9.8); }
  }

  buildStation(st, add, B) {
    const x = st.x, z = st.z ?? LAYOUT.stationZ, top = 0.99;
    const kind = st.kind || st.id;                          // the island's second prep table and stove look like the first ones
    // the Blender model (assets/models/kitchen.glb, made by tools/blender/make_kitchen.py); simple shapes if missing
    const model = getModel('st_' + kind);
    if (model) { texturize(model, STATION_TEX); model.position.set(x, 0, z); this.scene.add(model); if (st.island) this.kitchenExtra.push(model); }
    else this.buildStationShapes({ ...st, id: kind }, add, B, x, z, top);
    this.grid.blockRect(x - 0.9, z - 0.55, x + 0.9, z + 0.55);
    const hit = add(B, new THREE.MeshBasicMaterial({ visible: false }), x, 1, z + 0.2, 1.9, 2, 1.6, false);
    hit.userData.target = { type: 'station', id: st.id }; this.pickables.push(hit);
    const gauge = new CanvasSprite(128, 1.25); gauge.sprite.position.set(x, 2.7, z + 0.2); gauge.visible = false; this.scene.add(gauge.sprite);
    gauge.sprite.material.depthTest = false; gauge.sprite.renderOrder = 10;   // never hidden by the hood
    // the food sits on the worktop; at the drinks station that is left of the fridge
    const holder = new THREE.Group(); holder.position.set(x + (st.id === 'drinks' ? -0.4 : 0), top + 0.06, z + 0.1); this.scene.add(holder);
    if (kind === 'oven' && model) holder.userData.lowFocus = true;   // the food bakes inside the oven: the close-up looks into its mouth
    this.stations[st.id] = { def: st, approach: new THREE.Vector3(x, 0, z + 1.2), gauge, holder, fxTimer: 0 };
  }

  buildStationShapes(st, add, B, x, z, top) {
    add(B, mat(st.id === 'drinks' ? '#c9d6dc' : '#9aa4ab'), x, 0.47, z, 1.7, 0.94, 0.95);
    add(B, mat('#e8edf0'), x, 0.96, z, 1.75, 0.05, 1.0);
    switch (st.id) {
      case 'prep':
        add(B, mat('#d9b27c'), x - 0.1, top + 0.03, z + 0.05, 0.9, 0.05, 0.55);
        add(B, mat('#c0c6cc'), x + 0.55, top + 0.03, z + 0.1, 0.06, 0.02, 0.4);
        break;
      case 'stove':
        add(B, mat('#3a3f44'), x, top + 0.02, z, 1.5, 0.04, 0.8);
        add(new THREE.CylinderGeometry(0.32, 0.28, 0.35, 14), mat('#9aa1a8'), x, top + 0.2, z, 1, 1, 1);
        break;
      case 'fryer':
        add(B, mat('#5a6168'), x, top + 0.05, z, 1.3, 0.1, 0.7);
        add(B, mat('#e3b23c'), x, top + 0.11, z, 1.1, 0.02, 0.55);
        break;
      case 'grill':
        add(B, mat('#2a2a2a'), x, top + 0.04, z, 1.4, 0.08, 0.75);
        for (let i = -3; i <= 3; i++) add(B, mat('#666'), x + i * 0.18, top + 0.09, z, 0.04, 0.02, 0.7, false);
        break;
      case 'oven':
        add(B, mat('#b33a2c'), x, top + 0.45, z - 0.05, 1.4, 0.9, 0.8);
        add(B, mat('#2a1a14', { emissive: '#40200a' }), x, top + 0.42, z + 0.36, 1.0, 0.5, 0.02);
        break;
      case 'drinks':
        add(B, mat('#e9f6fb'), x + 0.35, 1.2, z - 0.1, 0.9, 2.4, 0.8);
        add(B, mat('#8fd3f4', { transparent: true, opacity: 0.7 }), x + 0.35, 1.3, z + 0.31, 0.75, 1.8, 0.02);
        for (let i = 0; i < 3; i++) add(new THREE.CylinderGeometry(0.07, 0.06, 0.18, 8), mat(['#f4e04d', '#ffffff', '#c9184a'][i]), x - 0.55 + i * 0.18, top + 0.1, z + 0.2);
        break;
    }
  }

  // the table and its two chairs in the current look; simple boxes if the furniture models are missing
  dressTable(table) {
    const f = table.furn; f.clear();
    const key = DESIGNS[this.design || 0].name.toLowerCase(), tm = getModel(`ft_${key}_table`);
    if (table.family) {
      // the family lounge: the long table, rug and lamps (lounge.glb), and five chairs of the restaurant's look
      const L = getModel('fam_table');
      if (L) { L.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; if (/^Accent/.test(m.material.name)) { m.material = m.material.clone(); m.material.color.set(this.accent); } } }); f.add(L); }
      else { const top = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.06, 0.95), this.tableWoodMat || mat('#7a5444')); top.position.y = 0.75; f.add(top); }
      for (const [sx, sz, face] of LAYOUT.family.seats) {
        const c = getModel(`ft_${key}_chair`); if (!c) continue;
        c.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
        // a chair at rotation 0 suits a guest facing -x (see the two-seat tables below)
        c.position.set(sx, 0, sz); c.rotation.y = face + Math.PI / 2; f.add(c);
      }
      this.recolor(f);
      return;
    }
    if (tm) {
      tm.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); f.add(tm);
      for (const side of [-1, 1]) {
        const c = getModel(`ft_${key}_chair`); if (!c) continue;
        c.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
        c.position.set(side * 1.0, 0, 0); c.rotation.y = side > 0 ? 0 : Math.PI; f.add(c);
      }
      this.recolor(f);
      return;
    }
    const B = new THREE.BoxGeometry(1, 1, 1);
    const add = (geo, m, px, py, pz, sx, sy, sz) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.scale.set(sx, sy, sz); o.castShadow = true; o.receiveShadow = true; f.add(o); return o; };
    add(B, this.tableWoodMat || new THREE.MeshLambertMaterial({ map: woodTexture('#a8703f') }), 0, 0.74, 0, 1.3, 0.07, 1.1);
    add(B, this.clothMat || mat('#f4efe6'), 0, 0.785, 0, 1.0, 0.01, 0.8);
    add(new THREE.CylinderGeometry(0.07, 0.1, 0.72, 8), mat('#5a3b24'), 0, 0.36, 0, 1, 1, 1);
    add(new THREE.CylinderGeometry(0.35, 0.35, 0.04, 12), mat('#5a3b24'), 0, 0.02, 0, 1, 1, 1);
    for (const side of [-1, 1]) {
      const cx = side * 1.0;
      add(B, mat('#7a4a2a'), cx, 0.45, 0, 0.5, 0.07, 0.5);
      add(B, mat('#7a4a2a'), cx + side * 0.23, 0.8, 0, 0.06, 0.7, 0.5);
      for (const [lx, lz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) add(B, mat('#5a3b24'), cx + lx, 0.22, lz, 0.05, 0.44, 0.05);
    }
  }
  addTable(slot, number) {
    const [x, z, floor] = tableSlot(slot), y = floor * FH, G = this.grids[floor] || this.grid;
    const S = this.scene, B = new THREE.BoxGeometry(1, 1, 1), group = new THREE.Group();
    group.position.set(x, y, z); S.add(group);
    const add = (geo, m, px, py, pz, sx, sy, sz) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.scale.set(sx, sy, sz); o.castShadow = true; o.receiveShadow = true; group.add(o); return o; };
    // the table and chairs of the chosen look (furniture.glb from Blender); dressTable swaps them when the look changes
    const furn = new THREE.Group(); group.add(furn);
    const vase = [add(new THREE.CylinderGeometry(0.05, 0.05, 0.14, 8), mat(this.accent), 0, 0.86, -0.3, 1, 1, 1),   // a small vase in the country colour
      add(new THREE.SphereGeometry(0.07, 8, 6), mat('#e5483b'), 0, 0.96, -0.3, 1, 1, 1)];
    if (slot >= LAYOUT.patioFirst) {                    // outdoor seating: an umbrella through the middle of the table
      const u = getModel('patio_umbrella');
      if (u) { u.traverse(m => { if (m.isMesh) { m.castShadow = true; if (/^Accent/.test(m.material.name)) { m.material = m.material.clone(); m.material.color.set(this.accent); } } }); u.scale.setScalar(0.85); group.add(u); vase.forEach(v => v.position.x = 0.25); }
    }
    const seats = [];
    for (const side of [-1, 1]) {
      seats.push({
        sit: new THREE.Vector3(x + side * 1.0, y, z), face: side > 0 ? -Math.PI / 2 : Math.PI / 2,
        approach: new THREE.Vector3(x + side * 1.0, y, z + 0.9), plate: new THREE.Vector3(x + side * 0.33, y + 0.8, z),
        guest: null, dirty: null, dishMesh: null,
      });
    }
    G.blockRect(x - 0.7, z - 0.6, x + 0.7, z + 0.6);
    const hit = add(B, new THREE.MeshBasicMaterial({ visible: false }), 0, 0.9, 0, 3.0, 1.8, 1.9); hit.castShadow = false;
    const table = { slot, number, floor, group, furn, seats, vase, pos: new THREE.Vector3(x, y, z), approach: [new THREE.Vector3(x, y, z + 1.1), new THREE.Vector3(x, y, z - 1.1)] };
    this.dressTable(table);
    this.applyTier(table);
    hit.userData.target = { type: 'table', table }; this.pickables.push(hit);
    // (the floating table number was taken out: the owner did not want it. Tickets still say which table.)
    this.tables.push(table);
    return table;
  }

  // the family lounge (asked for by the owner: a big room of its own, like the left room): it takes over the shop past
  // the right room (Blender: fl_* and ann_walls_open in make_building.py). The right room has to be built first.
  buildLounge() {
    if (this.lounge) return;
    this.lounge = true;
    const S = this.scene, G = this.grid, put = this.renoPut.bind(this), L = LOUNGE;
    if (this.annexWalls && getModel('ann_walls_open')) { S.remove(this.annexWalls); this.annexWalls = put('ann_walls_open'); }
    for (const n of ['fl_walls', 'fl_ceiling', 'fl_roof']) put(n);
    const t = tileTexture('#d9c3a0', '#cbb18a', 8), fl = new THREE.Mesh(new THREE.PlaneGeometry(6.9, 10.7), new THREE.MeshLambertMaterial({ map: t }));
    fl.rotation.x = -Math.PI / 2; fl.position.set(18.4, 0.005, 2.75); fl.receiveShadow = true; S.add(fl); this.sideFloors.push(fl); this.dressFloor(fl);
    for (const z of [-0.2, 5.2]) { const l = new THREE.PointLight('#fff1cf', 5, 8, 1.4); l.position.set(18.4, 2.3, z); S.add(l); }
    if (this.townLot) this.townLot.visible = false;
    const lot = TOWN && TOWN.lot, isLot = b => lot && Math.abs(b[0] - lot[0]) < 0.01 && Math.abs(b[1] - lot[1]) < 0.01;
    this.walkSolids = (this.walkSolids || []).filter(b => !isLot(b));
    this.solids = (this.solids || []).map(b => isLot(b) ? [b[0], b[1], b[2], b[3], 4.4] : b);      // from outside: as high as its sign
    G.clearRect(14.6, L.op[0], 15.5, L.op[1]); G.clearRect(...L.room);
    for (const b of L.blocks) G.blockRect(...b);
  }
  // its long tables for five (LAYOUT.family), all on the ground floor. Returns how many were added.
  addFamilyTables() {
    this.buildLounge();
    const F = LAYOUT.family, G = this.grid, c = Math.cos(F.ry), s = Math.sin(F.ry), had = this.tables.length;
    F.slots.forEach(([x, z], i) => {
      if (this.tables.some(t => t.slot === F.slot + i)) return;
      const group = new THREE.Group(); group.position.set(x, 0, z); group.rotation.y = F.ry; this.scene.add(group);
      const furn = new THREE.Group(); group.add(furn);
      const seats = F.seats.map(([lx, lz, f0]) => {
        const sx = lx * c + lz * s, sz = -lx * s + lz * c, face = f0 + F.ry, dx = Math.sin(face), dz = Math.cos(face);
        return { sit: new THREE.Vector3(x + sx, 0, z + sz), face, approach: new THREE.Vector3(x + sx - dx * 0.7, 0, z + sz - dz * 0.7),
          plate: new THREE.Vector3(x + sx + dx * 0.45, 0.8, z + sz + dz * 0.45), guest: null, dirty: null, dishMesh: null };
      });
      G.blockRect(x - 1.05, z - 1.0, x + 1.05, z + 1.6);         // the table and chairs (the fifth chair is toward the street)
      const hit = new THREE.Mesh(new THREE.BoxGeometry(2.9, 1.8, 2.4), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.set(0.3, 0.9, 0); group.add(hit);
      const table = { slot: F.slot + i, number: this.tables.length + 1, floor: 0, family: true, group, furn, seats, vase: [], pos: new THREE.Vector3(x, 0, z),
        approach: [new THREE.Vector3(x - 1.5, 0, z), new THREE.Vector3(x + 1.5, 0, z), new THREE.Vector3(x, 0, z + 2.05)] };
      this.dressTable(table);
      hit.userData.target = { type: 'table', table }; this.pickables.push(hit);
      this.tables.push(table);
    });
    return this.tables.length - had;
  }
  // table settings (tools/blender/make_decor2.py tt_1..3): every table gets the set of the tier bought
  setTableTier(n) { this.tableTier = n; for (const t of this.tables) this.applyTier(t); }
  applyTier(table) {
    if (table.tierObj) { table.group.remove(table.tierObj); table.tierObj = null; }
    if (table.family) return;                                  // the lounge table keeps its own runner, bread and jug
    const n = this.tableTier || 0, o = n ? getModel(`tt_${n}`) : null;
    if (o) {
      o.traverse(m => { if (m.isMesh) { m.receiveShadow = true; if (/^Accent/.test(m.material.name)) { m.material = m.material.clone(); m.material.color.set(this.accent); } } });
      table.group.add(o); table.tierObj = o;
    }
    for (const v of table.vase || []) v.visible = n < 2;      // the candle and flowers take the little vase's place
  }
  // outdoor seating: planters at both ends of the patio (the tables themselves are table slots 41 and 42)
  buildPatio() {
    if (this.patioParts) return;
    this.patioParts = [];
    for (const [x, z] of [[-7.0, 9.9], [7.0, 9.9]]) {
      const p = getModel('patio_planter'); if (!p) continue;
      p.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      p.position.set(x, 0, z); p.rotation.y = Math.PI / 2; this.scene.add(p); this.patioParts.push(p);
      this.grid.blockRect(x - 0.25, z - 0.7, x + 0.25, z + 0.7);
    }
  }
  // kitchen equipment (make_decor2.py kq_*): stands on the worktop beside its station
  placeEquipment(item) {
    this.equipment ??= {};
    if (this.equipment[item.id]) return this.equipment[item.id];
    const st = LAYOUT.stations.find(s => s.id === item.station), o = getModel('kq_' + item.id);
    if (!st || !o) return null;
    o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; if (/^Accent/.test(m.material.name)) { m.material = m.material.clone(); m.material.color.set(this.accent); } } });
    o.position.set(st.x + item.dx, 0.99, (st.z ?? LAYOUT.stationZ) - 0.22);
    this.scene.add(o); this.equipment[item.id] = o;
    return o;
  }

  // ---------------------------------------------------------------- input: what is under the pointer
  pick(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickables, false);
    if (hits.length) return hits[0].object.userData.target;
    const p = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p)) return { type: 'floor', point: p };
    return null;
  }

  // ---------------------------------------------------------------- camera
  // '3d'  : third person, the camera behind the chef. Drag to look around, pinch or wheel to zoom.
  // 'fp'  : first person, the camera in the chef's eyes. Drag to look around.
  // 'top' : the old angled overview (kept for testing).
  // `yaw` is the direction the camera looks along: the camera looks toward (-sin yaw, -cos yaw).
  updateCamera(dt, follow, scale = 1) {
    const sd = this.reno && this.reno.sides && this.reno.sides[0];
    const inAnnex = sd && follow.z > -2.5 && follow.z < 8.05 && ((sd[0] && follow.x >= 7.05 && follow.x < (this.lounge ? 21.8 : 14.9)) || (sd[1] && follow.x <= -7.05 && follow.x > -13.9));
    const inside = (Math.abs(follow.x) < 7.05 && follow.z > -8.05 && follow.z < 8.1) || inAnnex || follow.y > 0.5;
    this.playerInside = inside;
    this.followY = Math.max(0, follow.y);
    if (!this.stationFocus) this._lookNow = null;
    if (this.stationFocus) this.updateStationCamera(dt, this.stationFocus);
    else if (this.camMode === 'top') this.updateTopCamera(dt, follow);
    else if (this.camMode === 'fp') this.updateFirstPerson(dt, follow, scale);
    else this.updateOrbitCamera(dt, follow, inside);
    this.updateCutaway(dt, inside);
    // the sun's shadow box goes with the chef, so the whole town has shadows where you are
    if (this.sun) {
      const sx = Math.round(follow.x / 4) * 4, sz = Math.round(follow.z / 4) * 4;
      this.aimSun(sx, sz);
    }
  }

  // a fixed shot (while renaming): the camera glides there and looks at the sign
  updateCinematic(dt) {
    const c = this.cinematic; if (!c) { this._cineLook = null; return; }
    if (!this._cineLook) { this._cineLook = new THREE.Vector3(); this.camera.getWorldDirection(this._cineLook).multiplyScalar(5).add(this.camera.position); }
    const k = 1 - Math.exp(-dt * 4);
    this.camera.position.lerp(c.pos, k); this._cineLook.lerp(c.look, k); this.camera.lookAt(this._cineLook);
    for (const o of this.hideWhenInside || []) o.visible = true;
  }
  // behind the main menu: a slow drift along the street in front of the restaurant
  updateMenuCamera(dt) {
    const t = (this.menuTime = (this.menuTime || 0) + dt);
    if (this.camera.fov !== 50) { this.camera.fov = 50; this.camera.near = 0.2; this.camera.updateProjectionMatrix(); }
    const a = Math.sin(t * 0.05) * 0.75, portrait = this.camera.aspect < 1;
    const R = portrait ? 19 : 15, cx = portrait ? 0 : -3.5;
    this.camera.position.set(cx + Math.sin(a) * R, 3.4 + Math.sin(t * 0.07) * 0.5, 8.5 + Math.cos(a) * R);
    this.camera.lookAt(cx * 0.4 - 2.5 * (portrait ? 0 : 1), portrait ? 3.2 : 2.6, 7.0);
    for (const o of this.hideWhenInside || []) o.visible = true;
    for (const o of this.firstPersonOnly || []) o.visible = true;
    if (this.sun) this.aimSun(0, 8);
  }

  setDoorSign(open) {
    const d = this.doorSign; if (!d) return;
    doorSignTexture(open, d.tex);
    d.group.rotation.y = 0; d.swing = 1;          // a little swing when it is turned
  }
  // the drive-thru, made to the owner's blueprint: the lane goes ROUND the restaurant. Cars come off the road on the
  // right (x 24.1, past the family lounge's plot), drive up the right side to the menu board and speaker (1 ORDER), along the service alley behind
  // the restaurant to the PAY window in the kitchen's back wall (2 PAY), down the left side to the PICK UP window in
  // the left room's wall (3 PICK UP) and out onto the road on the left. The shops on the lots either side go.
  // Two drive-thru staff work it (services.js): a cashier at PAY and one who takes orders on the headset and hands
  // the food out at PICK UP. Blender: dt_lane, dt_paywin, dt_pickwin (make_drivethru.py), bld_back_drive.
  // Returns the hand-off point, the cars' path and where on it they stop.
  buildDriveThru(animate = false) {
    const S = this.scene, g = new THREE.Group(), V = THREE.Vector3;
    const RX = 24.1, BZ = -10.0, LX = -15.8, ROADZ = 14.3;
    // the two shops go (the camera may pass over the lots)
    for (const shop of [this.townRight, this.townLotLeft]) if (shop) shop.visible = false;
    const lots = TOWN ? [TOWN.lot_left, ...(TOWN.right || [])].filter(Boolean) : [];
    const isLot = b => lots.some(l => Math.abs(b[0] - l[0]) < 0.01 && Math.abs(b[1] - l[1]) < 0.01);
    this.walkSolids = (this.walkSolids || []).filter(b => !isLot(b));
    this.solids = (this.solids || []).filter(b => !isLot(b));
    // the back wall gets the PAY window (it still fades for the cutaway view)
    const back = this.bld.bld_back, nb = getModel('bld_back_drive') && getModelOwnMaterials('bld_back_drive');
    if (back && nb && !this.backDrive) {
      this.accentise(nb); this.recolor(nb); S.remove(back); S.add(nb); this.bld.bld_back = nb; this.backDrive = nb;
      const meshes = []; nb.traverse(m => { if (m.isMesh) { m.userData.baseOpacity = m.material.opacity; meshes.push(m); } });
      const fw = this.fadeWalls.find(w => w.name === 'bld_back'); if (fw) fw.meshes = meshes;
    }
    for (const n of ['dt_lane', 'dt_paywin', 'dt_pickwin']) {
      const m = getModel(n); if (!m) continue;
      texturize(m, { DtWood: { tex: 'kitchen_wood', tile: 0.9, color: '#c8a888' }, DtAsphalt: { tex: 'asphalt_02', tile: 4, color: '#8d9095' } });
      m.traverse(o => { if (o.isMesh) { o.castShadow = n !== 'dt_lane'; o.receiveShadow = true; } });
      this.accentise(m); g.add(m);
    }
    // the signs: DRIVE THRU on the height bar, the window names, MENU, the entry and exit posts
    const label = (text, w, h, px, py, pz, ry, big) => {
      const c = document.createElement('canvas'); c.width = 256; c.height = Math.max(32, Math.round(256 * h / w)); const k = c.getContext('2d');
      k.fillStyle = big ? '#b3261e' : '#fff8e8'; k.fillRect(0, 0, c.width, c.height);   // drive-thru red: readable whatever the restaurant's colour
      k.fillStyle = big ? '#fff' : '#2b2b2b';
      k.font = `bold ${Math.round(Math.min(c.height * 0.62, 2.6 * 256 / Math.max(4, text.length)))}px sans-serif`;
      k.textAlign = 'center'; k.textBaseline = 'middle'; k.fillText(text, 128, c.height / 2 + 2);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const s = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide })); s.position.set(px, py, pz); s.rotation.y = ry; g.add(s); return s;
    };
    label('DRIVE THRU', 2.6, 0.2, RX, 2.7, 7.82, 0, true);
    label('DRIVE THRU', 1.25, 0.36, RX + 1.9, 2.35, 8.64, 0, true);
    label('EXIT', 1.25, 0.36, LX - 1.9, 2.35, 8.64, 0, false);
    label('1 ORDER', 1.6, 0.3, RX - 1.75, 2.95, -4.0, Math.PI / 2, true);
    label('MENU', 1.5, 0.22, RX - 1.69, 2.42, -2.4, Math.PI / 2, false);
    label('2 PAY', 1.6, 0.3, 0, 2.62, -8.27, Math.PI, true);
    label('3 PICK UP', 1.6, 0.3, -14.17, 2.62, 1.7, -Math.PI / 2, true);
    S.add(g); this.driveThru = g;
    // walking: the lane on the right and the grass behind the lounge are open now. The left lot and the alley behind are
    // outside the grid: their shops' boxes are gone from walkSolids above.
    this.grid.clearRect(22.0, -8.5, 25.5, 8.6); this.grid.clearRect(15.5, -8.5, 22.0, -3.0);
    if (animate) for (const o of g.children) { o.scale.setScalar(0.01); this.growIn(o); }
    // the cars' path: the lane's corners, rounded
    const pts = [[60, ROADZ], [RX, ROADZ], [RX, BZ], [LX, BZ], [LX, ROADZ], [-60, ROADZ]].map(([x, z]) => new V(x, 0, z));
    const P = [pts[0]], r = 2.2;
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1], b = pts[i], c = pts[i + 1];
      const d1 = b.clone().sub(a).normalize(), d2 = c.clone().sub(b).normalize();
      const p1 = b.clone().addScaledVector(d1, -r), p2 = b.clone().addScaledVector(d2, r);
      for (let k = 0; k <= 8; k++) { const t = k / 8; P.push(p1.clone().lerp(b, t).lerp(b.clone().lerp(p2, t), t)); }
    }
    P.push(pts[pts.length - 1]);
    const along = p => { let s = 0, best = 1e9, at = 0; for (let i = 0; i < P.length - 1; i++) { const a = P[i], b = P[i + 1], L = a.distanceTo(b), ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / (L * L))), q = a.clone().addScaledVector(ab, t), d = q.distanceTo(p); if (d < best) { best = d; at = s + t * L; } s += L; } return at; };
    // the staff's places: the cashier inside the PAY window, the other at the PICK UP window with the headset
    const payAt = new V(0.3, 0, -7.25), pickAt = new V(-13.5, 0, 1.7), micAt = new V(-13.5, 0, 1.0);
    const mic = { pos: new V(-14.0, 1.3, 1.0), approach: [micAt], face: -Math.PI / 2 };
    const pay = { pos: new V(0, 1.2, -8.1), approach: [payAt], face: Math.PI };
    this.props.push({ type: 'driveMic', approach: mic.approach }, { type: 'drivePay', approach: pay.approach }, { type: 'driveWindow', approach: [pickAt] });
    return {
      pos: new V(-14.1, 0, 1.7), approach: [pickAt], face: -Math.PI / 2, mic, pay, path: P, ticketFrom: mic.pos,
      stops: [along(new V(RX, 0, -4.0)), along(new V(0, 0, BZ)), along(new V(LX, 0, 1.7))],
      shot: { pos: new V(4, 27, 29), look: new V(4, 0, -1) },
    };
  }  // the delivery shelf inside, right of the door, where finished delivery dishes are put for the rider
  // (Blender: dt_shelf in make_drivethru.py, insulated bags and an order tablet; boxes if the model is missing)
  buildDeliveryShelf(animate = false) {
    const S = this.scene, g = new THREE.Group(), x = 2.6, z = 7.65, acc = this.accentColor || '#c0392b';
    const add = (c, px, py, pz, sx, sy, sz) => { const o = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat(c)); o.position.set(px, py, pz); o.castShadow = true; g.add(o); return o; };
    const shelf = getModel('dt_shelf');
    if (shelf) { shelf.rotation.y = Math.PI; shelf.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); g.add(shelf); }
    else {
      add('#8a5a3b', 0, 0.5, 0, 1.1, 1.0, 0.45); add('#b07a4f', 0, 1.02, 0, 1.15, 0.04, 0.5);
      for (let i = 0; i < 3; i++) add(i % 2 ? '#f39c12' : '#d35400', -0.3 + i * 0.3, 1.16, 0, 0.24, 0.24, 0.24);   // delivery bags
    }
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x2 = c.getContext('2d');
    x2.fillStyle = acc; x2.fillRect(0, 0, 256, 64); x2.fillStyle = '#fff'; x2.font = 'bold 36px sans-serif'; x2.textAlign = 'center'; x2.fillText('DELIVERY', 128, 46);
    const stex = new THREE.CanvasTexture(c); stex.colorSpace = THREE.SRGBColorSpace;     // (without it the sign looked washed out)
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.2), new THREE.MeshBasicMaterial({ map: stex, side: THREE.DoubleSide }));
    sign.position.set(0, 1.62, shelf ? 0.16 : -0.05); sign.rotation.y = Math.PI; g.add(sign);
    g.position.set(x, 0, z); S.add(g); this.deliveryShelf = g;
    this.grid.blockRect(x - 0.55, z - 0.25, x + 0.55, z + 0.3);
    if (animate) { g.scale.setScalar(0.01); this.growIn(g); }
    const approach = [new THREE.Vector3(x, 0, z - 0.85)];
    this.props.push({ type: 'deliveryShelf', approach });
    return { pos: new THREE.Vector3(x, 0, z), approach, riderStop: new THREE.Vector3(2.5, 0, 14.0) };
  }
  // ---------------------------------------------------------------- the restaurant's look (5 designs; upgrades stay)
  designCount() { return DESIGNS.length; }
  designName() { return DESIGNS[this.design || 0].name; }
  applyDesign(i) {
    this.design = ((i % DESIGNS.length) + DESIGNS.length) % DESIGNS.length;
    const D = DESIGNS[this.design];
    for (const f of [this.diningFloor, ...(this.sideFloors || [])]) if (f) this.dressFloor(f);
    if (this.clothMat) this.clothMat.color.set(D.cloth);
    if (this.tableWoodMat) this.tableWoodMat.color.set(D.table);
    for (const t of this.tables || []) this.dressTable(t);
    // only the restaurant's own pieces (the town's shops have materials with the same names)
    for (const o of [...Object.values(this.bld || {}), ...(this.upper || [])]) if (o) this.recolor(o);
    this.buildDesignExterior();
  }
  // a dining floor in the current look: a Poly Haven texture (parquet, tiles, marble), or the drawn tiles
  dressFloor(f) {
    const D = DESIGNS[this.design || 0], m = f.material, t = D.floorTex && tex(D.floorTex);
    if (m.map && m.userData.drawn) m.map.dispose();
    if (t) { boxUV(f.geometry, D.floorTile || 2); m.map = t; m.userData.drawn = false; m.color.set(D.floorTint || '#ffffff'); }
    else { const d = tileTexture(...D.floor, 8); boxUV(f.geometry, 3.6); m.map = d; m.userData.drawn = true; m.color.set('#ffffff'); }
    m.needsUpdate = true;
  }
  // the building's materials (from Blender) by name: a colour, and a Poly Haven texture where the look has one
  recolor(root) {
    const D = DESIGNS[this.design || 0], T = D.tex || {};
    const r = (color, t) => ({ color, tex: t && t[0], tile: t && t[1] });
    texturize(root, {
      Plaster: r(D.wall, T.wall), Wainscot: r(D.panel, T.panel), Facade: r(D.facade, T.facade), UpperFacade: r(D.upper, T.upper || T.facade),
      UpperFloor: r(D.upFloor, T.upFloor), Ceiling: r(D.ceiling, T.ceiling), Roof: r(D.roof, T.roof), DarkWood: r(D.frame, T.frame),
      FacadeBase: r(D.base, T.base), AwningStripe: r(D.stripe), KitchenTile: r('#ffffff', ['floor_tiles_02', 0.5]),
      // the Blender furniture
      FtOak: r('#d9b48c', ['fine_grained_wood', 0.8]), FtOakDark: r('#c8a080', ['dark_wood', 0.8]), FtTeak: r('#e0b88a', ['kitchen_wood', 0.9]),
      FtTeakDark: r('#a88a6a', ['kitchen_wood', 0.9]), FtWalnut: r('#7a5444', ['dark_wood', 0.7]), FtLightOak: r('#f0d8b8', ['fine_grained_wood', 0.6]),
    });
  }
  // the outside of each look: things on the front of the restaurant (rebuilt when the look changes)
  //   Modern : dark wood slats beside the windows, a steel line under the roof, flat black planters
  //   Garden : planters with bushes and flowers along the front, ivy climbing the walls, a wooden arch over the door
  //   Diner  : a chrome band along the bottom, a pink neon line round the roof, a round "OPEN 24/7" style badge
  //   Royal  : columns either side of the door with gold tops, gold trim lines, lanterns on stands
  buildDesignExterior() {
    if (this.designExt) { this.scene.remove(this.designExt); this.designExt.traverse(m => { if (m.isMesh) m.geometry.dispose(); }); }
    const g = new THREE.Group(), id = DESIGNS[this.design || 0].name, z = 8.2;
    this.designExt = g; this.scene.add(g);
    if (!this.bld || !this.bld.bld_front) return;
    const top = this.reno && this.reno.floors ? (this.reno.floors + 1) * FH : FH + 3.0;
    this.buildRegion(top);
    const box = (c, x, y, zz, sx, sy, sz, o = {}) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat(c, o)); m.position.set(x, y, zz); m.castShadow = true; g.add(m); return m; };
    const cyl = (c, x, y, zz, r, h, o = {}, seg = 14) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat(c, o)); m.position.set(x, y, zz); m.castShadow = true; g.add(m); return m; };
    const ball = (c, x, y, zz, r, o = {}) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat(c, o)); m.position.set(x, y, zz); m.castShadow = true; g.add(m); return m; };
    if (id === 'Modern') {
      for (const x of [-6.6, -6.3, -1.65, 1.65, 6.3, 6.6]) box('#5a3b24', x, 1.3, z + 0.05, 0.14, 2.3, 0.06);
      box('#9aa4ab', 0, 2.98, z + 0.14, 14.6, 0.08, 0.1, {});
      for (const x of [-4.0, 4.0]) { box('#1f2529', x, 0.3, z + 0.55, 1.6, 0.6, 0.45); box('#3f7a3a', x, 0.66, z + 0.55, 1.5, 0.14, 0.38); }
    } else if (id === 'Garden') {
      const flow = ['#e84a5f', '#f6c90e', '#ffffff', '#c86dd7'];
      for (const x of [-4.0, 4.0]) {
        box('#7a5a3a', x, 0.25, z + 0.5, 3.2, 0.5, 0.5);
        for (let i = 0; i < 6; i++) ball('#4f8a3a', x - 1.25 + i * 0.5, 0.65, z + 0.5, 0.28);
        for (let i = 0; i < 9; i++) ball(flow[i % 4], x - 1.4 + i * 0.35, 0.85 + (i % 2) * 0.08, z + 0.62, 0.07);
      }
      for (const x of [-7.0, 7.0]) for (let i = 0; i < 14; i++) ball('#3f7a2f', x + (Math.sin(i * 2.3) * 0.25), 0.3 + i * 0.4, z + 0.1, 0.22 + (i % 3) * 0.05);   // ivy
      for (const x of [-1.38, 1.38]) box('#7a5a3a', x, 1.3, z + 0.9, 0.12, 2.6, 0.12);
      box('#7a5a3a', 0, 2.62, z + 0.9, 2.9, 0.12, 0.16);
      for (let i = 0; i < 9; i++) ball(i % 3 ? '#4f8a3a' : flow[i % 4], -1.36 + i * 0.34, 2.72, z + 0.9, 0.14);
    } else if (id === 'Diner') {
      box('#d7dde1', 0, 0.28, z + 0.06, 14.5, 0.12, 0.05, {});
      box('#d7dde1', 0, 0.08, z + 0.06, 14.5, 0.06, 0.05, {});
      const neon = { emissive: '#ff3d8b' };
      box('#ff7ab6', 0, top - 0.15, z + 0.2, 14.6, 0.07, 0.07, neon);
      for (const x of [-7.25, 7.25]) box('#ff7ab6', x, top / 2, z + 0.2, 0.07, top - 0.3, 0.07, neon);
      const c = document.createElement('canvas'); c.width = c.height = 128; const x2 = c.getContext('2d');
      x2.fillStyle = '#b23a48'; x2.beginPath(); x2.arc(64, 64, 62, 0, 6.3); x2.fill(); x2.strokeStyle = '#fff'; x2.lineWidth = 6; x2.beginPath(); x2.arc(64, 64, 52, 0, 6.3); x2.stroke();
      x2.fillStyle = '#fff'; x2.font = 'bold 30px sans-serif'; x2.textAlign = 'center'; x2.fillText('EAT', 64, 58); x2.font = 'bold 22px sans-serif'; x2.fillText('HERE', 64, 86);
      const badge = new THREE.Mesh(new THREE.CircleGeometry(0.55, 28), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true }));
      badge.position.set(-5.8, 3.9, z + 0.12); g.add(badge);
    } else if (id === 'Royal') {
      const gold = { emissive: '#3a2a00' };
      for (const x of [-1.75, 1.75]) {
        box('#efe6d4', x, 0.1, z + 0.45, 0.6, 0.2, 0.6); cyl('#f3ecdf', x, 1.2, z + 0.45, 0.2, 2.1, {}, 16);
        box('#d9b44a', x, 2.3, z + 0.45, 0.55, 0.14, 0.55, gold);
      }
      box('#d9b44a', 0, 0.55, z + 0.06, 14.5, 0.05, 0.04, gold); box('#d9b44a', 0, top - 0.25, z + 0.12, 14.6, 0.08, 0.06, gold);
      for (const x of [-6.4, 6.4]) {
        cyl('#2b2b2b', x, 1.0, z + 0.9, 0.04, 2.0); box('#2b2b2b', x, 2.05, z + 0.9, 0.3, 0.06, 0.3);
        box('#ffe7a0', x, 2.25, z + 0.9, 0.22, 0.3, 0.22, { emissive: '#ffcf60' }); box('#2b2b2b', x, 2.43, z + 0.9, 0.32, 0.06, 0.32);
      }
    }
  }
  // the region's pieces (see REGION_OF): rebuilt with the look, and when the building gets taller
  buildRegion(top) {
    for (const o of this.regionParts || []) this.scene.remove(o);
    this.hideWhenInside = (this.hideWhenInside || []).filter(o => !o.userData.region);
    this.regionParts = [];
    const r = this.region; if (!r || !hasModel(`rg_${r}_roof`)) return;
    const put = (name, x, y, z, ry = 0, hide = false) => {
      const g = getModel(name); if (!g) return null;
      texturize(g, REGION_TEX); this.accentise(g);
      g.position.set(x, y, z); g.rotation.y = ry; g.userData.region = true;
      g.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      this.scene.add(g); this.regionParts.push(g); if (hide) this.hideWhenInside.push(g);
      return g;
    };
    put(`rg_${r}_roof`, 0, top + (REGION_ROOF_LIFT[r] || 0), 0, 0, true);
    if (!(this.reno && this.reno.floors) && this.bld.upper) put(`rg_${r}_upper`, 0, 0, 0, 0, true);   // the original upper floor only
    put(`rg_${r}_band`, 0, 0, 0);
    REGION_SPOTS.corners.forEach(([x, z], i) => {
      put(`rg_${r}_corner`, x, 0, z, i ? -3 * Math.PI / 4 : 3 * Math.PI / 4);      // turned to face into the room
      this.grid.blockRect(x - 0.35, z - 0.35, x + 0.35, z + 0.35);
    });
    const w = REGION_SPOTS.wall; put(`rg_${r}_wall`, ...w.at, w.ry);
  }
  growIn(g) { (this.growing ??= []).push({ g, t: 0 }); }
  accentTo(g, color) { g.traverse(m => { if (m.isMesh && /^Accent/.test(m.material.name)) { m.material = m.material.clone(); m.material.color.set(color); } }); }
  // the star board by the door: the average, how many reviews, and what the last guest wrote
  setRating(avg, count, last) {
    const B = this.reviewBoard; if (!B) return;
    B.stars.forEach(({ s, h }, i) => {
      const full = count && avg >= i + 0.75, half = count && !full && avg >= i + 0.25;
      s.traverse(m => { if (m.isMesh) m.material = full ? B.gold : B.grey; }); h.visible = !!half;
    });
    const c = B.tex.image, x = c.getContext('2d'), W = c.width;
    x.fillStyle = '#23302b'; x.fillRect(0, 0, W, c.height);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#ffd45e';
    x.font = 'bold 150px Arial, sans-serif'; x.fillText(count ? avg.toFixed(1) : 'NEW', W / 2, 105);
    x.fillStyle = '#e9efe9'; x.font = 'bold 40px Arial, sans-serif';
    x.fillText(count ? `${count} review${count > 1 ? 's' : ''}` : 'No reviews yet', W / 2, 212);
    if (last) {
      x.fillStyle = '#b9c9bf'; x.font = 'italic 34px Georgia, serif';
      const lines = ['']; for (const w of `"${last.t}"`.split(' ')) { const t = lines[lines.length - 1] + (lines[lines.length - 1] ? ' ' : '') + w; if (x.measureText(t).width > W - 50 && lines[lines.length - 1]) lines.push(w); else lines[lines.length - 1] = t; }
      lines.slice(0, 3).forEach((l, i) => x.fillText(l, W / 2, 284 + i * 42));
      x.font = 'bold 30px Arial, sans-serif'; x.fillStyle = '#ffd45e'; x.fillText('- ' + last.n, W / 2, 292 + Math.min(3, lines.length) * 42);
    }
    B.tex.needsUpdate = true;
  }
  setHoursBoard(open, close) { if (this.hoursBoard) hoursTexture(open, close, this.hoursBoard.tex); }
  setName(name) {
    if (!this.signMat) return;
    const old = this.signMat.map;
    this.signMat.map = signTexture(name, this.cuisine.country + ' cuisine', this.accent); this.signMat.needsUpdate = true;
    if (old) old.dispose();
  }
  animateProps(dt) {
    const d = this.doorSign;
    if (d && d.swing > 0) { d.swing = Math.max(0, d.swing - dt * 0.8); d.group.rotation.z = Math.sin(d.swing * 14) * 0.18 * d.swing; }
    this.animateBuilds(dt);
    this.animateRenoBuild(dt);
    this.decorTime = (this.decorTime || 0) + dt;
    const lan = this.decor && this.decor.lanterns; if (lan && !lan.building) lan.obj.rotation.z = Math.sin(this.decorTime * 0.9) * 0.012;
  }

  // ---------------------------------------------------------------- renovation (Blender pieces, tools/blender/make_decor.py)
  // put a piece in its place; animate = the builders put it up (scaffolding, hammer, dust, then it pops in)
  // where a piece goes now: the painting's wall opens into the left room when that is built, so it moves to the
  // left room's back wall then (it used to hang in mid air in the opening)
  decorSpot(id) {
    if (id === 'painting' && this.reno && this.reno.sides[0][1]) return DECOR_SPOTS.paintingLeftRoom;
    return DECOR_SPOTS[id];
  }
  placeDecor(id, animate = false, seconds = 3) {
    const spot = this.decorSpot(id); if (!spot || (this.decor && this.decor[id])) return null;
    this.decor ??= {};
    // the regional pieces take the model of the country's region; the door piece is a pair
    const name = RG_PART[id] ? `dec_rg_${this.region || 'europe'}_${RG_PART[id]}` : 'dec_' + id;
    let obj;
    if (spot.pair) {
      obj = new THREE.Group();
      for (const [px, pz] of spot.pair) { const p = getModel(name); if (!p) return null; p.position.set(px, 0, pz); obj.add(p); }
    } else obj = getModel(name);
    if (!obj) return null;
    obj.traverse(m => { if (m.isMesh) { m.castShadow = !spot.flat; m.receiveShadow = true; if (/^Accent/.test(m.material.name)) { m.material = m.material.clone(); m.material.color.set(this.accent); } } });
    obj.position.set(...spot.at); obj.rotation.y = spot.ry || 0; if (spot.scale) obj.scale.setScalar(spot.scale);
    this.scene.add(obj);
    if (spot.block) this.grid.blockRect(...spot.block);
    if (spot.block2) this.grid.blockRect(...spot.block2);
    const d = this.decor[id] = { obj, spot, building: null };
    if (animate) this.startBuild(d, seconds);
    return d;
  }
  startBuild(d, seconds) {
    const sc = getModel('dec_scaffold'), hammer = getModel('dec_hammer');
    const [x, y, z] = d.spot.at, ry = d.spot.ry || 0;
    const fx = d.spot.wall ? x + Math.sin(ry) * 0.7 : x, fz = d.spot.wall ? z + Math.cos(ry) * 0.7 : z;   // in front of a wall piece
    if (sc) { sc.position.set(fx, 0, fz); sc.rotation.y = ry; sc.scale.setScalar(d.spot.small ? 0.7 : 1); this.scene.add(sc); }
    if (hammer) { hammer.position.set(fx, Math.min(2.0, Math.max(1.3, y + 0.3)), fz); hammer.rotation.y = ry; hammer.scale.setScalar(2.2); this.scene.add(hammer); }
    d.obj.visible = false;
    d.building = { t: 0, len: seconds, sc, hammer, base: d.obj.scale.clone(), dust: 0 };
  }
  animateBuilds(dt) {
    if (!this.decor) return;
    for (const d of Object.values(this.decor)) {
      const b = d.building; if (!b) continue;
      b.t += dt; const k = b.t / b.len;
      if (b.sc) { const rise = Math.min(1, b.t / 0.4); b.sc.position.y = (rise - 1) * 2.5; }       // the scaffolding rises up out of the floor
      if (b.hammer) b.hammer.rotation.x = -Math.abs(Math.sin(b.t * 9)) * 1.1;
      b.dust -= dt;
      if (b.dust <= 0 && k < 0.85) { b.dust = 0.12; const p = d.obj.position.clone(); p.y = Math.max(0.2, p.y - 0.2); p.x += (Math.random() - 0.5) * 1.2; p.z += (Math.random() - 0.5) * 1.2; this.puff(p, Math.random() < 0.3 ? '#ffd27a' : '#d8cbb6', 0.5, 0.2); }
      if (k >= 0.75 && !d.obj.visible) d.obj.visible = true;
      if (d.obj.visible) {                       // pop in: grows past full size and settles
        const p = Math.min(1, (k - 0.75) / 0.25), c = 1.7, s = 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2;   // ease-out-back
        d.obj.scale.copy(b.base).multiplyScalar(Math.max(0.01, s));
      }
      if (b.sc && k > 0.75) b.sc.position.y = -((k - 0.75) / 0.25) * 2.6;                    // the scaffolding goes down through the floor
      if (k >= 1) {
        d.obj.scale.copy(b.base);
        for (const o of [b.sc, b.hammer]) if (o) this.scene.remove(o);
        for (let i = 0; i < 10; i++) { const p = d.obj.position.clone(); p.x += (Math.random() - 0.5) * 1.4; p.y = Math.max(0.3, p.y) + Math.random() * 0.6; p.z += (Math.random() - 0.5) * 1.4; this.puff(p, '#fff2a8', 0.9, 0.35); }
        d.building = null;
      }
    }
  }
  // ---------------------------------------------------------------- bigger restaurant and upper floors
  // annex: the shop next door becomes a second dining room. floors: how many floors above the ground floor (0-2).
  // the bigger restaurant, as far as `want` says: want.sides[level] = [right, left] (level 0 = ground, 1 = floor 2,
  // 2 = floor 3) and want.floors (0-2). Only what is not built yet is added, in the order a player buys it.
  applyRenovation(want) {
    const R = this.reno;
    for (let side = 0; side < 2; side++) if (want.sides[0][side]) this.buildSide(0, side);
    for (let k = 1; k <= want.floors; k++) {
      if (k > R.floors) this.buildFloor(k);
      for (let side = 0; side < 2; side++) if (want.sides[k] && want.sides[k][side]) this.buildSide(k, side);
    }
    this.buildDesignExterior();   // the neon or gold line under the roof follows the new height
  }
  renoPut(name, x = 0, y = 0, z = 0, ry = 0) {
    const g = getModel(name); if (!g) return null;
    this.accentise(g); g.position.set(x, y, z); g.rotation.y = ry;
    g.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    this.scene.add(g); this.upper.push(g); this.recolor(g); return g;
  }
  // a whole new floor of the restaurant (k = 1 is floor 2), with its stairs
  buildFloor(k) {
    const S = this.scene, R = this.reno, put = this.renoPut.bind(this);
    const y = k * FH, below = flightOf(k - 1);
    if (k === 1) {                                         // the first stairs: brick up the window behind them, cut the ceiling
      // (taken out of the lists that switch them on every frame, then removed)
      for (const o of [this.bld.upper, this.bld.ceiling]) if (o) {
        this.hideWhenInside = this.hideWhenInside.filter(x => x !== o); this.firstPersonOnly = this.firstPersonOnly.filter(x => x !== o); S.remove(o);
      }
      R.floors = Math.max(R.floors, 1); if (!R.sides[0][1]) this.setSideWall(1);
      this.groundCeil = put('bld_ceiling_hole');
      put('up_signframe', 0, y, 0);
    }
    // the floor below now has stairs going up: its ceiling gets the hole
    if (k > 1 && this.upCeil && this.upCeil[k - 1]) { S.remove(this.upCeil[k - 1]); this.upCeil[k - 1] = put(below.lane ? 'up_ceiling_b' : 'up_ceiling_a', 0, (k - 1) * FH, 0); }
    put('up_wall_front', 0, y, 0); put('up_wall_back', 0, y, 0);
    (this.upSideWall ??= [])[k] = [put('up_wall_right', 0, y, 0), put('up_wall_left', 0, y, 0)];
    put(below.lane ? 'up_slab_b' : 'up_slab_a', 0, y, 0);
    (this.upCeil ??= [])[k] = put('up_ceiling', 0, y, 0);
    put('stair_flight', below.x, (k - 1) * FH, below.zb, below.lane ? Math.PI : 0);
    put('stair_guard', below.x, y, below.zb, below.lane ? Math.PI : 0);
    if (this.roof) S.remove(this.roof);
    this.roof = put('up_roof', 0, y + 2.9, 0);
    // walking: only inside the walls (the side rooms open up when they are built), and the stair hole
    const G = new Grid();
    G.blockRect(-14.5, -8.5, -6.9, 12.5); G.blockRect(6.9, -8.5, 25.5, 12.5);
    G.blockRect(-7.5, -8.5, 7.5, -7.9); G.blockRect(-7.5, 7.9, 7.5, 12.5);
    this.blockFlight(G, below);
    this.grids[k] = G;
    this.blockFlight(this.grids[k - 1], below);
    const rest = this.solids.find(b => b[0] === -7.15 && b[2] === 7.15);
    if (rest) rest[4] = Math.max(rest[4], y + 3.6);
    R.floors = k;
  }
  // a room beside the restaurant on one level (side 0 = right, 1 = left), joined through a wide opening
  buildSide(k, side) {
    const S = this.scene, R = this.reno, D = SIDES[side], put = this.renoPut.bind(this);
    if (R.sides[k][side] || (k > 0 && k > R.floors)) return;
    const y = k * FH, G = this.grids[k];
    if (k === 0) {
      // the wall gets its opening; the shop next door goes, its room and ceiling come in, with the shop's top storey
      R.sides[0][side] = true; this.setSideWall(side);
      const pd = side === 1 && this.decor && this.decor.painting;     // the painting moves off the wall that opens
      if (pd) { const sp = DECOR_SPOTS.paintingLeftRoom; pd.obj.position.set(...sp.at); pd.obj.rotation.y = sp.ry; pd.spot = sp; }
      for (const n of D.ground) { const m = put(n); if (n === 'ann_walls') this.annexWalls = m; }
      (this.sideCap ??= [])[side] = put(D.cap);
      const tex = tileTexture('#d9c3a0', '#cbb18a', 8); tex.repeat.set(D.w / 3.9, 2.75);
      const fl = new THREE.Mesh(new THREE.PlaneGeometry(D.w, 10.7), new THREE.MeshLambertMaterial({ map: tex }));
      fl.rotation.x = -Math.PI / 2; fl.position.set(D.cx, 0.005, 2.75); fl.receiveShadow = true; S.add(fl); this.sideFloors.push(fl);
      const ds = DESIGNS[this.design || 0]; if (this.design) { const t2 = tileTexture(...ds.floor, 8); t2.repeat.copy(tex.repeat); fl.material.map = t2; } this.dressFloor(fl);
      const shop = side ? this.nextdoorLeft : this.nextdoor; if (shop) shop.visible = false;
      const nd = TOWN && (side ? TOWN.nextdoor_left : TOWN.nextdoor);
      if (nd) this.walkSolids = (this.walkSolids || TOWN.solids).filter(b => !(Math.abs(b[0] - nd[0]) < 0.01 && Math.abs(b[1] - nd[1]) < 0.01));
    } else {
      // upper storey: the restaurant's side wall on this floor opens; the side room gets a storey, a floor and a ceiling
      const old = this.upSideWall && this.upSideWall[k] && this.upSideWall[k][side];
      if (old) S.remove(old);
      this.upSideWall[k][side] = put(side ? 'up_wall_left_open' : 'up_wall_right_open', 0, y, 0);
      if (k === 1 && this.sideCap && this.sideCap[side]) { S.remove(this.sideCap[side]); this.sideCap[side] = null; }
      put(D.storey, 0, y, 0); put(D.slab, 0, y, 0); put(D.ceil, 0, y, 0);
      (this.sideRoof ??= [])[side] && S.remove(this.sideRoof[side]);
      this.sideRoof[side] = put(D.roof, 0, y + 2.9, 0);
      // the camera must not pass through the side room's walls from outside, however tall it is now
      const nd = TOWN && (side ? TOWN.nextdoor_left : TOWN.nextdoor);
      const sol = nd && this.solids.find(b => Math.abs(b[0] - nd[0]) < 0.01 && Math.abs(b[1] - nd[1]) < 0.01);
      if (sol) sol[4] = Math.max(sol[4], y + 3.4);
    }
    // walking: through the opening and into the room; its outer walls stay solid
    const [z0, z1] = D.op, [rx0, rz0, rx1, rz1] = D.room;
    G.clearRect(side ? -7.5 : 6.9, z0, side ? -6.9 : 7.5, z1);
    G.clearRect(rx0, rz0, rx1, rz1);
    R.sides[k][side] = true;
  }
  blockFlight(G, fl) { G.blockRect(fl.x - STAIRS.half, STAIRS.z0, fl.x + STAIRS.half, STAIRS.z1); }
  // the flight a person at (x, z) on `floor` is on (or would step onto), or null
  flightAt(x, z, floor) {
    const S = STAIRS;
    for (const f of [floor, floor - 1]) {
      if (f < 0 || f >= this.reno.floors) continue;
      const fl = flightOf(f);
      if (Math.abs(x - fl.x) <= S.half && z >= S.z0 - 0.02 && z <= S.z1 + 0.02) return fl;
    }
    return null;
  }

  // ---------------------------------------------------------------- tickets on the stand, and things flying through the air
  ticketMesh(order, w = 0.14) {
    const tex = ticketTexture(order), m = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
    const o = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 1.45), m);
    o.userData.dispose = () => { tex.dispose(); m.dispose(); o.geometry.dispose(); };
    o.userData.net = ['ticket', orderLite(order), w];
    return o;
  }
  // the tickets waiting on the stand, oldest on the left
  // the bigger kitchen: the counter moves forward, a new floor and tiled walls, brighter lights and an island with
  // a second prep table and a second stove. Returns the island station defs (the game makes stations of them).
  // tier 1 the bigger kitchen, 2 a second island with a fryer and a grill, 3 the chef's kitchen (faster cooking:
  // the game does that; here, a copper hood rail, herbs and brighter light). Builds the tiers not built yet.
  applyKitchen(tier = 1) {
    const out = [];
    for (let t = (this.kitchenTier || 0) + 1; t <= tier; t++) out.push(...this.kitchenStep(t));
    return out;
  }
  kitchenStep(t) {
    this.kitchenTier = t;
    const S = this.scene, G = this.grid, B = new THREE.BoxGeometry(1, 1, 1);
    const add = (geo, m, x, y, z, sx = 1, sy = 1, sz = 1, shadow = true) => {
      const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz);
      o.castShadow = shadow; o.receiveShadow = true; S.add(o); this.kitchenExtra.push(o); return o;
    };
    if (t === 1) return this.kitchenTier1(add, B);
    if (t === 4 || t === 5) return this.kitchenExt(t - 4, add, B);
    if (t === 2) {
      const isl = KITCHEN_BIG.island2;
      add(B, mat('#5d6a70'), (isl[0].x + isl[1].x) / 2, 0.45, -4.8, isl[1].x - isl[0].x + 1.9, 0.9, 0.9);
      for (const st of isl) this.buildStation(st, add, B);
      G.blockRect(isl[0].x - 0.95, -5.3, isl[1].x + 0.95, -4.2);
      return isl;
    }
    // t === 3, the master chef's kitchen, made like a real one (tools/blender/make_masterkitchen.py): an extraction
    // hood over the stations, a pot rack over the islands, a tall fridge and shelves, knives, rubber mats and drains
    if (getModel('mk_hood')) {
      for (const n of ['mk_hood', 'mk_rack', 'mk_left', 'mk_right', 'mk_floor']) {
        const m = getModel(n); if (!m) continue;
        texturize(m, { MkWood: { tex: 'kitchen_wood', tile: 0.6, color: '#d8b898' } });
        m.traverse(o => { if (o.isMesh) { o.castShadow = n !== 'mk_floor'; o.receiveShadow = true; } });
        S.add(m); this.kitchenExtra.push(m);
      }
      G.blockRect(-6.95, -4.6, -6.2, -3.3);                  // the fridge (forward of the doorway to the left extension)
      for (const x of [-5.8, -5.5, -5.2]) {
        add(new THREE.CylinderGeometry(0.09, 0.07, 0.14, 10), mat('#a0522d'), x, 1.13, LAYOUT.counterZ, 1, 1, 1, false);
        add(new THREE.SphereGeometry(0.11, 8, 6), mat('#3f8f3a'), x, 1.27, LAYOUT.counterZ, 1, 1, 1, false);
      }
      for (const x of [-3.5, 0, 3.5]) {
        const l = new THREE.PointLight('#fff4dc', 3.5, 7, 1.6); l.position.set(x, 2.2, -6.8); S.add(l); this.kitchenExtra.push(l);
      }
      return [];
    }
    // no model file: a copper rail with hanging pans over the islands, pots of herbs, and two more lights
    const copper = mat('#b87333', { metalness: 0.6, roughness: 0.35 });
    add(new THREE.CylinderGeometry(0.025, 0.025, 10, 8), copper, 0.6, 2.35, -4.8, 1, 1, 1, false).rotation.z = Math.PI / 2;
    for (let i = 0; i < 8; i++) {
      const x = -4.0 + i * 1.3;
      add(new THREE.CylinderGeometry(0.006, 0.006, 0.3, 4), mat('#333'), x, 2.2, -4.8, 1, 1, 1, false);
      add(new THREE.CylinderGeometry(0.16, 0.13, 0.08, 14), copper, x, 2.02, -4.8, 1, 1, 1, false);
    }
    for (const x of [-5.8, -5.5, -5.2]) {
      add(new THREE.CylinderGeometry(0.09, 0.07, 0.14, 10), mat('#a0522d'), x, 1.13, LAYOUT.counterZ, 1, 1, 1, false);
      add(new THREE.SphereGeometry(0.11, 8, 6), mat('#3f8f3a'), x, 1.27, LAYOUT.counterZ, 1, 1, 1, false);
    }
    for (const x of [-2.0, 3.6]) {
      const l = new THREE.PointLight('#fff4dc', 4, 7, 1.6); l.position.set(x, 2.3, -5.0); S.add(l); this.kitchenExtra.push(l);
    }
    return [];
  }
  // a kitchen extension (side 0 right, 1 left): its room, a doorway from the kitchen, a tiled floor, three stations
  kitchenExt(side, add, B) {
    const D = KITCHEN_EXT[side], G = this.grid, S = this.scene;
    (this.kext ??= [false, false])[side] = true;
    this.setSideWall(side);
    this.renoPut(D.model);
    const roof = this.renoPut(D.model + '_roof'); if (roof) this.hideWhenInside.push(roof);    // like the upper floor: hidden while the camera looks in from above
    const w = D.x1 - D.x0 - 0.2, ft = tileTexture('#f4f4f0', '#2f3a40', 8); ft.repeat.set(w / 4, 5.3 / 4);
    add(new THREE.PlaneGeometry(w, 5.3), new THREE.MeshLambertMaterial({ map: ft }), (D.x0 + D.x1) / 2, 0.008, -5.35, 1, 1, 1, false).rotation.x = -Math.PI / 2;
    G.clearRect(Math.min(D.x0, D.x1) + 0.3, -7.9, Math.max(D.x0, D.x1) - 0.3, -3.0);
    G.clearRect(D.door[0], -6.6, D.door[1], -5.2);
    for (const st of D.stations) this.buildStation(st, add, B);
    const l = new THREE.PointLight('#fff1cf', 5, 9, 1.6); l.position.set((D.x0 + D.x1) / 2, 2.4, -5.4); S.add(l); this.kitchenExtra.push(l);
    return D.stations;
  }
  // the restaurant's side wall on the ground floor: plain, with stairs behind (left), open to the side room, and with
  // a doorway into the kitchen extension (the "_k" walls in make_building.py)
  sideWallName(side) {
    const R = this.reno, k = this.kext && this.kext[side] ? '_k' : '';
    if (side === 0) return (R.sides[0][0] ? 'bld_right_open' : 'bld_right') + k;
    return (R.sides[0][1] ? 'bld_left_open' : R.floors > 0 ? 'bld_left_closed' : 'bld_left') + k;
  }
  setSideWall(side) {
    const name = this.sideWallName(side);
    this.sideWall ??= [this.bld.bld_right || null, this.bld.bld_left || null];
    const cur = this.sideWall[side];
    if (cur && cur.userData.wallName === name) return;
    if (!getModel(name)) return;
    if (cur) this.scene.remove(cur);
    const g = this.renoPut(name); g.userData.wallName = name; this.sideWall[side] = g;
  }
  kitchenTier1(add, B) {
    this.kitchenBig = true;
    const S = this.scene, G = this.grid, L = LAYOUT, dz = KITCHEN_BIG.grow;
    // the counter, pass, heat lamps and ticket stand move forward together
    G.clearRect(L.counterFromX, L.counterZ - 0.4, L.counterToX, L.counterZ + 0.4);
    L.counterZ += dz; L.ticketStand.z += dz;
    this.counterGroup.position.z += dz;
    G.blockRect(L.counterFromX, L.counterZ - 0.4, L.counterToX, L.counterZ + 0.4);
    for (const v of [this.pass.pos, this.pass.approachKitchen, this.pass.approachDining, this.ticketStand.pos, this.ticketStand.approachKitchen, this.ticketStand.approachDining]) v.z += dz;
    for (const h of this.ticketStand.hung) h.mesh.position.z += dz;
    // a new floor: big black and white kitchen tiles, up to the counter's new place
    const fz0 = -8, fz1 = L.counterZ + 0.4, ft = tileTexture('#f4f4f0', '#2f3a40', 8); ft.repeat.set(3.5, (fz1 - fz0) / 4);
    add(new THREE.PlaneGeometry(14, fz1 - fz0), new THREE.MeshLambertMaterial({ map: ft }), 0, 0.008, (fz0 + fz1) / 2, 1, 1, 1, false).rotation.x = -Math.PI / 2;
    // white tiles on the back wall behind the stations, with a coloured band
    const wt = tileTexture('#ffffff', '#e3ecef', 16); wt.repeat.set(7, 1);
    wt.repeat.set(3, 1);
    for (const s of [-1, 1]) {           // two halves: the middle of the wall is kept for the drive-thru PAY window
      add(new THREE.PlaneGeometry(5.9, 1.0), new THREE.MeshLambertMaterial({ map: wt }), s * 3.95, 1.45, -7.96, 1, 1, 1, false);
      add(B, mat(this.accentColor || '#c0392b'), s * 3.95, 1.97, -7.95, 5.9, 0.06, 0.02, false);
    }
    // brighter lights: three hanging lamps over the island and the stations
    for (const x of [-3.6, 0.1, 3.4]) {
      add(new THREE.CylinderGeometry(0.01, 0.01, 0.6, 6), mat('#333'), x, 2.6, -5.6, 1, 1, 1, false);
      add(new THREE.CylinderGeometry(0.12, 0.3, 0.22, 16, 1, true), mat('#2f3a40', { side: THREE.DoubleSide }), x, 2.25, -5.6, 1, 1, 1, false);
      add(new THREE.SphereGeometry(0.09, 10, 8), mat('#fff6d8', { emissive: '#ffe9a8' }), x, 2.18, -5.6, 1, 1, 1, false);
    }
    const lamp = new THREE.PointLight('#fff1cf', 6, 9, 1.6); lamp.position.set(0, 2.4, -5.4); S.add(lamp); this.kitchenExtra.push(lamp);
    // the island: a long worktop with the second prep table and the second stove on it
    add(B, mat('#5d6a70'), (KITCHEN_BIG.island[0].x + KITCHEN_BIG.island[1].x) / 2, 0.45, -4.75 - 0.05, 5.6, 0.9, 0.9);
    for (const st of KITCHEN_BIG.island) this.buildStation(st, add, B);
    G.blockRect(-4.6, -5.3, 1.1, -4.2);
    return KITCHEN_BIG.island;
  }

  hangTickets(orders) {
    const T = this.ticketStand; if (!T) return;
    const want = orders.slice(0, 6);
    for (const h of T.hung.filter(h => !want.includes(h.order))) { this.scene.remove(h.mesh); h.mesh.userData.dispose(); }
    T.hung = T.hung.filter(h => want.includes(h.order));
    want.forEach((o, i) => {
      let h = T.hung.find(x => x.order === o);
      if (!h) { h = { order: o, mesh: this.ticketMesh(o) }; this.scene.add(h.mesh); T.hung.push(h); }
      h.mesh.position.set(T.pos.x - 0.45 + i * 0.18, T.pos.y + 0.4, T.pos.z);
      h.mesh.rotation.set(0, 0, (i % 2 ? 1 : -1) * 0.04);
    });
  }
  // an object glides from one point to another along an arc, then onDone (or it is removed)
  fly(mesh, from, to, dur = 0.8, arc = 0.6, onDone = null, spin = 0) {
    mesh.position.copy(from); if (!mesh.parent) this.scene.add(mesh);
    this.flyers.push({ mesh, from: from.clone(), to: to.clone(), t: 0, dur, arc, onDone, spin });
  }
  updateFlyers(dt) {
    for (const f of this.flyers) {
      f.t += dt; const k = Math.min(1, f.t / f.dur), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      f.mesh.position.lerpVectors(f.from, f.to, e); f.mesh.position.y += Math.sin(k * Math.PI) * f.arc;
      if (f.spin) f.mesh.rotation.y += f.spin * dt;
      if (k >= 1) { f.done = true; if (f.onDone) f.onDone(f.mesh); else { this.scene.remove(f.mesh); f.mesh.userData.dispose?.(); } }
    }
    this.flyers = this.flyers.filter(f => !f.done);
  }

  // building work on the outside: scaffolding rises along the front, hammers work, dust flies; at 70% the new part
  // appears (onRaise), then the scaffolding sinks away. Returns the camera shot to watch it from.
  startRenoBuild(id, seconds, onRaise) {
    if (/^kitchen/.test(id)) {   // inside: scaffolding and hammers in the kitchen, watched from the dining room
      const ext = id === 'kitchen4' ? 0 : id === 'kitchen5' ? 1 : null;      // the extensions are built beside the kitchen
      const parts = [], hammers = [], z = ext == null ? -4.9 : -5.6, X = ext == null ? [-4.6, -1.3, 2.0] : ext ? [-12.6, -10.4, -8.2] : [9.0, 11.2, 13.4];
      for (const x of X) {
        const sc = getModel('dec_scaffold'); if (!sc) continue;
        sc.position.set(x, -2.5, z); sc.scale.set(1.0, 0.95, 0.7); this.scene.add(sc); parts.push({ o: sc, y: 0, delay: Math.random() * 0.3 });
      }
      for (let i = 0; i < 3; i++) {
        const h = getModel('dec_hammer'); if (!h) continue;
        h.scale.setScalar(2.2); h.position.set(X[i] + 0.9, 1.4, z + 0.7); this.scene.add(h); hammers.push(h);
      }
      this.renoBuild = { t: 0, len: seconds, parts, hammers, onRaise, raised: false, cx: X[1], z: z + 0.9, top: 2.4, k: 0 };
      if (ext != null) { const cx = X[1]; return { pos: new THREE.Vector3(cx + (ext ? 5 : -5), 11, 5), look: new THREE.Vector3(cx, 0.5, -5.4) }; }
      return { pos: new THREE.Vector3(3.4, 2.45, 2.6), look: new THREE.Vector3(-1.0, 0.9, -5.2) };
    }
    const { level: k, side } = renoTarget(id), D = id === 'lounge' ? { s: 1, cx: 18.5, scaff: [16.8, 20.2] } : side == null ? null : SIDES[side];
    const xs = D ? D.scaff : [-4.9, -1.2, 2.5, 6.1];
    const z = 9.95;                                           // just in front of the awnings
    const levels = Math.max(2, Math.ceil((k + 1) * FH / 2.4));
    const parts = [];
    for (const x of xs) for (let l = 0; l < levels; l++) {
      const sc = getModel('dec_scaffold'); if (!sc) continue;
      sc.position.set(x, -2.5, z); sc.scale.set(1.0, 1.0, 0.7); this.scene.add(sc);
      parts.push({ o: sc, y: l * 2.4, delay: l * 0.25 + Math.random() * 0.15 });
    }
    const hammers = [];
    for (let i = 0; i < 3; i++) {
      const h = getModel('dec_hammer'); if (!h) continue;
      h.scale.setScalar(2.4); this.scene.add(h);
      const x = xs[i % xs.length] + (i - 1) * 0.4, y = Math.min(levels, 1 + i) * 2.4 - 1.1;
      h.position.set(x, y, z + 0.6); hammers.push(h);
    }
    const cx = D ? D.cx : 0.6, top = (k + 1) * FH;
    this.renoBuild = { t: 0, len: seconds, parts, hammers, onRaise, raised: false, cx, z, top, k: D ? 0 : k };
    // watched from the road in front (the far side of the road has shops in the way)
    return { pos: new THREE.Vector3(cx + (D ? -2.5 * D.s : 3.5), Math.max(3.4, top * 0.8), 17.5), look: new THREE.Vector3(cx, Math.max(1.6, top * 0.55), 7.6) };
  }
  animateRenoBuild(dt) {
    const b = this.renoBuild; if (!b) return;
    b.t += dt; const k = b.t / b.len;
    for (const p of b.parts) {
      const rise = THREE.MathUtils.clamp((b.t - p.delay) / 0.5, 0, 1), sink = k > 0.8 ? (k - 0.8) / 0.2 : 0;
      p.o.position.y = p.y - (1 - rise) * 2.6 - sink * (p.y + 2.7);
    }
    b.hammers.forEach((h, i) => { h.rotation.x = -Math.abs(Math.sin(b.t * 8 + i)) * 1.1; h.visible = k < 0.8; });
    if (k < 0.8 && Math.random() < dt * 22) {
      const p = new THREE.Vector3(b.cx + (Math.random() - 0.5) * (b.k ? 12 : 7), Math.random() * b.top, b.z - 0.6);
      this.puff(p, Math.random() < 0.3 ? '#ffd27a' : '#d8cbb6', 0.6, 0.22);
    }
    if (!b.raised && k >= 0.7) {
      b.raised = true; b.onRaise();
      for (let i = 0; i < 24; i++) this.puff(new THREE.Vector3(b.cx + (Math.random() - 0.5) * 10, Math.random() * b.top + 0.5, b.z - 0.4), '#fff2a8', 1.0, 0.3);
    }
    if (k >= 1) {
      for (const p of b.parts) this.scene.remove(p.o);
      for (const h of b.hammers) this.scene.remove(h);
      this.renoBuild = null;
    }
  }

  // where the camera watches a build from
  decorShot(id) {
    const s = this.decorSpot(id); if (!s) return null;
    const [x, y, z] = s.at, look = new THREE.Vector3(x, Math.max(0.6, Math.min(2.2, y + (s.lookUp || 0))), z);
    const pos = new THREE.Vector3(...(s.cam || [x, 2.1, z + 3.5]));
    return { pos, look };
  }

  onRoad(x, z) {
    const T = this.town; if (!T) return false;
    let road = T.road;
    if (!road) { const w = T.walk, o = w.map((v, i) => v + (i < 2 ? 3.0 : -3.0)); road = [o.map((v, i) => v + (i < 2 ? 8 : -8)), o]; }
    const [k, r] = road;
    const inR = x > r[0] && x < r[2] && z > r[1] && z < r[3], inK = x > k[0] && x < k[2] && z > k[1] && z < k[3];
    return inR && !inK;
  }

  // can a person stand here? Inside and just in front of the restaurant: the path grid. Out in the town: the town's boxes.
  walkable(x, z, floor = 0) {
    if (floor > 0) { const U = this.grids[floor]; return !!U && U.walkable(x, z); }      // upper floors: only inside
    const G = this.grid, T = this.town, r = 0.3;
    const inGrid = x >= G.x0 && x < G.x0 + G.w * G.cell && z >= G.z0 && z < G.z0 + G.h * G.cell;
    if (inGrid && !G.walkable(x, z)) return false;
    if (!T) return inGrid;
    const w = T.walk;
    if (x < w[0] + r || x > w[2] - r || z < w[1] + r || z > w[3] - r) return false;
    for (const b of this.walkSolids || T.solids) if (x > b[0] - r && x < b[2] + r && z > b[1] - r && z < b[3] + r) return false;
    return true;
  }

  updateOrbitCamera(dt, follow, inside) {
    const portrait = this.camera.aspect < 1;
    // a wider lens indoors, where the camera has to stay close to the chef
    const fov = inside ? 64 : 55;
    if (Math.abs(this.camera.fov - fov) > 0.05 || this.camera.near !== 0.15) {
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 4); if (Math.abs(this.camera.fov - fov) < 0.1) this.camera.fov = fov;
      this.camera.near = 0.15; this.camera.updateProjectionMatrix();
    }
    this.yaw ??= 0; this.pitch ??= 0.42;
    this.pitch = THREE.MathUtils.clamp(this.pitch, 0.05, 1.2);
    // while walking forward and not dragging, the camera slowly swings in behind the chef
    const fh = this.followHint;
    if (fh && fh.forward && performance.now() - (this.lastDrag || 0) > 1200) {
      let d = (fh.face + Math.PI) - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, dt * (this.camSwing ?? 1.6));
    }
    this.camTarget.set(follow.x, Math.max(0, follow.y) + 1.35, follow.z);
    if (this.camFocus.y < 0.5) this.camFocus.copy(this.camTarget);
    this.camFocus.lerp(this.camTarget, 1 - Math.exp(-dt * 10));
    // inside, under the ceiling, the camera looks over the shoulder from lower down
    const pitch = inside ? Math.min(this.pitch, 0.3) : this.pitch;
    const want = (inside ? 4.6 : portrait ? 7.4 : 6.6) * this.zoom;
    const f = this.camFocus, cp = Math.cos(pitch);
    const dir = new THREE.Vector3(Math.sin(this.yaw) * cp, Math.sin(pitch), Math.cos(this.yaw) * cp);
    // the camera never goes through a wall, the ceiling or a building: it stops in front of it
    const free = this.freeDistance(f, dir, want, inside);
    this.camDist ??= free;
    this.camDist = free < this.camDist ? free : this.camDist + (free - this.camDist) * Math.min(1, dt * 3);
    this.camera.position.copy(f).addScaledVector(dir, this.camDist);
    const floorY = inside ? Math.floor((this.followY + 0.3) / FH) * FH : 0;
    if (this.camera.position.y < floorY + 0.4) this.camera.position.y = floorY + 0.4;
    const ahead = inside ? 1.2 : portrait ? 2.4 : 1.0;
    this.camera.lookAt(f.x - Math.sin(this.yaw) * ahead, f.y - 0.25, f.z - Math.cos(this.yaw) * ahead);
  }

  // how far the camera can go from `from` along `dir` before it would be inside something
  freeDistance(from, dir, max, inside) {
    const p = new THREE.Vector3(), N = 36;
    let last = 0.2;
    for (let i = 1; i <= N; i++) {
      const d = max * i / N;
      p.copy(from).addScaledVector(dir, d);
      if (this.cameraBlocked(p, inside)) return Math.max(0.2, last - 0.15);
      last = d;
    }
    return max;
  }
  cameraBlocked(p, inside) {
    if (inside) {
      // the floor the chef is on (on the stairs: the one below), and its ceiling; on the stairs the camera may go up the stairwell
      const fy = this.followY || 0, base = Math.floor((fy + 0.3) / FH) * FH;
      if (p.y > Math.max(base + 2.6, fy + 2.0)) return true;                     // ceiling
      const inBox = b => p.x > b[0] && p.x < b[2] && p.z > b[1] && p.z < b[3];
      if (inBox(ROOM)) return false;                                             // in the room
      const lvl = Math.round(base / FH), sides = this.reno && this.reno.sides && this.reno.sides[lvl];
      if (sides) for (let s = 0; s < 2; s++) if (sides[s] && (inBox(SIDES[s].box) || inBox(SIDES[s].door))) return false;
      if (lvl === 0 && this.lounge && (inBox(LOUNGE.box) || inBox(LOUNGE.door))) return false;
      return true;                                                               // walls: the camera stays in the room
    }
    return this.solidAt(p);
  }
  solidAt(p) {
    if (p.y < 0.05) return true;
    for (const b of this.solids || []) {
      if (p.x > b[0] - 0.25 && p.x < b[2] + 0.25 && p.z > b[1] - 0.25 && p.z < b[3] + 0.25 && p.y < b[4] + 0.3) return true;
    }
    return false;
  }

  updateFirstPerson(dt, follow, scale) {
    if (this.camera.fov !== 70 || this.camera.near !== 0.08) { this.camera.fov = 70; this.camera.near = 0.08; this.camera.updateProjectionMatrix(); }
    this.yaw ??= 0; this.fpPitch ??= -0.12;
    this.fpPitch = THREE.MathUtils.clamp(this.fpPitch, -1.1, 0.9);
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const eye = Math.max(0, follow.y) + 1.66 * scale;
    this.camera.position.set(follow.x + fx * 0.14, eye, follow.z + fz * 0.14);
    const cp = Math.cos(this.fpPitch);
    this.camera.lookAt(this.camera.position.x + fx * cp, eye + Math.sin(this.fpPitch), this.camera.position.z + fz * cp);
    this.camFocus.set(follow.x, 1.25, follow.z);
  }

  // working at a station: a fixed first-person close-up of the worktop (the camera cannot be turned meanwhile)
  updateStationCamera(dt, holder) {
    const h = holder.position, portrait = this.camera.aspect < 1;
    const fov = portrait ? 62 : 50;
    if (Math.abs(this.camera.fov - fov) > 0.05) { this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 5); this.camera.updateProjectionMatrix(); }
    this._focusPos ??= new THREE.Vector3(); this._focusLook ??= new THREE.Vector3();
    if (holder.userData.lowFocus) {                 // the oven: look into the chamber through the door
      this._focusPos.set(h.x, h.y + (portrait ? 0.05 : -0.05), h.z + (portrait ? 1.75 : 1.5));
      this._focusLook.set(h.x, h.y - 0.6, h.z + 0.05);
    } else {
      this._focusPos.set(h.x, h.y + (portrait ? 0.95 : 0.72), h.z + (portrait ? 0.62 : 0.68));
      this._focusLook.set(h.x, h.y + 0.04, h.z - 0.06);
    }
    const k = 1 - Math.exp(-dt * 6);
    if (!this._lookNow) { this._lookNow = new THREE.Vector3(); this.camera.getWorldDirection(this._lookNow).multiplyScalar(2).add(this.camera.position); }
    this.camera.position.lerp(this._focusPos, k); this._lookNow.lerp(this._focusLook, k);
    this.camera.lookAt(this._lookNow);
    this.camDist = 0.6;                // afterwards the follow camera eases back out from close by
  }

  rotateBy(dx, dy) {
    if (this.stationFocus) return;
    this.yaw = (this.yaw ?? 0) - dx * 0.0075;
    if (this.camMode === 'fp') this.fpPitch = (this.fpPitch ?? 0) - dy * 0.005;
    else this.pitch = (this.pitch ?? 0.52) + dy * 0.005;
    this.lastDrag = performance.now();
  }

  // The building stays solid in first and third person (the camera keeps clear of walls instead).
  // Only the old top view still cuts the building open.
  updateCutaway(dt, inside) {
    const cut = false, top = this.camMode === 'top';
    for (const o of this.hideWhenInside || []) o.visible = !(inside && top);
    for (const o of this.firstPersonOnly || []) o.visible = !top;
    if (!this.fadeWalls) return;
    const c = this.camera.position;
    for (const g of this.fadeWalls) {
      const want = (cut || top) && g.test(c) ? 0.1 : 1;
      if (Math.abs(g.k - want) < 0.01) { if (g.k !== want) g.k = want; else continue; }
      else g.k += (want - g.k) * Math.min(1, dt * 8);
      for (const m of g.meshes) {
        const base = m.userData.baseOpacity ?? 1, see = g.k < 0.99 || base < 1;
        if (m.material.transparent !== see) { m.material.transparent = see; m.material.needsUpdate = true; }
        m.material.opacity = base * g.k;
        m.material.depthWrite = !see;
        m.castShadow = g.k > 0.5 && base >= 1;
      }
    }
  }

  updateTopCamera(dt, follow) {
    const portrait = this.camera.aspect < 1;
    if (this.camera.fov !== 40) { this.camera.fov = 40; this.camera.updateProjectionMatrix(); }
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    // portrait follows the player; landscape shows almost the whole restaurant and only drifts a little
    const wantW = portrait ? 11.5 : 18, wantH = portrait ? 12 : 15.5;
    let dist = Math.max(wantW / (2 * tan * this.camera.aspect), wantH / (2 * tan)) * 0.78 * this.zoom;
    dist = Math.min(dist, 34);
    if (this.camFocus.y > 0.01) this.camFocus.y = 0;
    this.camTarget.set(
      THREE.MathUtils.clamp(follow.x, portrait ? -3.2 : -1.0, portrait ? 3.2 : 1.0), 0,
      portrait ? THREE.MathUtils.clamp(follow.z, -4.5, 5.5) : THREE.MathUtils.clamp(follow.z * 0.3, -1.2, 1.8));
    this.camFocus.lerp(this.camTarget, 1 - Math.exp(-dt * 4));
    const pitch = THREE.MathUtils.degToRad(56);
    this.camera.position.set(this.camFocus.x, Math.sin(pitch) * dist, this.camFocus.z + Math.cos(pitch) * dist);
    // portrait: look a little further north so the top HUD covers floor near the door, not the kitchen
    this.camera.lookAt(this.camFocus.x, 0, this.camFocus.z - (portrait ? 2.2 : 0.6));
  }

  // short-lived puffs: steam, smoke, sparkles (pooled, skipped with reduced effects)
  puff(pos, color, up = 1.2, size = 0.18) {
    let p = this.fx.find(f => !f.alive);
    if (!p) {
      if (this.fx.length > 60) return;
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 6, 5), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      p = { mesh: m, alive: false }; this.scene.add(m); this.fx.push(p);
    }
    p.alive = true; p.t = 0; p.life = 1.1; p.up = up; p.size = size;
    p.mesh.visible = true; p.mesh.material.color.set(color); p.mesh.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 0.3, 0, (Math.random() - 0.5) * 0.3));
  }
  updateFx(dt) {
    if (this.growing) {   // a new kiosk or shelf pops up
      for (const q of this.growing) { q.t = Math.min(1, q.t + dt / 1.2); const k = q.t, e = 1 + Math.sin(k * Math.PI) * 0.15; q.g.scale.setScalar(Math.max(0.01, k * e)); }
      this.growing = this.growing.filter(q => q.t < 1);
    }
    this.animateProps(dt);
    this.updateFlyers(dt);
    for (const p of this.fx) {
      if (!p.alive) continue;
      p.t += dt; const k = p.t / p.life;
      if (k >= 1) { p.alive = false; p.mesh.visible = false; continue; }
      p.mesh.position.y += dt * p.up; p.mesh.scale.setScalar(p.size * (0.6 + k)); p.mesh.material.opacity = 0.55 * (1 - k);
    }
  }

  render() {
    if (this.sky) this.sky.position.copy(this.camera.position);
    const O = TUNE.look && TUNE.look.outline;
    if (!O || !O.on || this.quality === 'low') { this.renderer.render(this.scene, this.camera); return; }
    // the cartoon outlines: draw the scene into a picture with its depth, then draw that picture to the screen with
    // a dark line wherever the depth jumps (the edge of a shape). Flat floors and walls give no line: the test uses
    // how the depth CHANGES (its second difference), which stays zero across any flat surface, however it is tilted.
    const R = this.renderer, P = this._outline || this.outlineSetup();
    const size = R.getDrawingBufferSize(this._obSize || (this._obSize = new THREE.Vector2()));
    if (P.rt.width !== size.x || P.rt.height !== size.y) { P.rt.setSize(size.x, size.y); P.mat.uniforms.texel.value.set(1 / size.x, 1 / size.y); }
    const u = P.mat.uniforms;
    u.near.value = this.camera.near; u.far.value = this.camera.far;
    u.px.value = Math.max(1, R.getPixelRatio());              // lines about one screen pixel wide on sharp screens too
    R.setRenderTarget(P.rt); R.render(this.scene, this.camera);
    R.setRenderTarget(null); R.render(P.scene, P.cam);
  }
  outlineSetup() {
    const O = TUNE.look.outline;
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true });
    rt.depthTexture = new THREE.DepthTexture(1, 1); rt.depthTexture.type = THREE.UnsignedIntType;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: rt.texture }, tDepth: { value: rt.depthTexture }, texel: { value: new THREE.Vector2(1, 1) },
        near: { value: 0.5 }, far: { value: 120 }, px: { value: 1 }, line: { value: new THREE.Color(O.color) },
        strength: { value: O.strength }, from: { value: O.from }, to: { value: O.to }, fadeNear: { value: O.fadeNear }, fadeFar: { value: O.fadeFar },
      },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 texel; uniform float near, far, px;
        uniform vec3 line; uniform float strength, from, to, fadeNear, fadeFar; varying vec2 vUv;
        float viewZ(vec2 uv) { float d = texture2D(tDepth, uv).x * 2.0 - 1.0; return 2.0 * near * far / (far + near - d * (far - near)); }
        void main() {
          vec4 c = texture2D(tColor, vUv);
          vec2 o = texel * px;
          float z = viewZ(vUv);
          float iz = 1.0 / z;                                  // 1/z changes evenly across a flat surface on screen
          float lap = abs(1.0 / viewZ(vUv + vec2(o.x, 0.0)) + 1.0 / viewZ(vUv - vec2(o.x, 0.0))
                        + 1.0 / viewZ(vUv + vec2(0.0, o.y)) + 1.0 / viewZ(vUv - vec2(0.0, o.y)) - 4.0 * iz) / iz;
          float edge = smoothstep(from, to, lap) * (1.0 - smoothstep(fadeNear, fadeFar, z)) * strength;
          c.rgb = mix(c.rgb, line * 0.25, edge);
          gl_FragColor = c;
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      depthTest: false, depthWrite: false,
    });
    const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false; scene.add(quad);
    return (this._outline = { rt, mat, scene, cam });
  }

  clear() {
    this.scene.clear();   // geometry and materials are shared and cached, so they are kept for the next restaurant
    this.pickables = []; this.tables = []; this.stations = {}; this.fx = []; this.grid = new Grid(); this.grids = [this.grid]; this.sky = null; this.dayNight = null; this._nightCam = false; this.decor = {}; this.tableTier = 0; this.patioParts = null; this.equipment = {}; this.reno ={ floors: 0, sides: [[false, false], [false, false], [false, false]] }; this.upper = []; this.flyers = []; this.renoBuild = null;
    this.lights();
  }
}

export { makeDish, makeRaw };
