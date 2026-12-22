import { TICK_MS } from '../physics/mc189/constants';
import { applyBlockDiffs, BlockJournal } from './blocks';
import { idleFrame } from './inputSources';
import { clientWorld, createMatch, type Match } from './match';
import { ClientPrediction } from './prediction';
import { isPlayerInputFrame } from './protocol';
import { RemotePlayerInputSource } from './remoteInput';
import { captureSnapshot } from './snapshot';
import type { MultiplayerTransport } from './transport';
import type { LobbyConfig, PlayerInputFrame, PlayerInputSource, WorldSnapshot } from './types';

type ReadInput = (tick: number) => PlayerInputFrame;

/** Can be driven by a render loop, a worker timer, or a deterministic test clock. */
abstract class FixedSession {
  protected disposed = false;
  protected readonly subscriptions: (() => void)[] = [];
  private remainder = 0;
  private timer?: ReturnType<typeof setInterval>;
  get partialTicks() { return this.remainder / TICK_MS; }
  abstract step(): void;

  advance(ms: number) {
    if (this.disposed || !Number.isFinite(ms) || ms < 0) return;
    this.remainder += Math.min(ms, 2000);
    while (!this.disposed && this.remainder >= TICK_MS) {
      this.remainder -= TICK_MS;
      this.step();
    }
  }

  start() {
    if (this.disposed || this.timer !== undefined) return;
    let last = performance.now();
    this.timer = setInterval(() => {
      const now = performance.now();
      this.advance(now - last);
      last = now;
    }, TICK_MS);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.timer !== undefined) clearInterval(this.timer);
    for (const off of this.subscriptions.splice(0)) off();
  }
}

export class HostSession extends FixedSession {
  readonly match: Match;
  readonly changes: BlockJournal;
  readonly remote: RemotePlayerInputSource;
  latest?: WorldSnapshot;
  rejectedInputs = 0;
  failedSends = 0;

  constructor(config: LobbyConfig, private readonly transport: MultiplayerTransport,
    private readonly read: ReadInput = idleFrame, secondInput?: PlayerInputSource) {
    super();
    this.remote = secondInput instanceof RemotePlayerInputSource ? secondInput : new RemotePlayerInputSource();
    this.match = createMatch(config, secondInput ?? this.remote);
    this.changes = new BlockJournal(this.match.world);
    this.subscriptions.push(() => this.changes.dispose(), transport.onMessage(message => {
      if (message.type !== 'input' || this.disposed) return;
      const frame = message.frame;
      if (!this.match.winner && this.match.secondInput === this.remote && !this.remote.push(frame, this.match.tickCount)) {
        this.rejectedInputs++;
        return;
      }
      this.changes.acknowledge(frame.ackTick ?? 0);
    }));
    this.subscriptions.push(transport.onConnectionState(state => { if (state === 'disconnected') this.dispose(); }));
  }

  step() {
    if (this.disposed) return;
    if (this.match.winner && this.latest) {
      if (this.changes.baseTick < this.latest.tick && !this.transport.sendSnapshot(this.latest)) this.failedSends++;
      return;
    }
    const tick = this.match.tickCount + 1;
    const local = this.read(tick);
    this.match.stepFrame(isPlayerInputFrame(local) && local.tick === tick ? local : idleFrame(tick));
    this.latest = captureSnapshot(this.match, this.changes, this.remote.lastInputTick);
    if (!this.transport.sendSnapshot(this.latest)) this.failedSends++;
  }
}

export class ClientSession extends FixedSession {
  readonly prediction: ClientPrediction;
  private tick = 0;
  rejectedSnapshots = 0;
  get latest() { return this.prediction.latest; }
  get world() { return this.prediction.world; }

  constructor(private readonly config: LobbyConfig, private readonly transport: MultiplayerTransport,
    private readonly read: ReadInput = tick => idleFrame(tick, 180)) {
    super();
    this.prediction = new ClientPrediction(clientWorld(config));
    this.subscriptions.push(transport.onMessage(message => {
      if (this.disposed || message.type !== 'snapshot') return;
      const { snapshot } = message;
      const latest = this.latest;
      if (latest?.winner) {
        // A terminal ACK can get lost too. Re-acknowledge only the same final state.
        if (snapshot.tick === latest.tick && snapshot.winner === latest.winner) {
          this.transport.sendInput({ ...idleFrame(++this.tick), ackTick: latest.tick });
        }
        return;
      }
      if (snapshot.tick <= (latest?.tick ?? 0) || snapshot.baseTick > (latest?.tick ?? 0)
          || snapshot.lastInputTick < (latest?.lastInputTick ?? 0) || snapshot.lastInputTick > this.tick
          || !!snapshot.bedwars !== (this.config.mode === 'bedwars-1v1')) {
        this.rejectedSnapshots++;
        return;
      }
      applyBlockDiffs(this.world, snapshot.blocks);
      this.prediction.reconcile(snapshot);
      if (snapshot.winner) this.transport.sendInput({ ...idleFrame(++this.tick), ackTick: snapshot.tick });
    }));
    this.subscriptions.push(transport.onConnectionState(state => { if (state === 'disconnected') this.dispose(); }));
  }

  step() {
    if (this.disposed || this.latest?.winner) return;
    const tick = ++this.tick;
    const raw = this.read(tick);
    const frame = isPlayerInputFrame(raw) && raw.tick === tick ? raw : idleFrame(tick, 180);
    const outgoing = { ...frame, ackTick: this.latest?.tick ?? 0 };
    if (this.transport.sendInput(outgoing)) this.prediction.submit(outgoing);
  }
}
