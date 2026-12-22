import type { Material } from '../../core/scenarios/schema';

export const palette = {
  buildable_all: ['#7ea9cc', 'Frei bebaubar'], no_place: ['#8e959e', 'Bauen gesperrt'],
  ladder_only: ['#e0b84c', 'Nur Leitern'], water_only: ['#4cc2d6', 'Nur Wasser'],
  goal: ['#3fa85b', 'Zielblock'], player_placed: ['#cfa36e', 'Spielerblock'],
  wool: ['#54a1dc', 'Wolle'], wood_planks: ['#bd874a', 'Holz'], endstone: ['#e7df96', 'Endstone'],
  obsidian: ['#413354', 'Obsidian'], blast_glass: ['#9adde0', 'Glas'], bed_foot: ['#d84040', 'Bett · Fuß'],
  bed_head: ['#fff1de', 'Bett · Kopf'], ice: ['#9bd6ef', 'Eis'], packed_ice: ['#85bfde', 'Packeis'],
  slime: ['#80c977', 'Slime'], water: ['#32a9ed', 'Wasser'], ladder: ['#b27032', 'Leiter'], solid: ['#a8c0d4', 'Standard'],
} satisfies Record<Material, [string, string]>;
