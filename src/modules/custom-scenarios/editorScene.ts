import {
  AxisAlignedBB, eyePosition, getRotationVector, Mc189Simulation, rayTraceBlocks, type Vec3,
} from '../../core/physics/mc189';
import { Mc189Renderer, type RenderTargetBox } from '../../core/render/mc189Renderer';
import { buildWorld, spawn, spawnBot } from '../../core/scenarios/arena';
import { gridDimensions } from '../../core/scenarios/validator';
import { gridBox } from './engine';
import type { Zone } from '../../core/scenarios/schema';
import { useAppStore } from '../../core/storage/appStore';
import { destination, zone, type BlueprintEditor, type Selection } from './blueprintEditor';

function box({ min, max }: Zone) {
  return new AxisAlignedBB(min.x, min.y, min.z, max.x, max.y, max.z);
}

export function pick(sim: Mc189Simulation, planeY: number): Selection | undefined {
  const hit = rayTraceBlocks(sim.world, sim.player, false, 1, { reach: 64, stopOnWater: true });
  if (hit) return { pos: hit.blockPos, face: hit.face };
  const origin = eyePosition(sim.player);
  const look = getRotationVector(sim.player.yaw, sim.player.pitch);
  const t = (planeY - origin.y) / look.y;
  if (!(t > 0 && t <= 64)) return;
  return { pos: { x: Math.floor(origin.x + look.x*t), y: planeY, z: Math.floor(origin.z + look.z*t) } };
}

