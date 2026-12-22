import type { LobbyConfig, LobbyState, NetworkMessage, PlayerInputFrame, WorldSnapshot } from './types';

/** Only the host sends snapshots. Adapter implementations validate inbound packets before dispatch. */
export interface MultiplayerTransport {
  createLobby(config: LobbyConfig): Promise<string>;
  joinLobby(code: string): Promise<LobbyConfig>;
  leaveLobby(): void;
  sendInput(frame: PlayerInputFrame): boolean;
  sendSnapshot(snapshot: WorldSnapshot): boolean;
  onMessage(listener: (message: NetworkMessage) => void): () => void;
  onConnectionState(listener: (state: LobbyState) => void): () => void;
  getRttMs(): number;
}
