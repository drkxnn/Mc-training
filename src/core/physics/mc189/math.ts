import { CAMERA, TICK } from './constants';

const f = Math.fround;
export const SIN_TABLE = new Float32Array(TICK.sineTableSize);
for (let i = 0; i < SIN_TABLE.length; i++) {
  SIN_TABLE[i] = f(Math.sin(i * Math.PI * 2 / SIN_TABLE.length));
}

// Java's narrowing float -> int conversion saturates before masking.
function tableIndex(value: number) {
  return Math.trunc(clamp(value, -2147483648, 2147483647)) & TICK.sineTableMask;
}

export function sin(angle: number) {
  return SIN_TABLE[tableIndex(f(f(angle) * TICK.sineRadToIndex))];
}

export function cos(angle: number) {
  const index = f(f(angle) * TICK.sineRadToIndex);
  return SIN_TABLE[tableIndex(f(index + TICK.cosinePhaseOffset))];
}

export const floorDouble = Math.floor;

// MathHelper.atan2 (projectile spec §1.1). Its inverse square root and
// quantized arcsine differ from Math.atan2 even after rounding to float.
const bits = new DataView(new ArrayBuffer(8));
bits.setBigUint64(0, 4805340802404319232n);
const bias = bits.getFloat64(0);
const arc = Float64Array.from({ length: 257 }, (_, i) => Math.asin(i / 256));
const arcCos = arc.map(Math.cos);

export function atan2(y: number, x: number) {
  const squared = x * x + y * y;
  bits.setFloat64(0, squared);
  bits.setBigUint64(0, 6910469410427058090n - (bits.getBigUint64(0) >> 1n));
  const estimate = bits.getFloat64(0);
  const scale = estimate * (1.5 - 0.5 * squared * estimate * estimate);
  const swapped = Math.abs(y) > Math.abs(x);
  const major = Math.abs(swapped ? y : x) * scale;
  const minor = Math.abs(swapped ? x : y) * scale;
  const sample = bias + minor - bias;
  const index = sample * 256;
  const error = minor * arcCos[index] - major * sample;
  let angle = arc[index] + (6 + error * error) * error * (1 / 6);
  if (swapped) angle = Math.PI / 2 - angle;
  if (x < 0) angle = Math.PI - angle;
  return y < 0 ? -angle : angle;
}

export function wrapAngleTo180(angle: number) {
  const a = f(angle) % TICK.wrapDegreesModulus;
  if (a >= TICK.wrapDegreesHalfRange) return f(a - TICK.wrapDegreesModulus);
  if (a < -TICK.wrapDegreesHalfRange) return f(a + TICK.wrapDegreesModulus);
  return a;
}

export function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

// §3.3: moveFlying and attack round after multiplying by PI. Jump and look
// instead round the conversion factor before multiplication.
export const DEG_TO_RAD = f(Math.PI / TICK.wrapDegreesHalfRange);
export function heading(yaw: number) {
  return f(f(f(yaw) * f(Math.PI)) / TICK.wrapDegreesHalfRange);
}

/** Raw LWJGL counts (positive dy looks up), internal sensitivity in [0, 1]. */
export function applyMouseDelta(
  yaw: number, pitch: number, dx: number, dy: number, mcSensitivity = CAMERA.defaultSensitivity,
) {
  const scale = f(f(f(mcSensitivity) * CAMERA.sensitivityScale) + CAMERA.sensitivityOffset);
  const gain = f(f(f(scale * scale) * scale) * CAMERA.sensitivityCubicMultiplier);
  const nextPitch = f(f(pitch) - f(f(dy) * gain) * CAMERA.mouseDegreesPerUnit);
  return {
    yaw: f(f(yaw) + f(f(dx) * gain) * CAMERA.mouseDegreesPerUnit),
    pitch: clamp(nextPitch, CAMERA.pitchClampMin, CAMERA.pitchClampMax),
  };
}
