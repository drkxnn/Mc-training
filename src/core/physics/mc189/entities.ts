import { AxisAlignedBB } from './aabb';
import { COMBAT, HITBOX, MOVEMENT as M } from './constants';

const f = Math.fround;

export interface MovementInput {
  yaw?: number;
  pitch?: number;
  /** W minus S, A minus D. */
  moveForward?: number;
  moveStrafe?: number;
  sneak?: boolean;
  sprint?: boolean;
  jump?: boolean;
  useItem?: boolean;
}

export class LivingEntityState {
  id = 0;
  isPlayer = false;
  alive = true;
  invulnerable = false;
  blastProtectionLevel = 0;
  isDrawingBow = false;
  bowChargeTicks = 0;
  posX: number;
  posY: number;
  posZ: number;
  prevPosX: number;
  prevPosY: number;
  prevPosZ: number;
  motionX = 0;
  motionY = 0;
  motionZ = 0;
  yaw = 0;
  pitch = 0;
  prevYaw = 0;
  prevPitch = 0;
  onGround: boolean;
  isCollidedHorizontally = false;
  isCollidedVertically = false;
  isSneaking = false;
  isSprinting = false;
  isUsingItem = false;
  isBlocking = false;
  useTicks = 0;
  isClimbing = false;
  inWater = false;
  blind = false;
  riding = false;
  allowFlying = false;
  foodLevel?: number;
  jumpBoostAmplifier?: number;
  fallDistance = 0;
  jumpTicks = 0;
  jumpMovementFactor = M.airAccelerationBase;
  stepHeight = HITBOX.stepHeight;
  sprintToggleTimer = 0;
  sprintTicksLeft = 0;
  previousForward = 0;
  lastSprinting = false;
  serverSprintState = false;
  resetPending = false;
  pendingKnockback = false;
  hurtResistantTime = 0;
  maxHurtResistantTime = COMBAT.maxHurtResistantTime;
  hurtTime = 0;
  lastDamage = 0;
  damageTaken = 0;
  /** Game modes may reduce accepted damage after i-frames and sword blocking. */
  mitigateDamage?: (damage: number, bypassArmor: boolean, source?: LivingEntityState) => number;
  attackDamage = COMBAT.basePlayerAttackDamage;
  enchantmentDamage = 0;
  knockbackEnchantLevel = 0;
  fovModifier = 1;
  prevFovModifier = 1;
  walkDistance = 0;
  prevWalkDistance = 0;
  stride = 0;
  prevStride = 0;
  private box: AxisAlignedBB;

  constructor(x: number, y: number, z: number, onGround = false) {
    this.posX = this.prevPosX = x;
    this.posY = this.prevPosY = y;
    this.posZ = this.prevPosZ = z;
    this.onGround = onGround;
    // A settled spawn already carries the post-collision gravity of §3.3.
    if (onGround) this.motionY = -M.gravityPerTick * M.verticalDrag;
    this.box = AxisAlignedBB.fromEntityPos(x, y, z);
  }

  get knockbackLevel() { return this.knockbackEnchantLevel; }
  set knockbackLevel(value: number) { this.knockbackEnchantLevel = value; }

  get eyeHeight() {
    return f(HITBOX.eyeHeightStanding + (this.isSneaking ? HITBOX.eyeHeightSneakOffset : 0));
  }

  get boundingBox() {
    const b = this.box;
    if ((b.minX + b.maxX) / 2 !== this.posX || b.minY !== this.posY || (b.minZ + b.maxZ) / 2 !== this.posZ) {
      this.box = AxisAlignedBB.fromEntityPos(this.posX, this.posY, this.posZ);
    }
    return this.box;
  }

  setBoundingBox(b: AxisAlignedBB) {
    this.box = b;
    this.posX = (b.minX + b.maxX) / 2;
    this.posY = b.minY;
    this.posZ = (b.minZ + b.maxZ) / 2;
  }

  setSprinting(active: boolean) {
    this.isSprinting = active;
    this.sprintTicksLeft = active ? M.sprintMaxDurationTicks : 0;
  }

  get movementSpeed() {
    return M.baseMovementSpeed * (this.isSprinting ? 1 + M.sprintSpeedModifierAmount : 1);
  }
}

export { jump, moveEntity, moveEntityWithHeading, moveFlying, stepLivingMovement, type JumpResetSnapshot } from './movement';
