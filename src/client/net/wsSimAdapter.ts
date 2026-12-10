import {
  normalizeMatchSetupConfig,
  PLAYER_SLOT_IDS,
  type MatchPresetId,
  type MatchSetupConfig,
  type MatchSetupInput,
} from '../../shared/config/index.ts';
import type { GameCommand, PlayerSlotId } from '../../shared/protocol/commands.ts';
import {
  parseServerToClientMessage,
  type ClientToServerMessage,
  type ServerToClientMessage,
} from '../../shared/protocol/serverMessages.ts';
import type { LobbyPeerSlotInfo } from '../../shared/protocol/snapshots.ts';
import { GameSimulation, type CommandResult } from '../../shared/sim/gameSimulation.ts';
import type { SimulationView } from '../../shared/sim/simulationView.ts';
import { SnapshotSimulationView } from '../../shared/sim/snapshotSimulationView.ts';
import type {
  HostRoomOptions,
  JoinRoomOptions,
  MultiplayerRoomAdapter,
  SimAdapterMode,
  WebRTCRoomPeerInfo,
  WebRTCRoomState,
  WebRTCRoomStatus,
} from './simAdapter.ts';

export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: string, listener: (event: unknown) => void): void;
  removeEventListener(type: string, listener: (event: unknown) => void): void;
}

export interface WebSocketSimAdapterOptions {
  readonly createWebSocket?: (url: string) => WebSocketLike;
  readonly pingIntervalMs?: number;
}

const WS_OPEN = 1;

function createEmptySlots(setup: MatchSetupConfig): LobbyPeerSlotInfo[] {
  return PLAYER_SLOT_IDS.map((slotId) => {
    const cfg = setup.slots[slotId];
    return {
      slotId,
      kind: cfg.kind,
      ...(cfg.kind === 'ai' ? { aiDifficulty: cfg.difficulty } : {}),
      peerId: null,
      connected: false,
    };
  });
}

export class WebSocketSimAdapter implements MultiplayerRoomAdapter {
  public readonly mode: SimAdapterMode = 'ws_client';
  public simSpeedMultiplier = 1;

  private readonly serverUrl: string;
  private readonly createWebSocket: (url: string) => WebSocketLike;
  private readonly pingIntervalMs: number;
  private readonly roomStateListeners = new Set<(state: WebRTCRoomState) => void>();

  private ws: WebSocketLike | null = null;
  private connectPromise: Promise<void> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  private status: WebRTCRoomStatus = 'idle';
  private role: 'host' | 'client' = 'client';
  private roomCode: string | null = null;
  private localPeerId = 'ws-local';
  private localPlayerIdValue: PlayerSlotId = 'player_1';
  private hostPeerId: string | null = null;
  private hostToken: string | null = null;
  private sessionToken: string | null = null;
  private draftSetup: MatchSetupConfig = normalizeMatchSetupConfig('standard_tactical');
  private slots: LobbyPeerSlotInfo[] = createEmptySlots(this.draftSetup);
  private lastError: string | null = null;
  private rttMs: number | null = null;
  private commandCounter = 0;

  private snapshotView: SnapshotSimulationView | null = null;
  private joinWaiter:
    | {
        resolve: () => void;
        reject: (err: Error) => void;
      }
    | null = null;

  constructor(serverUrl: string, options: WebSocketSimAdapterOptions = {}) {
    this.serverUrl = serverUrl;
    this.createWebSocket =
      options.createWebSocket ??
      ((url: string) => new WebSocket(url) as unknown as WebSocketLike);
    this.pingIntervalMs = options.pingIntervalMs ?? 5000;
  }

  public get localPlayerId(): PlayerSlotId {
    return this.localPlayerIdValue;
  }

  public get simulation(): SimulationView {
    if (!this.snapshotView) {
      const placeholder = new GameSimulation(this.draftSetup).buildStateSnapshot(
        this.localPlayerIdValue,
        [],
      );
      this.snapshotView = new SnapshotSimulationView(placeholder);
    }
    return this.snapshotView;
  }

