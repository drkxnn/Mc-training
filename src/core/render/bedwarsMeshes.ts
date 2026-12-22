import * as THREE from 'three';
import { LivingEntityState, TICK, type Vec3, type VoxelWorld } from '../physics/mc189';
import { center, TEAMS, type Base, type Team } from '../physics/mc189/bedwars/bedwarsMap';
import type { Generator, Resource } from '../physics/mc189/bedwars/bedwarsState';

export interface ArenaFixtures {
  bases: Record<Team, Base>;
  generators: readonly Generator[];
}
export type Outfit = { head: number; torso: number; legs: number };
const color = { iron: 0xe5edf5, gold: 0xffc343, diamond: 0x4bddfd, emerald: 0x13d99b };
const gemNames = { diamond: 'Diamant', emerald: 'Smaragd' };

export function generatorLabel(g: Generator, tick: number) {
  if (g.resource === 'iron' || g.resource === 'gold') return '';
  const seconds = Math.ceil((g.interval - Math.floor(tick) % g.interval) / TICK.ticksPerSecond);
  return gemNames[g.resource] + ' · ' + (g.count === 4 ? 'Voll' : seconds + ' s') + (g.count ? '  ×' + g.count : '');
}

/** Sprites stay in world space with normal depth testing. Textures only change on second boundaries. */
function sign(position: Vec3, accent: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, transparent: true }));
  sprite.position.set(position.x, position.y, position.z);
  let previous = '';
  return {
    sprite,
    update(text: string, camera: THREE.Camera, range: number) {
      const d = camera.position.distanceTo(sprite.position);
      sprite.visible = d < range && d > .6;
      if (!sprite.visible) return;
      const scale = THREE.MathUtils.clamp(d * .042, .28, .76);
      sprite.scale.set(scale * canvas.width / canvas.height, scale, 1);
      if (text === previous) return;
      previous = text;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.font = 'bold 43px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const w = Math.min(506, ctx.measureText(text).width + 58);
      ctx.fillStyle = 'rgba(11, 23, 39, .92)';
      ctx.beginPath();
      ctx.roundRect((512 - w) / 2, 4, w, 88, 16);
      ctx.fill();
      ctx.fillStyle = '#' + accent.toString(16).padStart(6, '0');
      ctx.fillRect((512 - w) / 2 + 19, 28, 6, 40);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, 262, 48, 448);
      map.needsUpdate = true;
    },
    dispose() { sprite.material.dispose(); map.dispose(); },
  };
}

function drop(resource: Resource) {
  const gem = resource === 'diamond' || resource === 'emerald';
  const geometry = gem ? new THREE.OctahedronGeometry(.25) : new THREE.BoxGeometry(.4, .14, .23);
  const material = new THREE.MeshLambertMaterial({
    color: color[resource], emissive: color[resource], emissiveIntensity: .24, flatShading: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  const ink = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial({ color: 0x24374a }));
  mesh.add(ink);
  return {
    mesh,
    dispose() { geometry.dispose(); material.dispose(); ink.geometry.dispose(); ink.material.dispose(); },
  };
}

/** Cosmetic geometry for the shared scene. Vendors do not participate in combat or motion. */
export class BedwarsMeshes {
  readonly group = new THREE.Group();
  readonly vendors = new Map<LivingEntityState, Outfit>();
  private readonly shopSigns: { label: ReturnType<typeof sign>; text: string }[] = [];
  private readonly drops: { model: ReturnType<typeof drop>; label?: ReturnType<typeof sign> }[] = [];
  private readonly beds: { pos: Vec3; mesh: THREE.Group }[] = [];
  private readonly cube = new THREE.BoxGeometry();
  private readonly pillow = new THREE.MeshLambertMaterial({ color: 0xfff6e8 });
  private readonly trim = new THREE.MeshLambertMaterial({ color: 0x8c5c37 });

  constructor(readonly fixtures: ArenaFixtures) {
    for (const team of TEAMS) {
      const base = fixtures.bases[team];
      for (const kind of ['shop', 'upgrades'] as const) {
        const pos = center(base[kind]);
        const actor = new LivingEntityState(pos.x, pos.y, pos.z, true);
        actor.yaw = actor.prevYaw = pos.x < 0 ? -90 : 90;
        actor.heldItem = 'hand';
        const tint = kind === 'shop' ? 0xf6ab49 : 0x31cabc;
        this.vendors.set(actor, { head: 0xf5c298, torso: tint, legs: 0x354663 });
        const label = sign({ ...pos, y: pos.y + 2.16 }, tint);
        this.shopSigns.push({ label, text: kind === 'shop' ? 'Item-Shop' : 'Team-Upgrades' });
        this.group.add(label.sprite);
      }
      const pos = base.bed[1], dir = team === 'blue' ? 1 : -1;
      const mesh = new THREE.Group();
      mesh.position.set(pos.x + .5, pos.y, pos.z + .5);
      const pillow = new THREE.Mesh(this.cube, this.pillow);
      pillow.position.set(0, .584, dir * .23);
      pillow.scale.set(.84, .09, .39);
      const frame = new THREE.Mesh(this.cube, this.trim);
      frame.position.set(0, .105, -dir * .5);
      frame.scale.set(1.012, .21, 2.012);
      mesh.add(pillow, frame);
      this.beds.push({ pos, mesh });
      this.group.add(mesh);
    }
    for (const gen of fixtures.generators) {
      const model = drop(gen.resource), p = center(gen.pos);
      const label = generatorLabel(gen, 0) ? sign({ ...p, y: p.y + 2.45 }, color[gen.resource]) : undefined;
      this.drops.push({ model, label });
      this.group.add(model.mesh);
      if (label) this.group.add(label.sprite);
    }
  }

  update(world: VoxelWorld, generators: readonly Generator[], tick: number, camera: THREE.Camera) {
    for (const { label, text } of this.shopSigns) label.update(text, camera, 13);
    for (const actor of this.vendors.keys()) {
      actor.ageTicks = Math.floor(tick);
      actor.headYaw = actor.prevHeadYaw = Math.atan2(actor.posX - camera.position.x, camera.position.z - actor.posZ) * 180 / Math.PI;
    }
    for (const { pos, mesh } of this.beds) mesh.visible = world.getBlock(pos.x, pos.y, pos.z)?.kind === 'bed_head';
    this.drops.forEach(({ model, label }, i) => {
      const gen = generators[i], { mesh } = model;
      if (!gen) return;
      const offset = gen.resource === 'iron' ? -.24 : gen.resource === 'gold' ? .24 : 0;
      mesh.visible = gen.count > 0;
      mesh.rotation.y = tick * .09 + i;
      mesh.position.set(gen.pos.x + .5 + offset, gen.pos.y + .46 + .08 * Math.sin(tick * .12 + i), gen.pos.z + .5);
      label?.update(generatorLabel(gen, tick), camera, 32);
    });
  }

  dispose() {
    this.group.removeFromParent();
    for (const { model, label } of this.drops) { model.dispose(); label?.dispose(); }
    for (const { label } of this.shopSigns) label.dispose();
    this.cube.dispose();
    this.pillow.dispose();
    this.trim.dispose();
    this.vendors.clear();
    this.group.clear();
  }
}
