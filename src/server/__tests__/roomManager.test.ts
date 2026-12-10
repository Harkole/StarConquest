import { describe, expect, it } from 'vitest';
import type { ServerToClientMessage } from '../../shared/protocol/serverMessages.ts';
import { createServerConfig } from '../config.ts';
import { RoomManager, type PeerConnection } from '../roomManager.ts';

class MockPeerConnection implements PeerConnection {
  public readonly sent: ServerToClientMessage[] = [];
  public closed = false;

  public send(message: ServerToClientMessage): void {
    this.sent.push(message);
  }

  public close(): void {
    this.closed = true;
  }

  public lastOf<K extends ServerToClientMessage['kind']>(
    kind: K,
  ): Extract<ServerToClientMessage, { kind: K }> | undefined {
    for (let i = this.sent.length - 1; i >= 0; i--) {
      const msg = this.sent[i]!;
      if (msg.kind === kind) {
        return msg as Extract<ServerToClientMessage, { kind: K }>;
      }
    }
    return undefined;
  }
}

describe('RoomManager', () => {
  it('creates a room, joins peers, enforces hostToken, and launches a match', () => {
    let nowMs = 1_000_000;
    const manager = new RoomManager(
      createServerConfig({ PORT: '8080', MAX_ROOMS: '10' }),
      () => nowMs,
    );

    const host = new MockPeerConnection();
    const guest = new MockPeerConnection();

    manager.handleMessage(host, {
      kind: 'create_room',
      presetOrSetup: {
        presetId: 'blitz_skirmish',
        slots: {
          player_1: { kind: 'human' },
          player_2: { kind: 'human' },
          player_3: { kind: 'ai', difficulty: 'cadet' },
          player_4: { kind: 'empty' },
        },
      },
      roomCode: 'SC-TEST',
    });

    const created = host.lastOf('room_created');
    expect(created).toBeDefined();
    expect(created!.roomCode).toBe('SC-TEST');
    expect(created!.assignedSlotId).toBe('player_1');

    manager.handleMessage(guest, { kind: 'join_room', roomCode: 'sc-test' });
    const joined = guest.lastOf('room_joined');
    expect(joined).toBeDefined();
    expect(joined!.assignedSlotId).toBe('player_2');

    // Guest cannot launch match with a bogus hostToken
    manager.handleMessage(guest, {
      kind: 'host_launch_match',
      hostToken: 'wrong-token',
    });
    expect(guest.lastOf('room_error')?.code).toBe('UNAUTHORIZED');

    // Host launches match
    manager.handleMessage(host, {
      kind: 'host_launch_match',
      hostToken: created!.hostToken,
    });

    const hostStart = host.lastOf('match_start');
    const guestStart = guest.lastOf('match_start');
    expect(hostStart?.assignedSlotId).toBe('player_1');
    expect(guestStart?.assignedSlotId).toBe('player_2');
    expect(hostStart?.initialSnapshot.viewerId).toBe('player_1');
    expect(guestStart?.initialSnapshot.viewerId).toBe('player_2');
    expect(manager.getHealthMetrics()).toEqual({
      activeRooms: 1,
      inMatchRooms: 1,
      connectedPeers: 2,
    });

    manager.shutdown();
  });

  it('supports mid-match reconnection via sessionToken', () => {
    const manager = new RoomManager(createServerConfig({}));
    const host = new MockPeerConnection();
    const guest = new MockPeerConnection();

    manager.handleMessage(host, {
      kind: 'create_room',
      presetOrSetup: {
        presetId: 'blitz_skirmish',
        slots: {
          player_1: { kind: 'human' },
          player_2: { kind: 'human' },
        },
      },
      roomCode: 'SC-RECO',
    });
    const hostToken = host.lastOf('room_created')!.hostToken;

    manager.handleMessage(guest, { kind: 'join_room', roomCode: 'SC-RECO' });
    const guestSession = guest.lastOf('room_joined')!.sessionToken;

    manager.handleMessage(host, { kind: 'host_launch_match', hostToken });

    // Guest drops
    manager.handleDisconnect(guest);
    expect(manager.getHealthMetrics().connectedPeers).toBe(1);

    // Guest reconnects on a new socket
    const guestReconnected = new MockPeerConnection();
    manager.handleMessage(guestReconnected, {
      kind: 'reconnect_room',
      roomCode: 'SC-RECO',
      sessionToken: guestSession,
    });

    const reconnectedMsg = guestReconnected.lastOf('room_reconnected');
    expect(reconnectedMsg).toBeDefined();
    expect(reconnectedMsg!.assignedSlotId).toBe('player_2');
    expect(reconnectedMsg!.isHost).toBe(false);
    expect(reconnectedMsg!.snapshot?.viewerId).toBe('player_2');
    expect(manager.getHealthMetrics().connectedPeers).toBe(2);

    manager.shutdown();
  });

  it('evicts idle lobby rooms after IDLE_LOBBY_TTL_MS', () => {
    let nowMs = 10_000;
    const manager = new RoomManager(
      createServerConfig({ IDLE_LOBBY_TTL_MS: '60000' }),
      () => nowMs,
    );
    const host = new MockPeerConnection();
    manager.handleMessage(host, { kind: 'create_room', roomCode: 'SC-IDLE' });
    expect(manager.getHealthMetrics().activeRooms).toBe(1);

    nowMs += 60_000;
    const evicted = manager.sweepExpiredRooms();
    expect(evicted).toBe(1);
    expect(manager.getHealthMetrics().activeRooms).toBe(0);
    expect(host.closed).toBe(true);
  });
});
