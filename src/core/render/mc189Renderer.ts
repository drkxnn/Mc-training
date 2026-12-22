import { Viewmodel } from './viewmodel';
import { HeldModels } from './heldModels';
import { BedwarsMatch } from '../physics/mc189/bedwars/bedwarsMatch';
import type { ArenaFixtures } from '../physics/mc189/bedwars/bedwarsState';
import { BedwarsMeshes, type Outfit } from './bedwarsMeshes';
import { ImpactParticles } from './impactParticles';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { FrameMeter, renderPixelRatio } from './frameMeter';
import { useAppStore } from '../storage/appStore';
import type { AppSettings } from '../types';
import { ContactShadows, Horizon } from './spatialDepth';
import { RangeGuides } from './rangeGuides';
import type { Item } from '../ui/hotbar';
import * as THREE from 'three';
import {
  CAMERA, COMBAT, formatReplayTickerEvents, getInterpolatedEntity, getMouseOver, getRotationVector,
  HITBOX, LivingEntityState, Mc189Simulation, ProjectileState, TICK_MS, VoxelWorld,
  applyDeltas, reconstructWorldAtTick, restoreBlock, wrapAngleTo180, viewBob,
  type BreakProgress, type BlockState, type GhostFrame, type RecordedEntityPose, type RecordedProjectilePose,
  type ReplayClip, type ReplayTickerItem, type Vec3,
} from '../physics/mc189';
import { GhostPlayerMesh } from './ghostMesh';
import { CanvasPointerLock } from './pointerLock';
import { TntMeshes } from './tntMeshes';
import { ProjectileMeshes } from './projectileMeshes';
import { TargetBoxMeshes, type RenderTargetBox } from './targetBoxMeshes';
import { TrajectoryMeshes, type RenderTrajectory } from './trajectoryMeshes';
import { blockTransform, VoxelMeshes, type BlockColor } from './voxelMeshes';

export type { RenderTargetBox, RenderTrajectory };

export const REPLAY_SPEED = 0.25;

export interface ReplayPlaybackState {
  readonly active: boolean;
  readonly playing: boolean;
  readonly speed: typeof REPLAY_SPEED;
  readonly currentTick: number;
  readonly startTick: number;
  readonly endTick: number;
  readonly frameIndex: number;
  readonly totalFrames: number;
  readonly eventsLine: string;
  readonly recentEvents: readonly ReplayTickerItem[];
}

export interface ReplayStartOptions {
  controlled?: boolean;
  fov?: number;
  onState?: (state: ReplayPlaybackState) => void;
  onExit?: () => void;
}

export interface Mc189RendererOptions {
  editorGrid?: boolean;
  rangeGuides?: boolean;
  blockColor?: BlockColor;
  showHitboxes?: boolean;
  showExpanded?: boolean;
  showProjectileTrails?: boolean;
  onLockChange?: (locked: boolean) => void;
  onLockError?: (message: string) => void;
}

export function updateCamera(camera: THREE.PerspectiveCamera, sim: Mc189Simulation, baseFov: number,
  { fovEffects, viewBobbing }: Pick<AppSettings, 'fovEffects' | 'viewBobbing'> = useAppStore.getState().settings) {
  const view = getInterpolatedEntity(sim.player, sim.renderPartialTicks);
  camera.position.set(view.x, view.y + view.eyeHeight, view.z);
  // Three looks down -Z. Use the actual quantized MC ray, preserving yaw at the poles.
  const look = getRotationVector(view.yaw, view.pitch);
  const horizontal = Math.hypot(look.x, look.z);
  const yaw = horizontal < 1e-8 ? Math.PI - view.yaw * Math.PI / 180 : Math.atan2(-look.x, -look.z);
  camera.rotation.set(Math.atan2(look.y, horizontal), yaw, 0, 'YXZ');
  const bob = viewBobbing ? viewBob(sim.player, sim.renderPartialTicks) : undefined;
  if (bob) {
    // Invert the model-view transform T * Rz * Rx for Three's camera.
    camera.rotateX(-bob.pitch).rotateZ(-bob.roll);
    camera.translateX(-bob.x).translateY(-bob.y);
  }
  const factor = Math.fround(1 + (view.fovModifier - 1) * (fovEffects / 100));
  const fov = Math.fround(Math.fround(baseFov) * factor);
  if (fov !== camera.fov) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  return bob;
}

const zones = { head: [1.35, 1.8], torso: [.675, 1.35], legs: [0, .675] } as const;
const zoneNames = Object.keys(zones) as (keyof typeof zones)[];
const redOutfit: Outfit = { head: 0xf3be91, torso: 0xe34954, legs: 0x742f44 };

// Partition the physical, axis-aligned player hitbox, independent of cosmetic yaw.
export function closestZone(eye: Vec3, feet: Vec3) {
  const margin = COMBAT.entityHitboxExpansion;
  const radius = HITBOX.playerWidth / 2 + margin;
  const dx = Math.max(0, Math.abs(eye.x - feet.x) - radius);
  const dz = Math.max(0, Math.abs(eye.z - feet.z) - radius);
  let nearest = zoneNames[0], min = Infinity;
  for (const name of zoneNames) {
    const [low, high] = zones[name];
    const dy = Math.max(0, feet.y + low - margin - eye.y, eye.y - feet.y - high - margin);
    const distance = Math.hypot(dx, dy, dz);
    if (distance < min) { min = distance; nearest = name; }
  }
  return nearest;
}

