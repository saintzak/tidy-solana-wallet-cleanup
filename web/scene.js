// Hero scene: a Tidy coin with orphan tokens orbiting it. While a wallet is being scanned they spiral in.
// Purely decorative (aria-hidden). Pauses when hidden, draws one still frame under reduced motion,
// and quietly gives up if WebGL is unavailable.
import * as THREE from "three";

const canvas = document.getElementById("scene");
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

function start() {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  } catch {
    document.body.classList.add("no3d");
    return;
  }
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);
  camera.position.set(0, 0.4, 13.5);
  camera.lookAt(0, 0, 0);

  scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x0b1020, 1.05));
  const key = new THREE.DirectionalLight(0xffffff, 2.0);
  key.position.set(4, 6, 6);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x3df5a7, 1.6);
  rim.position.set(-6, 2, -4);
  scene.add(rim);

  // Coin: mint disc with the Tidy mark (three diagonal strokes), facing the camera.
  const coin = new THREE.Group();
  const face = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.55, 0.3, 72), new THREE.MeshStandardMaterial({ color: 0x35e8a4, metalness: 0.5, roughness: 0.3 }));
  face.rotation.x = Math.PI / 2;
  coin.add(face);
  const edge = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.075, 16, 72), new THREE.MeshStandardMaterial({ color: 0x1fb27a, metalness: 0.6, roughness: 0.35 }));
  edge.position.z = 0.15;
  coin.add(edge);
  const inkMat = new THREE.MeshStandardMaterial({ color: 0x06231a, roughness: 0.6 });
  [[1.25, -0.42], [1.0, 0], [0.62, 0.42]].forEach(([len, off]) => {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(len, 0.17, 0.06), inkMat);
    bar.position.set(off * 0.7 - 0.12, off * -0.7 - 0.1, 0.17);
    bar.rotation.z = Math.PI / 4;
    coin.add(bar);
  });
  scene.add(coin);

  // Orbit guides.
  const guideMat = new THREE.MeshBasicMaterial({ color: 0x3df5a7, transparent: true, opacity: 0.18 });
  const orbit = new THREE.Group();
  orbit.rotation.set(0.42, 0, -0.22);
  [3.5, 4.9].forEach((r) => {
    const g = new THREE.Mesh(new THREE.TorusGeometry(r, 0.012, 6, 160), guideMat);
    g.rotation.x = Math.PI / 2;
    orbit.add(g);
  });
  scene.add(orbit);

  // Orbiting tokens: hollow rings (empty accounts), coral shards (junk), blue discs (real holdings).
  const kinds = [
    { n: 34, geo: new THREE.TorusGeometry(0.22, 0.055, 12, 28), colors: [0x3df5a7, 0x7ff7c6] },
    { n: 52, geo: new THREE.OctahedronGeometry(0.2), colors: [0xff7a66, 0xff9c8a] },
    { n: 40, geo: new THREE.CylinderGeometry(0.2, 0.2, 0.07, 24), colors: [0x7fb2ff, 0xa9c8ff] },
  ];
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.25 });
  const items = [];
  const rnd = (a, b) => a + Math.random() * (b - a);
  for (const k of kinds) {
    const mesh = new THREE.InstancedMesh(k.geo, mat, k.n);
    const col = new THREE.Color();
    for (let i = 0; i < k.n; i++) {
      col.setHex(k.colors[i % 2]);
      mesh.setColorAt(i, col);
      items.push({ mesh, i, r: rnd(2.5, 5.0), a: rnd(0, Math.PI * 2), y: rnd(-1.6, 1.6), w: rnd(0.05, 0.18) * (Math.random() < 0.5 ? -1 : 1), s: rnd(0.4, 1.4), p: rnd(0, 6.28), sc: rnd(0.7, 1.35) });
    }
    mesh.instanceColor.needsUpdate = true;
    orbit.add(mesh);
  }

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const sc = new THREE.Vector3();
  let pull = 0;
  let target = 0;
  let px = 0;
  let py = 0;
  let tx = 0;
  let ty = 0;
  let raf = 0;
  let t = 0;
  let last = 0;

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    t += dt;
    pull += (target - pull) * Math.min(1, dt * 2.2);
    px += (tx - px) * Math.min(1, dt * 3);
    py += (ty - py) * Math.min(1, dt * 3);
    const speed = 1 + 6 * pull;
    for (const it of items) {
      it.a += it.w * dt * speed;
      const r = it.r * (1 - 0.8 * pull);
      pos.set(Math.cos(it.a) * r, it.y * (1 - 0.7 * pull) + Math.sin(t * it.s + it.p) * 0.18, Math.sin(it.a) * r * 0.82);
      e.set(t * it.s * 0.6 + it.p, t * it.s * 0.4, it.p);
      q.setFromEuler(e);
      const k = it.sc * (1 - 0.35 * pull);
      sc.set(k, k, k);
      m.compose(pos, q, sc);
      it.mesh.setMatrixAt(it.i, m);
    }
    orbit.children.forEach((c) => c.isInstancedMesh && (c.instanceMatrix.needsUpdate = true));
    orbit.rotation.y = px * 0.35 + t * 0.02;
    coin.rotation.set(py * 0.25, Math.sin(t * 0.5) * 0.45 + px * 0.5, 0);
    coin.position.y = Math.sin(t * 0.9) * 0.12;
    const pulse = 1 + 0.06 * pull * (1 + Math.sin(t * 9));
    coin.scale.setScalar(pulse);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }

  function size() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return false;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, innerWidth < 600 ? 1.5 : 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w / h < 1 ? 46 : 38;
    camera.updateProjectionMatrix();
    return true;
  }

  function run() {
    cancelAnimationFrame(raf);
    if (!size() || document.hidden) return;
    last = performance.now();
    if (reduced) {
      frame(last + 16);
      cancelAnimationFrame(raf);
      return;
    }
    raf = requestAnimationFrame(frame);
  }

  new ResizeObserver(run).observe(canvas);
  document.addEventListener("visibilitychange", run);
  addEventListener("pointermove", (ev) => {
    tx = (ev.clientX / innerWidth - 0.5) * 2;
    ty = (ev.clientY / innerHeight - 0.5) * 2;
  }, { passive: true });
  addEventListener("tidy:scan", () => (target = 1));
  addEventListener("tidy:idle", () => (target = 0));
  run();
}

if (canvas) start();
