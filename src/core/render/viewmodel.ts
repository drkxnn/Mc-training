import * as THREE from 'three';
import { bowCharge, type Mc189Simulation, type ViewBob } from '../physics/mc189';
import type { Item } from '../ui/hotbar';

const wood = 0xb3743d, steel = 0xa6c5d8, gold = 0xf2bd4b;
export class Viewmodel {
  private scene = new THREE.Scene();
  private ambient = new THREE.AmbientLight(0xffffff, 1.95);
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 10);
  private grip = new THREE.Group();
  private sway = new THREE.Group();
  private cube = new THREE.BoxGeometry();
  private ball = new THREE.DodecahedronGeometry(0.21);
  private edges = new THREE.EdgesGeometry(this.cube);
  private facets = new THREE.EdgesGeometry(this.ball);
  private ink = new THREE.LineBasicMaterial({ color: 0x2b2e33 });
  private paints = new Map<number, THREE.MeshLambertMaterial>();
  private models = new Map<Item, THREE.Group>();
  private strings: THREE.Object3D[] = [];

  constructor() {
    this.scene.add(this.camera);
    this.camera.add(this.sway);
    this.sway.add(this.grip);
    const sun = new THREE.DirectionalLight(0xffffff, 1.65);
    sun.position.set(-2, 5, 3);
    this.scene.add(this.ambient, sun);
    const arm = this.part(this.grip, 0xd9965b, .12, -.3, .11, .26, .82, .27);
    arm.rotation.set(-.42, 0, .35);
  }

  setDark(dark: boolean) {
    this.ambient.color.setHex(dark ? 0xd4e3fa : 0xffffff);
    this.ink.color.setHex(dark ? 0x161b22 : 0x2b2e33);
  }

  private part(parent: THREE.Group, color: number, x: number, y: number, z: number,
    w: number, h: number, d: number, round = false) {
    let paint = this.paints.get(color);
    if (!paint) {
      paint = new THREE.MeshLambertMaterial({ color, flatShading: true, polygonOffset: true, polygonOffsetFactor: 1 });
      this.paints.set(color, paint);
    }
    const mesh = new THREE.Mesh(round ? this.ball : this.cube, paint);
    mesh.add(new THREE.LineSegments(round ? this.facets : this.edges, this.ink));
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  private build(item: Item) {
    const group = new THREE.Group();
    group.rotation.set(-.25, -.45, .32);
    this.grip.add(group);
    this.models.set(item, group);
    const box = (color: number, x: number, y: number, w: number, h: number, d = .09, z = 0) =>
      this.part(group, color, x, y, z, w, h, d);
    switch (item) {
      case 'sword':
        box(wood, 0, .06, .08, .42);
        box(gold, 0, -.16, .14, .1, .14);
        box(gold, 0, .245, .39, .075, .12);
        box(steel, 0, .57, .15, .58, .07);
        box(0xe4f6ff, 0, .91, .095, .1, .06);
        break;
      case 'bow':
        group.rotation.z = .12;
        group.position.y = .3;
        box(wood, -.14, 0, .07, .42);
        for (const sign of [-1, 1]) {
          for (let i = 0; i < 3; i++)
            box(wood, -.09 + .08*i, sign*(.25 + .09*i), .1, .1);
          this.strings.push(box(0xdce2e8, .12, sign*.215, .014, .43, .014));
        }
        break;
      case 'blocks': case 'tnt':
        group.rotation.set(.33, -.55, .08);
        box(item === 'blocks' ? 0xcfa36e : 0xe34934, 0, .28, .42, .42, .42);
        if (item === 'tnt') {
          box(0xfff1de, 0, .28, .43, .14, .43);
          box(0x32353a, 0, .52, .08, .08);
        }
        break;
      case 'ladder':
        for (const x of [-.18,.18]) box(wood, x, .27, .055, .65);
        for (let i = 0; i < 4; i++) box(wood, 0, .05 + .15*i, .32, .045);
        break;
      case 'water_bucket': case 'empty_bucket':
        group.rotation.x = .42;
        box(steel, 0, .24, .33, .32, .31);
        box(0x71879a, 0, .39, .39, .08, .36);
        box(item === 'water_bucket' ? 0x35bdea : 0x384759, 0, .43, .31, .015, .29);
        break;
      case 'pickaxe': case 'axe': case 'kb_stick':
        box(wood, 0, .25, .085, .76);
        if (item === 'kb_stick') box(0xaf7dd8, 0, .58, .1, .17, .1);
        else if (item === 'axe') box(steel, -.105, .52, .32, .24, .14);
        else {
          box(steel, 0, .57, .41, .085);
          for (const x of [-.21,.21]) box(steel, x, .49, .09, .12);
        }
        break;
      case 'shears':
        for (const sign of [-1,1]) {
          box(0xc84141, sign*.11, .13, .16, .16);
          box(steel, 0, .32, .07, .46, .05, sign*.03).rotation.z = sign*.47;
        }
        break;
      case 'ender_pearl': case 'fireball': case 'snowball': case 'gapple':
        this.part(group, { ender_pearl: 0x127974, fireball: 0xff8127, snowball: 0xe3f6ff, gapple: gold }[item],
          0, .27, 0, 1, 1, 1, true);
        box(item === 'fireball' ? 0xffdb46 : 0xe0ffff, .02, .34, .095, .055, .035, .17);
        break;
    }
  }

  update(sim: Mc189Simulation, aspect: number, item: Item, bob?: ViewBob) {
    this.sway.position.set(bob?.x ?? 0, bob?.y ?? 0, 0);
    this.sway.rotation.set(bob?.pitch ?? 0, 0, bob?.roll ?? 0, 'ZXY');
    if (!this.models.has(item)) this.build(item);
    for (const [name, group] of this.models) group.visible = name === item;
    this.camera.left = -aspect;
    this.camera.right = aspect;
    this.camera.updateProjectionMatrix();
    const draw = item === 'bow' ? bowCharge(sim.player.bowChargeTicks) : 0;
    for (const string of this.strings) {
      string.position.x = .12 + draw*.14;
      string.scale.y = Math.hypot(.43, draw*.28);
      string.rotation.z = Math.sign(string.position.y)*Math.atan2(draw*.28, .43);
    }
    const phase = Math.min(1, (sim.tickCount - sim.swingTick + sim.renderPartialTicks) / 6);
    const swing = phase < 1 ? Math.sin(Math.PI * phase) : 0;
    const block = Number(item === 'sword' && sim.player.isBlocking);
    const scale = Math.min(1, aspect);
    this.grip.scale.setScalar(scale);
    this.grip.position.set(.68*aspect - scale*(.29*swing + .23*block + .15*draw), -.64 + .14*block + .16*swing, -3);
    this.grip.rotation.set(-.75*swing, -.22*draw, .63*block + .56*swing);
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
    for (const asset of [this.cube, this.ball, this.edges, this.facets, this.ink, ...this.paints.values()]) asset.dispose();
    this.models.clear();
    this.paints.clear();
    this.strings = [];
    this.grip.clear();
    this.scene.clear();
  }
}
