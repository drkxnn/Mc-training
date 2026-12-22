import type { ReactNode } from 'react';
import { courseIds } from '../../modules/parkour-trainer/courseCatalog';
import type { ModuleId } from '../types';

const paint = {
  stone: ['#e1ebf5','#9bb3cd','#6c89ab'], blue: ['#82b5fa','#4c8ee8','#2f66ac'],
  grass: ['#a0dfc0','#52ad8f','#2b816d'], red: ['#ffaca3','#e96364','#ac3e4c'],
  sand: ['#ffdc9b','#dda559','#ac7338'], dark: ['#7488a8','#506686','#364966'],
  ice: ['#d3fbff','#8ae2f1','#58b6d7'],
};
type Color = keyof typeof paint;
export function Block({ x, y, w = 24, h = w * .46, color = 'stone' }: {
  x: number; y: number; w?: number; h?: number; color?: Color;
}) {
  const [top, left, right] = paint[color];
  const r = w / 2, d = w / 4;
  return <g transform={'translate(' + x + ' ' + y + ')'} strokeLinejoin="round" strokeWidth=".55">
    <path d={'M-'+r+' 0 0 '+d+'v'+h+'l-'+r+' -'+d+'Z'} fill={left} stroke={left} />
    <path d={'M'+r+' 0 0 '+d+'v'+h+'l'+r+' -'+d+'Z'} fill={right} stroke={right} />
    <path d={'M0 -'+d+' '+r+' 0 0 '+d+' -'+r+' 0Z'} fill={top} stroke={top} />
    <path d={'M-'+r+' 0 0 '+d+' '+r+' 0'} stroke="#fff" opacity=".52" fill="none" />
  </g>;
}

function Target({ x, y, r = 12 }: { x: number; y: number; r?: number }) {
  return <g transform={'translate('+x+' '+y+')'}>
    <circle r={r + 1} cy="1" fill="#aa4a56" />
    <circle r={r} fill="#fb7770" />
    <circle r={r * .7} fill="#fff6ef" />
    <circle r={r * .34} fill="#ec5758" />
  </g>;
}

function Pawn({ x, y, blue = false }: { x: number; y: number; blue?: boolean }) {
  return <g transform={'translate('+x+' '+y+')'}>
    <ellipse rx="12" ry="4" fill="#284a6c" opacity=".2" />
    <path d="M-5 0v-12m10 12v-12" stroke="#384c6e" strokeWidth="5" />
    <Block x={0} y={-21} w={15} h={12} color={blue ? 'blue' : 'red'} />
    <Block x={0} y={-30} w={15} h={10} color="dark" />
    <path d="M-6-25l5 2" stroke="white" strokeWidth="2" />
  </g>;
}

function Fireball({ x, y }: { x: number; y: number }) {
  return <g transform={'translate('+x+' '+y+')'}>
    <path d="M-6-5 16-14 10-6 21-7 6 5Z" fill="#ffb24c" />
    <circle r="9" fill="#f97344" /><circle r="6" fill="#ffb850" /><circle cx="-2" cy="1" r="3" fill="#fff6b8" />
  </g>;
}

function Ladder({ x, y }: { x: number; y: number }) {
  return <g transform={'translate('+x+' '+y+') skewY(24)'} stroke="#985e32" strokeWidth="2.6" fill="none">
    <path d="M0 0v42m12 0V0M0 5h12M0 13h12M0 21h12M0 29h12M0 37h12" />
  </g>;
}

function Island({ x, y, color = 'grass', w = 52 }: { x: number; y: number; color?: Color; w?: number }) {
  return <>
    <Block x={x} y={y+6} w={w * .68} h={11} color="dark" />
    <Block x={x} y={y+2} w={w} h={10} />
    <Block x={x} y={y} w={w} h={5} color={color} />
  </>;
}

