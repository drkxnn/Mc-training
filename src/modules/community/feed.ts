import type { DrillBlueprintV1 } from '../../core/scenarios/schema';

// The community tab can receive a remote provider without changing local drills.
// Its results pass the same validation as shared links before they reach a game.
export interface CommunityFeedProvider {
  listPublished(signal: AbortSignal): Promise<readonly DrillBlueprintV1[]>;
}

export const communityFeed: CommunityFeedProvider = {
  async listPublished() { return []; },
};
