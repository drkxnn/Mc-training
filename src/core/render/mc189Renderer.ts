import * as THREE from 'three';
import {
  CAMERA, COMBAT, getInterpolatedEntity, getMouseOver, getRotationVector, HITBOX,
  type BlockState, type LivingEntityState, type Mc189Simulation, type Vec3, type VoxelWorld,
} from '../physics/mc189';
import { CanvasPointerLock } from './pointerLock';
import { ProjectileMeshes } from './projectileMeshes';
import { TargetBoxMeshes, type RenderTargetBox } from './targetBoxMeshes';
import { TrajectoryMeshes, type RenderTrajectory } from './trajectoryMeshes';
import { blockTransform, VoxelMeshes, type BlockColor } from './voxelMeshes';

export type { RenderTargetBox, RenderTrajectory };

export interface Mc189RendererOptions {
  blockColor?: BlockColor;
  showHitboxes?: boolean;
  showExpanded?: boolean;
  showProjectileTrails?: boolean;
  onLockChange?: (locked: boolean) => void;
  onLockError?: (message: string) => void;
}

export function updateCamera(camera: THREE.PerspectiveCamera, sim: Mc189Simulation, baseFov: number) {
  const view = getInterpolatedEntity(sim.player, sim.renderPartialTicks);
  camera.position.set(view.x, view.y + view.eyeHeight, view.z);
  // Three looks down -Z. Use the actual quantized MC ray, preserving yaw at the poles.
  const look = getRotationVector(view.yaw, view.pitch);
  const horizontal = Math.hypot(look.x, look.z);
  const yaw = horizontal < 1e-8 ? Math.PI - view.yaw * Math.PI / 180 : Math.atan2(-look.x, -look.z);
  camera.rotation.set(Math.atan2(look.y, horizontal), yaw, 0, 'YXZ');
  const fov = Math.fround(Math.fround(baseFov) * view.fovModifier);
  if (fov !== camera.fov) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
}

function createModel(cube: THREE.BoxGeometry, edges: THREE.EdgesGeometry) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const suit = new THREE.MeshLambertMaterial();
  const trim = new THREE.MeshLambertMaterial();
  function part(x: number, y: number, z: number, w: number, h: number, d: number, mat = suit) {
    const mesh = new THREE.Mesh(cube, mat);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    body.add(mesh);
  }
  const height = HITBOX.playerHeight, width = HITBOX.playerWidth;
  part(0, height - 0.21, 0, 0.42, 0.42, 0.42);
  part(0, HITBOX.eyeHeightStanding, 0.211, 0.32, 0.075, 0.01, trim);
  part(0, 1.04, 0, 0.34, 0.68, 0.25);
  for (const sign of [-1, 1]) {
    part(sign * 0.2275, 1.035, 0, 0.1, 0.63, 0.21);
    part(sign * 0.095, 0.35, 0, 0.16, 0.7, 0.23, trim);
  }
  // The axis-aligned wireframes never inherit the body's rotation.
  function outline(margin: number, color: number) {
    const wire = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color }));
    wire.position.y = height / 2;
    wire.scale.set(width + 2 * margin, height + 2 * margin, width + 2 * margin);
    root.add(wire);
    return wire;
  }
  const box = outline(0, 0x111827);
  const expanded = outline(COMBAT.entityHitboxExpansion, 0xe99312);
  return {
    root,
    update(entity: LivingEntityState, t: number, targeted: boolean, showBox: boolean, showExpanded: boolean) {
      const pose = getInterpolatedEntity(entity, t);
      root.position.set(pose.x, pose.y, pose.z);
      body.rotation.y = -pose.yaw * Math.PI / 180;
      const hurt = entity.hurtResistantTime > COMBAT.maxHurtResistantTime / COMBAT.invulnerabilityThresholdDivisor;
      suit.color.setHex(hurt ? 0xf33232 : targeted ? 0x209660 : 0x3477b5);
      trim.color.setHex(hurt ? 0xa61616 : 0x1b2b40);
      box.visible = showBox;
      expanded.visible = showExpanded;
    },
    dispose() {
      root.removeFromParent();
      suit.dispose();
      trim.dispose();
      box.material.dispose();
      expanded.material.dispose();
    },
  };
}

