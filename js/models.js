// A small .glb reader for the models made in Blender (tools/blender/*.py).
// It reads only what those scripts export: meshes with POSITION and indices, and plain PBR materials
// (base colour, roughness, metalness, emissive, alpha blend). That avoids shipping three.js's full GLTFLoader.
// Normals are not stored in the file (it is smaller that way); flat normals are rebuilt here.
import * as THREE from './vendor/three.module.min.js';

const MODELS = {};   // node name -> THREE.Group (template, clone it before use)

export function getModel(name) {
  const t = MODELS[name];
  return t ? t.clone() : null;
}
export function hasModel(name) { return !!MODELS[name]; }

// a copy whose materials belong only to it (for fading one wall, or for colouring one person)
export function getModelOwnMaterials(name) {
  const g = getModel(name); if (!g) return null;
  g.traverse(o => { if (o.isMesh) o.material = o.material.clone(); });
  return g;
}

// one material per (name, colour), shared by everyone who wears that colour
const TINTED = new Map();
export function tinted(base, color) {
  const key = base.name + '|' + color;
  let m = TINTED.get(key);
  if (!m) { m = base.clone(); m.color.set(color); TINTED.set(key, m); }
  return m;
}

const VER = window.WRT_V ? '?v=' + window.WRT_V : '';     // see index.html: no old files from the browser's store
// the walkable square town (town.glb) and its collision boxes (town.json); the older single street is the fallback
export let TOWN = null;
export async function loadAllModels() {
  const files = ['kitchen', 'building', 'people', 'town', 'cookware', 'decor', 'furniture', 'drivethru', 'masterkitchen', 'vehicles', 'regions', 'decor2', 'drinkware', 'lounge', 'reviews', 'special', 'friends', 'rush'];
  const [n, town] = await Promise.all([
    Promise.all(files.map(f => loadModels(`assets/models/${f}.glb`))),
    fetch('assets/models/town.json' + VER).then(r => r.ok ? r.json() : null).catch(() => null),
  ]);
  if (town && MODELS.town_ground) TOWN = town;
  else n.push(await loadModels('assets/models/street.glb'));
  return n.reduce((a, b) => a + b, 0);
}

export async function loadModels(url) {
  try {
    let res = await fetch(url + VER).catch(() => null), buf;
    if (res && res.ok) buf = await res.arrayBuffer();
    else {
      // the shared online copy cannot serve .glb files, so it carries each model as base64 text in <name>.glb.json
      res = await fetch(url + '.json' + VER);
      if (!res.ok) throw new Error(res.status + ' ' + res.statusText);
      const bin = atob((await res.json()).base64);
      buf = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      buf = buf.buffer;
    }
    parseGlb(buf);
    return Object.keys(MODELS).length;
  } catch (e) {
    console.warn('Models not loaded, using simple shapes instead:', url, e.message);
    return 0;
  }
}

const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function parseGlb(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a glb file');
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const binStart = 20 + jsonLen + 8;

  const accessor = i => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], T = COMP[a.componentType];
    const n = a.count * SIZE[a.type], off = binStart + (v.byteOffset || 0) + (a.byteOffset || 0);
    if (v.byteStride && v.byteStride !== SIZE[a.type] * T.BYTES_PER_ELEMENT) throw new Error('interleaved data is not supported');
    return new T(buf.slice(off, off + n * T.BYTES_PER_ELEMENT));
  };

  const materials = (json.materials || []).map(m => {
    const p = m.pbrMetallicRoughness || {}, c = p.baseColorFactor || [1, 1, 1, 1];
    const blend = m.alphaMode === 'BLEND' || /^Glass/.test(m.name || '');
    const mat = new THREE.MeshStandardMaterial({
      name: m.name,
      // glTF colours are linear, which is three.js's working colour space
      color: new THREE.Color().setRGB(c[0], c[1], c[2], THREE.LinearSRGBColorSpace),
      roughness: p.roughnessFactor ?? 1,
      // no environment map in the scene, so strong metal would look black: keep it gentle
      metalness: Math.min(0.35, p.metallicFactor ?? 1),
      transparent: blend, opacity: blend ? c[3] : 1, depthWrite: !blend,
      // open shapes (hair shells, awnings) need both sides drawn
      side: /^(Hair|Awning|Accent|Two)/.test(m.name || '') ? THREE.DoubleSide : THREE.FrontSide,   // "Two..." = open shapes (pots, cloth)
    });
    if (m.emissiveFactor) mat.emissive.setRGB(...m.emissiveFactor, THREE.LinearSRGBColorSpace);
    return mat;
  });
  const fallback = new THREE.MeshStandardMaterial({ color: '#cccccc' });

  const meshes = json.meshes.map(m => m.primitives.map(p => {
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(accessor(p.attributes.POSITION), 3));
    if (p.indices != null) g.setIndex(new THREE.BufferAttribute(accessor(p.indices), 1));
    if (p.attributes.NORMAL != null) g.setAttribute('normal', new THREE.BufferAttribute(accessor(p.attributes.NORMAL), 3));   // smooth (people)
    else { g = g.index ? g.toNonIndexed() : g; g.computeVertexNormals(); }          // no normals stored: crisp flat faces
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, p.material != null ? materials[p.material] : fallback);
    mesh.castShadow = !mesh.material.transparent; mesh.receiveShadow = true;
    return mesh;
  }));

  for (const node of json.nodes) {
    if (node.mesh == null || !node.name) continue;
    const group = new THREE.Group(); group.name = node.name;
    for (const mesh of meshes[node.mesh]) group.add(mesh);    // node position is ignored on purpose (see the Blender script)
    MODELS[node.name] = group;
  }
}