function createModel(cube: THREE.BoxGeometry, edges: THREE.EdgesGeometry) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  // BiPedModel uses pixels, positive Y down and forward along -Z. Convert
  // both axes to Three's world space, keeping the right arm on local -X.
  const pixel = HITBOX.playerHeight / 32;
  body.scale.setScalar(pixel);
  const paint = { head: new THREE.MeshLambertMaterial(), torso: new THREE.MeshLambertMaterial(),
    legs: new THREE.MeshLambertMaterial() };
  const ink = new THREE.LineBasicMaterial({ color: 0x2b2e33 });
  function joint(parent: THREE.Group, x: number, y: number, z = 0) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.order = 'ZYX';
    parent.add(group);
    return group;
  }
  function block(parent: THREE.Group, material: THREE.Material, x: number, y: number, z: number,
    w: number, h: number, d: number) {
    const mesh = new THREE.Mesh(cube, material);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    mesh.add(new THREE.LineSegments(edges, ink));
    parent.add(mesh);
    return mesh;
  }
  const head = joint(body, 0, 0), torso = joint(body, 0, 0);
  block(head, paint.head, 0, 4, 0, 8, 8, 8);
  block(torso, paint.torso, 0, -6, 0, 8, 12, 4);
  function limbs(side: number) {
    const arm = joint(body, side * 5, -2);
    const leg = joint(body, side * 1.9, -12);
    block(arm, paint.torso, side, -4, 0, 4, 12, 4);
    block(leg, paint.legs, 0, -6, 0, 4, 12, 4);
    return { arm, leg };
  }
  const right = limbs(-1), left = limbs(1);
  const legs = [right.leg, left.leg];

  const grip = joint(right.arm, -1, -8);
  const toolGrip = joint(grip, 0, 0, 2.5);
  toolGrip.rotation.x = Math.PI / 2;
  toolGrip.scale.setScalar(8);
  let tools: HeldModels | undefined;
  const sword = joint(grip, 0, 0), stick = joint(grip, 0, 0), bow = joint(grip, 0, 0);
  const wood = new THREE.MeshLambertMaterial({ color: 0x975e36 });
  const steel = new THREE.MeshLambertMaterial({ color: 0xc3e6ee });
  const guard = new THREE.MeshLambertMaterial({ color: 0x465668 });
  const eyes = joint(head, 0, 3.8, 4.05);
  for (const x of [-1.8, 1.8]) block(eyes, guard, x, 0, 0, 1, 1.5, .15);
  const fireball = joint(grip, 0, 0, 3);
  const flame = new THREE.MeshLambertMaterial({ color: 0xff8127, emissive: 0x802400, flatShading: true });
  const ball = new THREE.DodecahedronGeometry(3);
  const facets = new THREE.EdgesGeometry(ball);
  fireball.add(new THREE.Mesh(ball, flame), new THREE.LineSegments(facets, ink));
  block(stick, wood, 0, 0, 4, 1.2, 1.2, 13);
  block(sword, wood, 0, 0, 0, 1.3, 1.3, 6);
  block(sword, guard, 0, 0, 2.8, 1.5, 6, 1.2);
  block(sword, steel, 0, 0, 8, 1, 2, 10);
  block(sword, steel, 0, 0, 13.5, 1, 1, 1);
  block(bow, wood, 0, 0, 0, 1, 1, 7);
  const strings = [-1, 1].map(side => {
    block(bow, wood, 0, -1.5, side * 5.5, 1, 1, 5).rotation.x = side * Math.PI / 5;
    return block(bow, steel, 0, 0, 0, .14, .14, 1);
  });
  const height = HITBOX.playerHeight, width = HITBOX.playerWidth;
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
    update(entity: LivingEntityState, t: number, eye: Vec3, showBox: boolean, showExpanded: boolean,
      dark: boolean, competitive: boolean, outfit?: Outfit) {
      eyes.visible = !!outfit;
      const pose = getInterpolatedEntity(entity, t);
      root.position.set(pose.x, pose.y, pose.z);
      const lerp = THREE.MathUtils.lerp, rad = Math.PI / 180;
      const previous = entity.prevBodyYaw ?? entity.prevYaw;
      const yaw = previous + wrapAngleTo180((entity.bodyYaw ?? entity.yaw) - previous) * t;
      const lastHead = entity.prevHeadYaw ?? entity.prevYaw;
      const look = lastHead + wrapAngleTo180((entity.headYaw ?? entity.yaw) - lastHead) * t;
      const headYaw = THREE.MathUtils.clamp(wrapAngleTo180(look - yaw), -75, 75) * rad;
      const pitch = lerp(entity.prevHeadPitch ?? entity.prevPitch, entity.headPitch ?? entity.pitch, t) * rad;
      const sneak = lerp(entity.prevSneakAmount ?? 0, entity.sneakAmount ?? Number(entity.isSneaking), t);
      const hurt = entity.hurtTime > 0;
      const recoil = hurt ? Math.sin(Math.PI * (entity.hurtTime - t) / COMBAT.hurtAnimationTicks) * .1 : 0;
      body.position.y = pixel * (24 - sneak * 3);
      body.rotation.y = -yaw * rad;
      head.position.y = -sneak;
      head.rotation.set(pitch, -headYaw, 0, 'YXZ');

      const amount = entity.limbSwingAmount ?? 0;
      const stride = (entity.limbSwing ?? 0) - amount * (1 - t);
      const walk = Math.cos(stride * .6662) * lerp(entity.prevLimbSwingAmount ?? 0, amount, t);
      for (const leg of legs) {
        leg.position.y = -12 + 3 * sneak;
        leg.position.z = -.1 - 3.9 * sneak;
      }
      right.leg.rotation.x = walk * 1.4;
      left.leg.rotation.x = -walk * 1.4;

      const item = entity.isDrawingBow ? 'bow' : entity.heldItem ??
        (entity.knockbackLevel ? 'kb_stick' : entity.attackDamage > 1 || entity.isBlocking ? 'sword' : 'hand');
      sword.visible = item === 'sword';
      stick.visible = item === 'kb_stick';
      bow.visible = item === 'bow';
      fireball.visible = item === 'fireball';
      toolGrip.visible = item !== 'hand' && !sword.visible && !stick.visible && !bow.visible && !fireball.visible;
      if (toolGrip.visible) {
        tools ??= new HeldModels(true);
        const model = tools.get(item);
        if (model.root.parent !== toolGrip) {
          toolGrip.clear();
          toolGrip.add(model.root);
        }
      }
      if (bow.visible) {
        const draw = entity.isDrawingBow ? 5 : 0;
        strings.forEach((string, i) => {
          string.position.set(0, -3 - draw / 2, i ? 3.75 : -3.75);
          string.scale.z = Math.hypot(7.5, draw);
          string.rotation.x = (i ? -1 : 1) * Math.atan2(draw, 7.5);
        });
      }
      const last = entity.prevSwingProgress ?? 0, now = entity.swingProgress ?? 0;
      const swing = lerp(last, now < last ? now + 1 : now, t);
      const twist = Math.sin(Math.sqrt(swing) * Math.PI * 2) * .2;
      const arc = Math.sin((1 - (1 - swing) ** 4) * Math.PI) * 1.2;
      const lift = Math.sin(swing * Math.PI);
      torso.rotation.set(.5 * sneak - recoil, -twist, 0);
      right.arm.position.set(-5 * Math.cos(twist), -2, -5 * Math.sin(twist));
      left.arm.position.set(-right.arm.position.x, -2, -right.arm.position.z);
      const poseWeight = entity.isBlocking ? 3 : item === 'hand' ? 0 : 1;
      const base = poseWeight ? -walk * .5 - Math.PI / 10 * poseWeight : -walk;
      right.arm.rotation.set(base - arc - lift * (.7 - pitch) * .75 + .4 * sneak,
        (entity.isBlocking ? Math.PI / 6 : 0) - twist * 3, lift * .4);
      left.arm.rotation.set(walk + twist + .4 * sneak, -twist, 0);
      if (entity.isDrawingBow) {
        right.arm.rotation.set(pitch - Math.PI / 2, .1 - headYaw, 0);
        left.arm.rotation.set(pitch - Math.PI / 2, -.5 - headYaw, 0);
      }
      const age = (entity.ageTicks ?? 0) + t;
      const sway = Math.cos(age * .09) * .05 + .05, breathe = Math.sin(age * .067) * .05;
      right.arm.rotation.z -= sway;
      left.arm.rotation.z += sway;
      right.arm.rotation.x += breathe;
      left.arm.rotation.x -= breathe;
      const nearest = closestZone(eye, pose);
      for (const zone of zoneNames) {
        const tint = zone === nearest ? (competitive ? 0x57ff72 : 0x43c66e) : competitive ? 0xff653e : 0x7ca4bf;
        paint[zone].color.setHex(hurt ? 0xf33232 : outfit?.[zone] ?? tint);
        paint[zone].emissive.copy(paint[zone].color).multiplyScalar(competitive ? .3 : 0);
      }
      ink.color.setHex(competitive ? 0x0b1020 : 0x2b2e33);
      box.visible = showBox;
      box.material.color.setHex(dark ? 0x9db6d2 : 0x111827);
      expanded.visible = showExpanded;
    },
    dispose() {
      root.removeFromParent();
      tools?.dispose();
      ink.dispose();
      ball.dispose();
      facets.dispose();
      for (const material of [wood, steel, guard, flame]) material.dispose();
      for (const mat of Object.values(paint)) mat.dispose();
      box.material.dispose();
      expanded.material.dispose();
    },
  };
}

