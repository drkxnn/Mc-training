import * as THREE from 'three';
import { ICE, SLIME, type BlockState } from '../physics/mc189';

// Each row is an original 16×16 tile. Side, top and soil must stay adjacent.
const atlas = ['stone', 'wool', 'wood_planks', 'endstone', 'obsidian', 'blast_glass',
  'bed_head', 'bed_foot', 'ice', 'slime', 'grass', 'grassTop', 'soil'] as const;
type Pattern = typeof atlas[number] | 'ladder' | 'water' | 'grain';
const grass = atlas.indexOf('grass');

export function terrainPattern(block: BlockState, placed: boolean, ground: boolean): typeof atlas[number] {
  if (placed && !block.kind) return 'wool';
  if (block.kind && block.kind !== 'ladder' && block.kind !== 'water') return block.kind;
  if (block.slipperiness === ICE.slipperiness) return 'ice';
  if (block.slipperiness === SLIME.slipperiness) return 'slime';
  return ground ? 'grass' : 'stone';
}

const byte = (value: number) => Math.min(255, Math.max(0, Math.round(value)));
function noise(x: number, y: number) {
  let n = Math.imul(x + 189, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ n >>> 13, 1274126177);
  return ((n ^ n >>> 16) & 255) / 255;
}

function texel(tile: Pattern, x: number, y: number) {
  const fine = noise(x, y), cells = noise(x >> 1, y >> 1), vein = noise(x >> 2, y >> 1);
  let value: number;
  switch (tile) {
    case 'grain': value = 247 + fine * 8; break;
    case 'wool': value = 211 + fine * 25 + (((x + (y >> 1)) & 1) ? 4 : 15) + 10 * cells; break;
    case 'wood_planks': {
      const seam = (x + (y & 4 ? 5 : 13)) % 16 === 0;
      value = y % 4 === 0 ? 145 : seam ? 168 : 193 + 42 * noise(x >> 2, y) + 15 * fine;
      if (y % 4 === 3 && !seam) value += 13;
      break;
    }
    case 'endstone': value = 224 + 25 * fine + 12 * cells - (cells < .2 ? 52 : 0); break;
    case 'obsidian': value = 153 + 40 * fine + 57 * cells + (x === y ? 32 : 0); break;
    case 'blast_glass': value = !x || !y || x === 15 || y === 15 ? 148 : (x - y + 16) % 8 < 2 ? 255 : 218; break;
    case 'bed_head': value = x < 2 || y < 3 || x > 13 || y > 12 ? 186 : 234 + fine * 21; break;
    case 'bed_foot': value = x === 0 || y === 0 ? 159 : 224 + fine * 31; break;
    case 'ladder': value = 180 + noise(x, y >> 2) * 55 + fine * 20; break;
    case 'water': value = 204 + vein * 38 + fine * 16; break;
    case 'ice': value = ((x + y) % 9 < 2 ? 242 : 204) + 14 * cells; break;
    case 'slime': value = (x < 2 || y < 2 || x > 13 || y > 13 ? 182 : 224) + 30 * cells; break;
    case 'grass': case 'grassTop': case 'soil': {
      const green = tile === 'grassTop' || (tile === 'grass' && y >= 13 - Math.floor(noise(x, 1) * 3));
      const light = .72 + .19 * fine + .16 * cells;
      return (green ? [139, 199, 87] : [153, 111, 77]).map(c => byte(c * light));
    }
    case 'stone': value = 184 + 20 * fine + 18 * cells + 34 * vein; break;
  }
  return [byte(value), byte(value), byte(value)];
}

export function voxelTexture(pattern: Pattern | 'atlas') {
  const tiles = pattern === 'atlas' ? atlas : [pattern];
  const pixels = new Uint8Array(16 * 16 * 4 * tiles.length);
  let i = 0;
  for (const tile of tiles) {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const [r, g, b] = texel(tile, x, y);
        pixels[i++] = r;
        pixels[i++] = g;
        pixels[i++] = b;
        pixels[i++] = 255;
      }
    }
  }
  const map = new THREE.DataTexture(pixels, 16, 16 * tiles.length);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = map.minFilter = THREE.NearestFilter;
  if (pattern === 'grain') {
    map.generateMipmaps = true;
    map.minFilter = THREE.LinearMipmapLinearFilter;
  }
  map.needsUpdate = true;
  return map;
}

export const tileIndex = (key: typeof atlas[number]) => atlas.indexOf(key);

// One UV selector per instance keeps a mixed terrain in one draw call. Never sample
// across a row boundary, including the shared corner of two faces at UV = 1.
export function classicMaterial() {
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, map: voxelTexture('atlas'),
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float tileIndex;\n' + shader.vertexShader.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
      float row = tileIndex;
      if (row == ${grass}.0) row += normal.y > 0.5 ? 1.0 : (normal.y < -0.5 ? 2.0 : 0.0);
      vMapUv.y = (row + clamp(vMapUv.y, 0.0001, 0.9999)) / ${atlas.length}.0;`);
  };
  return material;
}

export function faceShading(cube: THREE.BoxGeometry) {
  const normals = cube.attributes.normal;
  const shades = new THREE.Float32BufferAttribute(new Float32Array(normals.count * 3), 3);
  for (let i = 0; i < normals.count; i++) {
    const y = normals.getY(i);
    const light = y > 0 ? 1 : y < 0 ? .52 : normals.getZ(i) ? .82 : .68;
    shades.setXYZ(i, light, light, light);
  }
  cube.setAttribute('color', shades);
}
