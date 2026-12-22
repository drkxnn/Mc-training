import { expect, test } from 'vitest';
import { runMatch } from '../../../../../scripts/bedwarsBenchmark';

test('seeded self-play is reproducible with two real openings and no free falls', () => {
  const opening = () => runMatch('advanced', 'pro', 42, 'classic', 420);
  const a = opening();
  expect(a).toEqual(opening());
  for (const bot of a.samples) {
    expect(bot.milestones.shop).toBe(81);
    expect(bot.milestones.cover).toBeDefined();
    expect(bot.milestones.bridge).toBeDefined();
    expect(bot.voids).toBe(0);
  }
  const b = runMatch('pro', 'beginner', 137, 'standard', 800);
  expect(b.samples[0].milestones.bridge!).toBeLessThan(b.samples[1].milestones.bridge!);
  expect(b.samples[0].stuck / b.samples[0].navigating).toBeLessThan(.05);
});