function Parkour({ mode }: { mode: string }) {
  const index = courseIds.findIndex(i => i === mode);
  if (mode === 'vertical-tower') return <>
    <Block x={78} y={23} h={69} w={42} color="stone" />
    {[[43,73],[67,65],[96,57],[113,40],[91,28],[69,18]].map(([x,y],i) =>
      <Block key={i} x={x} y={y} w={27} h={7} color={i === 5 ? 'grass' : i % 2 ? 'blue' : 'sand'} />)}
  </>;
  if (mode === 'ladder-water-parkour') return <>
    <Block x={52} y={25} w={46} h={52} /><Ladder x={34} y={30} />
    <Island x={110} y={65} color="blue" w={60} /><Block x={109} y={63} w={33} h={5} color="ice" />
    <path d="M78 20Q110 1 110 50" fill="none" stroke="#4984c1" strokeWidth="2" strokeDasharray="4 4" />
  </>;
  const wall = ['neo-precision','wall-block-parkour','triple-neo-ice','bedwars-gauntlet'].includes(mode);
  return <>
    <Island x={132} y={index === 1 ? 23 : 32} w={44} color={index === 6 ? 'red' : 'grass'} />
    {wall && <Block x={83} y={23} w={index === 7 ? 46 : 31} h={44} color={index === 4 ? 'blue' : 'stone'} />}
    {[[107,42],[84,wall ? 63 : 43],[60,index === 0 ? 50 : 63]].map(([x,y],i) =>
      <Block key={i} x={x} y={y+(index % 3)*2} w={index === 6 ? 26 : 20} h={9}
        color={index === 7 ? 'ice' : i === 1 ? 'sand' : 'blue'} />)}
    <Island x={28} y={70} w={44} color="stone" />
    {index === 3 && <><Block x={57} y={33} w={39} h={9} color="dark" /><Block x={90} y={21} w={34} h={9} color="dark" /></>}
    {index === 9 && <><Block x={33} y={57} w={21} h={15} color="red" /><Ladder x={69} y={25} /></>}
  </>;
}

function FlatDrill({ id, mode }: { id: ModuleId; mode: string }) {
  if (id === 'cps-drift') return <>
    {mode === 'cps-tracking' && <path d="M15 66Q32 17 89 47T151 30" stroke="#5888c5" strokeWidth="2" strokeDasharray="4 5" fill="none" />}
    <Target x={mode === 'cps-tracking' ? 100 : 75} y={46} r={25} />
    <path transform={'translate('+(mode === 'cps-tracking' ? 104 : 79)+' 47)'} d="M0 0 4 32l7-9 7 11 6-4-7-11 11-2Z" fill="#304e73" stroke="#fff" strokeWidth="2" />
  </>;
  const shop = id === 'quickbuy-drill';
  const columns = shop ? 5 : 3;
  const marked = mode === 'random' ? [1,8,11] : mode === 'mixed' ? [2,6,12] : mode === 'scenarios' ? [5,6,7] : mode === 'combo' ? [0,2] : [1];
  return <g transform={shop ? 'translate(26 18)' : 'translate(20 31)'}>
    {Array.from({ length: shop ? 15 : 3 }, (_, i) => {
      const w = shop ? 22 : 41;
      return <g key={i} transform={'translate('+ (i%columns)*w+' '+Math.floor(i/columns)*w+')'}>
        <rect y={3} width={w-4} height={w-4} rx="4" fill="#7898bc" />
        <rect width={w-4} height={w-4} rx="4" fill={marked.includes(i) ? '#508be1' : '#f7fbff'} />
        {shop ? <Block x={9} y={7} w={12} color={(['red','sand','grass','dark'] as Color[])[i%4]} /> :
          <text x="18" y="25" fontSize="18" fontWeight="700" fill={marked.includes(i) ? 'white' : '#56789a'} textAnchor="middle">{i+1}</text>}
      </g>;
    })}
  </g>;
}

function Bedwars({ mode }: { mode: string }) {
  return <>
    <Island x={130} y={38} w={51} color="red" />
    <Island x={30} y={69} w={52} color="blue" />
    {(['red', 'blue'] as const).map((color, i) =>
      <g key={color} transform={i ? 'translate(25 61)' : 'translate(135 30)'}>
        <Block x={5} y={-2} h={8} w={20} color={color} /><Block x={-5} y={3} h={8} w={20} color={color} />
        <Block x={7} y={-5} h={3} w={14} color="stone" />
      </g>)}
    {mode === 'standard-arena' ? <>
      <Island x={80} y={50} w={46} /><Block x={80} y={39} w={17} color="grass" />
      <Island x={48} y={24} w={32} color="ice" /><Block x={48} y={16} w={12} color="ice" />
      <Island x={114} y={74} w={32} color="ice" /><Block x={114} y={66} w={12} color="ice" />
    </> : <>
      {Array.from({ length: 7 }, (_, i) =>
        <Block key={i} x={113-i*11} y={39+i*5} h={8} w={22} color={i < 3 ? 'red' : 'blue'} />)}
      <Pawn x={102} y={44} /><Pawn x={57} y={64} blue />
      {mode === 'endless-duels' ? <path d="M66 24a14 14 0 0 1 27-4l-7-3m7 3 2-7M94 28a14 14 0 0 1-27 4l7 3m-7-3-2 7"
        fill="none" stroke="#2868a8" strokeLinecap="round" strokeWidth="3" /> : <Fireball x={75} y={30} />}
    </>}
  </>;
}

