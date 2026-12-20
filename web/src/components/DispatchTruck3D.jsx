import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { useMood } from '../theme';

/**
 * 3D "load twin" for a retailer order, drawn with Three.js: a white articulated truck with a
 * cut-away trailer so the pallets inside are always visible. The scene follows dispatchStatus:
 *   confirmed  - docked: pallets are staged on the loading dock behind the truck
 *   packed     - loading: pallets roll into the trailer one by one (the moving one is lime)
 *   dispatched - on route: the truck drives with its load
 *   delivered  - the truck reverses up to the retailer and unloads
 *   returned   - the truck heads back to the warehouse
 * With reduced motion each stage shows as a still. Rendering pauses when off screen.
 */

const LIME = '#D4F03C';
const PW = 0.6; const PH = 0.5; const PD = 0.48; // pallet load: length, height, depth
const DECK = 0.69; // top of the trailer floor
const TRAILER = { x0: -2.5, x1: 2.9, w: 1.1, h: 1.2 };
const DOCK_X = 3.1; // dock edge, right behind the trailer
const DOOR_X = TRAILER.x1 + 0.45; // where pallets cross between dock and trailer
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ease = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const easeOut = (x) => 1 - (1 - x) ** 3;

// Pallet i inside the trailer: filled from the front wall, far side first, two layers.
const trailerSlot = (i) => {
  const col = Math.floor(i / 4); const r = i % 4;
  return new THREE.Vector3(-2.12 + col * 0.64, DECK + PH / 2 + (r < 2 ? 0 : PH + 0.02), r % 2 ? 0.27 : -0.27);
};
// Pallet i on the dock: 2 across, 4 deep, 2 high.
const dockSlot = (i) => {
  const layer = Math.floor(i / 8); const j = i % 8;
  return new THREE.Vector3(DOCK_X + 0.42 + (j % 2) * 0.64, 0.62 + PH / 2 + layer * (PH + 0.02), -0.78 + Math.floor(j / 2) * 0.52);
};

// Timings (seconds) shared by the animation and the on-scene label
const LOAD = { start: 0.5, gap: 0.42, move: 1.0 };
const loadEnd = (n) => LOAD.start + (n - 1) * LOAD.gap + LOAD.move;
const ARRIVE = 2.4;
const UNLOAD = { start: 3.3, gap: 0.3, move: 0.9 };
const STAGE_END = (stage, n) => ({ confirmed: 2.5, packed: loadEnd(n) + 1.2, dispatched: 6, returned: 6, delivered: UNLOAD.start + n * UNLOAD.gap + 1.5 }[stage]);

function signTexture(text, sub) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#2b2d30'; g.fillRect(0, 0, 512, 128);
  g.fillStyle = LIME; g.fillRect(0, 118, 512, 10);
  g.fillStyle = '#ffffff'; g.font = '600 44px "Instrument Sans", system-ui, sans-serif'; g.textBaseline = 'middle';
  g.fillText(text.length > 22 ? `${text.slice(0, 21)}…` : text, 28, 50);
  g.fillStyle = '#b9bcc0'; g.font = '400 26px "IBM Plex Mono", ui-monospace, monospace';
  g.fillText(sub, 28, 92);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

