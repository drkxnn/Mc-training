import * as THREE from 'three';
import { bowCharge, clamp, sin, wrapAngleTo180, type Mc189Simulation, type ViewBob } from '../physics/mc189';
import type { Item } from '../ui/hotbar';
import { HeldModels } from './heldModels';

const f = Math.fround, pi = f(Math.PI), rad = Math.PI / 180;

// ItemRenderer.java:237-246. The model changes later than the start of the use action.
export function bowStage(ticks: number) {
  return ticks >= 18 ? 3 : ticks > 13 ? 2 : ticks > 0 ? 1 : 0;
}

/** All transforms below are post-multiplied in HeldItemRenderer order. */
export class HeldPose {
  readonly matrix = new THREE.Matrix4();
  private readonly op = new THREE.Matrix4();
  private sim?: Mc189Simulation;
  private tick = 0;
  private equip = 1;
  private lastEquip = 1;
  private pitch = 0;
  private lastPitch = 0;
  private yaw = 0;
  private lastYaw = 0;
  item: Item = 'hand';
  stage = 0;
  charge = 0;

  private translate(x: number, y: number, z: number) { this.matrix.multiply(this.op.makeTranslation(x, y, z)); }
  private rotateX(deg: number) { this.matrix.multiply(this.op.makeRotationX(deg * rad)); }
  private rotateY(deg: number) { this.matrix.multiply(this.op.makeRotationY(deg * rad)); }
  private rotateZ(deg: number) { this.matrix.multiply(this.op.makeRotationZ(deg * rad)); }

  private advance(sim: Mc189Simulation, next: Item) {
    const { tickCount, player } = sim;
    if (sim !== this.sim || tickCount < this.tick || tickCount === 0) {
      this.sim = sim;
      this.tick = tickCount;
      this.item = next;
      this.lastEquip = this.equip = 1;
      this.lastPitch = this.pitch = player.pitch;
      this.lastYaw = this.yaw = player.yaw;
    }
    // HeldItemRenderer.java:448-469. Advance once per tick, independent of render FPS.
    for (; this.tick < tickCount; this.tick++) {
      this.lastEquip = this.equip;
      const goal = this.item === next ? 1 : 0;
      this.equip = f(this.equip + clamp(f(goal - this.equip), -f(.4), f(.4)));
      if (this.equip < f(.1)) this.item = next;
      // ClientPlayerEntity.java:481-484
      this.lastPitch = this.pitch;
      this.lastYaw = this.yaw;
      this.pitch = f(this.pitch + (player.pitch - this.pitch) * .5);
      this.yaw = f(this.yaw + wrapAngleTo180(player.yaw - this.yaw) * .5);
    }
  }

