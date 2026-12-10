import {
  StandardAIBot,
  type AIBotController,
} from '../shared/ai/aiController.ts';
import {
  PLAYER_SLOT_IDS,
  type MatchSetupConfig,
} from '../shared/config/index.ts';
import type { GameCommand, PlayerSlotId } from '../shared/protocol/commands.ts';
import type { StateSnapshot } from '../shared/protocol/snapshots.ts';
import {
  GameSimulation,
  type CombatVisualEvent,
  type CommandResult,
  type MatchOutcomeState,
} from '../shared/sim/gameSimulation.ts';

export interface MatchRunnerOptions {
  readonly matchSetup: MatchSetupConfig;
  readonly simTickHz?: number;
  readonly snapshotHz?: number;
  readonly getViewerSlotIds: () => readonly PlayerSlotId[];
  readonly onSnapshot: (slotId: PlayerSlotId, snapshot: StateSnapshot) => void;
  readonly onMatchFinished?: (outcome: MatchOutcomeState) => void;
}

export class MatchRunner {
  public readonly simulation: GameSimulation;
  private readonly aiBots: readonly AIBotController[];
  private readonly simTickHz: number;
  private readonly snapshotHz: number;
  private readonly getViewerSlotIds: () => readonly PlayerSlotId[];
  private readonly onSnapshot: (slotId: PlayerSlotId, snapshot: StateSnapshot) => void;
  private readonly onMatchFinished:
    | ((outcome: MatchOutcomeState) => void)
    | undefined;
  private readonly pendingEventsBySlot = new Map<
    PlayerSlotId,
    CombatVisualEvent[]
  >();

  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private snapshotAccumSeconds = 0;
  private finishedNotified = false;

  constructor(options: MatchRunnerOptions) {
    this.simulation = new GameSimulation(options.matchSetup);
    this.simTickHz = Math.max(1, options.simTickHz ?? 20);
    this.snapshotHz = Math.max(1, options.snapshotHz ?? 20);
    this.getViewerSlotIds = options.getViewerSlotIds;
    this.onSnapshot = options.onSnapshot;
    this.onMatchFinished = options.onMatchFinished;

    const bots: AIBotController[] = [];
    for (const slotId of PLAYER_SLOT_IDS) {
      const slotCfg = options.matchSetup.slots[slotId];
      if (slotCfg.kind === 'ai') {
        bots.push(new StandardAIBot(slotId, slotCfg.difficulty));
      }
    }
    this.aiBots = bots;
  }

  public start(): void {
    if (this.tickTimer !== null) {
      return;
    }
    const intervalMs = Math.max(10, Math.round(1000 / this.simTickHz));
    const fixedDelta = 1 / this.simTickHz;
    this.tickTimer = setInterval(() => {
      this.step(fixedDelta);
    }, intervalMs);
  }

  public stop(): void {
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  public submitPlayerCommand(
    authenticatedSlotId: PlayerSlotId | null,
    command: GameCommand,
  ): CommandResult {
    if (!authenticatedSlotId || command.playerId !== authenticatedSlotId) {
      return {
        ok: false,
        reason: 'Rejected: command playerId does not match assigned slot',
      };
    }
    return this.simulation.submitCommand(command);
  }

  public buildSnapshotForSlot(slotId: PlayerSlotId): StateSnapshot {
    const pending = this.pendingEventsBySlot.get(slotId);
    const events = pending ? pending.splice(0, pending.length) : [];
    return this.simulation.buildStateSnapshot(slotId, events);
  }

  public getMatchOutcome(): MatchOutcomeState {
    return this.simulation.getMatchOutcome();
  }

  public step(deltaSeconds: number): void {
    this.simulation.stepTick(deltaSeconds);

    for (const bot of this.aiBots) {
      const commands = bot.decideNextCommands(
        this.simulation.galaxy,
        this.simulation.currentTick,
        this.simulation,
      );
      for (const cmd of commands) {
        this.simulation.submitCommand(cmd);
      }
    }

    const viewerIds = this.getViewerSlotIds();
    if (viewerIds.length > 0) {
      const drained = this.simulation.drainCombatEventsForViewers(viewerIds);
      for (const [slotId, events] of drained.entries()) {
        if (events.length === 0) {
          continue;
        }
        let bucket = this.pendingEventsBySlot.get(slotId);
        if (!bucket) {
          bucket = [];
          this.pendingEventsBySlot.set(slotId, bucket);
        }
        bucket.push(...events);
      }
    }

    const snapshotInterval = 1 / this.snapshotHz;
    this.snapshotAccumSeconds += deltaSeconds;
    if (this.snapshotAccumSeconds >= snapshotInterval) {
      this.snapshotAccumSeconds -= snapshotInterval;
      for (const slotId of viewerIds) {
        const snapshot = this.buildSnapshotForSlot(slotId);
        this.onSnapshot(slotId, snapshot);
      }
    }

    const outcome = this.simulation.getMatchOutcome();
    if (!this.finishedNotified && outcome.status !== 'in_progress') {
      this.finishedNotified = true;
      this.onMatchFinished?.(outcome);
    }
  }
}
