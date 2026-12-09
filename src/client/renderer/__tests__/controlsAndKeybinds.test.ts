import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LocalSimAdapter } from '../../net/localSimAdapter.ts';
import type { OrbitalCameraController } from '../orbitalCamera.ts';
import { SystemSceneManager } from '../systemSceneManager.ts';

function createFakeCanvas(): {
  readonly canvas: HTMLElement;
  emitPointer: (
    type: 'pointerdown' | 'pointerup',
    event: { button: number; clientX: number; clientY: number },
  ) => void;
} {
  const listeners = new Map<string, Set<(e: PointerEvent) => void>>();
  const canvas = {
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width: 800,
      height: 600,
      right: 800,
      bottom: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
    addEventListener: (type: string, cb: (e: PointerEvent) => void) => {
      const set = listeners.get(type) ?? new Set();
      set.add(cb);
      listeners.set(type, set);
    },
    removeEventListener: (type: string, cb: (e: PointerEvent) => void) => {
      listeners.get(type)?.delete(cb);
    },
  } as unknown as HTMLElement;

  return {
    canvas,
    emitPointer: (type, event) => {
      for (const cb of listeners.get(type) ?? []) {
        cb(event as unknown as PointerEvent);
      }
    },
  };
}

function createCameraStub(): OrbitalCameraController {
  const camera = new THREE.PerspectiveCamera(50, 800 / 600, 0.1, 20000);
  camera.position.set(0, 800, 800);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();

  return {
    camera,
    focusOn: () => {},
    pinToTarget: () => {},
    clearPin: () => {},
    isPinned: () => false,
  } as unknown as OrbitalCameraController;
}

describe('SystemSceneManager controls & right-click cancel', () => {
  it('cancels pending deep-space or fleet order modes on short right-click without issuing a fleet move, and preserves right-drag orbit', () => {
    const prevWin = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    try {
      const simAdapter = new LocalSimAdapter('blitz_skirmish');
      const sim = simAdapter.simulation;
      const sysId = sim.galaxy.systems[0]!.id;
      expect(
        simAdapter.submitPlayerCommand({
          type: 'CREATE_FLEET',
          playerId: 'player_1',
          rallySystemId: sysId,
          rallyPosition: { x: 200, z: 0 },
          stance: 'aggressive',
          autoResupply: true,
        }).ok,
      ).toBe(true);
      const fleet = sim.getFleetsForPlayer('player_1')[0]!;

      const { canvas, emitPointer } = createFakeCanvas();
      const sceneManager = new SystemSceneManager(
        new THREE.Scene(),
        sim.galaxy,
        createCameraStub(),
        simAdapter,
        canvas,
      );
      sceneManager.selectFleet(fleet.id);

      const initialOrderPos = { ...fleet.orderPosition };

      // 1. Right-click cancels pendingDeepSpaceBuildType without moving fleet
      sceneManager.startDeepSpacePlacement('logistics_hub');
      expect(sceneManager.getPendingDeepSpacePlacement()).toBe('logistics_hub');
      emitPointer('pointerdown', { button: 2, clientX: 400, clientY: 300 });
      emitPointer('pointerup', { button: 2, clientX: 401, clientY: 301 });
      expect(sceneManager.getPendingDeepSpacePlacement()).toBeNull();
      expect(fleet.orderPosition).toEqual(initialOrderPos);

      // 2. Right-drag (> 5px) does NOT cancel pending fleet_attack mode
      sceneManager.startFleetAttackPlacement(fleet.id);
      expect(sceneManager.getPendingFleetOrder()?.mode).toBe('fleet_attack');
      emitPointer('pointerdown', { button: 2, clientX: 400, clientY: 300 });
      emitPointer('pointerup', { button: 2, clientX: 420, clientY: 300 });
      expect(sceneManager.getPendingFleetOrder()?.mode).toBe('fleet_attack');

      // 3. Short right-click (<= 5px) cancels pending fleet_attack mode without issuing move/attack
      emitPointer('pointerdown', { button: 2, clientX: 400, clientY: 300 });
      emitPointer('pointerup', { button: 2, clientX: 402, clientY: 302 });
      expect(sceneManager.getPendingFleetOrder()).toBeNull();
      expect(fleet.orderType).toBe('rally');
      expect(fleet.orderPosition).toEqual(initialOrderPos);

      // 4. Left-click in fleet_attack mode issues Attack-Move on empty space and clears pending mode
      sceneManager.startFleetAttackPlacement(fleet.id);
      emitPointer('pointerdown', { button: 0, clientX: 450, clientY: 320 });
      emitPointer('pointerup', { button: 0, clientX: 450, clientY: 320 });
      expect(sceneManager.getPendingFleetOrder()).toBeNull();
      expect(fleet.orderType).toBe('attack');
      expect(fleet.orderPosition).not.toEqual(initialOrderPos);

      // 5. Right-click with no active modal tool issues direct ORDER_FLEET_MOVE
      emitPointer('pointerdown', { button: 2, clientX: 350, clientY: 280 });
      emitPointer('pointerup', { button: 2, clientX: 350, clientY: 280 });
      expect(fleet.orderType).toBe('move');

      sceneManager.dispose();
    } finally {
      (globalThis as { window?: unknown }).window = prevWin;
    }
  });
});