function buildScene({ night, ground }, count, signText, signSub) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(ground, 26, 52);
  const phys = (color, extra = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.45, metalness: 0, ...extra });
  const mesh = (geo, mat, { cast = true, receive = true } = {}) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = receive; return m; };
  const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };

  const sun = new THREE.DirectionalLight(0xffffff, night ? 1.4 : 2.4);
  sun.position.set(-3, 9, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 1024);
  Object.assign(sun.shadow.camera, { left: -8, right: 9, top: 5, bottom: -4, near: 1, far: 30 });
  sun.shadow.radius = 6; sun.shadow.blurSamples = 16; sun.shadow.bias = -0.0005;
  scene.add(sun, new THREE.AmbientLight(0xffffff, night ? 0.15 : 0.35));

  // Studio floor with faint yard markings and lamp posts
  const floor = mesh(new THREE.PlaneGeometry(140, 80), new THREE.MeshStandardMaterial({ color: ground, roughness: 1 }), { cast: false });
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const lanes = new THREE.Group();
  const laneMat = new THREE.MeshStandardMaterial({ color: night ? '#3a3935' : '#d6d4ce', roughness: 1 });
  for (let i = 0; i < 24; i++) {
    [1.35, -1.35].forEach((z) => {
      const d = mesh(new THREE.PlaneGeometry(0.9, 0.05), laneMat, { cast: false });
      d.rotation.x = -Math.PI / 2; at(d, -24 + i * 2, 0.004, z); lanes.add(d);
    });
  }
  scene.add(lanes);
  const posts = new THREE.Group();
  const postMat = phys(night ? '#55575b' : '#c9cbcd', { roughness: 0.5, metalness: 0.3 });
  const lampMat = new THREE.MeshStandardMaterial({ color: '#fffbe8', emissive: '#fff2c0', emissiveIntensity: night ? 1.5 : 0.2 });
  for (let i = 0; i < 6; i++) {
    const q = new THREE.Group();
    q.add(at(mesh(new THREE.CylinderGeometry(0.035, 0.045, 2.6, 10), postMat), 0, 1.3, 0));
    q.add(at(mesh(new THREE.BoxGeometry(0.5, 0.05, 0.08), postMat), 0.22, 2.58, 0));
    q.add(at(mesh(new THREE.BoxGeometry(0.22, 0.04, 0.1), lampMat), 0.4, 2.54, 0));
    q.userData.baseX = -14 + i * 5.6;
    at(q, q.userData.baseX, 0, -3.4);
    posts.add(q);
  }
  scene.add(posts);

  // Loading dock (or the retailer's back door): platform, wall, roller door, name sign
  const building = new THREE.Group();
  const concrete = new THREE.MeshStandardMaterial({ color: night ? '#56544f' : '#dedcd6', roughness: 0.95 });
  building.add(at(mesh(new THREE.BoxGeometry(1.5, 0.62, 2.4), concrete), DOCK_X + 0.75, 0.31, 0));
  building.add(at(mesh(new THREE.BoxGeometry(0.06, 0.16, 2.4), new THREE.MeshStandardMaterial({ color: '#2b2d30', roughness: 0.8 })), DOCK_X + 0.02, 0.5, 0));
  building.add(at(mesh(new THREE.BoxGeometry(2.0, 3.0, 3.6), new THREE.MeshStandardMaterial({ color: night ? '#d8d6d0' : '#f4f3ef', roughness: 0.9 })), DOCK_X + 2.5, 1.5, 0));
  building.add(at(mesh(new THREE.BoxGeometry(0.03, 1.5, 1.5), phys('#9a9da1', { metalness: 0.4, roughness: 0.4 })), DOCK_X + 1.49, 1.37, 0));
  const sign = mesh(new THREE.PlaneGeometry(1.9, 0.48), new THREE.MeshBasicMaterial({ map: signTexture(signText, signSub), toneMapped: false }), { cast: false, receive: false });
  sign.rotation.y = -Math.PI / 2; at(sign, DOCK_X + 1.48, 2.5, 0);
  building.add(sign);
  scene.add(building);

  // ---- Truck (faces -x) ----
  const truck = new THREE.Group();
  const body = new THREE.Group();
  truck.add(body);
  const white = phys('#f7f7f5', { roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  const charcoal = phys('#3a3c40', { roughness: 0.55 });
  const glass = phys('#15181b', { roughness: 0.06, metalness: 0.3, clearcoat: 1 });
  const lime = new THREE.MeshStandardMaterial({ color: LIME, emissive: LIME, emissiveIntensity: night ? 0.5 : 0.15, roughness: 0.4 });
  const black = phys('#1d1e20', { roughness: 0.7 });

  // Cab: rounded white shell, wrap-around glass, charcoal lower body, lime line, headlamps
  body.add(at(mesh(new RoundedBoxGeometry(1.35, 1.5, 1.16, 5, 0.22), white), -3.25, 1.32, 0));
  body.add(at(mesh(new RoundedBoxGeometry(0.8, 0.52, 1.18, 4, 0.14), glass), -3.52, 1.66, 0));
  body.add(at(mesh(new RoundedBoxGeometry(1.39, 0.42, 1.2, 4, 0.12), charcoal), -3.25, 0.66, 0));
  body.add(at(mesh(new THREE.BoxGeometry(1.0, 0.035, 1.205), lime), -3.05, 0.9, 0));
  const headlamp = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fff6d8', emissiveIntensity: night ? 2 : 0.6 });
  [-0.42, 0.42].forEach((z) => body.add(at(mesh(new THREE.BoxGeometry(0.03, 0.08, 0.2), headlamp), -3.955, 0.74, z)));
  body.add(at(mesh(new THREE.BoxGeometry(0.1, 0.5, 0.04), charcoal), -2.95, 1.5, 0.62)); // mirror arm
  body.add(at(mesh(new THREE.BoxGeometry(2.4, 0.16, 0.8), black), -2.4, 0.48, 0)); // chassis

  // Trailer: deck, black and lime rails, side skirt, roof, front and far walls, posts, see-through near wall
  const { x0, x1, w, h } = TRAILER; const L = x1 - x0; const cx = (x0 + x1) / 2;
  body.add(at(mesh(new THREE.BoxGeometry(L, 0.12, w), white), cx, DECK - 0.06, 0));
  body.add(at(mesh(new THREE.BoxGeometry(L + 0.01, 0.05, w + 0.01), black), cx, DECK - 0.14, 0));
  body.add(at(mesh(new THREE.BoxGeometry(L + 0.012, 0.025, w + 0.012), lime), cx, DECK - 0.1, 0));
  body.add(at(mesh(new THREE.BoxGeometry(3.1, 0.3, w - 0.06), white), -0.9, 0.42, 0));
  body.add(at(mesh(new THREE.BoxGeometry(L, 0.07, w), white), cx, DECK + h + 0.035, 0));
  body.add(at(mesh(new THREE.BoxGeometry(0.06, h, w), white), x0 + 0.03, DECK + h / 2, 0));
  body.add(at(mesh(new THREE.BoxGeometry(L, h, 0.03), phys('#e9e9e6', { roughness: 0.6 })), cx, DECK + h / 2, -w / 2 + 0.015));
  body.add(at(mesh(new THREE.BoxGeometry(L, 0.012, w - 0.06), new THREE.MeshStandardMaterial({ color: '#cfcfcb', roughness: 0.9 })), cx, DECK + 0.006, 0));
  for (let k = 1; k < 4; k++) body.add(at(mesh(new THREE.BoxGeometry(0.035, h, 0.035), white), x0 + (L * k) / 4, DECK + h / 2, w / 2 - 0.02));
  body.add(at(mesh(new THREE.BoxGeometry(L, 0.04, 0.04), white), cx, DECK + h - 0.02, w / 2 - 0.02));
  const nearWall = new THREE.MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: 0.16, roughness: 0.2, depthWrite: false });
  body.add(at(mesh(new THREE.BoxGeometry(L, h, 0.01), nearWall, { cast: false, receive: false }), cx, DECK + h / 2, w / 2 - 0.01));

  // Wheels: steer axle, tandem drive axles, tri-axle trailer bogie
  const wheels = [];
  const tyreGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.28, 36); tyreGeo.rotateX(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.29, 28); rimGeo.rotateX(Math.PI / 2);
  const capGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.3, 16); capGeo.rotateX(Math.PI / 2);
  const boltGeo = new THREE.BoxGeometry(0.04, 0.04, 0.3);
  const tyreMat = phys('#1b1b1c', { roughness: 0.9 });
  const rimMat = phys('#b9bcbf', { metalness: 0.75, roughness: 0.28 });
  const capMat = phys('#3a3c40', { metalness: 0.5, roughness: 0.4 });
  [-3.45, -2.3, -1.68, 1.5, 2.0, 2.5].forEach((x) => [-0.44, 0.44].forEach((z) => {
    const wg = new THREE.Group();
    wg.add(mesh(tyreGeo, tyreMat), mesh(rimGeo, rimMat), mesh(capGeo, capMat));
    for (let b = 0; b < 6; b++) wg.add(at(mesh(boltGeo, capMat, { cast: false }), Math.cos((b * Math.PI) / 3) * 0.13, Math.sin((b * Math.PI) / 3) * 0.13, 0));
    at(wg, x, 0.34, z);
    wheels.push(wg); truck.add(wg);
  }));
  // Rear barn doors fold right back against the sides
  const doors = [-1, 1].map((side) => {
    const hinge = new THREE.Group();
    at(hinge, x1 + 0.02, DECK + h / 2, side * (w / 2 + 0.02));
    hinge.add(at(mesh(new THREE.BoxGeometry(0.035, h, w / 2), white), 0, 0, -side * (w / 4)));
    hinge.userData.side = side;
    truck.add(hinge);
    return hinge;
  });
  scene.add(truck);

  // Pallet loads: white boxes on a pallet with a label; each has its own material so the moving one can glow lime
  const boxGeo = new RoundedBoxGeometry(PW, PH - 0.05, PD, 2, 0.025);
  const palletGeo = new THREE.BoxGeometry(PW - 0.02, 0.05, PD - 0.02);
  const labelGeo = new THREE.PlaneGeometry(0.16, 0.1);
  const palletMat = new THREE.MeshStandardMaterial({ color: '#c8c4ba', roughness: 0.9 });
  const labelMat = new THREE.MeshStandardMaterial({ color: '#c9cbcd', roughness: 0.8 });
  const boxes = Array.from({ length: count }, () => {
    const g = new THREE.Group();
    const mat = phys('#fbfbf9', { roughness: 0.55 });
    g.add(at(mesh(boxGeo, mat), 0, 0.025, 0), at(mesh(palletGeo, palletMat), 0, -PH / 2 + 0.025, 0));
    g.add(at(mesh(labelGeo, labelMat, { cast: false }), 0.14, 0.1, PD / 2 + 0.002));
    g.userData.mat = mat;
    scene.add(g);
    return g;
  });

  return { scene, truck, body, wheels, doors, boxes, lanes, posts, building };
}