export class Mc189Renderer {
  readonly pointerLock: CanvasPointerLock;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(CAMERA.defaultFov, 1, 0.03, 160);
  private readonly blocks: VoxelMeshes;
  private readonly shots = new ProjectileMeshes();
  private readonly targetBoxes = new TargetBoxMeshes();
  private readonly trajectories = new TrajectoryMeshes();
  private readonly cube = new THREE.BoxGeometry();
  private readonly edges = new THREE.EdgesGeometry(this.cube);
  private readonly selection = new THREE.LineSegments(this.edges, new THREE.LineBasicMaterial({ color: 0x080a0c }));
  private readonly models = new Map<LivingEntityState, ReturnType<typeof createModel>>();
  private readonly observer: ResizeObserver;
  private world?: VoxelWorld;
  private lastSim?: Mc189Simulation;
  private lastFov = CAMERA.defaultFov;
  private disposed = false;
  showHitboxes: boolean;
  showExpanded: boolean;
  showProjectileTrails: boolean;

  constructor(canvas: HTMLCanvasElement, options: Mc189RendererOptions = {}) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.pointerLock = new CanvasPointerLock(canvas, options);
    this.showHitboxes = options.showHitboxes ?? true;
    this.showExpanded = options.showExpanded ?? false;
    this.showProjectileTrails = options.showProjectileTrails ?? false;
    this.blocks = new VoxelMeshes(options.blockColor);
    this.scene.background = new THREE.Color(0xeaf0f5);
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(6, 12, 4);
    this.selection.matrixAutoUpdate = false;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xc3cedc, 1.9), sun, this.blocks.group, this.selection);
    this.scene.add(this.shots.group, this.targetBoxes.group, this.trajectories.group);
    const resize = () => {
      if (this.disposed) return;
      const width = Math.max(1, canvas.clientWidth), height = Math.max(1, canvas.clientHeight);
      this.renderer.setSize(width, height, false);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      if (this.lastSim) this.render(this.lastSim, this.lastFov);
    };
    this.observer = new ResizeObserver(resize);
    this.observer.observe(canvas);
    resize();
  }

  syncWorld(world: VoxelWorld) {
    this.world = world;
    this.blocks.syncWorld(world);
  }

  addBlockMesh(pos: Vec3, block: BlockState) {
    this.blocks.addBlockMesh(pos, block);
  }

  removeBlockMesh(pos: Vec3) {
    this.blocks.removeBlockMesh(pos);
  }

  setTargetBoxes(boxes: readonly RenderTargetBox[]) {
    this.targetBoxes.sync(boxes);
  }

  setTrajectories(trajectories: readonly RenderTrajectory[]) {
    this.trajectories.sync(trajectories);
  }

  render(sim: Mc189Simulation, fov = CAMERA.defaultFov) {
    if (this.disposed) throw new Error('Renderer disposed');
    this.lastSim = sim;
    this.lastFov = fov;
    if (this.world !== sim.world) this.syncWorld(sim.world);
    updateCamera(this.camera, sim, fov);
    const t = sim.renderPartialTicks;
    this.shots.sync(sim.projectiles, t, this.showProjectileTrails);
    const target = getMouseOver(sim.world, sim.player, sim.entities, sim.creative, sim.profile, t, sim.projectiles);
    this.selection.visible = target.type === 'BLOCK';
    if (target.type === 'BLOCK') {
      const p = target.blockPos;
      this.selection.matrix.copy(blockTransform(p, sim.world.getBlock(p.x, p.y, p.z)!, 0.004));
      this.selection.matrixWorldNeedsUpdate = true;
    }
    for (const [entity, model] of this.models) {
      if (!sim.entities.includes(entity)) {
        model.dispose();
        this.models.delete(entity);
      }
    }
    for (const entity of sim.entities) {
      let model = this.models.get(entity);
      if (!model) {
        model = createModel(this.cube, this.edges);
        this.models.set(entity, model);
        this.scene.add(model.root);
      }
      model.update(entity, t, target.type === 'ENTITY' && target.entity === entity,
        this.showHitboxes, this.showExpanded);
    }
    this.renderer.render(this.scene, this.camera);
    return target;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.observer.disconnect();
    this.pointerLock.dispose();
    this.blocks.dispose();
    this.shots.dispose();
    this.targetBoxes.dispose();
    this.trajectories.dispose();
    for (const model of this.models.values()) model.dispose();
    this.models.clear();
    this.cube.dispose();
    this.edges.dispose();
    this.selection.material.dispose();
    this.scene.clear();
    this.renderer.dispose();
    this.lastSim = this.world = undefined;
  }
}
