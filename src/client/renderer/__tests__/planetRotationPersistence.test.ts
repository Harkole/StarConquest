import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ORBITAL_RING_ROTATION_SPEED_RAD_PER_SEC } from '../../../shared/sim/gameSimulation.ts';
import { LocalSimAdapter } from '../../net/localSimAdapter.ts';
import type {
  CameraTargetProvider,
  OrbitalCameraController,
} from '../orbitalCamera.ts';
import {
  createLivingPlanetGroup,
  PLANET_SURFACE_ROTATION_SPEED_RAD_PER_SEC,
} from '../planetFactory.ts';
import { SystemSceneManager } from '../systemSceneManager.ts';

function createCameraControllerStub(): OrbitalCameraController {
  let pinned = false;
  return {
    camera: new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 20000),
    focusOn(): void {
      pinned = false;
    },
    pinToTarget(_provider: CameraTargetProvider): void {
      pinned = true;
    },
    clearPin(): void {
      pinned = false;
    },
    isPinned(): boolean {
      return pinned;
    },
    update(): void {},
    dispose(): void {},
  } as unknown as OrbitalCameraController;
}

function findPlanetSurfaceMesh(
  scene: THREE.Scene,
  planetId: string,
): THREE.Mesh | undefined {
  const planetGroup = scene.getObjectByName(`planet_${planetId}`);
  if (!planetGroup) {
    return undefined;
  }
  const bodyGroup = planetGroup.children[0];
  return bodyGroup?.children[0] as THREE.Mesh | undefined;
}

describe('planet rotation persistence across system selection (#41)', () => {
  it('syncs planet surface and orbital ring rotation deterministically to simulation elapsed time', () => {
    const adapter = new LocalSimAdapter('standard_tactical');
    const planet = adapter.simulation.galaxy.systems[0]!.planets[0]!;
    const sunDir = new THREE.Vector3(1, 0.2, 0).normalize();

    const handleA = createLivingPlanetGroup(planet, sunDir, 0);
    handleA.update(40, 0.016, 40);

    const handleB = createLivingPlanetGroup(planet, sunDir, 40);

    const surfaceA = handleA.rootGroup.children[0]!.children[0] as THREE.Mesh;
    const surfaceB = handleB.rootGroup.children[0]!.children[0] as THREE.Mesh;
    const orbitalA = handleA.rootGroup.children[1] as THREE.Group;
    const orbitalB = handleB.rootGroup.children[1] as THREE.Group;

    expect(surfaceA.rotation.y).toBeCloseTo(
      40 * PLANET_SURFACE_ROTATION_SPEED_RAD_PER_SEC,
      6,
    );
    expect(surfaceB.rotation.y).toBeCloseTo(surfaceA.rotation.y, 6);
    expect(orbitalA.rotation.y).toBeCloseTo(
      40 * ORBITAL_RING_ROTATION_SPEED_RAD_PER_SEC,
      6,
    );
    expect(orbitalB.rotation.y).toBeCloseTo(orbitalA.rotation.y, 6);

    handleA.dispose();
    handleB.dispose();
  });

  it('does not reset planet rotation or recreate meshes when repeatedly selecting the active system, and preserves rotation across system switches', () => {
    const adapter = new LocalSimAdapter('standard_tactical');
    const scene = new THREE.Scene();
    const manager = new SystemSceneManager(
      scene,
      adapter.simulation.galaxy,
      createCameraControllerStub(),
      adapter,
    );

    const homeSystemId = adapter.simulation.galaxy.systems[0]!.id;
    const homePlanetId = adapter.simulation.galaxy.systems[0]!.planets[0]!.id;

    // Advance simulation & render 50 seconds
    adapter.simulation.stepTick(50);
    manager.update(50, 0.016);

    const surfaceBefore = findPlanetSurfaceMesh(scene, homePlanetId);
    expect(surfaceBefore).toBeDefined();
    const angleAt50s = surfaceBefore!.rotation.y;
    expect(angleAt50s).toBeCloseTo(
      adapter.simulation.elapsedSeconds * PLANET_SURFACE_ROTATION_SPEED_RAD_PER_SEC,
      6,
    );

    // Repeatedly selecting the already-active system must keep the same mesh & exact rotation
    manager.loadSystem(homeSystemId);
    manager.loadSystem(homeSystemId);
    const surfaceAfterRepeated = findPlanetSurfaceMesh(scene, homePlanetId);
    expect(surfaceAfterRepeated).toBe(surfaceBefore);
    expect(surfaceAfterRepeated!.rotation.y).toBeCloseTo(angleAt50s, 6);

    // Switching away to Central Hub and returning must also preserve continuous planet rotation
    manager.loadSystem('system_central_hub');
    manager.loadSystem(homeSystemId);
    const surfaceAfterReturn = findPlanetSurfaceMesh(scene, homePlanetId);
    expect(surfaceAfterReturn).toBeDefined();
    expect(surfaceAfterReturn!.rotation.y).toBeCloseTo(angleAt50s, 6);

    manager.dispose();
  });
});
