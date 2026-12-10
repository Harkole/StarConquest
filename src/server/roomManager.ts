import { randomInt, randomUUID } from 'node:crypto';
import {
  normalizeMatchSetupConfig,
  PLAYER_SLOT_IDS,
  type MatchPresetId,
  type MatchSetupConfig,
  type MatchSetupInput,
} from '../shared/config/index.ts';
import type { PlayerSlotId } from '../shared/protocol/commands.ts';
import type {
  ClientToServerMessage,
  ServerRoomErrorCode,
  ServerToClientMessage,
} from '../shared/protocol/serverMessages.ts';
import type { LobbyPeerSlotInfo } from '../shared/protocol/snapshots.ts';
import type { ServerConfig } from './config.ts';
import type { ServerHealthMetrics } from './health.ts';
import { MatchRunner } from './matchRunner.ts';

export interface PeerConnection {
  send(message: ServerToClientMessage): void;
  close?(code?: number, reason?: string): void;
}

interface RoomPeerRecord {
  readonly peerId: string;
  readonly sessionToken: string;
  assignedSlotId: PlayerSlotId | null;
  connected: boolean;
  connection: PeerConnection | null;
  disconnectedAtMs: number | null;
}

interface RoomRecord {
  readonly roomCode: string;
  readonly hostPeerId: string;
  readonly hostToken: string;
  status: 'lobby' | 'in_match' | 'finished';
  setup: MatchSetupConfig;
  readonly peers: Map<string, RoomPeerRecord>;
  matchRunner: MatchRunner | null;
  lastActivityAtMs: number;
  finishedAtMs: number | null;
}

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  let code = 'SC-';
  for (let i = 0; i < 4; i++) {
    code += ROOM_CODE_ALPHABET[randomInt(0, ROOM_CODE_ALPHABET.length)]!;
  }
  return code;
}