export function bindEditor(canvas: HTMLCanvasElement, model: BlueprintEditor, status: (s: string) => void,
  setLocked: (locked: boolean) => void) {
  const doc = canvas.ownerDocument;
  const keys = new Set<string>();
  const renderer = new Mc189Renderer(canvas, {
    editorGrid: true, showHitboxes: false,
    onLockChange: locked => { keys.clear(); setLocked(locked); },
    onLockError: message => model.refresh(message),
  });
  const locked = () => doc.pointerLockElement === canvas;
  let { world } = model.draft;
  const start = world.playerSpawn;
  const camera = spawn(model.camera ?? { ...start, z: start.z - 7, y: start.y + 4, yaw: 0, pitch: 32 });
  const sim = new Mc189Simulation({ world: buildWorld(world), player: camera });
  sim.renderPartialTicks = 1;
  let boxes: RenderTargetBox[] = [];
  let planeY = 0;
  function sync() {
    const next = model.draft;
    if (world !== next.world) {
      // Only edit the render simulation. The runner constructs a fresh arena on test.
      world = next.world;
      const updated = buildWorld(world);
      const old = sim.world;
      const removed: Vec3[] = [];
      old.forEachBlock(p => { if (!updated.getBlock(p.x,p.y,p.z)) removed.push(p); });
      removed.forEach(p => old.removeBlock(p.x,p.y,p.z));
      updated.forEachBlock((p, state) => {
        if (old.getBlock(p.x,p.y,p.z) !== state) old.setBlock(p.x,p.y,p.z,state,updated.isPlaced(p.x,p.y,p.z));
      });
    }
    const { bots, gridTargets: grid } = next.entities;
    sim.entities.splice(0, sim.entities.length, ...bots.map(spawnBot));
    const s = world.playerSpawn;
    planeY = Math.floor(s.y) - 1;
    renderer.setEditorGrid({ x: Math.floor(s.x), y: planeY, z: Math.floor(s.z) });
    renderer.setGhostPose({ ...s, isSneaking: false });
    boxes = [];
    if (next.rules.goalZone) boxes.push({ id: 'goal', box: box(next.rules.goalZone), color: 0x209660, opacity: .14 });
    if (grid) {
      boxes.push({ id: 'grid', box: box(grid.zone), edgeColor: 0xe85d24, wireframeOnly: true });
      const shape = gridDimensions(grid);
      if (grid.size > 0 && shape.every(n => n > 0)) {
        const count = Math.min(32, grid.count, shape[0] * shape[1] * shape[2]);
        for (let i = 0; i < count; i++) boxes.push({ id: 'target-' + i, box: gridBox(grid, i), opacity: .45 });
      }
    }
    if (model.corner) boxes.push({ id: 'first', box: box(zone(model.corner, model.corner, 1)), color: 0xf0b025, opacity: .4 });
  }
  sync();
  const unsubscribe = model.subscribe(sync);

  function keyboard(e: KeyboardEvent) {
    if (e.type === 'keyup') { keys.delete(e.code); return; }
    if (!locked() && (e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')) return;
    if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyZ' || e.code === 'KeyY')) {
      e.preventDefault();
      if (e.code === 'KeyY' || e.shiftKey) model.redo();
      else model.undo();
      return;
    }
    if (!locked()) return;
    if (e.code === 'Space') e.preventDefault();
    keys.add(e.code);
  }
  function move(e: MouseEvent) {
    if (locked()) sim.look(e.movementX, -e.movementY, useAppStore.getState().settings.mcSensitivity / 200);
  }
  function click(e: MouseEvent) {
    if (!locked() || (e.button !== 0 && e.button !== 2)) return;
    const selection = pick(sim, planeY);
    if (selection) model.apply(selection, e.button === 0, camera);
  }
  const prevent = (e: Event) => e.preventDefault();
  doc.addEventListener('keydown', keyboard);
  doc.addEventListener('keyup', keyboard);
  doc.addEventListener('mousemove', move);
  canvas.addEventListener('mousedown', click);
  canvas.addEventListener('contextmenu', prevent);

  let last = performance.now(), frameId = 0, label = '';
  const down = (key: string) => Number(keys.has(key));
  function frame(now: number) {
    const amount = Math.min(.05, (now - last) / 1000) * 8;
    last = now;
    const forward = down('KeyW') - down('KeyS'), left = down('KeyA') - down('KeyD');
    const yaw = camera.yaw * Math.PI / 180;
    camera.posX += (left * Math.cos(yaw) - forward * Math.sin(yaw)) * amount;
    camera.posZ += (forward * Math.cos(yaw) + left * Math.sin(yaw)) * amount;
    camera.posY += (down('Space') - Math.max(down('ShiftLeft'), down('ShiftRight'))) * amount;
    const selection = pick(sim, planeY);
    const preview = boxes.slice();
    let next = 'Klicken zum Fliegen';
    if (locked()) {
      next = 'Esc · Maus freigeben';
      if (selection) {
        const { pos, face } = selection;
        const to = destination(selection);
        if (face) preview.push({ id: 'hit', box: box(zone(pos, pos, 1)).expand(.005), wireframeOnly: true });
        const at = model.tool === 'player' || model.tool === 'bot' ? { ...pos, y: pos.y + 1 } : to;
        preview.push({ id: 'build', box: box(zone(model.corner ?? at, at, 1)), color: 0x2079b0, opacity: .16 });
        next = [at.x, at.y, at.z].join(' / ') + ' · Esc für Maus';
      }
    }
    if (label !== next) status(label = next);
    renderer.setTargetBoxes(preview);
    renderer.render(sim, useAppStore.getState().settings.fov, model.material === 'ladder' ? 'ladder' :
      model.material === 'water' ? 'water_bucket' : 'blocks');
    frameId = requestAnimationFrame(frame);
  }
  frameId = requestAnimationFrame(frame);
  return () => {
    model.camera = { x: camera.posX, y: camera.posY, z: camera.posZ, yaw: camera.yaw, pitch: camera.pitch };
    unsubscribe();
    cancelAnimationFrame(frameId);
    doc.removeEventListener('keydown', keyboard);
    doc.removeEventListener('keyup', keyboard);
    doc.removeEventListener('mousemove', move);
    canvas.removeEventListener('mousedown', click);
    canvas.removeEventListener('contextmenu', prevent);
    renderer.dispose();
  };
}