function applyEntityPose(target: LivingEntityState, pose: RecordedEntityPose) {
  target.alive = pose.alive ?? true;
  target.inWater = pose.inWater ?? false;
  target.isClimbing = pose.isClimbing ?? false;
  target.fallDistance = pose.fallDistance ?? 0;
  target.onGround = pose.onGround;
  target.fovModifier = pose.fovModifier;
  target.prevFovModifier = pose.prevFovModifier;
  target.stride = pose.stride ?? 0;
  target.prevStride = pose.prevStride ?? 0;
  target.walkDistance = pose.walkDistance ?? 0;
  target.prevWalkDistance = pose.prevWalkDistance ?? 0;
  target.id = pose.id;
  target.posX = pose.x;
  target.posY = pose.y;
  target.posZ = pose.z;
  target.prevPosX = pose.prevX;
  target.prevPosY = pose.prevY;
  target.prevPosZ = pose.prevZ;
  target.yaw = pose.yaw;
  target.pitch = pose.pitch;
  target.prevYaw = pose.prevYaw;
  target.prevPitch = pose.prevPitch;
  // Replay poses already contain head angles. Clear any live rig offsets
  // when a pooled actor is reused for a different frame or recording.
  target.headYaw = target.headPitch = target.prevHeadYaw = target.prevHeadPitch = undefined;
  target.isSneaking = pose.isSneaking;
  target.isSprinting = pose.isSprinting;
  target.isBlocking = pose.isBlocking;
  target.hurtTime = pose.hurtTime ?? Math.max(0, pose.hurtResistantTime - pose.maxHurtResistantTime / 2);
  target.isDrawingBow = pose.isDrawingBow ?? false;
  const animation = pose.animation;
  target.ageTicks = animation?.ageTicks ?? 0;
  target.bodyYaw = animation?.bodyYaw ?? pose.yaw;
  target.prevBodyYaw = animation?.prevBodyYaw ?? pose.prevYaw;
  target.limbSwing = animation?.limbSwing ?? 0;
  target.limbSwingAmount = animation?.limbSwingAmount ?? 0;
  target.prevLimbSwingAmount = animation?.prevLimbSwingAmount ?? 0;
  target.swingProgress = animation?.swingProgress ?? 0;
  target.prevSwingProgress = animation?.prevSwingProgress ?? 0;
  target.sneakAmount = animation?.sneakAmount ?? Number(pose.isSneaking);
  target.prevSneakAmount = animation?.prevSneakAmount ?? target.sneakAmount;
  target.heldItem = animation?.heldItem;
  target.hurtResistantTime = pose.hurtResistantTime;
  target.maxHurtResistantTime = pose.maxHurtResistantTime;
}