  update(sim: Mc189Simulation, next: Item) {
    this.advance(sim, next);
    const { player, renderPartialTicks: t } = sim;
    this.matrix.identity();
    // HeldItemRenderer.java:94-99,271. Only the hand trails the mouse, never the camera.
    this.rotateX((player.pitch - (this.lastPitch + t * (this.pitch - this.lastPitch))) * .1);
    this.rotateY(wrapAngleTo180(player.yaw - (this.lastYaw + t * (this.yaw - this.lastYaw))) * .1);
    const lower = 1 - (this.lastEquip + t * (this.equip - this.lastEquip));
    const arm = this.item === 'hand';
    const blocking = this.item.endsWith('sword') && player.isBlocking;
    const drawing = this.item === 'bow' && player.isDrawingBow;
    this.stage = drawing ? bowStage(player.bowChargeTicks) : 0;
    this.charge = 0;
    // LivingEntity.java:932-937,982-994,1554-1560. A normal swing takes six ticks.
    const age = sim.tickCount - sim.swingTick + t;
    const progress = !drawing && age >= 0 && age < 6 ? f(age / 6) : 0;
    const root = f(f(Math.sqrt(progress)) * pi);
    const arc = sin(root), round = sin(f(progress * progress) * pi);

    // HeldItemRenderer.java:179-203,205-210,228-238. The trainer keeps the
    // swing rotation during a block-hit while the hand stays in the guard pose.
    if (!drawing && !blocking) {
      this.translate((arm ? -.3 : -.4) * arc, (arm ? .4 : .2) * sin(root * 2),
        (arm ? -.4 : -.2) * sin(progress * pi));
    }
    this.translate(arm ? .64000005 : .56, (arm ? -.6 : -.52) - .6 * lower, -.71999997);
    this.rotateY(45);
    if (arm) {
      this.rotateY(arc * 70);
      this.rotateZ(round * -20);
      this.translate(-1, 3.6, 3.5);
      this.rotateZ(120);
      this.rotateX(200);
      this.rotateY(-135);
      this.translate(5.6, 0, 0);
      return;
    }
    this.rotateY(round * -20);
    this.rotateZ(arc * -20);
    this.rotateX(arc * -80);
    this.matrix.multiply(this.op.makeScale(.4, .4, .4));
    if (blocking) {
      // HeldItemRenderer.java:263-268. Blend out guard rotation by the swing
      // arc so the two -80° rotations cannot tip the blade behind the wrist.
      this.translate(-.5, .2, 0);
      const guard = 1 - arc;
      this.rotateY(30 * guard);
      this.rotateX(-80 * guard);
      this.rotateY(60 * guard);
    } else if (drawing) {
      // HeldItemRenderer.java:240-261
      this.rotateZ(-18);
      this.rotateY(-12);
      this.rotateX(-8);
      this.translate(-.9, .2, 0);
      const ticks = Math.max(0, player.bowChargeTicks - 1 + t);
      const power = this.charge = bowCharge(ticks);
      const shake = power > .1 ? sin((ticks - .1) * 1.3) * (power - .1) * .01 : 0;
      this.translate(0, shake, power * .1);
      this.matrix.multiply(this.op.makeScale(1, 1, 1 + power * .2));
    }
  }
}

export class Viewmodel {
  private readonly scene = new THREE.Scene();
  private readonly ambient = new THREE.HemisphereLight(0xffffff, 0xc3b9c9, 2.35);
  // GameRenderer.java:443-451,648-657 uses the fixed hand FOV, even when sprinting.
  private readonly camera = new THREE.PerspectiveCamera(70, 1, .05, 10);
  private readonly grip = new THREE.Group();
  private readonly sway = new THREE.Group();
  private readonly models = new HeldModels();
  private readonly pose = new HeldPose();

  constructor() {
    this.scene.add(this.camera);
    this.camera.add(this.sway);
    this.sway.add(this.grip);
    this.grip.matrixAutoUpdate = false;
    const sun = new THREE.DirectionalLight(0xffffff, 1.65);
    sun.position.set(-2, 5, 3);
    this.scene.add(this.ambient, sun);
  }

  setDark(dark: boolean) {
    this.ambient.color.setHex(dark ? 0xd4e3fa : 0xffffff);
  }

  update(sim: Mc189Simulation, aspect: number, item: Item, bob?: ViewBob) {
    this.sway.position.set(bob?.x ?? 0, bob?.y ?? 0, 0);
    this.sway.rotation.set(bob?.pitch ?? 0, 0, bob?.roll ?? 0, 'ZXY');
    if (aspect !== this.camera.aspect) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    this.pose.update(sim, item);
    const model = this.models.get(this.pose.item);
    if (model.root.parent !== this.grip) {
      this.grip.clear();
      this.grip.add(model.root);
    }
    model.draw?.(this.pose.stage, this.pose.charge);
    this.grip.matrix.copy(this.pose.matrix);
    this.grip.matrixWorldNeedsUpdate = true;
  }

  render(renderer: THREE.WebGLRenderer) {
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      renderer.clearDepth();
      renderer.render(this.scene, this.camera);
    } finally { renderer.autoClear = clear; }
  }

  dispose() {
    this.models.dispose();
    this.grip.clear();
    this.scene.clear();
  }
}
