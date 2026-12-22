import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { VoxelMeshes } from '../../core/render/voxelMeshes';
import { buildWorld, cells } from '../../core/scenarios/arena';
import { useAppStore } from '../../core/storage/appStore';
import { EditorMarkers } from './editorMarkers';
import { markerAtRay, pickRay } from './editorPicking';
import type { BlueprintEditor, Marker } from './blueprintEditor';
import type { Vec3 } from '../../core/physics/mc189';

export { pick } from './editorPicking';

const point = (p: Vec3) => new THREE.Vector3(p.x, p.y, p.z);
const coords = ({ x,y,z }: Vec3) => ({ x,y,z });
const markerName = (key: Marker) => typeof key === 'number' ? 'Bot ' + (key + 1) :
  key === 'goal' ? 'Zielzone' : key === 'grid' ? 'Zielboxen' : 'Spielerstart';

export function bindEditor(canvas: HTMLCanvasElement, model: BlueprintEditor, status: (s: string) => void) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(54, 1, .05, 2500);
  camera.rotation.order = 'YXZ';
  const orbit = new OrbitControls(camera, canvas);
  orbit.minDistance = 1.6;
  orbit.maxDistance = 1250;
  orbit.enableDamping = true;
  orbit.dampingFactor = .19;
  orbit.zoomToCursor = true;
  const dark = useAppStore.getState().settings.theme === 'dark';
  scene.background = new THREE.Color(dark ? 0x18263a : 0xe7eff8);
  const grid = new THREE.GridHelper(96, 96, dark ? 0x6888a9 : 0x8cabc9, dark ? 0x32465e : 0xc3d3e6);
  const sun = new THREE.DirectionalLight(0xfffbec, 1.75);
  sun.position.set(6, 12, 4);
  const terrain = new VoxelMeshes();
  terrain.apply('modern-clean', 1.5, dark);
  const markers = new EditorMarkers();
  scene.add(grid, terrain.group, markers.group, sun, new THREE.HemisphereLight(0xf6faff, 0x8597ae, 1.9));

  let source = model.draft.world;
  let world = buildWorld(source);
  terrain.syncWorld(world);
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const cameraDirection = new THREE.Vector3();
  const keys = new Set<string>();
  const doc = canvas.ownerDocument;
  let hover = false, dirty = true, label = '', flyDistance = 10;
  const changed = () => { dirty = true; };
  orbit.addEventListener('change', changed);
  let press: { x: number; y: number; button: number; pointer: number; dragged: boolean } | undefined;

  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  function saveCamera() {
    model.camera = { position: coords(camera.position), target: coords(orbit.target) };
  }

  function fit() {
    const bounds = new THREE.Box3();
    const p = source.playerSpawn;
    bounds.expandByPoint(point(p)).expandByPoint(point(p).addScalar(1));
    for (const cell of cells(source)) {
      bounds.expandByPoint(point(cell));
      bounds.expandByPoint(point(cell).addScalar(1));
    }
    const { entities, rules } = model.draft;
    for (const bot of entities.bots) bounds.expandByPoint(point(bot.spawn));
    for (const area of [rules.goalZone, entities.gridTargets?.zone])
      if (area) bounds.expandByPoint(point(area.min)).expandByPoint(point(area.max));
    bounds.getCenter(orbit.target);
    const halfAngle = THREE.MathUtils.degToRad(camera.fov) / 2;
    const narrow = Math.min(halfAngle, Math.atan(Math.tan(halfAngle) * camera.aspect));
    flyDistance = Math.max(6, bounds.getSize(new THREE.Vector3()).length() * .52 / Math.sin(narrow));
    camera.position.copy(orbit.target).addScaledVector(new THREE.Vector3(.84,.9,-1).normalize(), flyDistance);
    camera.lookAt(orbit.target);
    orbit.update();
    saveCamera();
  }
  if (model.camera) {
    camera.position.copy(point(model.camera.position));
    orbit.target.copy(point(model.camera.target));
    flyDistance = camera.position.distanceTo(orbit.target);
    camera.lookAt(orbit.target);
    orbit.update();
  } else fit();

  function resetInput() {
    keys.clear();
    press = undefined;
    hover = false;
    dirty = true;
  }
  function sync() {
    const next = model.draft.world;
    if (source.primitives !== next.primitives || source.blocks !== next.blocks) {
      world = buildWorld(next);
      terrain.syncWorld(world);
    }
    source = next;
    const enable = model.cameraMode === 'orbit' && !model.suspended;
    if (enable !== orbit.enabled || model.suspended) {
      flyDistance = camera.position.distanceTo(orbit.target);
      orbit.enabled = enable;
      resetInput();
    }
    if (!model.camera) fit();
    const p = source.playerSpawn;
    grid.position.set(Math.floor(p.x), model.planeY - .008, Math.floor(p.z));
    markers.update(model);
    dirty = true;
  }
  sync();
  const unsubscribe = model.subscribe(sync);

  function tell(message: string) {
    if (label !== message) status(label = message);
  }
  function inspect(apply = false) {
    if (!hover || model.suspended) {
      markers.preview(model, world);
      return tell('');
    }
    camera.updateMatrixWorld();
    ray.setFromCamera(pointer, camera);
    const { origin, direction } = ray.ray;
    const planar = model.planeOnly && ['block','line','fill','grid','goal'].includes(model.tool);
    const { selection, distance } = pickRay(world, origin, direction, model.planeY, planar);
    if (model.tool === 'move' && model.moving === undefined) {
      const marker = markerAtRay(model.draft, origin, direction, distance);
      if (apply && marker !== undefined) model.beginMove(marker);
      markers.preview(model, world, undefined, marker);
      return tell(marker === undefined ? 'Marker wählen' : markerName(marker));
    }
    if (!selection) {
      markers.preview(model, world);
      return tell('Außerhalb des Baurasters');
    }
    const forward = camera.getWorldDirection(cameraDirection);
    // Place actors looking horizontally in the camera direction. A high
    // orbit angle should not force them to stare down at their own feet.
    const look = { yaw: Math.round(Math.atan2(-forward.x, forward.z) * 180 / Math.PI), pitch: 0 };
    if (apply) {
      model.apply(selection, false, look);
      return;
    }
    try {
      const plan = model.plan(selection, false, look);
      markers.preview(model, world, plan);
      if (!plan) return tell('Einen Block anvisieren');
      const p = plan.at;
      let info = [p.x,p.y,p.z].join(' / ');
      if (plan.kind === 'line') info += ' · ' + plan.points.length + ' Blöcke';
      if (plan.kind === 'box' && model.corner) {
        const { min, max } = plan.area;
        info += ' · ' + [max.x-min.x+1, max.y-min.y+1, max.z-min.z+1].join(' × ');
      }
      tell(info);
    } catch {
      markers.preview(model, world);
      tell('Außerhalb des Baurasters');
    }
  }

  const keyDown = (e: KeyboardEvent) => {
    if (model.suspended || e.isComposing || (e.target as HTMLElement)?.closest?.('input,textarea,select,dialog,[contenteditable]')) return;
    if (e.ctrlKey || e.metaKey) {
      if (e.code === 'KeyZ' || e.code === 'KeyY') {
        e.preventDefault();
        if (e.code === 'KeyY' || e.shiftKey) model.redo();
        else model.undo();
      }
      return;
    }
    if (e.code === 'Escape') {
      resetInput();
      return model.choose(model.tool);
    }
    if (e.code === 'KeyF') { fit(); dirty = true; return; }
    if (e.code === 'KeyQ' || e.code === 'KeyE') {
      const by = e.code === 'KeyQ' ? -45 : 45;
      if (model.tool === 'player' || model.moving === 'player') model.rotate('player', by);
      if (typeof model.moving === 'number') model.rotate(model.moving, by);
    }
    if (model.cameraMode !== 'fly' || !['KeyW','KeyS','KeyA','KeyD','ShiftLeft','ShiftRight','Space'].includes(e.code)) return;
    if (e.code === 'Space' && e.target instanceof HTMLButtonElement) return;
    e.preventDefault();
    if (!e.repeat) keys.add(e.code);
  };
  const keyUp = (e: KeyboardEvent) => keys.delete(e.code);
  function updatePointer(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    pointer.set((e.clientX-rect.left)/rect.width*2-1, 1-(e.clientY-rect.top)/rect.height*2);
    hover = Math.abs(pointer.x) <= 1 && Math.abs(pointer.y) <= 1;
    dirty = true;
  }
  function pointerDown(e: PointerEvent) {
    if (!e.isPrimary || model.suspended) { press = undefined; return; }
    canvas.focus({ preventScroll: true });
    press = { x: e.clientX, y: e.clientY, button: e.button, pointer: e.pointerId, dragged: false };
    if (!orbit.enabled) canvas.setPointerCapture(e.pointerId);
    updatePointer(e);
  }
  function pointerMove(e: PointerEvent) {
    if (model.suspended) return;
    updatePointer(e);
    if (!press || press.pointer !== e.pointerId) return;
    if (Math.hypot(e.clientX-press.x, e.clientY-press.y) > 4) press.dragged = true;
    if (!orbit.enabled && press.dragged) {
      camera.rotation.y -= e.movementX * .004;
      camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x - e.movementY * .004, -1.55, 1.55);
      orbit.target.copy(camera.position).addScaledVector(camera.getWorldDirection(cameraDirection), flyDistance);
    }
  }
  function pointerUp(e: PointerEvent) {
    const down = press;
    press = undefined;
    if (!down || model.suspended || down.pointer !== e.pointerId || down.button !== 0 || down.dragged) return;
    updatePointer(e);
    if (Math.hypot(e.clientX-down.x, e.clientY-down.y) <= 4) inspect(true);
  }
  const leave = () => { hover = false; dirty = true; };
  const prevent = (e: Event) => e.preventDefault();
  const events = new AbortController();
  const opts = { signal: events.signal };
  doc.addEventListener('keydown', keyDown, opts);
  doc.addEventListener('keyup', keyUp, opts);
  window.addEventListener('blur', resetInput, opts);
  doc.addEventListener('visibilitychange', resetInput, opts);
  canvas.addEventListener('pointerdown', pointerDown, opts);
  canvas.addEventListener('pointermove', pointerMove, opts);
  canvas.addEventListener('pointerleave', leave, opts);
  canvas.addEventListener('pointerup', pointerUp, opts);
  canvas.addEventListener('pointercancel', resetInput, opts);
  canvas.addEventListener('contextmenu', prevent, opts);

  const up = new THREE.Vector3(0, 1, 0);
  const direction = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3();
  const down = (key: string) => Number(keys.has(key));
  function fly(dt: number) {
    camera.getWorldDirection(direction);
    right.crossVectors(direction, up).normalize();
    move.copy(direction).multiplyScalar(down('KeyW') - down('KeyS'));
    move.addScaledVector(right, down('KeyD') - down('KeyA'));
    move.y += down('Space') - Math.max(down('ShiftLeft'), down('ShiftRight'));
    if (!move.lengthSq()) return;
    move.normalize().multiplyScalar(dt * 8);
    camera.position.add(move);
    orbit.target.add(move);
    dirty = true;
  }

  let last = performance.now(), frameId = 0;
  function frame(now: number) {
    const dt = Math.min(.05, (now-last) / 1000);
    last = now;
    if (!model.suspended && !doc.hidden) {
      if (orbit.enabled && orbit.update()) dirty = true;
      if (!orbit.enabled && keys.size) fly(dt);
      if (dirty) {
        saveCamera();
        inspect();
        renderer.render(scene, camera);
        dirty = false;
      }
    }
    frameId = requestAnimationFrame(frame);
  }
  frameId = requestAnimationFrame(frame);
  return () => {
    saveCamera();
    unsubscribe();
    events.abort();
    cancelAnimationFrame(frameId);
    observer.disconnect();
    orbit.removeEventListener('change', changed);
    orbit.dispose();
    terrain.dispose();
    markers.dispose();
    grid.dispose();
    scene.clear();
    renderer.dispose();
    queueMicrotask(() => { if (!canvas.isConnected) renderer.forceContextLoss(); });
  };
}
