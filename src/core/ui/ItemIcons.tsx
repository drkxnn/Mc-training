import * as React from 'react';
import type { Item } from './hotbar';

const steel = '#a6c5d8', wood = '#b3743d';
const handle: React.ReactElement = <path fill={wood} d="M4 25 21 8l3 3L7 28H4Z"/>;
function sword(blade: string) {
  return <><path fill={blade} d="M9 19 24 4l5-1-1 6-15 14Z"/><path stroke="white" d="m14 18 10-10"/>
    <path fill={wood} d="m3 25 8-8 4 4-8 8H3Z"/><path fill="#efb44b" d="m5 16 3-3 11 11-3 3Z"/></>;
}
const pictures = {
  hand: null,
  sword: sword(steel), wood_sword: sword('#b97842'), stone_sword: sword('#818e9e'), iron_sword: sword('#d5e5ea'),
  blocks: <><path fill="#cfa36e" d="m3 9 13-6 13 6v14l-13 6-13-6Z"/>
    <path fill="#efc997" d="m3 9 13 6 13-6-13-6Z"/><path fill="#ad7e50" d="m16 15 13-6v14l-13 6Z"/></>,
  bow: <><path stroke="#637584" d="M5 4v24"/><path fill={wood} d="M4 2h10v3h6v4h5v14h-5v4h-6v3H4v-3h7v-3h5v-4h5v-8h-5V8h-5V5H4Z"/>
    <path stroke="#fff" d="M6 6v20"/></>,
  shears: <><path fill={steel} d="m9 21 15-18 2 6-12 15Zm14 0L8 3 6 9l12 15Z"/>
    <path stroke="#ba4138" strokeWidth="4" d="M13 24a4 4 0 1 1-8 0 4 4 0 1 1 8 0m14 0a4 4 0 1 1-8 0 4 4 0 1 1 8 0"/></>,
  pickaxe: <>{handle}<path fill={steel} d="M7 5q20-3 20 20L17 13Z"/></>,
  axe: <>{handle}<path fill={steel} d="m14 8 7-5 8 8-5 8-8-4Z"/></>,
  kb_stick: <>{handle}<path fill="#ad79d6" d="m15 12 9-9 5 5-9 9Z"/></>,
  ladder: <path strokeWidth="4" stroke={wood} d="M8 3v26M24 3v26M8 7h16M8 16h16M8 25h16"/>,
  tnt: <><rect fill="#d84a39" x="3" y="5" width="26" height="23"/><path fill="#fff" d="M3 11h26v11H3Z"/>
    <path d="M6 14h5m-2.5 0v5m5 0v-5l5 5v-5m3 0h5m-2.5 0v5"/></>,
  gapple: <><path fill="#efbc3c" d="M16 9C-2 0 3 30 14 28h5C29 30 35 0 16 9Z"/><path fill="#91b655" d="M16 9q0-7 9-7-2 7-9 7Z"/></>,
};
function picture(item: Item) {
  if (item === 'wool' || item === 'endstone') {
    const palette = item === 'wool' ? ['#4581e4', '#73adff', '#255aba'] : ['#e7dc93', '#fff4af', '#c4b26c'];
    return <><path fill={palette[0]} d="m3 9 13-6 13 6v14l-13 6-13-6Z"/>
      <path fill={palette[1]} d="m3 9 13 6 13-6-13-6Z"/><path fill={palette[2]} d="m16 15 13-6v14l-13 6Z"/>
      <path opacity=".3" strokeWidth="2" d="m6 15 7 3m-7 1 4 2m9 0 7-3"/></>;
  }
  if (item === 'water_bucket' || item === 'empty_bucket') return <>
    <path fill={steel} d="M4 9h24l-4 18H8Z"/><ellipse cx="16" cy="9" rx="12" ry="4" fill={item === 'water_bucket' ? '#32c5ed' : '#596878'}/>
    <path d="M5 11q11 19 22 0"/></>;
  if (item === 'fireball' || item === 'ender_pearl' || item === 'snowball') return <>
    <path fill={{ fireball: '#fc802f', ender_pearl: '#147776', snowball: '#edfaff' }[item]}
      d="m4 10 7-7h10l7 7v12l-7 7H11l-7-7Z"/>
    <path stroke="none" fill="#152744" opacity=".22" d="m4 20 12 3 8-4 4-9v12l-7 6H11Z"/>
    <path stroke={item === 'fireball' ? '#ffdb4a' : 'white'} strokeWidth="4" d="m9 15 5-6h5"/></>;
  return pictures[item];
}
export function ItemIcon({ item }: { item: Item }) {
  return <svg viewBox="0 0 32 32" width="73%" fill="none" stroke="#2b2e33" strokeWidth="1.7"
    strokeLinejoin="round" strokeLinecap="round" aria-hidden>{picture(item)}</svg>;
}
