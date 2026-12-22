import type { KnownModuleId } from '../types';

function object(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
}

// Only called on version upgrade. The old stores did not track explicit clicks.
// Preserve non-default limits, loadouts and tuning. Subsequent choices (even
// values equal to the old defaults) go through the normal sanitizer unchanged.
export function migrateLimits(id: KnownModuleId, persisted: unknown) {
  const config = object(object(persisted).config);
  switch (id) {
    case 'hotkey-drill':
      if (config.runLength === 'prompts-20') config.runLength = 'endless';
      break;
    case 'quickbuy-drill':
      if (config.ordersCount === 10) config.ordersCount = 0;
      break;
    case 'aim-tracking':
      if (config.durationSec === 30) config.durationSec = 0;
      break;
    case 'cps-drift':
      if (config.cpsDurationSec === 10) config.cpsDurationSec = 0;
      break;
    case 'projectile-aim':
      if (config.goalType === 'duration' && config.durationSec === 30) config.goalType = 'endless';
      break;
    case 'bridge-rhythm':
      if (config.distance === 16) config.raceEndless = true;
      break;
    case 'pearl-trainer': {
      const progressive = object(config.progressive);
      if (!progressive.livesPerLevel && progressive.maxLevels === 12) progressive.endless = true;
      config.progressive = progressive;
      for (const key of ['voidClutch', 'obstacleArc']) {
        const mode = object(config[key]);
        if (mode.rounds === 10) mode.rounds = 0;
        config[key] = mode;
      }
    }
  }
  return config;
}
