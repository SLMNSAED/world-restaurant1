// Small things the game hangs on people and tables (notepad, pen, fork, the dirty plate...), made by name, so that in
// multiplayer a friend's game can make the very same thing from the name the host sends (userData.net).
import * as THREE from './vendor/three.module.min.js';
import { getModel } from './models.js';

const lambert = c => new THREE.MeshLambertMaterial({ color: c });

export function netModel(name, extra = null) {
  let o = null;
  switch (name) {
    case 'pivot': o = new THREE.Group(); break;              // the glass turns on this in a guest's hand
    case 'bite':                                              // the bit of food on the fork
      o = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), new THREE.MeshStandardMaterial({ roughness: 0.5, color: extra || '#ffffff' }));
      break;
    case 'dirtyplate': {                                      // the empty plate and the coins left on the table
      o = new THREE.Group();
      o.add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.26, 0.04, 16), lambert('#ece6dc')));
      for (let i = 0; i < 3; i++) {
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.03, 10), new THREE.MeshLambertMaterial({ color: '#f2c230', emissive: '#4a3a00' }));
        c.position.set(0.32, 0.02 + i * 0.03, 0.1); o.add(c);
      }
      break;
    }
    case 'rawtray': o = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.03, 12), lambert('#c0c6cc')); break;
    default:
      o = getModel(name);
      if (!o && name === 'dw_tray') { o = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.31, 0.03, 24), new THREE.MeshStandardMaterial({ color: '#c2c8ce', metalness: 0.8, roughness: 0.3 })); o.position.y = 0.015; }
      if (!o && name === 'ck_notepad') o = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.01, 0.15), lambert('#fbf8f0'));
      if (!o && name === 'ck_pen') o = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.13), lambert('#1f4e8c'));
      if (!o) o = new THREE.Group();
  }
  o.userData.net = extra == null ? ['model', name] : ['model', name, extra];
  return o;
}