  public submitPlayerCommand(command: GameCommand): CommandResult {
    if (this.status !== 'in_match') {
      return { ok: false, reason: 'Match is not active.' };
    }
    if (!this.ws || this.ws.readyState !== WS_OPEN) {
      return { ok: false, reason: 'Not connected to multiplayer server.' };
    }
    this.commandCounter += 1;
    const commandId = `cmd_${this.localPeerId}_${this.commandCounter}`;
    this.send({
      kind: 'player_command',
      commandId,
      command,
    });
    return { ok: true };
  }

  public update(_deltaSeconds: number): void {
    // Authoritative simulation ticks on the headless server; snapshots arrive via WebSocket.
  }

  public resetMatch(
    presetOrSetup: MatchPresetId | MatchSetupInput,
  ): MatchSetupConfig {
    return this.setLobbySetup(presetOrSetup);
  }

  public hostRoom(options: HostRoomOptions = {}): MatchSetupConfig {
    const setup = normalizeMatchSetupConfig(
      options.presetOrSetup ?? 'standard_tactical',
    );
    this.draftSetup = setup;
    this.role = 'host';
    this.status = 'hosting';
    this.localPlayerIdValue = setup.localPlayerId;
    this.slots = createEmptySlots(setup);
    this.lastError = null;
    this.emitRoomState();

    void this.ensureConnected()
      .then(() => {
        this.send({
          kind: 'create_room',
          presetOrSetup: setup,
          ...(options.roomCode ? { roomCode: options.roomCode } : {}),
        });
      })
      .catch((err: unknown) => {
        this.lastError =
          err instanceof Error ? err.message : 'Failed to connect to server.';
        this.emitRoomState();
      });

    return setup;
  }

  public getSessionCredentials(): {
    readonly roomCode: string;
    readonly sessionToken: string;
  } | null {
    if (!this.roomCode || !this.sessionToken) {
      return null;
    }
    return { roomCode: this.roomCode, sessionToken: this.sessionToken };
  }

  public async reconnectRoom(
    roomCode: string,
    sessionToken: string,
  ): Promise<void> {
    const normalized = roomCode.trim().toUpperCase();
    this.roomCode = normalized;
    this.sessionToken = sessionToken;
    this.status = 'joining';
    this.lastError = null;
    this.emitRoomState();

    await this.ensureConnected();
    this.send({
      kind: 'reconnect_room',
      roomCode: normalized,
      sessionToken,
    });
  }

  public async joinRoom(
    roomCode: string,
    options: JoinRoomOptions = {},
  ): Promise<void> {
    const normalized = roomCode.trim().toUpperCase();
    this.role = 'client';
    this.status = 'joining';
    this.roomCode = normalized;
    this.lastError = null;
    this.emitRoomState();

    try {
      await this.ensureConnected();
    } catch (err: unknown) {
      this.status = 'idle';
      this.lastError =
        err instanceof Error ? err.message : 'Failed to connect to server.';
      this.emitRoomState();
      return;
    }

    await new Promise<void>((resolve) => {
      this.joinWaiter = {
        resolve,
        reject: () => resolve(),
      };
      this.send({
        kind: 'join_room',
        roomCode: normalized,
        ...(options.requestedSlotId
          ? { requestedSlotId: options.requestedSlotId }
          : {}),
      });
    });
  }

  public leaveRoom(): void {
    if (this.ws && this.ws.readyState === WS_OPEN) {
      this.send({ kind: 'leave_room' });
    }
    this.cleanupConnection();
    this.status = 'idle';
    this.role = 'client';
    this.roomCode = null;
    this.hostPeerId = null;
    this.hostToken = null;
    this.sessionToken = null;
    this.snapshotView = null;
    this.lastError = null;
    this.rttMs = null;
    this.emitRoomState();
  }

  public assignPeerToSlot(peerId: string, slotId: PlayerSlotId): boolean {
    if (this.role !== 'host' || !this.hostToken) {
      return false;
    }
    this.send({
      kind: 'host_assign_slot',
      hostToken: this.hostToken,
      peerId,
      slotId,
    });
    return true;
  }

  public unassignSlot(slotId: PlayerSlotId): void {
    if (this.role !== 'host' || !this.hostToken) {
      return;
    }
    this.send({
      kind: 'host_unassign_slot',
      hostToken: this.hostToken,
      slotId,
    });
  }