function applyProjectilePose(target: ProjectileState, pose: RecordedProjectilePose) {
  target.motionX = pose.motionX ?? pose.x - pose.prevX;
  target.motionY = pose.motionY ?? pose.y - pose.prevY;
  target.motionZ = pose.motionZ ?? pose.z - pose.prevZ;
  target.posX = pose.x;
  target.posY = pose.y;
  target.posZ = pose.z;
  target.prevPosX = pose.prevX;
  target.prevPosY = pose.prevY;
  target.prevPosZ = pose.prevZ;
  target.yaw = pose.yaw;
  target.pitch = pose.pitch;
  target.prevYaw = pose.prevYaw;
  target.prevPitch = pose.prevPitch;
  target.inGround = pose.inGround;
}

export class Mc189Renderer {
  readonly pointerLock: CanvasPointerLock;
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly meter: FrameMeter;
  private readonly scene = new THREE.Scene();
  private readonly sun = new THREE.DirectionalLight();
  private readonly sky = new THREE.HemisphereLight();
  private readonly unsubscribeDisplay: () => void;
  private readonly horizon = new Horizon();
  private readonly shadows = new ContactShadows();
  private readonly guides?: RangeGuides;
  private preset: AppSettings['graphicPreset'] = 'modern-clean';
  private dark = false;
  private readonly grid?: THREE.GridHelper;
  private readonly camera = new THREE.PerspectiveCamera(CAMERA.defaultFov, 1, 0.03, 160);
  private readonly blocks: VoxelMeshes;
  private readonly particles: ImpactParticles;
  private readonly tnt = new TntMeshes();
  private readonly shots = new ProjectileMeshes();
  private readonly targetBoxes = new TargetBoxMeshes();
  private readonly trajectories = new TrajectoryMeshes();
  private readonly ghost = new GhostPlayerMesh();
  private readonly cube = new THREE.BoxGeometry();
  private readonly edges = new THREE.EdgesGeometry(this.cube);
  private readonly cracks = new THREE.LineSegments(this.edges, new THREE.LineBasicMaterial());
  private readonly selection = new LineSegments2(new LineSegmentsGeometry().fromEdgesGeometry(this.edges),
    new LineMaterial({ color: 0x080a0c, alphaToCoverage: true }));
  private readonly models = new Map<LivingEntityState, ReturnType<typeof createModel>>();
  private fixtures?: BedwarsMeshes;
  private readonly visibleActors: LivingEntityState[] = [];
  private readonly observer: ResizeObserver;
  private viewportHeight = 1;
  private world?: VoxelWorld;
  private lastSim?: Mc189Simulation;
  private readonly viewmodel = new Viewmodel();
  private heldItem: Item = 'hand';
  private lastFov = CAMERA.defaultFov;
  private disposed = false;
  private replayState?: {
    controlled: boolean;
    clip: ReplayClip;
    fov: number;
    onState?: (state: ReplayPlaybackState) => void;
    onExit?: () => void;
    world: VoxelWorld;
    player: LivingEntityState;
    entities: Map<number, LivingEntityState>;
    projectiles: Map<number, ProjectileState>;
    activeEntities: LivingEntityState[];
    activeShots: ProjectileState[];
    seen: Set<number>;
    fixtures?: ArenaFixtures;
    sim: Mc189Simulation;
    tickFloat: number;
    appliedIndex: number;
    playing: boolean;
    lastFrameMs: number;
    rafId: number;
    lastEmittedTick: number;
    lastEmittedPlaying: boolean;
    onKeyDown: (e: KeyboardEvent) => void;
    savedGhostVisible: boolean;
    savedBoxesVisible: boolean;
    savedTrajectoriesVisible: boolean;
  };
  showHitboxes: boolean;
  showExpanded: boolean;
  showProjectileTrails: boolean;

