import { decodeMessage, encodeMessage, generateLobbyCode, parseLobbyCode } from './protocol';
import type { MultiplayerTransport } from './transport';
import type { LobbyConfig, LobbyState, NetworkMessage, PlayerInputFrame, WorldSnapshot } from './types';

export interface LoopbackOptions {
  /** One-way delay, not the round trip. Zero is synchronous. */
  latencyMs?: number;
  jitterMs?: number;
  seed?: number;
  /** A shared virtual clock for deterministic tests. Otherwise uses real timers. */
  manual?: boolean;
  drop?: (type: 'input' | 'snapshot', tick: number) => boolean;
}

class Link {
  readonly latency: number;
  readonly jitter: number;
  private now = 0;
  private seed: number;
  private readonly queue: { due: number; deliver: () => void }[] = [];
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  code?: string;
  config?: string;

  constructor(readonly options: LoopbackOptions) {
    this.latency = options.latencyMs ?? 0;
    this.jitter = options.jitterMs ?? 0;
    this.seed = options.seed ?? 1;
    for (const delay of [this.latency, this.jitter]) {
      if (!Number.isFinite(delay) || delay < 0 || delay > 150) throw new RangeError('Expected 0–150 ms delay');
    }
  }

  send(deliver: () => void) {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    const delay = Math.max(0, this.latency + this.jitter * (2 * this.seed / 0x100000000 - 1));
    if (!delay) { deliver(); return true; }
    if (this.queue.length + this.timers.size >= 256) return false;
    if (this.options.manual) {
      this.queue.push({ due: this.now + delay, deliver });
      this.queue.sort((a, b) => a.due - b.due);
    } else {
      const timer = setTimeout(() => { this.timers.delete(timer); deliver(); }, delay);
      this.timers.add(timer);
    }
    return true;
  }

  advance(ms: number) {
    if (!this.options.manual || !Number.isFinite(ms) || ms < 0) throw new RangeError('Expected a positive manual time step');
    const end = this.now + ms;
    while (this.queue.length && this.queue[0].due <= end) {
      const next = this.queue.shift()!;
      this.now = next.due;
      next.deliver();
    }
    this.now = end;
  }

  clear() {
    this.queue.length = 0;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.config = this.code = undefined;
  }
}

/** Even in-process, each peer receives a decoded copy and can send only its own message type. */
export class LoopbackTransport implements MultiplayerTransport {
  private peer!: LoopbackTransport;
  private readonly messages = new Set<(message: NetworkMessage) => void>();
  private readonly connections = new Set<(state: LobbyState) => void>();
  private state: LobbyState = 'idle';

  private constructor(private readonly link: Link, private readonly host: boolean) {}

  static pair(options: LoopbackOptions = {}): [LoopbackTransport, LoopbackTransport] {
    const link = new Link(options);
    const host = new LoopbackTransport(link, true), client = new LoopbackTransport(link, false);
    host.peer = client;
    client.peer = host;
    return [host, client];
  }

  private change(state: LobbyState) {
    if (state === this.state) return;
    this.state = state;
    for (const fn of this.connections) fn(state);
  }

  async createLobby(config: LobbyConfig) {
    const packet = encodeMessage({ type: 'config', config });
    if (!this.host || !packet || this.link.code) throw new Error('Cannot create lobby');
    this.change('creating');
    this.link.config = packet;
    this.link.code = generateLobbyCode();
    this.change('waiting');
    return this.link.code;
  }

  async joinLobby(code: string) {
    const message = decodeMessage(this.link.config);
    if (this.host || this.peer.state !== 'waiting' || message?.type !== 'config' ||
        parseLobbyCode(code) !== this.link.code) throw new Error('Lobby unavailable');
    this.peer.change('ready');
    this.change('ready');
    return message.config;
  }

  leaveLobby() {
    this.link.clear();
    this.change('disconnected');
    this.peer.change('disconnected');
  }

  private get connected() { return this.state === 'ready' || this.state === 'in_match'; }

  /** Shared ingress for queued packets and fault-injection tests. */
  receive(wire: unknown) {
    if (!this.connected) return false;
    const message = decodeMessage(wire);
    if (!message || message.type !== (this.host ? 'input' : 'snapshot')) return false;
    this.change('in_match');
    for (const fn of this.messages) fn(message);
    return true;
  }

  private send(message: Exclude<NetworkMessage, { type: 'config' }>) {
    if (!this.connected || this.host !== (message.type === 'snapshot')) return false;
    const wire = encodeMessage(message);
    if (!wire) return false;
    this.change('in_match');
    const tick = message.type === 'input' ? message.frame.tick : message.snapshot.tick;
    if (this.link.options.drop?.(message.type, tick)) return true;
    return this.link.send(() => this.peer.receive(wire));
  }

  sendInput(frame: PlayerInputFrame) { return this.send({ type: 'input', frame }); }
  sendSnapshot(snapshot: WorldSnapshot) { return this.send({ type: 'snapshot', snapshot }); }

  onMessage(listener: (message: NetworkMessage) => void) {
    this.messages.add(listener);
    return () => { this.messages.delete(listener); };
  }

  onConnectionState(listener: (state: LobbyState) => void) {
    this.connections.add(listener);
    listener(this.state);
    return () => { this.connections.delete(listener); };
  }

  getRttMs() { return this.connected ? this.link.latency * 2 : 0; }
  /** Advance the shared clock once for both endpoints. */
  advance(ms: number) { this.link.advance(ms); }
}