function Scene({ id, mode }: { id: ModuleId; mode: string }) {
  if (id === 'bedwars') return <Bedwars mode={mode} />;
  if (['hotkey-drill','quickbuy-drill','cps-drift'].includes(id)) return <FlatDrill id={id} mode={mode} />;
  if (id === 'parkour-trainer') return <Parkour mode={mode} />;
  if (id === 'bed-break') return <>
    <Island x={80} y={57} w={108} color="stone" />
    <Block x={90} y={42} w={32} color="red" h={12} /><Block x={74} y={50} w={32} color="red" h={12} />
    <Block x={98} y={38} w={17} color="stone" h={6} />
    <Block x={53} y={38} w={26} h={20} color="sand" /><Block x={67} y={31} w={26} h={20} color="sand" />
    <Block x={101} y={61} w={26} h={14} color="blue" />
    {mode === 'block-in-pressure' && <><Block x={115} y={31} w={26} h={35} color="blue" /><Pawn x={122} y={44} /></>}
  </>;
  if (id === 'clutch-trainer' && (mode === 'water-mlg' || mode === 'ladder-clutch')) return <>
    <Block x={55} y={23} w={50} h={53} />
    {mode === 'ladder-clutch' ? <Ladder x={36} y={29} /> : <path d="M56 36 73 27V72L56 80Z" fill="#4899ee" />}
    <Island x={102} y={68} color={mode === 'water-mlg' ? 'ice' : 'grass'} w={58} />
    <Pawn x={88} y={47} blue />
    <path d="M108 18v26m-6-6 6 6 6-6" fill="none" stroke="#4874a3" strokeWidth="2" />
  </>;
  if (id === 'projectile-aim' && mode === 'grid-targets') return <>
    <Block x={79} y={68} w={95} h={8} /><Target x={45} y={42} r={13} /><Target x={84} y={29} r={15} />
    <Target x={116} y={55} r={11} /><path d="m25 78 46-39m-6 0h6v6" stroke="#364966" strokeWidth="2.5" fill="none" />
  </>;
  const pearl = id === 'pearl-trainer', jump = id === 'fireball-jump', extend = id === 'block-extensions';
  if (pearl || jump || extend) {
    const y = mode === 'highground' ? 22 : mode === 'void-clutch' ? 57 : 38;
    const blocks = mode === 'progressive' ? 4 : mode === '5b' ? 1 : mode === '7b' ? 2 : 3;
    return <>
      <Island x={128} y={y} w={47} />
      {mode === 'obstacle-arc' && <Block x={78} y={35} w={24} h={42} color="sand" />}
      {extend && Array.from({ length: blocks }, (_, i) =>
        <Block key={i} x={112-i*13} y={43+i*6} w={24} color={i === blocks-1 ? 'sand' : 'blue'} />)}
      <Island x={30} y={mode === 'void-clutch' ? 35 : 68} w={53} color="stone" />
      <path d={mode === 'void-clutch' ? 'M40 43Q76 87 126 43' : 'M33 59Q68 -8 127 '+(y-5)}
        stroke="#437aae" fill="none" strokeDasharray="4 4" strokeWidth="2" />
      {pearl && <><circle cx={83} cy={mode === 'void-clutch' ? 62 : 20} r={8} fill="#167e79" />
        <circle cx={80} cy={mode === 'void-clutch' ? 59 : 17} r={3} fill="#8debce" /></>}
      {jump && (mode === 'tnt-jump' ? <><Block x={32} y={49} w={27} h={18} color="red" />
        <path d="m19 57 13 6 13-6" stroke="white" fill="none" strokeWidth="5" /></> : <Fireball x={33} y={51} />)}
      {jump && <Pawn x={83} y={40} blue />}
    </>;
  }
  const building = id === 'bridge-rhythm', tracking = id === 'aim-tracking', duel = id === 'combat-duel';
  const victim = id === 'clutch-trainer', attacker = id === 'bridge-fight' || id === 'kb-reducing';
  const narrow = !(duel || tracking);
  const accent = mode === 's-tap' || mode === 'blocker' || mode === 'jump-reset';
  return <>
    {narrow ? <>
      {(!building || mode === 'target-race') && <Island x={134} y={34} color={building ? 'grass' : 'red'} w={43} />}
      {Array.from({ length: building && mode !== 'target-race' ? 4 : 7 }, (_,i) =>
        <Block key={i} x={building && mode !== 'target-race' ? 90-13*i : 120-13*i} y={building && mode !== 'target-race' ? 43+6*i : 38+6*i}
          w={26} h={10} color={mode === 'paced-bridge' && i%2 ? 'sand' : victim ? 'stone' : 'blue'} />)}
      <Island x={25} y={74} w={43} color="stone" />
    </> : <Island x={80} y={57} w={116} color="stone" />}
    {building && mode === 'paced-bridge' && <path d="M92 25v-9l22-6v10M92 24a4 3 0 1 1-1 0m23-4a4 3 0 1 1-1 0" fill="#436ba0" stroke="#436ba0" strokeWidth="3" />}
    {building && mode === 'free-bridge' && <g opacity=".55"><Block x={104} y={37} color="blue" /></g>}
    {(attacker || duel || tracking || mode === 'bridge-runner' || victim) &&
      <Pawn x={tracking ? mode === 'long-strafes' ? 57 : 90 : narrow ? 107 : 101} y={tracking ? 57 : 45} />}
    {(duel || attacker || victim) && <Pawn x={victim ? 60 : 54} y={victim ? 82 : 65} blue />}
    {tracking && <><path d={mode === 'combo-circle' ? 'M32 46C52 19 135 54 117 64S45 66 32 46Z' :
      mode === 'fast-strafes' ? 'm28 30 14-8 12 8 12-8' : 'M80 34h54l-7-7m7 7-7 7'} stroke="#4176ae" strokeWidth="2" fill="none" />
      <Target x={mode === 'long-strafes' ? 58 : 90} y={40} r={8} /></>}
    {mode === 'blocker' && <Block x={80} y={42} w={24} color="sand" />}
    {(duel || attacker) && mode !== 'blocker' && <path d={accent ? 'M82 34 68 45l3-7m-3 7 8-1' : 'M72 44 88 30l-9 1m9-1-2 8'} stroke="#2d598b" strokeWidth="3" fill="none" />}
    {['block-hit','hitselect','trade-hold'].includes(mode) && <path d="M69 26 85 48M84 26 68 48" stroke="#5b7598" strokeWidth="4" />}
    {['free','stationary-infinity'].includes(mode) && <ellipse cx="104" cy="48" rx="18" ry="7" stroke="#2b816d" strokeWidth="2" fill="none" />}
    {['fireball-deflect','fireball-splash'].includes(mode) && <Fireball x={78} y={36} />}
    {victim && mode !== 'fireball-splash' && <><Target x={60} y={33} r={8} />{mode === 'double-hit' && <Target x={39} y={23} r={8} />}</>}
  </>;
}

export function ArtworkFrame({ children }: { children: ReactNode }) {
  return <svg viewBox="0 0 160 100" aria-hidden="true" className="mode-art">
    <rect width="160" height="100" fill="var(--preview-sky)" />
    <path d="M0 72 45 53l36 19 52-28 27 9v47H0Z" fill="var(--preview-cloud)" opacity=".42" />
    <path d="M11 23h21m-14-5h24m70 57h22m-12 5h23" stroke="var(--preview-cloud)" strokeWidth="3" strokeLinecap="round" />
    {children}
  </svg>;
}

export function ModeArtwork({ id, mode }: { id: ModuleId; mode: string }) {
  return <ArtworkFrame><Scene id={id} mode={mode} /></ArtworkFrame>;
}