  constructor(canvas: HTMLCanvasElement, options: Mc189RendererOptions = {}) {
    this.canvas = canvas;
    this.meter = new FrameMeter(canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.pointerLock = new CanvasPointerLock(canvas, {
      ...options, onRawInput: useAppStore.getState().setRawInputSupported,
    });
    this.showHitboxes = options.showHitboxes ?? true;
    this.showExpanded = options.showExpanded ?? false;
    this.showProjectileTrails = options.showProjectileTrails ?? false;
    this.blocks = new VoxelMeshes(options.blockColor);
    this.particles = new ImpactParticles((pos, block, placed) => this.blocks.blockColor(pos, block, placed));
    this.scene.add(this.particles.group);
    this.scene.add(this.horizon.mesh, this.shadows.group);
    if (options.rangeGuides) {
      this.guides = new RangeGuides();
      this.scene.add(this.guides.group);
    }
    if (options.editorGrid) {
      this.grid = new THREE.GridHelper(80, 80, 0x7d93a7, 0xb5c4d2);
      this.grid.material.transparent = true;
      this.grid.material.opacity = .55;
      this.scene.add(this.grid);
    }
    this.sun.position.set(6, 12, 4);
    this.cracks.visible = this.cracks.matrixAutoUpdate = false;
    this.scene.add(this.cracks);
    this.selection.matrixAutoUpdate = false;
    this.scene.add(this.sky, this.sun, this.blocks.group, this.selection);
    this.scene.add(this.tnt.group, this.shots.group, this.targetBoxes.group, this.trajectories.group, this.ghost.group);
    this.applyDisplay(useAppStore.getState().settings);
    this.unsubscribeDisplay = useAppStore.subscribe(({ settings }, previous) => {
      const before = previous.settings;
      if (before === settings) return;
      const styleChanged = settings.theme !== before.theme || settings.graphicPreset !== before.graphicPreset ||
        settings.blockOutlineThickness !== before.blockOutlineThickness || settings.showParticles !== before.showParticles ||
        settings.showRangeGuides !== before.showRangeGuides || settings.showFpsHud !== before.showFpsHud;
      if (styleChanged) this.applyDisplay(settings);
      if (settings.renderScale !== before.renderScale) this.resize();
      else if (styleChanged || settings.fovEffects !== before.fovEffects ||
        settings.viewBobbing !== before.viewBobbing) this.redraw();
    });
    this.observer = new ResizeObserver(this.resize);
    this.observer.observe(canvas.parentElement ?? canvas);
    canvas.ownerDocument.addEventListener('fullscreenchange', this.resize);
    window.addEventListener('resize', this.resize);
    this.resize();
  }

  private resize = () => {
    if (this.disposed) return;
    const width = Math.max(1, this.canvas.clientWidth), height = Math.max(1, this.canvas.clientHeight);
    const ratio = renderPixelRatio(useAppStore.getState().settings.renderScale, window.devicePixelRatio);
    if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.viewportHeight = height;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.redraw();
  };

  private redraw() {
    // Paused training and paused replays may have no animation loop.
    if (this.replayState) this.renderReplayFrame();
    else if (this.lastSim) this.render(this.lastSim, this.lastFov);
  }

  private applyDisplay({ theme, graphicPreset, blockOutlineThickness, showParticles, showRangeGuides, showFpsHud }: AppSettings) {
    this.meter.enable(showFpsHud);
    this.particles.enable(showParticles);
    const dark = theme === 'dark';
    this.dark = dark;
    this.preset = graphicPreset;
    this.blocks.apply(graphicPreset, blockOutlineThickness, dark);
    this.horizon.apply(this.scene, graphicPreset, dark);
    this.guides?.apply(showRangeGuides, dark);
    const warm = graphicPreset === 'warm-stylized';
    this.sky.color.setHex(warm ? 0xffe6ca : dark ? 0xe0ebff : 0xffffff);
    this.sky.groundColor.setHex(warm ? 0xca93a0 : dark ? 0xb4c3db : 0xc3cedc);
    this.sky.intensity = dark ? 1.65 : 2.15;
    this.sun.color.setHex(warm ? 0xffc982 : 0xffffff);
    this.sun.position.set(warm ? -9 : 6, warm ? 8 : 12, 4);
    this.sun.intensity = warm ? 2 : dark ? 1.35 : 1.55;
    this.selection.material.color.setHex(dark ? 0xffda86 : 0x080a0c);
    this.selection.material.visible = blockOutlineThickness > 0;
    this.selection.material.linewidth = blockOutlineThickness;
    if (this.grid) {
      this.grid.material.color.setHex(dark ? 0xa2c2e8 : 0xffffff);
      this.grid.material.opacity = dark ? .8 : .55;
    }
    this.targetBoxes.setDark(dark, graphicPreset === 'competitive');
    this.viewmodel.setDark(dark);
  }

  get isReplaying(): boolean {
    return this.replayState !== undefined;
  }

  setGhostPose(pose: GhostFrame | null) {
    this.ghost.update(pose);
  }

  setEditorGrid(origin: Vec3) {
    this.grid?.position.set(origin.x, origin.y - .005, origin.z);
  }

  startReplay(clip: ReplayClip, options: ReplayStartOptions = {}) {
    if (this.disposed || clip.frames.length === 0) return;
    this.teardownReplay(false);
    this.pointerLock.release();
    this.pointerLock.enabled = false;

    const world = new VoxelWorld();
    for (const entry of clip.baseBlocks) {
      world.setBlock(entry.pos.x, entry.pos.y, entry.pos.z, restoreBlock(entry.block), entry.placed);
    }
    const player = new LivingEntityState(0, 0, 0);
    const sim = new Mc189Simulation({ world, player, entities: [] });
    const savedGhostVisible = this.ghost.group.visible;
    const savedBoxesVisible = this.targetBoxes.group.visible;
    const savedTrajectoriesVisible = this.trajectories.group.visible;
    this.ghost.group.visible = false;
    this.targetBoxes.group.visible = false;
    this.trajectories.group.visible = false;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.key === 'Escape') {
        e.preventDefault();
        this.stopReplay();
      }
    };
    if (!options.controlled) this.canvas.ownerDocument.addEventListener('keydown', onKeyDown);

