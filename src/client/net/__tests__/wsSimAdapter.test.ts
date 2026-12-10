import { describe, expect, it } from 'vitest';
import { normalizeMatchSetupConfig } from '../../../shared/config/index.ts';
import type { ClientToServerMessage } from '../../../shared/protocol/serverMessages.ts';
import { GameSimulation } from '../../../shared/sim/gameSimulation.ts';
import { WebSocketSimAdapter, type WebSocketLike } from '../wsSimAdapter.ts';

class MockWebSocket implements WebSocketLike {
  public readyState = 0;
  public readonly sent: ClientToServerMessage[] = [];
  public closed = false;
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  public send(data: string): void {
    this.sent.push(JSON.parse(data) as ClientToServerMessage);
  }

  public close(): void {
    this.readyState = 3;
    this.closed = true;
    this.emit('close', {});
  }

  public addEventListener(type: string, listener: (event: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  public removeEventListener(
    type: string,
    listener: (event: unknown) => void,
  ): void {
    this.listeners.get(type)?.delete(listener);
  }

  public open(): void {
    this.readyState = 1;
    this.emit('open', {});
  }

  public receive(payload: unknown): void {
    this.emit('message', { data: JSON.stringify(payload) });
  }

  private emit(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }
}

describe('WebSocketSimAdapter', () => {
  it('creates a room, receives room_created & lobby_sync, launches match, and submits commands', async () => {
    const socket = new MockWebSocket();
    const adapter = new WebSocketSimAdapter('ws://localhost:8080', {
      createWebSocket: () => socket,
      pingIntervalMs: 60_000,
    });

    adapter.hostRoom({ presetOrSetup: 'blitz_skirmish', roomCode: 'SC-WS01' });
    expect(adapter.getRoomState().status).toBe('hosting');

    socket.open();
    await Promise.resolve();

    expect(socket.sent.some((m) => m.kind === 'create_room')).toBe(true);

    socket.receive({
      kind: 'room_created',
      roomCode: 'SC-WS01',
      peerId: 'peer_1',
      hostToken: 'host-secret',
      sessionToken: 'sess-secret',
      assignedSlotId: 'player_1',
    });

    expect(adapter.getRoomState().roomCode).toBe('SC-WS01');
    expect(adapter.getRoomState().transportKind).toBe('websocket');

    const setup = normalizeMatchSetupConfig('blitz_skirmish');
    const sim = new GameSimulation(setup);
    const initialSnapshot = sim.buildStateSnapshot('player_1', []);

    adapter.launchMatch();
    expect(socket.sent.some((m) => m.kind === 'host_launch_match')).toBe(true);

    socket.receive({
      kind: 'match_start',
      assignedSlotId: 'player_1',
      matchSetup: setup,
      initialSnapshot,
    });

    expect(adapter.getRoomState().status).toBe('in_match');

    const homeSystemId = sim.galaxy.systems.find(
      (s) => s.starterOwnerSlot === 'player_1',
    )!.id;
    const cmdRes = adapter.submitPlayerCommand({
      type: 'CREATE_FLEET',
      playerId: 'player_1',
      name: 'WS Fleet',
      rallySystemId: homeSystemId,
      rallyPosition: { x: 0, z: 0 },
    });
    expect(cmdRes.ok).toBe(true);
    expect(socket.sent.some((m) => m.kind === 'player_command')).toBe(true);

    adapter.leaveRoom();
    expect(socket.closed).toBe(true);
  });

  it('joins a room and updates RTT on pong', async () => {
    const socket = new MockWebSocket();
    const adapter = new WebSocketSimAdapter('ws://localhost:8080', {
      createWebSocket: () => socket,
      pingIntervalMs: 60_000,
    });

    const joinPromise = adapter.joinRoom('sc-ws02');
    socket.open();
    await Promise.resolve();

    expect(
      socket.sent.some(
        (m) => m.kind === 'join_room' && m.roomCode === 'SC-WS02',
      ),
    ).toBe(true);

    socket.receive({
      kind: 'room_joined',
      roomCode: 'SC-WS02',
      peerId: 'peer_2',
      sessionToken: 'sess-2',
      assignedSlotId: 'player_2',
    });

    await joinPromise;
    expect(adapter.localPlayerId).toBe('player_2');
    expect(adapter.getRoomState().status).toBe('connected');

    socket.receive({
      kind: 'pong',
      clientTimeMs: Date.now() - 25,
      serverTimeMs: Date.now(),
    });
    expect(adapter.getRoomState().rttMs).toBeGreaterThanOrEqual(0);

    adapter.leaveRoom();
  });
});