  public setLobbySetup(
    presetOrSetup: MatchPresetId | MatchSetupInput,
  ): MatchSetupConfig {
    const setup = normalizeMatchSetupConfig(presetOrSetup);
    this.draftSetup = setup;
    if (this.role === 'host' && this.hostToken) {
      this.send({
        kind: 'host_set_lobby_setup',
        hostToken: this.hostToken,
        presetOrSetup: setup,
      });
    }
    return setup;
  }

  public launchMatch(): MatchSetupConfig {
    if (this.role === 'host' && this.hostToken) {
      this.status = 'in_match';
      this.send({
        kind: 'host_launch_match',
        hostToken: this.hostToken,
      });
      this.emitRoomState();
    }
    return this.draftSetup;
  }

  public getRoomState(): WebRTCRoomState {
    const peers: WebRTCRoomPeerInfo[] = [];
    for (const slot of this.slots) {
      if (slot.peerId && slot.peerId !== this.hostPeerId) {
        peers.push({
          peerId: slot.peerId,
          label: slot.peerId,
          assignedSlotId: slot.slotId,
          connected: slot.connected,
        });
      }
    }

    return {
      status: this.status,
      role: this.role,
      roomCode: this.roomCode,
      localPeerId: this.localPeerId,
      localPlayerId: this.localPlayerIdValue,
      hostPeerId: this.hostPeerId,
      presetId: this.draftSetup.presetId,
      slots: this.slots,
      peers,
      lastError: this.lastError,
      transportKind: 'websocket',
      rttMs: this.rttMs,
    };
  }

  public onRoomStateChange(
    listener: (state: WebRTCRoomState) => void,
  ): () => void {
    this.roomStateListeners.add(listener);
    return () => {
      this.roomStateListeners.delete(listener);
    };
  }

  public async createManualInviteToken(): Promise<string> {
    throw new Error(
      'Manual invite tokens are not needed when connected to the dedicated WebSocket server.',
    );
  }

  public async acceptManualInviteToken(): Promise<string> {
    throw new Error(
      'Manual invite tokens are not needed when connected to the dedicated WebSocket server.',
    );
  }

  public async applyManualAnswerToken(): Promise<void> {
    throw new Error(
      'Manual answer tokens are not needed when connected to the dedicated WebSocket server.',
    );
  }

  private ensureConnected(): Promise<void> {
    if (this.ws && this.ws.readyState === WS_OPEN) {
      return Promise.resolve();
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.connectPromise = new Promise<void>((resolve, reject) => {
      const ws = this.createWebSocket(this.serverUrl);
      this.ws = ws;
      let settled = false;

      const onOpen = (): void => {
        if (!settled) {
          settled = true;
          this.connectPromise = null;
          this.startPingLoop();
          resolve();
        }
      };

      const onError = (): void => {
        if (!settled) {
          settled = true;
          this.connectPromise = null;
          reject(new Error(`Unable to connect to ${this.serverUrl}`));
        } else {
          this.lastError = 'Connection error with multiplayer server.';
          this.emitRoomState();
        }
      };

      const onClose = (): void => {
        if (!settled) {
          settled = true;
          this.connectPromise = null;
          reject(new Error('WebSocket closed before connection opened.'));
        }
        this.stopPingLoop();
        if (this.joinWaiter) {
          const waiter = this.joinWaiter;
          this.joinWaiter = null;
          waiter.resolve();
        }
      };

      const onMessage = (event: unknown): void => {
        const data = (event as { data?: unknown })?.data;
        if (typeof data !== 'string') {
          return;
        }
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(data);
        } catch {
          return;
        }
        const msg = parseServerToClientMessage(parsedJson);
        if (msg) {
          this.handleServerMessage(msg);
        }
      };

      ws.addEventListener('open', onOpen);
      ws.addEventListener('error', onError);
      ws.addEventListener('close', onClose);
      ws.addEventListener('message', onMessage);
    });

    return this.connectPromise;
  }