    this.replayState = {
      controlled: !!options.controlled,
      clip,
      fov: options.fov ?? this.lastFov,
      onState: options.onState,
      onExit: options.onExit,
      world,
      player,
      entities: new Map(),
      projectiles: new Map(),
      activeEntities: [],
      activeShots: [],
      seen: new Set(),
      fixtures: clip.fixtures && { bases: clip.fixtures.bases, generators: clip.fixtures.generators.map(g => ({ ...g })) },
      sim,
      tickFloat: 0,
      appliedIndex: -1,
      playing: !options.controlled,
      lastFrameMs: performance.now(),
      rafId: 0,
      lastEmittedTick: -1,
      lastEmittedPlaying: false,
      onKeyDown,
      savedGhostVisible,
      savedBoxesVisible,
      savedTrajectoriesVisible,
    };

    this.syncWorld(world);
    const replay = this.replayState;
    this.renderReplayFrame(true);
    if (replay === this.replayState && replay.playing) replay.rafId = requestAnimationFrame(this.replayLoop);
  }

  seekReplay(tick: number) {
    const r = this.replayState;
    if (!r?.controlled || !Number.isFinite(tick)) return;
    r.tickFloat = Math.max(0, Math.min(tick, r.clip.frames.length));
    const index = Math.floor(r.tickFloat) - 1;
    if (index < r.appliedIndex || index > r.appliedIndex + 10) {
      r.world = reconstructWorldAtTick({ initialBlocks: r.clip.baseBlocks, frames: r.clip.frames }, index + 1);
      r.sim = new Mc189Simulation({ world: r.world, player: r.player });
      this.syncWorld(r.world);
      r.appliedIndex = index;
      r.projectiles.clear();
    }
    this.renderReplayFrame();
  }

  restartReplay() {
    const r = this.replayState;
    if (!r || this.disposed) return;
    if (r.controlled) return this.seekReplay(0);
    cancelAnimationFrame(r.rafId);
    const world = new VoxelWorld();
    for (const entry of r.clip.baseBlocks) {
      world.setBlock(entry.pos.x, entry.pos.y, entry.pos.z, restoreBlock(entry.block), entry.placed);
    }
    r.world = world;
    r.entities.clear();
    r.projectiles.clear();
    r.sim = new Mc189Simulation({ world, player: r.player, entities: [] });
    r.tickFloat = 0;
    r.appliedIndex = -1;
    r.playing = true;
    r.lastFrameMs = performance.now();
    r.lastEmittedTick = -1;
    this.syncWorld(world);
    this.renderReplayFrame(true);
    if (r === this.replayState && r.playing) r.rafId = requestAnimationFrame(this.replayLoop);
  }

  stopReplay() {
    this.teardownReplay(true);
  }

  private teardownReplay(restoreLive: boolean) {
    const r = this.replayState;
    if (!r) return;
    this.replayState = undefined;
    cancelAnimationFrame(r.rafId);
    this.canvas.ownerDocument.removeEventListener('keydown', r.onKeyDown);
    r.entities.clear();
    r.projectiles.clear();
    this.ghost.group.visible = r.savedGhostVisible;
    this.targetBoxes.group.visible = r.savedBoxesVisible;
    this.trajectories.group.visible = r.savedTrajectoriesVisible;
    this.pointerLock.enabled = true;

    if (restoreLive && !this.disposed) {
      if (this.lastSim) {
        this.syncWorld(this.lastSim.world);
        this.render(this.lastSim, this.lastFov);
      } else {
        this.syncWorld(new VoxelWorld());
        this.shots.sync([], 0, false);
        this.syncFixtures(r.world, 0);
        this.targetBoxes.sync([]);
        this.syncModels(r.world, [], 0);
      }
      r.onExit?.();
    }
  }

  private replayLoop = (now: number) => {
    const r = this.replayState;
    if (!r || this.disposed || !r.playing) return;
    const dt = Math.min(100, Math.max(0, now - r.lastFrameMs));
    r.lastFrameMs = now;
    const maxIndex = Math.max(0, r.clip.frames.length - 1);
    r.tickFloat += (dt * REPLAY_SPEED) / TICK_MS;
    if (r.tickFloat >= maxIndex) {
      r.tickFloat = maxIndex;
      r.playing = false;
    }
    this.renderReplayFrame();
    if (r === this.replayState && r.playing) {
      r.rafId = requestAnimationFrame(this.replayLoop);
    }
  };

  private renderReplayFrame(forceEmit = false) {
    const r = this.replayState;
    if (!r || this.disposed) return;
    const frames = r.clip.frames;
    const maxIndex = frames.length - 1;
    // Tick zero is the world before the first movement. Integer seeks show the exact post-tick pose.
    const whole = Math.floor(r.tickFloat);
    // At a reset or teleport do not interpolate from the new arena while the old world is still visible.
    const next = frames[whole];
    const discontinuity = r.controlled && whole > 0 && next &&
      (next.arenaReset || next.events.some(e => e.kind === 'enderPearlTeleport' || e.kind === 'respawn' ||
        e.kind === 'death' || e.kind === 'kill' || e.kind === 'finalKill'));
    const frameIndex = r.controlled ? Math.max(0, (discontinuity ? whole : Math.ceil(r.tickFloat)) - 1) : Math.min(maxIndex, whole);
    const worldIndex = r.controlled ? whole - 1 : frameIndex;
    const partial = r.controlled ? Math.min(1, r.tickFloat - frameIndex) : frameIndex >= maxIndex ? 1 : r.tickFloat - frameIndex;

    // Apply block deltas forward sequentially up to frameIndex
    while (r.appliedIndex < worldIndex) {
      r.appliedIndex++;
      if (frames[r.appliedIndex].arenaReset) r.projectiles.clear();
      applyDeltas(r.world, frames[r.appliedIndex].blockDeltas);
    }

    const frame = frames[frameIndex];
    applyEntityPose(r.player, frame.player);
    if (r.controlled) {
      const previous = frames[frameIndex - 1];
      if (previous && !frame.arenaReset) {
        r.player.prevYaw = frame.player.yaw - wrapAngleTo180(frame.player.yaw - previous.player.yaw);
        r.player.prevPitch = previous.player.pitch;
      }
      this.targetBoxes.group.visible = true;
      this.targetBoxes.sync(frames[Math.max(0, worldIndex)].targetBoxes ?? []);
    }
    r.sim.renderPartialTicks = partial;

    // Update entities by id
    const { seen, activeEntities, activeShots } = r;
    seen.clear();
    activeEntities.length = 0;
    for (const ep of frame.entities) {
      seen.add(ep.id);
      let ent = r.entities.get(ep.id);
      if (!ent) {
        ent = new LivingEntityState(ep.x, ep.y, ep.z);
        r.entities.set(ep.id, ent);
      }
      applyEntityPose(ent, ep);
      activeEntities.push(ent);
    }
    for (const id of r.entities.keys()) if (!seen.has(id)) r.entities.delete(id);

    // Update projectiles by id
    seen.clear();
    activeShots.length = 0;
    for (const pp of frame.projectiles) {
      seen.add(pp.id);
      let shot = r.projectiles.get(pp.id);
      if (!shot || shot.type !== pp.type) {
        shot = new ProjectileState(pp.id, pp.type, r.player, pp.x, pp.y, pp.z);
        r.projectiles.set(pp.id, shot);
      }
      applyProjectilePose(shot, pp);
      activeShots.push(shot);
    }
    for (const id of r.projectiles.keys()) if (!seen.has(id)) r.projectiles.delete(id);

    const state = frames[Math.max(0, worldIndex)].metrics?.bedwars;
    if (state) {
      r.sim.tickCount = whole;
      r.sim.swingTick = state.swingTick;
      r.player.bowChargeTicks = state.bowChargeTicks;
    }
    const bob = updateCamera(this.camera, r.sim, r.fov);
    this.particles.bind(undefined);
    this.selection.visible = false;
    this.showBreaking(r.world, frames[worldIndex]?.breaking);
    this.tnt.sync(frame.primedTnt ?? [], partial);
    this.shots.sync(activeShots, partial, this.showProjectileTrails);

    if (r.fixtures && r.clip.fixtures) {
      for (let i = 0; i < r.fixtures.generators.length; i++) {
        r.fixtures.generators[i].count = state?.generatorCounts[i] ?? r.clip.fixtures.generators[i].count;
      }
    }
    this.syncFixtures(r.world, r.tickFloat, r.fixtures);
    this.syncModels(r.world, activeEntities, partial);
    this.renderer.render(this.scene, this.camera);
    if (state && r.player.alive) {
      this.viewmodel.update(r.sim, this.camera.aspect, state.held, bob);
      this.viewmodel.render(this.renderer);
    }
    this.meter.frame();

    if (!r.controlled && (forceEmit || frame.tick !== r.lastEmittedTick || r.playing !== r.lastEmittedPlaying)) {
      r.lastEmittedTick = frame.tick;
      r.lastEmittedPlaying = r.playing;
      const recentEvents = formatReplayTickerEvents(frames, frame.tick, 6);
      r.onState?.({
        active: true,
        playing: r.playing,
        speed: REPLAY_SPEED,
        currentTick: frame.tick,
        startTick: r.clip.startTick,
        endTick: r.clip.endTick,
        frameIndex,
        totalFrames: frames.length,
        eventsLine: recentEvents.map((e) => e.text).join(' | '),
        recentEvents,
      });
    }
  }

  private showBreaking(world: VoxelWorld, progress?: BreakProgress) {
    this.cracks.visible = false;
    if (!progress) return;
    const { blockPos: p, stage } = progress;
    const block = world.getBlock(p.x, p.y, p.z);
    if (!block) return;
    // A second frame expands and changes from red to green across ten server stages.
    this.cracks.material.color.setHSL(stage / 27, 1, 0.5);
    blockTransform(p, block, 0.018 + stage * 0.012, this.cracks.matrix);
    this.cracks.matrixWorldNeedsUpdate = this.cracks.visible = true;
  }

  syncWorld(world: VoxelWorld) {
    this.tnt.sync([], 0);
    this.cracks.visible = this.selection.visible = false;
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

  render(sim: Mc189Simulation, fov = CAMERA.defaultFov, item = this.heldItem) {
    if (this.disposed) throw new Error('Renderer disposed');
    this.heldItem = item;
    this.particles.bind(sim);
    this.lastSim = sim;
    this.lastFov = fov;
    if (this.world !== sim.world) this.syncWorld(sim.world);
    const bob = updateCamera(this.camera, sim, fov);
    const t = sim.renderPartialTicks;
    this.showBreaking(sim.world, sim.breaking.progress ?? (sim instanceof BedwarsMatch ? sim.macro?.breaking.progress : undefined));
    this.tnt.sync(sim.primedTnt, t);
    this.shots.sync(sim.projectiles, t, this.showProjectileTrails);
    const target = getMouseOver(sim.world, sim.player, sim.entities, sim.creative, sim.profile, t, sim.projectiles);
    this.selection.visible = this.selection.material.visible && !this.grid && target.type === 'BLOCK';
    if (target.type === 'BLOCK') {
      const p = target.blockPos;
      blockTransform(p, sim.world.getBlock(p.x, p.y, p.z)!, 0.004, this.selection.matrix);
      this.selection.matrixWorldNeedsUpdate = true;
    }
    this.syncFixtures(sim.world, sim.tickCount + t, sim instanceof BedwarsMatch
      ? { bases: sim.map.bases, generators: sim.generators } : undefined);
    this.syncModels(sim.world, sim.entities, t);
    this.particles.update(sim.tickCount + t, this.camera);
    this.renderer.render(this.scene, this.camera);
    if (sim.player.alive) {
      this.viewmodel.update(sim, this.camera.aspect, item, bob);
      this.viewmodel.render(this.renderer);
    }
    this.meter.frame();
    return target;
  }

  private syncFixtures(world: VoxelWorld, tick: number, data?: ArenaFixtures) {
    if (data?.bases !== this.fixtures?.fixtures.bases) {
      this.fixtures?.dispose();
      this.fixtures = data && new BedwarsMeshes(data);
      if (this.fixtures) this.scene.add(this.fixtures.group);
    }
    if (data) this.fixtures?.update(world, data.generators, tick, this.camera);
  }

  private syncModels(world: VoxelWorld, actors: readonly LivingEntityState[], t: number) {
    const entities = this.visibleActors;
    entities.length = 0;
    for (const actor of actors) if (!this.fixtures || actor.alive) entities.push(actor);
    if (this.fixtures) for (const vendor of this.fixtures.vendors.keys()) entities.push(vendor);
    this.horizon.mesh.position.copy(this.camera.position);
    this.guides?.resizeLabels(this.viewportHeight, this.camera.fov);
    this.shadows.begin(this.preset);
    for (const [entity, model] of this.models) {
      if (!entities.includes(entity)) {
        model.dispose();
        this.models.delete(entity);
      }
    }
    for (const entity of entities) {
      let model = this.models.get(entity);
      if (!model) {
        model = createModel(this.cube, this.edges);
        this.models.set(entity, model);
        this.scene.add(model.root);
      }
      const vendor = this.fixtures?.vendors.get(entity);
      const outfit = vendor ?? (this.fixtures && redOutfit);
      model.update(entity, t, this.camera.position, !vendor && this.showHitboxes, !vendor && this.showExpanded,
        this.dark, this.preset === 'competitive', outfit);
      const { x, y, z } = model.root.position;
      this.shadows.add(world, x, y, z, 1.15);
    }
    for (const { box, wireframeOnly } of this.targetBoxes.visibleBoxes) {
      if (wireframeOnly) continue;
      const x = (box.minX + box.maxX) / 2, z = (box.minZ + box.maxZ) / 2;
      const width = Math.max(.8, box.maxX - box.minX) * 1.3;
      this.shadows.add(world, x, box.minY, z, width, this.guides?.surfaceAt(x, z));
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribeDisplay();
    this.meter.dispose();
    this.teardownReplay(false);
    this.observer.disconnect();
    this.canvas.ownerDocument.removeEventListener('fullscreenchange', this.resize);
    window.removeEventListener('resize', this.resize);
    this.horizon.dispose();
    this.shadows.dispose();
    this.guides?.dispose();
    this.grid?.dispose();
    this.pointerLock.dispose();
    this.viewmodel.dispose();
    this.fixtures?.dispose();
    this.particles.dispose();
    this.blocks.dispose();
    this.tnt.dispose();
    this.shots.dispose();
    this.targetBoxes.dispose();
    this.trajectories.dispose();
    this.ghost.dispose();
    for (const model of this.models.values()) model.dispose();
    this.models.clear();
    this.visibleActors.length = 0;
    this.cube.dispose();
    this.edges.dispose();
    this.cracks.material.dispose();
    this.selection.geometry.dispose();
    this.selection.material.dispose();
    this.scene.clear();
    // React can remount on the same canvas. Reset 2D texture unpack flags before
    // the next WebGLRenderer initializes its WebGL2 array and 3D placeholders.
    const gl = this.renderer.getContext();
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.renderer.dispose();
    // StrictMode can immediately reuse a mounted canvas. Only release the
    // browser's WebGL context once that canvas has actually left the DOM.
    queueMicrotask(() => {
      if (!this.canvas.isConnected && !gl.isContextLost()) this.renderer.forceContextLoss();
    });
    this.lastSim = this.world = undefined;
  }
}