const WHITE = new THREE.Color('#fbfbf9');
const LIME_C = new THREE.Color(LIME);

// Pose everything for a stage at time t (seconds since the stage began). Returns the label text.
function pose(p, stage, t, n, to) {
  const { truck, body, wheels, doors, boxes, lanes, posts, building } = p;
  const setDoors = (open) => doors.forEach((d) => { d.rotation.y = -d.userData.side * open * 4.62; });
  const roll = (dist) => wheels.forEach((wh) => { wh.rotation.z = dist / 0.34; });
  const scroll = (dx) => {
    lanes.position.x = ((dx % 2) + 2) % 2;
    posts.children.forEach((q) => { q.position.x = ((((q.userData.baseX + dx + 14) % 33.6) + 33.6) % 33.6) - 14; });
  };
  const glow = (b, k) => b.userData.mat.color.copy(LIME_C).lerp(WHITE, clamp01(k));
  truck.rotation.y = 0; truck.position.set(0, 0, 0); body.position.y = 0;
  building.visible = true; building.position.x = 0; posts.visible = stage === 'dispatched' || stage === 'returned';
  scroll(0); roll(0);
  boxes.forEach((b) => { b.visible = true; glow(b, 1); });

  if (stage === 'confirmed') {
    setDoors(1);
    boxes.forEach((b, i) => {
      const k = easeOut(clamp01((t - 0.2 - i * 0.08) / 0.6));
      const s = dockSlot(i);
      b.position.set(s.x, s.y + (1 - k) * 0.8, s.z);
      b.visible = k > 0;
    });
    return ['Docked', `${n} pallets staged at the dock`];
  }
  if (stage === 'packed') {
    let loaded = 0;
    boxes.forEach((b, i) => {
      const start = LOAD.start + i * LOAD.gap;
      const k = clamp01((t - start) / LOAD.move);
      const from = dockSlot(n - 1 - i); const dest = trailerSlot(i);
      const door = new THREE.Vector3(DOOR_X, dest.y, dest.z);
      if (k < 0.3) b.position.lerpVectors(from, door, ease(k / 0.3));
      else b.position.lerpVectors(door, dest, ease((k - 0.3) / 0.7));
      if (k > 0) glow(b, k < 1 ? 0 : (t - start - LOAD.move) / 0.6);
      if (k >= 1) loaded += 1;
    });
    setDoors(1 - ease(clamp01((t - loadEnd(n) - 0.3) / 0.7)));
    return ['Loading', `${loaded} of ${n} pallets`];
  }
  if (stage === 'dispatched' || stage === 'returned') {
    setDoors(0);
    boxes.forEach((b, i) => b.position.copy(trailerSlot(i)));
    const dist = t < 2 ? 1.1 * t * t : 4.4 + (t - 2) * 4.4;
    const back = stage === 'returned';
    scroll(back ? -dist : dist);
    roll(dist);
    building.position.x = dist;
    building.visible = !back && dist < 20;
    body.position.y = Math.sin(t * 17) * 0.01;
    if (back) { truck.rotation.y = Math.PI; truck.position.x = 0.2; }
    return back ? ['Returning', 'to the warehouse'] : ['On route', `to ${to}`];
  }
  // delivered: reverse up to the retailer's door, open up, unload
  const k = clamp01(t / ARRIVE);
  const remaining = (1 - easeOut(k)) * 12;
  building.position.x = remaining;
  scroll(-remaining);
  roll(-remaining);
  body.position.y = k < 1 ? Math.sin(t * 17) * 0.008 : 0;
  setDoors(ease(clamp01((t - ARRIVE - 0.2) / 0.6)));
  let off = 0;
  boxes.forEach((b, i) => {
    const order = n - 1 - i; // rear pallets come off first
    const start = UNLOAD.start + order * UNLOAD.gap;
    const u = clamp01((t - start) / UNLOAD.move);
    const from = trailerSlot(i); const dest = dockSlot(order);
    const door = new THREE.Vector3(DOOR_X, from.y, from.z);
    if (u < 0.6) b.position.lerpVectors(from, door, ease(u / 0.6));
    else b.position.lerpVectors(door, dest, ease((u - 0.6) / 0.4));
    if (u > 0) glow(b, u < 1 ? 0 : (t - start - UNLOAD.move) / 0.6);
    if (u >= 1) off += 1;
  });
  if (k < 1) return ['Arriving', to];
  return off < n ? ['Unloading', `${off} of ${n} pallets`] : ['Delivered', `${n} pallets at ${to}`];
}

