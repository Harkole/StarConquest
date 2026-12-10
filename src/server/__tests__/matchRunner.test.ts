import { describe, expect, it } from 'vitest';
import { normalizeMatchSetupConfig } from '../../shared/config/index.ts';
import type { StateSnapshot } from '../../shared/protocol/snapshots.ts';
import { MatchRunner } from '../matchRunner.ts';

describe('MatchRunner', () => {
  it('ticks simulation, runs AI bots, enforces command slot auth, and isolates FoW snapshots', () => {
    const setup = normalizeMatchSetupConfig({
      presetId: 'standard_tactical',
      slots: {
        player_1: { kind: 'human' },
        player_2: { kind: 'human' },
        player_3: { kind: 'ai', difficulty: 'standard' },
        player_4: { kind: 'empty' },
      },
    });

    const snapshotsBySlot = new Map<string, StateSnapshot[]>();
    const runner = new MatchRunner({
      matchSetup: setup,
      simTickHz: 20,
      snapshotHz: 10,
      getViewerSlotIds: () => ['player_1', 'player_2'],
      onSnapshot: (slotId, snapshot) => {
        const list = snapshotsBySlot.get(slotId) ?? [];
        list.push(snapshot);
        snapshotsBySlot.set(slotId, list);
      },
    });

    const homeSystemId = runner.simulation.galaxy.systems.find(
      (s) => s.starterOwnerSlot === 'player_1',
    )!.id;

    // Reject spoofed playerId
    const spoofed = runner.submitPlayerCommand('player_1', {
      type: 'CREATE_FLEET',
      playerId: 'player_2',
      name: 'Spoofed Fleet',
      rallySystemId: homeSystemId,
      rallyPosition: { x: 0, z: 0 },
    });
    expect(spoofed.ok).toBe(false);

    // Accept valid player command
    const valid = runner.submitPlayerCommand('player_1', {
      type: 'CREATE_FLEET',
      playerId: 'player_1',
      name: 'Alpha Strike',
      rallySystemId: homeSystemId,
      rallyPosition: { x: 0, z: 0 },
    });
    expect(valid.ok).toBe(true);

    // Step 2 ticks (0.1s) -> should emit 1 snapshot per viewer at 10 Hz
    runner.step(0.05);
    runner.step(0.05);

    const p1Snaps = snapshotsBySlot.get('player_1') ?? [];
    const p2Snaps = snapshotsBySlot.get('player_2') ?? [];
    expect(p1Snaps.length).toBe(1);
    expect(p2Snaps.length).toBe(1);
    expect(p1Snaps[0]!.viewerId).toBe('player_1');
    expect(p2Snaps[0]!.viewerId).toBe('player_2');
    expect(p1Snaps[0]!.viewerFleets.some((f) => f.name === 'Alpha Strike')).toBe(
      true,
    );
    expect(p2Snaps[0]!.viewerFleets.some((f) => f.name === 'Alpha Strike')).toBe(
      false,
    );
  });
});
