import * as THREE from 'three';
import { getRotationVector, type Vec3, type VoxelWorld } from '../../core/physics/mc189';
import { GhostPlayerMesh } from '../../core/render/ghostMesh';
import { TargetBoxMeshes, type RenderTargetBox } from '../../core/render/targetBoxMeshes';
import { stateForCell } from '../../core/scenarios/arena';
import { gridCapacity } from '../../core/scenarios/validator';
import type { DrillBlueprintV1, Spawn } from '../../core/scenarios/schema';
import { zone, type BlueprintEditor, type EditPlan, type Marker } from './blueprintEditor';
import { box, markerBox } from './editorPicking';
import { gridBox } from './engine';
import { palette } from './palette';

const player = 0x1674d9, enemy = 0xe94c49, green = 0x19b677, amber = 0xe57d21;
const up = new THREE.Vector3(0, 1, 0);

class ActorMarker {
  readonly group = new THREE.Group();
  private actor: GhostPlayerMesh;
  private dye: THREE.MeshBasicMaterial;
  private arrow = new THREE.Group();
  private stem = new THREE.CylinderGeometry(.036, .036, .82, 8);
  private tip = new THREE.ConeGeometry(.15, .34, 12);
  constructor(color: number) {
    this.actor = new GhostPlayerMesh(color);
    this.dye = new THREE.MeshBasicMaterial({ color });
    const body = new THREE.Mesh(this.stem, this.dye);
    const point = new THREE.Mesh(this.tip, this.dye);
    body.position.y = .61;
    point.position.y = 1.18;
    this.arrow.add(body, point);
    this.group.add(this.actor.group, this.arrow);
  }
  update(spawn?: Spawn) {
    this.group.visible = !!spawn;
    if (!spawn) return;
    this.actor.update({ ...spawn, isSneaking: false });
    this.arrow.position.set(spawn.x, spawn.y + 1.58, spawn.z);
    const d = getRotationVector(spawn.yaw, spawn.pitch);
    this.arrow.quaternion.setFromUnitVectors(up, new THREE.Vector3(d.x, d.y, d.z).normalize());
  }
  dispose() {
    this.actor.dispose();
    this.dye.dispose();
    this.stem.dispose();
    this.tip.dispose();
    this.group.removeFromParent();
  }
}

function markerBounds(drill: DrillBlueprintV1, marker: Marker) {
  if (marker === 'player') return markerBox(drill.world.playerSpawn);
  if (marker === 'goal') return drill.rules.goalZone && box(drill.rules.goalZone);
  if (marker === 'grid') return drill.entities.gridTargets && box(drill.entities.gridTargets.zone);
  const bot = drill.entities.bots[marker];
  return bot && markerBox(bot.spawn);
}

const bounds = (p: Vec3) => box(zone(p, p, 1));
const previewEdges = 0x1265b8;
export class EditorMarkers {
  readonly group = new THREE.Group();
  private fixed = new TargetBoxMeshes();
  private ghost = new TargetBoxMeshes();
  private start = new ActorMarker(player);
  private bots: ActorMarker[] = [];
  private candidate = new ActorMarker(green);
  private line = new THREE.InstancedMesh(new THREE.BoxGeometry(.974, .974, .974),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: .53, depthWrite: false }), 513);

  constructor() {
    this.candidate.update();
    this.line.count = 0;
    this.line.frustumCulled = false;
    this.group.add(this.start.group, this.fixed.group, this.ghost.group, this.candidate.group, this.line);
  }

  update(model: BlueprintEditor) {
    const { world, rules, entities: { bots, gridTargets: grid } } = model.draft;
    this.start.update(world.playerSpawn);
    while (this.bots.length > bots.length) this.bots.pop()!.dispose();
    bots.forEach((bot, i) => {
      if (i === this.bots.length) {
        const marker = new ActorMarker(enemy);
        this.bots.push(marker);
        this.group.add(marker.group);
      }
      this.bots[i].update(bot.spawn);
    });
    const visible: RenderTargetBox[] = [];
    if (rules.goalZone) visible.push({ id: 'goal', box: box(rules.goalZone), color: green, edgeColor: 0x087450, opacity: .31 });
    if (grid) {
      visible.push({ id: 'grid', box: box(grid.zone), edgeColor: amber, wireframeOnly: true });
      const n = Math.min(32, grid.count, gridCapacity(grid));
      for (let i = 0; i < n; i++) visible.push({ id: 'target-' + i, box: gridBox(grid, i), color: amber, opacity: .44 });
    }
    if (model.corner) visible.push({ id: 'first', box: bounds(model.corner).expand(.02), color: amber, opacity: .35 });
    this.fixed.sync(visible);
  }

  preview(model: BlueprintEditor, world: VoxelWorld, plan?: EditPlan, selected?: Marker) {
    const previews: RenderTargetBox[] = [];
    const marker = model.moving ?? selected;
    if (marker !== undefined) {
      const area = markerBounds(model.draft, marker);
      if (area) previews.push({ id: 'selected', box: area.expand(.04), edgeColor: 0xffae19, wireframeOnly: true });
    }
    this.line.count = 0;
    this.candidate.update(plan?.kind === 'spawn' ? plan.spawn : undefined);
    if (plan) {
      const p = plan.at;
      const color = Number.parseInt(palette[model.material][0].slice(1), 16);
      const ghost = { id: 'ghost', color, edgeColor: previewEdges, opacity: .55 };
      if (plan.kind === 'erase') {
        const cell = world.getBlock(p.x, p.y, p.z);
        if (cell) previews.push({ ...ghost, box: cell.bounds.offset(p.x,p.y,p.z).expand(.018), color: 0xff3344, edgeColor: 0xb01b29 });
      } else if (plan.kind === 'line') {
        const matrix = new THREE.Matrix4();
        this.line.material.color.setHex(color);
        this.line.count = plan.points.length;
        plan.points.forEach((v, i) => this.line.setMatrixAt(i, matrix.makeTranslation(v.x+.5,v.y+.5,v.z+.5)));
        this.line.instanceMatrix.needsUpdate = true;
        previews.push({ ...ghost, box: bounds(p), wireframeOnly: true });
      } else if (plan.kind === 'box') {
        if (model.tool === 'block') {
          const state = stateForCell({ block: model.material, facing: plan.facing });
          previews.push({ ...ghost, box: state.bounds.offset(p.x,p.y,p.z).expand(.012) });
        } else previews.push({ ...ghost, box: box(zone(plan.area.min, plan.area.max, 1)).expand(.012), opacity: .32 });
      } else if (plan.kind === 'zone') {
        previews.push({ ...ghost, box: box(plan.area), color: plan.marker === 'goal' ? green : amber, opacity: .33 });
      } else if (plan.kind === 'start') {
        previews.push({ ...ghost, box: bounds(p), color: model.tool === 'goal' ? green : color });
      }
    }
    this.ghost.sync(previews);
  }

  dispose() {
    this.start.dispose();
    this.candidate.dispose();
    this.bots.forEach(m => m.dispose());
    this.fixed.dispose();
    this.ghost.dispose();
    this.line.dispose();
    this.line.material.dispose();
    this.line.geometry.dispose();
    this.group.removeFromParent();
  }
}
