import type { LivingEntityState, MovementInput } from '../physics/mc189/entities';
import type { TickInput } from '../physics/mc189/simulation';
import type { PlayerInputFrame, PlayerInputSource } from './types';

export function idleFrame(tick: number, yaw = 0, pitch = 0, selectedSlot = 1): PlayerInputFrame {
  return { tick, yaw, pitch, selectedSlot, forward: 0, strafe: 0, jump: false, sneak: false,
    sprint: false, attack: false, use: false };
}

export function steeringFrame(tick: number, actor: LivingEntityState, input: MovementInput): PlayerInputFrame {
  return {
    tick, yaw: input.yaw ?? actor.yaw, pitch: input.pitch ?? actor.pitch, selectedSlot: 1,
    forward: input.moveForward ?? 0, strafe: input.moveStrafe ?? 0, jump: !!input.jump,
    sprint: !!input.sprint, sneak: !!input.sneak, use: !!input.useItem, attack: false,
  };
}

export function movementKeys(frame: PlayerInputFrame): MovementInput {
  return {
    yaw: frame.yaw, pitch: frame.pitch, moveForward: frame.forward, moveStrafe: frame.strafe,
    jump: frame.jump, sneak: frame.sneak, sprint: frame.sprint,
  };
}

/** A held button continues mining, eating or charging. It must not synthesize 20 clicks/s. */
export function frameKeys(frame: PlayerInputFrame, previous?: PlayerInputFrame): TickInput {
  return {
    ...movementKeys(frame), attackHeld: frame.attack, useHeld: frame.use,
    attackClicks: Number(frame.attack && !previous?.attack),
    useClicks: Number(frame.use && (!previous?.use || frame.selectedSlot !== previous.selectedSlot)),
  };
}

export class BotInputSource implements PlayerInputSource {
  constructor(private readonly decide: (tick: number) => PlayerInputFrame) {}
  read(tick: number) { return this.decide(tick); }
}
