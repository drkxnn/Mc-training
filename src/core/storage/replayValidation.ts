import type { ReplayAnnotation } from '../analytics/replayAnnotator';
import { CAMERA } from '../physics/mc189/constants';
import type { ArenaFixtures } from '../physics/mc189/bedwars/bedwarsState';
import type { FullRun, RecordedTickFrame } from '../physics/mc189/replay';
import { HOTBAR_ITEMS } from '../ui/hotbar';
import type { ReplayMeta, SavedReplay } from './replayDb';

type Fields = Record<string, unknown>;
const record = (v: unknown): v is Fields => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const numeric = (v: Fields, keys: readonly string[]) => keys.every(k => finite(v[k]));
const optionalNumbers = (v: Fields, keys: readonly string[]) => keys.every(k => v[k] === undefined || finite(v[k]));
const items = new Set<unknown>(HOTBAR_ITEMS);
const resources = ['iron', 'gold', 'diamond', 'emerald'];
const position = ['x', 'y', 'z'];
const motion = ['prevX', 'prevY', 'prevZ', 'yaw', 'pitch', 'prevYaw', 'prevPitch'];
const bounds = ['minX', 'minY', 'minZ', 'maxX', 'maxY', 'maxZ'];
const tnt = ['id', 'fuse', 'posX', 'posY', 'posZ', 'prevPosX', 'prevPosY', 'prevPosZ'];

function rows(raw: unknown, check: (row: unknown) => boolean): boolean {
  if (!Array.isArray(raw)) return false;
  // for-of visits holes in sparse structured clones, unlike Array.every.
  for (const row of raw) if (!check(row)) return false;
  return true;
}

export function readReplayMeta(raw: unknown): ReplayMeta | undefined {
  if (!record(raw) || !text(raw.id) || !text(raw.moduleId) || !text(raw.title) || !text(raw.createdAt) ||
    !Number.isFinite(Date.parse(raw.createdAt)) || !integer(raw.durationTicks) || raw.durationTicks < 1) return;
  return {
    id: raw.id, moduleId: raw.moduleId, title: raw.title, createdAt: raw.createdAt, durationTicks: raw.durationTicks,
    annotationCount: integer(raw.annotationCount) && raw.annotationCount >= 0 ? raw.annotationCount : 0,
    truncated: raw.truncated === true,
  };
}

function cell(v: unknown) {
  return record(v) && position.every(k => integer(v[k]));
}

function box(v: unknown) {
  return record(v) && numeric(v, bounds);
}

function block(v: unknown) {
  return record(v) && box(v.bounds) && typeof v.solid === 'boolean' && finite(v.slipperiness) &&
    (v.kind === undefined || typeof v.kind === 'string') && (v.surface === undefined || typeof v.surface === 'string') &&
    (v.facing === undefined || v.facing === 'north' || v.facing === 'south' || v.facing === 'east' || v.facing === 'west') &&
    (v.tint === undefined || finite(v.tint));
}

function delta(v: unknown) {
  return record(v) && cell(v.pos) && (v.current === undefined || block(v.current)) &&
    (v.previous === undefined || block(v.previous));
}

function pose(v: unknown): v is Fields {
  return record(v) && integer(v.id) && numeric(v, position) && numeric(v, motion);
}

function actor(v: unknown) {
  if (!pose(v) || !numeric(v, ['fovModifier', 'prevFovModifier', 'hurtResistantTime', 'maxHurtResistantTime']) ||
    !optionalNumbers(v, ['stride', 'prevStride', 'walkDistance', 'prevWalkDistance', 'fallDistance', 'hurtTime'])) return false;
  if (v.animation === undefined) return true;
  return record(v.animation) && Object.entries(v.animation).every(([key, value]) =>
    value === undefined || (key === 'heldItem' ? items.has(value) : finite(value)));
}

function shot(v: unknown) {
  return pose(v) && typeof v.type === 'string' && ['arrow', 'snowball', 'ender_pearl', 'fireball'].includes(v.type) &&
    finite(v.width) && v.width > 0 && optionalNumbers(v, ['motionX', 'motionY', 'motionZ']);
}

