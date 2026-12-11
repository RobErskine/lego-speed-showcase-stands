// three.js preview of the stand. The scene uses the model's own coordinates:
// millimetres, Z up, name wall facing -y.

import * as THREE from 'three';
import { OrbitControls } from '../vendor/three/OrbitControls.js';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

const VIEW_DIRECTION = new THREE.Vector3(-0.35, -1, 0.32).normalize();
const FOV = 32;

function cssColor(el, name, fallback) {
  const value = getComputedStyle(el).getPropertyValue(name).trim();
  return new THREE.Color(value || fallback);
}

// A faint fill plus crisp outline edges, so the stand stays readable through it.
function ghostPart(geometry, materials) {
  const part = new THREE.Group();
  part.add(new THREE.Mesh(geometry, materials.fill));
  part.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 25), materials.line));
  return part;
}

function box(w, d, h, x, y, z, materials) {
  const part = ghostPart(new THREE.BoxGeometry(w, d, h), materials);
  part.position.set(x, y, z);
  return part;
}

// A plain blocky stand-in for the car, in the platform's frame: x along the
// car from the low end, y across it, z up off the platform.
function ghostCar(length, width, materials) {
  const group = new THREE.Group();
  const wheelR = 9;
  const wheelW = 7;
  group.add(box(length, width - 2 * wheelW - 2, 14, length / 2, width / 2, 11, materials));
  group.add(box(length * 0.4, width * 0.62, 12, length * 0.56, width / 2, 24, materials));
  for (const x of [length * 0.2, length * 0.8]) {
    for (const y of [wheelW / 2, width - wheelW / 2]) {
      const wheel = ghostPart(new THREE.CylinderGeometry(wheelR, wheelR, wheelW, 24), materials);
      wheel.position.set(x, y, wheelR);
      group.add(wheel);
    }
  }
  return group;
}

// A plain blocky stand-in for the driver, origin between the feet.
function ghostDriver(materials) {
  const group = new THREE.Group();
  group.add(box(15, 7.5, 13, 0, 0, 6.5, materials));
  group.add(box(15, 7.5, 13, 0, 0, 19.5, materials));
  const head = ghostPart(new THREE.CylinderGeometry(5, 5, 9, 24), materials);
  head.rotation.x = Math.PI / 2;
  head.position.set(0, 0, 31);
  group.add(head);
  return group;
}

function disposeGroup(group) {
  group.traverse((obj) => { if (obj.geometry) obj.geometry.dispose(); });
  group.clear();
}

export function createViewer(container) {
  const canvas = container.querySelector('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 5000);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.1;
  controls.maxPolarAngle = Math.PI * 0.95;

  // The key light rakes across the name wall from the upper left so that
  // raised or engraved lettering catches light on its edges.
  scene.add(new THREE.HemisphereLight(0xffffff, 0x707070, 0.9));
  const key = new THREE.DirectionalLight(0xffffff, 2.6);
  key.position.set(-300, -170, 320);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -260;
  key.shadow.camera.right = 260;
  key.shadow.camera.top = 260;
  key.shadow.camera.bottom = -260;
  key.shadow.camera.near = 50;
  key.shadow.camera.far = 1000;
  key.shadow.normalBias = 0.6;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.45);
  fill.position.set(220, -260, 60);
  scene.add(fill);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(4000, 4000),
    new THREE.ShadowMaterial({ opacity: 0.16 }));
  ground.receiveShadow = true;
  scene.add(ground);

  // Everything model-related sits in one group, shifted so the stand is
  // centred over the origin.
  const root = new THREE.Group();
  scene.add(root);

  const standMaterial = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0 });
  const stand = new THREE.Mesh(new THREE.BufferGeometry(), standMaterial);
  stand.castShadow = true;
  stand.receiveShadow = true;
  root.add(stand);

  const ghostMaterials = {
    fill: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.07, depthWrite: false }),
    line: new THREE.LineBasicMaterial({ transparent: true, opacity: 0.55 }),
  };
  const ghosts = new THREE.Group();
  root.add(ghosts);

  let dirty = true;
  let framed = false;
  let radius = 120;
  const target = new THREE.Vector3();

  function applyTheme() {
    scene.background = cssColor(container, '--viewer-bg', '#efefeb');
    standMaterial.color = cssColor(container, '--model', '#2a6fdb');
    ghostMaterials.fill.color = cssColor(container, '--ghost', '#666666');
    ghostMaterials.line.color = cssColor(container, '--ghost', '#666666');
    dirty = true;
  }
  applyTheme();
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  new ResizeObserver(resize).observe(container);
  resize();

  function resetView() {
    // Far enough back that the whole bounding sphere fits the narrower side.
    const half = THREE.MathUtils.degToRad(FOV / 2);
    const fit = Math.min(1, camera.aspect);
    const distance = (radius / Math.sin(half) / fit) * 0.92;
    controls.target.copy(target);
    camera.position.copy(target).addScaledVector(VIEW_DIRECTION, distance);
    controls.update();
    dirty = true;
  }

  function setModel({ positions, triangles, info }) {
    // Unshared vertices with face normals: what you see is the printed facets.
    const count = triangles.length;
    const pos = new Float32Array(count * 3);
    const nor = new Float32Array(count * 3);
    for (let t = 0; t < count; t += 3) {
      const a = triangles[t] * 3;
      const b = triangles[t + 1] * 3;
      const c = triangles[t + 2] * 3;
      const ux = positions[b] - positions[a];
      const uy = positions[b + 1] - positions[a + 1];
      const uz = positions[b + 2] - positions[a + 2];
      const vx = positions[c] - positions[a];
      const vy = positions[c + 1] - positions[a + 1];
      const vz = positions[c + 2] - positions[a + 2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      [a, b, c].forEach((src, k) => {
        const o = (t + k) * 3;
        pos[o] = positions[src];
        pos[o + 1] = positions[src + 1];
        pos[o + 2] = positions[src + 2];
        nor[o] = nx;
        nor[o + 1] = ny;
        nor[o + 2] = nz;
      });
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    stand.geometry.dispose();
    stand.geometry = geometry;

    const [fx, fy] = info.footprint;
    root.position.set(-fx / 2, -fy / 2, 0);

    disposeGroup(ghosts);
    const p = info.params;
    const f = info.carFrame;
    const car = ghostCar(p.carLength, p.carWidth, ghostMaterials);
    car.matrixAutoUpdate = false;
    car.matrix.makeBasis(
      new THREE.Vector3(...f.ex), new THREE.Vector3(...f.ey), new THREE.Vector3(...f.ez));
    car.matrix.setPosition(...f.origin);
    ghosts.add(car);
    if (info.driverSpot) {
      const driver = ghostDriver(ghostMaterials);
      driver.position.set(...info.driverSpot);
      ghosts.add(driver);
    }
    ghosts.visible = p.ghost;

    target.set(0, 0, info.size[2] * 0.4);
    radius = 0.5 * Math.hypot(info.size[0], info.size[1], info.size[2]) + (p.ghost ? 12 : 0);
    if (!framed) {
      framed = true;
      resetView();
    }
    dirty = true;
  }

  function frame() {
    const moved = controls.update();
    if (moved || dirty) {
      dirty = false;
      renderer.render(scene, camera);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return { setModel, resetView };
}
