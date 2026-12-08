import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LocalSimAdapter } from '../../net/localSimAdapter.ts';
import type {
  CameraTargetProvider,
  OrbitalCameraController,
} from '../orbitalCamera.ts';
import { SystemSceneManager } from '../systemSceneManager.ts';

function createCameraControllerStub(): {
  readonly controller: OrbitalCameraController;
  getLastTarget(): { readonly x: number; readonly z: number } | null;
  getLastDistance(): number | null;
  isPinned(): boolean;
  getMoveCallCount(): number;
} {
  let lastTarget: { readonly x: number; readonly z: number } | null = null;
  let lastDistance: number | null = null;
  let pinned = false;
  let moveCallCount = 0;

  const stub = {
    camera: new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 20000),
    focusOn(x: number, z: number, distance = 120): void {
      pinned = false;
      lastTarget = { x, z };
      lastDistance = distance;
      moveCallCount += 1;
    },
    pinToTarget(provider: CameraTargetProvider, distance?: number): void {
      pinned = true;
      moveCallCount += 1;
      const initial = provider();
      if (initial) {
        lastTarget = { x: initial.x, z: initial.z };
      }
      if (distance !== undefined) {
        lastDistance = distance;
      }
    },
    clearPin(): void {
      pinned = false;
    },
    isPinned(): boolean {
      return pinned;
    },
  };

  return {
    controller: stub as unknown as OrbitalCameraController,
    getLastTarget: () => lastTarget,
    getLastDistance: () => lastDistance,
    isPinned: () => pinned,
    getMoveCallCount: () => moveCallCount,
  };
}

describe('SystemSceneManager — selection without auto-focus', () => {
  it('selects planets and fleets without moving the camera or switching star systems, and moves camera only on explicit focus', () => {
    const simAdapter = new LocalSimAdapter('blitz_skirmish');
    const sim = simAdapter.simulation;
    const scene = new THREE.Scene();
    const cam = createCameraControllerStub();
    const sceneManager = new SystemSceneManager(
      scene,
      sim.galaxy,
      cam.controller,
      simAdapter,
    );

    // Create a remote fleet rallying in the Central Nexus while the camera watches Starter System 1
    expect(
      simAdapter.submitPlayerCommand({
        type: 'CREATE_FLEET',
        playerId: 'player_1',
        name: 'Nexus Strike Group',
        rallySystemId: 'system_central_hub',
        rallyPosition: { x: 420, z: -260 },
        stance: 'aggressive',
        autoResupply: true,
      }).ok,
    ).toBe(true);
    const remoteFleet = sim.getFleetsForPlayer('player_1')[0]!;

    // User manually positions camera over an active space battle in Starter System 1
    sceneManager.focusWorldPoint(610, -440, 180);
    const movesBefore = cam.getMoveCallCount();
    expect(cam.getLastTarget()).toEqual({ x: 610, z: -440 });
    expect(cam.isPinned()).toBe(false);

    const activeSystem = sceneManager.getActiveSystem();
    const secondaryPlanet = activeSystem.planets[1]!;
    expect(secondaryPlanet).toBeDefined();

    // Selecting a planet does NOT move or pin the camera
    sceneManager.selectPlanet(secondaryPlanet.id);
    expect(sceneManager.getSelectedPlanetId()).toBe(secondaryPlanet.id);
    expect(sceneManager.getSelectedFleetId()).toBeNull();
    expect(cam.getMoveCallCount()).toBe(movesBefore);
    expect(cam.getLastTarget()).toEqual({ x: 610, z: -440 });
    expect(cam.isPinned()).toBe(false);

    // Selecting a fleet in another star system does NOT move the camera or switch systems
    sceneManager.selectFleet(remoteFleet.id);
    expect(sceneManager.getSelectedFleetId()).toBe(remoteFleet.id);
    expect(sceneManager.getSelectedPlanetId()).toBeNull();
    expect(sceneManager.getActiveSystem().id).toBe('system_starter_1');
    expect(cam.getMoveCallCount()).toBe(movesBefore);
    expect(cam.getLastTarget()).toEqual({ x: 610, z: -440 });
    expect(cam.isPinned()).toBe(false);

    // Explicitly focusing the planet moves and pins the camera to the planet
    sceneManager.focusPlanet(secondaryPlanet.id);
    expect(sceneManager.getSelectedPlanetId()).toBe(secondaryPlanet.id);
    expect(cam.getMoveCallCount()).toBe(movesBefore + 1);
    expect(cam.getLastTarget()).toEqual({
      x: secondaryPlanet.position.x,
      z: secondaryPlanet.position.z,
    });
    expect(cam.isPinned()).toBe(true);

    // Explicitly focusing the remote fleet switches star systems and pins to its anchor
    sceneManager.focusFleet(remoteFleet.id);
    expect(sceneManager.getSelectedFleetId()).toBe(remoteFleet.id);
    expect(sceneManager.getActiveSystem().id).toBe('system_central_hub');
    expect(cam.getLastTarget()).toEqual({ x: 420, z: -260 });
    expect(cam.isPinned()).toBe(true);

    sceneManager.dispose();
  });
});