function fixtures(v: unknown): v is ArenaFixtures {
  if (!record(v) || !record(v.bases)) return false;
  for (const team of ['blue', 'red']) {
    const base = v.bases[team];
    if (!record(base) || !cell(base.shop) || !cell(base.upgrades) || !cell(base.forge) ||
      !Array.isArray(base.bed) || base.bed.length !== 2 || !rows(base.bed, cell)) return false;
  }
  return rows(v.generators, g => record(g) && cell(g.pos) && typeof g.resource === 'string' &&
    resources.includes(g.resource) && integer(g.count) && integer(g.interval) && g.interval > 0);
}

function match(v: unknown) {
  return record(v) && record(v.resources) && numeric(v.resources, resources) &&
    numeric(v, ['hp', 'absorption', 'bowChargeTicks']) &&
    // The simulation uses -Infinity until the first swing. Structured clone preserves it.
    (finite(v.swingTick) || v.swingTick === -Infinity) &&
    typeof v.blueBed === 'boolean' && typeof v.redBed === 'boolean' &&
    rows(v.generatorCounts, integer) && items.has(v.held);
}

function frame(v: unknown): v is RecordedTickFrame {
  if (!record(v) || !integer(v.tick) || !finite(v.timeMs) || !actor(v.player) ||
    !rows(v.entities, actor) || !rows(v.projectiles, shot) || !rows(v.blockDeltas, delta) ||
    !rows(v.events, e => record(e) && typeof e.kind === 'string' && typeof e.label === 'string')) return false;
  if (v.primedTnt !== undefined && !rows(v.primedTnt, t => record(t) && numeric(t, tnt))) return false;
  if (v.breaking !== undefined && !(record(v.breaking) && cell(v.breaking.blockPos) && finite(v.breaking.stage))) return false;
  if (v.targetBoxes !== undefined && !rows(v.targetBoxes, b => record(b) && text(b.id) && box(b.box) &&
    optionalNumbers(b, ['opacity', 'color', 'edgeColor']))) return false;
  return v.metrics === undefined || (record(v.metrics) && (v.metrics.bedwars === undefined || match(v.metrics.bedwars)));
}

function annotation(v: unknown, duration: number): v is ReplayAnnotation {
  return record(v) && text(v.id) && integer(v.tick) && v.tick >= 0 && v.tick <= duration &&
    text(v.title) && typeof v.detail === 'string' && typeof v.category === 'string' &&
    ['good', 'mistake', 'highlight'].includes(v.category) &&
    (v.matchEvent === undefined || v.matchEvent === 'bed' || v.matchEvent === 'kill' || v.matchEvent === 'death');
}

/** Run only when opening a recording. Validate the renderer inputs without
 * copying the whole timeline. Older runs can lack annotations, rig data,
 * TNT, fixtures, motion vectors or an explicit field of view. */
export function readSavedReplay(metadata: unknown, data: unknown): SavedReplay | undefined {
  const meta = readReplayMeta(metadata);
  if (!meta || !record(data) || !Array.isArray(data.frames) || data.frames.length !== meta.durationTicks ||
    !rows(data.frames, frame) || !rows(data.initialBlocks, b => record(b) && cell(b.pos) && block(b.block)) ||
    (data.fixtures !== undefined && !fixtures(data.fixtures))) return;
  const annotations = Array.isArray(data.annotations)
    ? data.annotations.filter((a): a is ReplayAnnotation => annotation(a, meta.durationTicks)) : [];
  return {
    ...meta, annotations, annotationCount: annotations.length,
    fov: finite(data.fov) && data.fov > 0 && data.fov < 180 ? data.fov : CAMERA.defaultFov,
    initialBlocks: data.initialBlocks as FullRun['initialBlocks'], frames: data.frames,
    ...(data.fixtures && { fixtures: data.fixtures }),
  };
}