export default function DispatchTruck3D({ status, count = 8, to = 'the retailer', height = 220, label }) {
  const mount = useRef(null);
  const tag = useRef(null);
  const { theme } = useMood() || {};

  useEffect(() => {
    const el = mount.current;
    if (!el) return undefined;
    const night = document.documentElement.dataset.theme === 'night';
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      el.dataset.nogl = 'true'; // no WebGL on this device: the steps below still show progress
      return undefined;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.VSMShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = night ? 0.85 : 1.05;
    el.prepend(renderer.domElement);

    const ground = new THREE.Color(night ? '#1e1d1b' : '#ecebe7');
    const delivered = status === 'delivered';
    const p = buildScene({ night, ground }, count, delivered ? to : 'Warehouse', delivered ? 'Retailer · receiving' : 'Dock D-01 · dispatch');
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    p.scene.environment = envTex;
    p.scene.environmentIntensity = night ? 0.35 : 0.75;

    const camera = new THREE.PerspectiveCamera(18, 1, 0.1, 120);
    camera.position.set(-7.2, 4.1, 16.8); // far away with a long lens, so the truck keeps its proportions
    camera.lookAt(0.6, 1.2, 0);

    const resize = () => {
      const wpx = el.clientWidth || 320;
      renderer.setSize(wpx, height, false);
      Object.assign(renderer.domElement.style, { width: '100%', height: `${height}px` });
      camera.aspect = wpx / height;
      camera.zoom = Math.min(1.12, camera.aspect / 1.62); // keep the whole truck in frame on narrow panels
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const stage = STAGE_END(status, count) ? status : 'confirmed';
    const start = performance.now();
    let visible = true; let raf = 0; let lastTag = '';
    const frame = () => {
      raf = 0;
      const t = reduced ? STAGE_END(stage, count) : (performance.now() - start) / 1000;
      const [title, sub] = pose(p, stage, t, count, to);
      if (`${title}|${sub}` !== lastTag && tag.current) {
        lastTag = `${title}|${sub}`;
        tag.current.children[0].textContent = title;
        tag.current.children[1].textContent = sub;
      }
      renderer.render(p.scene, camera);
      if (!reduced && visible) raf = requestAnimationFrame(frame);
    };
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible && !raf) raf = requestAnimationFrame(frame);
    });
    io.observe(el);
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect(); ro.disconnect();
      p.scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
      });
      envTex.dispose(); pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [status, count, height, to, theme]);

  return (
    <div ref={mount} className="truck3d" role="img" aria-label={label} style={{ height }}>
      <div ref={tag} className="truck3d-tag" aria-hidden="true"><b /><span /></div>
    </div>
  );
}
