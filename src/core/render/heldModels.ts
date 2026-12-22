import * as THREE from 'three';
import type { Item } from '../ui/hotbar';

const wood = 0xb3733d, bark = 0x68422d, steel = 0xb8dae8, gold = 0xffc258;
const edge = 0x26374d, grip = 0x473047, accent = 0x3cdecb;
type Part = [color: number, x: number, y: number, z: number, width: number, height: number, depth: number];
type Model = { root: THREE.Group; draw?: (stage: number, charge: number) => void };

// Original voxel artwork. Bake solid parts into one colored mesh per moving piece.
// Model coordinates below describe the artwork, independently of the Java pose.
export class HeldModels {
  constructor(private readonly redWool = false) {}
  private readonly models = new Map<Item, Model>();
  private readonly cube = new THREE.BoxGeometry().toNonIndexed();
  private readonly paint = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  private readonly shapes: THREE.BufferGeometry[] = [];

  private solid(parent: THREE.Group, parts: Part[]) {
    const { position, normal } = this.cube.attributes;
    const points: number[] = [], normals: number[] = [], colors: number[] = [];
    const color = new THREE.Color();
    for (const [tint, x, y, z, w, h, d] of parts) {
      color.setHex(tint);
      for (let i = 0; i < position.count; i++) {
        points.push(x + w * position.getX(i), y + h * position.getY(i), z + d * position.getZ(i));
        normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
        colors.push(color.r, color.g, color.b);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    this.shapes.push(geo);
    const mesh = new THREE.Mesh(geo, this.paint);
    parent.add(mesh);
    return mesh;
  }

  private arm(root: THREE.Group) {
    // BiPedModel.java:45-46,176, PlayerEntityModel.java:49,121-123,
    // PlayerEntityRenderer.java:119-127. The zero-time idle roll is .05 + .05.
    root.scale.setScalar(1 / 16);
    root.position.set(-5 / 16, 2 / 16, 0);
    root.rotation.z = .1;
    this.solid(root, [
      [0xe8a679, -1, 4, 0, 4, 12, 4],
      [0x29466c, -1, 1, 0, 4.5, 6, 4.5],
      [0x375983, -1, 4.5, 0, 4.5, 1, 4.5],
      [0x1d314f, -1, 5.5, 0, 4.5, 1, 4.5],
      [accent, -1, 6.5, 0, 4.5, 1, 4.5],
      [0x1d314f, -1, 7.5, 0, 4.5, 1, 4.5],
    ]);
  }

  private sword(root: THREE.Group, item: 'sword' | 'wood_sword' | 'stone_sword' | 'iron_sword') {
    const [shade, face, tip] = {
      sword: [0x39819a, 0x8debe8, steel], wood_sword: [0x93532f, 0xd59860, 0xe9aa6d],
      stone_sword: [0x596878, 0x929eab, 0xb9c2c8], iron_sword: [0x829eae, 0xcbe0eb, 0xeffbff],
    }[item];
    // An asymmetric bevel keeps the cutting edge visible from both rest and parry.
    root.rotation.set(.16, -.9, 0);
    root.position.y = .12;
    this.solid(root, [
      [grip, 0, -.5, 0, 1.65, 6, 1.45],
      [gold, 0, -3.8, 0, 2.45, 1.45, 1.8],
      [bark, 0, -.5, 0, 1.75, .65, 1.5],
      [edge, 0, 2.7, 0, 7.2, 1.2, 1.7],
      [gold, 0, 3.35, 0, 5.5, .65, 1.6],
      [edge, 0, 3.5, 0, 2.6, 2.25, 1.95],
      [accent, 0, 3.45, 0, 1.45, 1.35, 2.05],
      [edge, 0, 9.8, 0, 2.95, 12.25, .92],
      [shade, -.67, 9.75, 0, 1.1, 11.6, 1.02],
      [face, .38, 9.75, 0, 1, 11.6, 1.04],
      [0xe7fff7, 1.05, 9.75, 0, .45, 11.6, 1.02],
      [edge, 0, 16.4, 0, 1.9, 1, .9],
      [tip, 0, 16, 0, 1.3, 1.15, 1.02],
      [edge, 0, 17.4, 0, .9, 1, .88],
    ]);
  }

  private bow(root: THREE.Group) {
    const limbs: THREE.Group[] = [], strings: THREE.Mesh[] = [];
    this.solid(root, [
      [grip, 0, 0, 0, 1.8, 4.4, 1.6],
      [bark, 0, 0, 0, 1.9, 1.1, 1.7],
    ]);
    for (const sign of [-1, 1]) {
      const limb = new THREE.Group();
      limb.position.y = sign * 2;
      root.add(limb);
      limbs.push(limb);
      this.solid(limb, [
        [wood, .25, sign * 1.5, 0, 1.7, 3, 1.35],
        [gold, 0, sign * .3, 0, 2.05, .75, 1.7],
        [bark, 1, sign * 3.7, 0, 1.6, 1.5, 1.3],
        [wood, 1.9, sign * 5.1, 0, 1.6, 1.4, 1.2],
        [wood, 3, sign * 6.25, 0, 1.7, 1, 1.1],
        [edge, 4.45, sign * 7, 0, 1.5, 1.15, 1.05],
        [accent, 5.55, sign * 7, 0, .8, 1, 1.1],
      ]);
      strings.push(this.solid(root, [[0xf4f3ce, 0, 0, 0, .18, 1, .18]]));
    }
    // Shaft points down local -X. Both cords and the back of the arrow share one nock.
    const arrow = this.solid(root, [
      [0xf6d4a0, -9, 0, 0, 18, .4, .4],
      [steel, -18.5, 0, 0, 1.4, 1.2, 1.2],
      [edge, -19.5, 0, 0, .7, .6, .6],
      [accent, -1.65, 0, 0, 2.4, 1.8, .22],
      [0xefffff, -1.65, 0, 0, 2.4, .22, 1.8],
    ]);
    return (stage: number, charge: number) => {
      const drawn = stage > 0;
      root.position.set(drawn ? .18 : 0, drawn ? .78 : .58, drawn ? -.74 : -.24);
      root.rotation.set(0, drawn ? -1.92 : -1.25, drawn ? -.41 : -.25);
      const bend = stage * .056 + charge * .045;
      const tipX = 5.55 * Math.cos(bend) + 7 * Math.sin(bend);
      const tipY = 2 + 7 * Math.cos(bend) - 5.55 * Math.sin(bend);
      const pull = stage * .95 + charge * 3.2;
      const nock = tipX + pull;
      arrow.visible = drawn;
      arrow.position.set(nock, 0, .82);
      for (let i = 0; i < 2; i++) {
        const sign = 2 * i - 1;
        limbs[i].rotation.z = -sign * bend;
        const cord = strings[i];
        cord.position.set((tipX + nock) / 2, sign * tipY / 2, drawn ? .41 : 0);
        cord.scale.y = Math.hypot(pull, tipY, drawn ? .82 : 0);
        cord.rotation.set(0, 0, sign * Math.atan2(pull, Math.hypot(tipY, drawn ? .82 : 0)));
        if (drawn) cord.rotation.x = -sign * Math.atan2(.82, tipY);
      }
    };
  }

  private build(item: Item): Model {
    const root = new THREE.Group();
    root.scale.setScalar(.1);
    switch (item) {
      case 'hand': this.arm(root); break;
      case 'sword': case 'wood_sword': case 'stone_sword': case 'iron_sword': this.sword(root, item); break;
      case 'bow': return { root, draw: this.bow(root) };
      case 'blocks': case 'tnt': case 'wool': case 'endstone':
        root.position.y = .32;
        // The parent applies the first-person 45° yaw. Use a single block in local space.
        root.scale.setScalar(.8);
        if (item === 'tnt') this.solid(root, [
          [0xe34c38, 0, 0, 0, 1, 1, 1], [0xfff1de, 0, 0, 0, 1.01, .35, 1.01],
          [0x303743, 0, .54, 0, .18, .1, .18],
        ]);
        else if (item === 'wool' || item === 'endstone') this.solid(root, [
          [item === 'endstone' ? 0xe7df96 : this.redWool ? 0xe34954 : 0x347ae8, 0, 0, 0, 1, 1, 1],
          [item === 'endstone' ? 0xc1b471 : this.redWool ? 0xab273b : 0x275db6, 0, -.34, 0, 1.002, .055, 1.002],
          [item === 'endstone' ? 0xffefb1 : this.redWool ? 0xff6873 : 0x64a2fc, 0, .39, 0, 1.002, .055, 1.002],
        ]);
        else this.solid(root, [
          [0xcfa36e, 0, 0, 0, 1, 1, 1],
          [0xb98957, 0, -.26, 0, 1.002, .055, 1.002],
          [0xe7bd87, 0, .2, 0, 1.002, .08, 1.002],
        ]);
        break;
      case 'ladder': {
        const parts: Part[] = [];
        for (const x of [-3.6, 3.6]) parts.push([wood, x, 3, 0, 1, 10, 1]);
        for (let i = 0; i < 4; i++) parts.push([bark, 0, -.75 + 2.5 * i, 0, 6.2, .75, .9]);
        this.solid(root, parts);
        break;
      }
      case 'water_bucket': case 'empty_bucket':
        root.rotation.x = .42;
        this.solid(root, [
          [steel, 0, 3, 0, 6, 5, 6], [0x71879a, 0, 5.5, 0, 7, 1.2, 7],
          [item === 'water_bucket' ? 0x35bdea : 0x384759, 0, 6.15, 0, 6, .1, 6],
        ]);
        break;
      case 'pickaxe': case 'axe': case 'kb_stick': {
        root.rotation.set(.14, -.45, -.09);
        root.position.y = .12;
        const parts: Part[] = [[wood, 0, 3, 0, 1.4, 13, 1.4], [bark, 0, 0, 0, 1.55, 3.5, 1.55]];
        if (item === 'kb_stick') parts.push([0xaf7dd8, 0, 8, 0, 1.8, 3.1, 1.8]);
        else if (item === 'axe') parts.push([steel, -1.6, 8, 0, 6, 4, 2], [edge, -4.6, 8, 0, 1, 5, 2]);
        else {
          parts.push([steel, 0, 9.5, 0, 7, 1.6, 1.8]);
          for (const x of [-4, 4]) parts.push([0x7295ab, x, 8, 0, 1.6, 2, 1.6]);
        }
        this.solid(root, parts);
        break;
      }
      case 'shears':
        for (const s of [-1, 1]) this.solid(root, [
          [0xc84141, 0, 0, s * .55, 2.7, 2.7, 1.2], [steel, 0, 4.5, s * .55, 1.25, 7, 1],
        ]).rotation.z = s * .43;
        break;
      case 'ender_pearl': case 'fireball': case 'snowball': case 'gapple': {
        const base = { ender_pearl: 0x127974, fireball: 0xff8127, snowball: 0xe3f6ff, gapple: gold }[item];
        if (item === 'gapple') this.solid(root, [
          [bark, 0, 8.5, 0, .8, 2, .8], [0x78ae45, .96, 9, 0, 2.3, 1.2, 1.4],
        ]).rotation.z = .1;
        this.solid(root, [
          [base, 0, 4, 0, 5.5, 7.5, 5.5], [base, 0, 4, 0, 7.5, 5.5, 5.5],
          [base, 0, 4, 0, 5.5, 5.5, 7.5],
          [item === 'fireball' ? 0xffdb46 : 0xe0ffff, -1.3, 5.25, 3.8, 1.75, 1, .15],
        ]);
        break;
      }
    }
    return { root };
  }

  get(item: Item) {
    let model = this.models.get(item);
    if (!model) {
      model = this.build(item);
      this.models.set(item, model);
    }
    return model;
  }

  dispose() {
    this.cube.dispose();
    for (const shape of this.shapes) shape.dispose();
    this.shapes.length = 0;
    this.paint.dispose();
    this.models.clear();
  }
}