function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export class RoomManager {
  private readonly config: ServerConfig;
  private readonly now: () => number;
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly connectionToPeer = new Map<
    PeerConnection,
    { readonly roomCode: string; readonly peerId: string }
  >();
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  constructor(config: ServerConfig, now: () => number = () => Date.now()) {
    this.config = config;
    this.now = now;
  }

  public startCleanupTimer(intervalMs = 30_000): void {
    if (this.sweepTimer !== null) {
      return;
    }
    this.sweepTimer = setInterval(() => {
      this.sweepExpiredRooms();
    }, intervalMs);
  }

  public shutdown(): void {
    if (this.sweepTimer !== null) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    for (const room of this.rooms.values()) {
      room.matchRunner?.stop();
      room.matchRunner = null;
      for (const peer of room.peers.values()) {
        peer.connection?.close?.(1001, 'Server shutting down');
      }
    }
    this.rooms.clear();
    this.connectionToPeer.clear();
  }

  public getHealthMetrics(): ServerHealthMetrics {
    let inMatchRooms = 0;
    for (const room of this.rooms.values()) {
      if (room.status === 'in_match') {
        inMatchRooms += 1;
      }
    }
    return {
      activeRooms: this.rooms.size,
      inMatchRooms,
      connectedPeers: this.connectionToPeer.size,
    };
  }

  public handleMessage(
    connection: PeerConnection,
    message: ClientToServerMessage,
  ): void {
    switch (message.kind) {
      case 'ping':
        connection.send({
          kind: 'pong',
          clientTimeMs: message.clientTimeMs,
          serverTimeMs: this.now(),
        });
        return;

      case 'create_room':
        this.handleCreateRoom(connection, message.presetOrSetup, message.roomCode);
        return;

      case 'join_room':
        this.handleJoinRoom(connection, message.roomCode, message.requestedSlotId);
        return;

      case 'reconnect_room':
        this.handleReconnectRoom(connection, message.roomCode, message.sessionToken);
        return;

      case 'leave_room':
        this.handleDisconnect(connection);
        return;

      case 'host_set_lobby_setup':
        this.handleHostSetLobbySetup(
          connection,
          message.hostToken,
          message.presetOrSetup,
        );
        return;

      case 'host_assign_slot':
        this.handleHostAssignSlot(
          connection,
          message.hostToken,
          message.peerId,
          message.slotId,
        );
        return;

      case 'host_unassign_slot':
        this.handleHostUnassignSlot(connection, message.hostToken, message.slotId);
        return;

      case 'host_launch_match':
        this.handleHostLaunchMatch(connection, message.hostToken);
        return;

      case 'player_command':
        this.handlePlayerCommand(connection, message.commandId, message.command);
        return;
    }
  }

  public handleDisconnect(connection: PeerConnection): void {
    const binding = this.connectionToPeer.get(connection);
    if (!binding) {
      return;
    }
    this.connectionToPeer.delete(connection);

    const room = this.rooms.get(binding.roomCode);
    if (!room) {
      return;
    }
    const peer = room.peers.get(binding.peerId);
    if (!peer) {
      return;
    }

    peer.connected = false;
    peer.connection = null;
    peer.disconnectedAtMs = this.now();
    room.lastActivityAtMs = this.now();

    if (room.status === 'lobby') {
      if (peer.peerId === room.hostPeerId) {
        // Close lobby if host leaves before match launch.
        for (const other of room.peers.values()) {
          if (other.connection) {
            this.connectionToPeer.delete(other.connection);
            other.connection.send({
              kind: 'room_error',
              code: 'ROOM_NOT_FOUND',
              message: 'Host closed the room.',
            });
          }
        }
        this.rooms.delete(room.roomCode);
        return;
      }

      room.peers.delete(peer.peerId);
      this.broadcastLobbySync(room);
    }
  }

  public sweepExpiredRooms(): number {
    const now = this.now();
    let evicted = 0;

    for (const [code, room] of this.rooms.entries()) {
      const anyConnected = Array.from(room.peers.values()).some((p) => p.connected);
      const shouldEvictLobby =
        room.status === 'lobby' &&
        now - room.lastActivityAtMs >= this.config.idleLobbyTtlMs;
      const shouldEvictFinished =
        room.status === 'finished' &&
        room.finishedAtMs !== null &&
        now - room.finishedAtMs >= this.config.finishedMatchTtlMs;
      const shouldEvictAbandonedMatch =
        room.status === 'in_match' &&
        !anyConnected &&
        now - room.lastActivityAtMs >= this.config.idleLobbyTtlMs;

      if (shouldEvictLobby || shouldEvictFinished || shouldEvictAbandonedMatch) {
        room.matchRunner?.stop();
        room.matchRunner = null;
        for (const peer of room.peers.values()) {
          if (peer.connection) {
            this.connectionToPeer.delete(peer.connection);
            peer.connection.close?.(1000, 'Room expired');
          }
        }
        this.rooms.delete(code);
        evicted += 1;
      }
    }

    return evicted;
  }

  private sendError(
    connection: PeerConnection,
    code: ServerRoomErrorCode,
    message: string,
  ): void {
    connection.send({ kind: 'room_error', code, message });
  }

  private handleCreateRoom(
    connection: PeerConnection,
    presetOrSetup?: MatchPresetId | MatchSetupInput,
    requestedRoomCode?: string,
  ): void {
    if (this.rooms.size >= this.config.maxRooms) {
      this.sendError(connection, 'ROOM_FULL', 'Server has reached maximum active rooms.');
      return;
    }

    this.handleDisconnect(connection);

    let roomCode = requestedRoomCode ? normalizeRoomCode(requestedRoomCode) : '';
    if (!roomCode || this.rooms.has(roomCode)) {
      do {
        roomCode = generateRoomCode();
      } while (this.rooms.has(roomCode));
    }

    const setup = normalizeMatchSetupConfig(presetOrSetup ?? 'standard_tactical');
    const hostPeerId = `peer_${randomUUID().slice(0, 8)}`;
    const hostToken = randomUUID();
    const sessionToken = randomUUID();
    const assignedSlotId: PlayerSlotId = setup.localPlayerId;

    const hostPeer: RoomPeerRecord = {
      peerId: hostPeerId,
      sessionToken,
      assignedSlotId,
      connected: true,
      connection,
      disconnectedAtMs: null,
    };

    const room: RoomRecord = {
      roomCode,
      hostPeerId,
      hostToken,
      status: 'lobby',
      setup: normalizeMatchSetupConfig({
        ...setup,
        slots: {
          ...setup.slots,
          [assignedSlotId]: { kind: 'human' },
        },
      }),
      peers: new Map([[hostPeerId, hostPeer]]),
      matchRunner: null,
      lastActivityAtMs: this.now(),
      finishedAtMs: null,
    };

    this.rooms.set(roomCode, room);
    this.connectionToPeer.set(connection, { roomCode, peerId: hostPeerId });

    connection.send({
      kind: 'room_created',
      roomCode,
      peerId: hostPeerId,
      hostToken,
      sessionToken,
      assignedSlotId,
    });
    this.broadcastLobbySync(room);
  }

  private handleJoinRoom(
    connection: PeerConnection,
    rawRoomCode: string,
    requestedSlotId?: PlayerSlotId,
  ): void {
    const roomCode = normalizeRoomCode(rawRoomCode);
    const room = this.rooms.get(roomCode);
    if (!room) {
      this.sendError(connection, 'ROOM_NOT_FOUND', `Room ${roomCode} was not found.`);
      return;
    }
    if (room.status !== 'lobby') {
      this.sendError(
        connection,
        'MATCH_ALREADY_STARTED',
        `Match in room ${roomCode} has already started.`,
      );
      return;
    }
    if (room.peers.size >= PLAYER_SLOT_IDS.length) {
      this.sendError(connection, 'ROOM_FULL', `Room ${roomCode} is full.`);
      return;
    }

    this.handleDisconnect(connection);

    const peerId = `peer_${randomUUID().slice(0, 8)}`;
    const sessionToken = randomUUID();
    const assignedSlotId = this.findAvailableSlot(room, requestedSlotId);

    const peer: RoomPeerRecord = {
      peerId,
      sessionToken,
      assignedSlotId,
      connected: true,
      connection,
      disconnectedAtMs: null,
    };

    room.peers.set(peerId, peer);
    room.lastActivityAtMs = this.now();
    this.connectionToPeer.set(connection, { roomCode, peerId });

    connection.send({
      kind: 'room_joined',
      roomCode,
      peerId,
      sessionToken,
      assignedSlotId,
    });
    this.broadcastLobbySync(room);
  }

  private handleReconnectRoom(
    connection: PeerConnection,
    rawRoomCode: string,
    sessionToken: string,
  ): void {
    const roomCode = normalizeRoomCode(rawRoomCode);
    const room = this.rooms.get(roomCode);
    if (!room) {
      this.sendError(connection, 'ROOM_NOT_FOUND', `Room ${roomCode} was not found.`);
      return;
    }

    let matchedPeer: RoomPeerRecord | null = null;
    for (const peer of room.peers.values()) {
      if (peer.sessionToken === sessionToken) {
        matchedPeer = peer;
        break;
      }
    }

    if (!matchedPeer || !matchedPeer.assignedSlotId) {
      this.sendError(
        connection,
        'UNAUTHORIZED',
        'Invalid session token for room reconnection.',
      );
      return;
    }

    if (matchedPeer.connection && matchedPeer.connection !== connection) {
      this.connectionToPeer.delete(matchedPeer.connection);
      matchedPeer.connection.close?.(1000, 'Replaced by reconnected session');
    }

    matchedPeer.connection = connection;
    matchedPeer.connected = true;
    matchedPeer.disconnectedAtMs = null;
    room.lastActivityAtMs = this.now();
    this.connectionToPeer.set(connection, { roomCode, peerId: matchedPeer.peerId });

    const snapshot = room.matchRunner
      ? room.matchRunner.buildSnapshotForSlot(matchedPeer.assignedSlotId)
      : undefined;

    connection.send({
      kind: 'room_reconnected',
      roomCode,
      peerId: matchedPeer.peerId,
      assignedSlotId: matchedPeer.assignedSlotId,
      isHost: matchedPeer.peerId === room.hostPeerId,
      ...(room.status !== 'lobby' ? { matchSetup: room.setup } : {}),
      ...(snapshot !== undefined ? { snapshot } : {}),
    });

    if (room.status === 'lobby') {
      this.broadcastLobbySync(room);
    }
  }

  private requireHostContext(
    connection: PeerConnection,
    hostToken: string,
  ): { room: RoomRecord; peer: RoomPeerRecord } | null {
    const binding = this.connectionToPeer.get(connection);
    if (!binding) {
      this.sendError(connection, 'UNAUTHORIZED', 'Not connected to a room.');
      return null;
    }
    const room = this.rooms.get(binding.roomCode);
    const peer = room?.peers.get(binding.peerId);
    if (!room || !peer || peer.peerId !== room.hostPeerId || room.hostToken !== hostToken) {
      this.sendError(connection, 'UNAUTHORIZED', 'Host authorization required.');
      return null;
    }
    return { room, peer };
  }

  private handleHostSetLobbySetup(
    connection: PeerConnection,
    hostToken: string,
    presetOrSetup: MatchPresetId | MatchSetupInput,
  ): void {
    const ctx = this.requireHostContext(connection, hostToken);
    if (!ctx || ctx.room.status !== 'lobby') {
      return;
    }
    const nextSetup = normalizeMatchSetupConfig(presetOrSetup);
    ctx.room.setup = nextSetup;
    ctx.room.lastActivityAtMs = this.now();

    for (const peer of ctx.room.peers.values()) {
      if (
        peer.assignedSlotId &&
        ctx.room.setup.slots[peer.assignedSlotId].kind !== 'human' &&
        peer.peerId !== ctx.room.hostPeerId
      ) {
        peer.assignedSlotId = null;
      }
    }
    this.broadcastLobbySync(ctx.room);
  }

  private handleHostAssignSlot(
    connection: PeerConnection,
    hostToken: string,
    targetPeerId: string,
    slotId: PlayerSlotId,
  ): void {
    const ctx = this.requireHostContext(connection, hostToken);
    if (!ctx || ctx.room.status !== 'lobby') {
      return;
    }
    const targetPeer = ctx.room.peers.get(targetPeerId);
    if (!targetPeer) {
      return;
    }

    for (const other of ctx.room.peers.values()) {
      if (other.assignedSlotId === slotId) {
        other.assignedSlotId = null;
      }
    }
    targetPeer.assignedSlotId = slotId;
    ctx.room.setup = normalizeMatchSetupConfig({
      ...ctx.room.setup,
      slots: {
        ...ctx.room.setup.slots,
        [slotId]: { kind: 'human' },
      },
    });
    ctx.room.lastActivityAtMs = this.now();
    this.broadcastLobbySync(ctx.room);
  }

  private handleHostUnassignSlot(
    connection: PeerConnection,
    hostToken: string,
    slotId: PlayerSlotId,
  ): void {
    const ctx = this.requireHostContext(connection, hostToken);
    if (!ctx || ctx.room.status !== 'lobby') {
      return;
    }
    for (const peer of ctx.room.peers.values()) {
      if (peer.assignedSlotId === slotId && peer.peerId !== ctx.room.hostPeerId) {
        peer.assignedSlotId = null;
      }
    }
    ctx.room.lastActivityAtMs = this.now();
    this.broadcastLobbySync(ctx.room);
  }

  private handleHostLaunchMatch(
    connection: PeerConnection,
    hostToken: string,
  ): void {
    const ctx = this.requireHostContext(connection, hostToken);
    if (!ctx || ctx.room.status !== 'lobby') {
      return;
    }
    const { room } = ctx;
    room.status = 'in_match';
    room.lastActivityAtMs = this.now();

    const runner = new MatchRunner({
      matchSetup: room.setup,
      simTickHz: this.config.simTickHz,
      snapshotHz: this.config.snapshotHz,
      getViewerSlotIds: () => this.getConnectedSlotIds(room),
      onSnapshot: (slotId, snapshot) => {
        for (const peer of room.peers.values()) {
          if (peer.connected && peer.connection && peer.assignedSlotId === slotId) {
            peer.connection.send({ kind: 'state_snapshot', snapshot });
          }
        }
      },
      onMatchFinished: () => {
        room.status = 'finished';
        room.finishedAtMs = this.now();
      },
    });
    room.matchRunner = runner;

    for (const peer of room.peers.values()) {
      if (!peer.connected || !peer.connection || !peer.assignedSlotId) {
        continue;
      }
      const initialSnapshot = runner.buildSnapshotForSlot(peer.assignedSlotId);
      peer.connection.send({
        kind: 'match_start',
        assignedSlotId: peer.assignedSlotId,
        matchSetup: room.setup,
        initialSnapshot,
      });
    }

    runner.start();
  }

  private handlePlayerCommand(
    connection: PeerConnection,
    commandId: string,
    command: Extract<ClientToServerMessage, { kind: 'player_command' }>['command'],
  ): void {
    const binding = this.connectionToPeer.get(connection);
    if (!binding) {
      connection.send({
        kind: 'command_ack',
        commandId,
        result: { ok: false, reason: 'Not connected to a room' },
      });
      return;
    }
    const room = this.rooms.get(binding.roomCode);
    const peer = room?.peers.get(binding.peerId);
    if (!room || !peer || room.status !== 'in_match' || !room.matchRunner) {
      connection.send({
        kind: 'command_ack',
        commandId,
        result: { ok: false, reason: 'Match has not started' },
      });
      return;
    }

    room.lastActivityAtMs = this.now();
    const result = room.matchRunner.submitPlayerCommand(
      peer.assignedSlotId,
      command,
    );
    connection.send({
      kind: 'command_ack',
      commandId,
      result,
    });
  }

  private findAvailableSlot(
    room: RoomRecord,
    requestedSlotId?: PlayerSlotId,
  ): PlayerSlotId | null {
    const occupied = new Set<PlayerSlotId>();
    for (const peer of room.peers.values()) {
      if (peer.assignedSlotId) {
        occupied.add(peer.assignedSlotId);
      }
    }

    if (
      requestedSlotId &&
      room.setup.slots[requestedSlotId].kind === 'human' &&
      !occupied.has(requestedSlotId)
    ) {
      return requestedSlotId;
    }

    for (const slotId of PLAYER_SLOT_IDS) {
      if (room.setup.slots[slotId].kind === 'human' && !occupied.has(slotId)) {
        return slotId;
      }
    }
    return null;
  }

  private getConnectedSlotIds(room: RoomRecord): PlayerSlotId[] {
    const slots: PlayerSlotId[] = [];
    for (const peer of room.peers.values()) {
      if (peer.connected && peer.assignedSlotId && !slots.includes(peer.assignedSlotId)) {
        slots.push(peer.assignedSlotId);
      }
    }
    return slots;
  }

  private broadcastLobbySync(room: RoomRecord): void {
    const slots: LobbyPeerSlotInfo[] = PLAYER_SLOT_IDS.map((slotId) => {
      const slotCfg = room.setup.slots[slotId];
      let assignedPeer: RoomPeerRecord | null = null;
      for (const peer of room.peers.values()) {
        if (peer.assignedSlotId === slotId) {
          assignedPeer = peer;
          break;
        }
      }
      return {
        slotId,
        kind: slotCfg.kind,
        ...(slotCfg.kind === 'ai' ? { aiDifficulty: slotCfg.difficulty } : {}),
        peerId: assignedPeer?.peerId ?? null,
        connected: assignedPeer ? assignedPeer.connected : false,
      };
    });

    const msg: ServerToClientMessage = {
      kind: 'lobby_sync',
      roomCode: room.roomCode,
      presetId: room.setup.presetId,
      hostPeerId: room.hostPeerId,
      slots,
    };

    for (const peer of room.peers.values()) {
      if (peer.connected && peer.connection) {
        peer.connection.send(msg);
      }
    }
  }
}