  private cleanupConnection(): void {
    this.stopPingLoop();
    this.connectPromise = null;
    if (this.joinWaiter) {
      const waiter = this.joinWaiter;
      this.joinWaiter = null;
      waiter.resolve();
    }
    if (this.ws) {
      this.ws.close(1000, 'Client left room');
      this.ws = null;
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.send({ kind: 'ping', clientTimeMs: Date.now() });
    this.pingTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WS_OPEN) {
        this.send({ kind: 'ping', clientTimeMs: Date.now() });
      }
    }, this.pingIntervalMs);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private send(message: ClientToServerMessage): void {
    if (this.ws && this.ws.readyState === WS_OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  private handleServerMessage(msg: ServerToClientMessage): void {
    switch (msg.kind) {
      case 'room_created': {
        this.roomCode = msg.roomCode;
        this.localPeerId = msg.peerId;
        this.hostPeerId = msg.peerId;
        this.hostToken = msg.hostToken;
        this.sessionToken = msg.sessionToken;
        this.localPlayerIdValue = msg.assignedSlotId;
        this.status = 'hosting';
        this.lastError = null;
        this.emitRoomState();
        break;
      }

      case 'room_joined': {
        this.roomCode = msg.roomCode;
        this.localPeerId = msg.peerId;
        this.sessionToken = msg.sessionToken;
        if (msg.assignedSlotId) {
          this.localPlayerIdValue = msg.assignedSlotId;
        }
        this.status = 'connected';
        this.lastError = null;
        if (this.joinWaiter) {
          const waiter = this.joinWaiter;
          this.joinWaiter = null;
          waiter.resolve();
        }
        this.emitRoomState();
        break;
      }

      case 'room_reconnected': {
        this.roomCode = msg.roomCode;
        this.localPeerId = msg.peerId;
        this.localPlayerIdValue = msg.assignedSlotId;
        this.role = msg.isHost ? 'host' : 'client';
        if (msg.matchSetup) {
          this.draftSetup = msg.matchSetup;
        }
        if (msg.snapshot) {
          this.snapshotView = new SnapshotSimulationView(msg.snapshot);
          this.status = 'in_match';
        }
        this.lastError = null;
        this.emitRoomState();
        break;
      }

      case 'lobby_sync': {
        this.roomCode = msg.roomCode;
        this.hostPeerId = msg.hostPeerId;
        this.slots = [...msg.slots];
        this.draftSetup = normalizeMatchSetupConfig({
          presetId: msg.presetId,
          localPlayerId: this.localPlayerIdValue,
          slots: Object.fromEntries(
            msg.slots.map((s) => [
              s.slotId,
              s.kind === 'ai'
                ? { kind: 'ai', difficulty: s.aiDifficulty ?? 'standard' }
                : { kind: s.kind },
            ]),
          ),
        });
        const mySlot = msg.slots.find((s) => s.peerId === this.localPeerId);
        if (mySlot) {
          this.localPlayerIdValue = mySlot.slotId;
        }
        this.emitRoomState();
        break;
      }

      case 'match_start': {
        this.localPlayerIdValue = msg.assignedSlotId;
        this.draftSetup = msg.matchSetup;
        this.snapshotView = new SnapshotSimulationView(msg.initialSnapshot);
        this.status = 'in_match';
        this.lastError = null;
        this.emitRoomState();
        break;
      }

      case 'state_snapshot': {
        if (!this.snapshotView) {
          this.snapshotView = new SnapshotSimulationView(msg.snapshot);
        } else {
          this.snapshotView.applySnapshot(msg.snapshot);
        }
        break;
      }

      case 'command_ack': {
        if (!msg.result.ok && msg.result.reason) {
          this.lastError = msg.result.reason;
          this.emitRoomState();
        }
        break;
      }

      case 'pong': {
        this.rttMs = Math.max(0, Math.round(Date.now() - msg.clientTimeMs));
        this.emitRoomState();
        break;
      }

      case 'room_error': {
        this.lastError = msg.message;
        if (this.status === 'joining') {
          this.status = 'idle';
        }
        if (this.joinWaiter) {
          const waiter = this.joinWaiter;
          this.joinWaiter = null;
          waiter.resolve();
        }
        this.emitRoomState();
        break;
      }
    }
  }

  private emitRoomState(): void {
    const state = this.getRoomState();
    for (const listener of this.roomStateListeners) {
      listener(state);
    }
  }
}
