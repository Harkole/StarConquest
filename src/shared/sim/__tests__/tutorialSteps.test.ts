import { describe, expect, it } from 'vitest';
import { GameSimulation } from '../gameSimulation.ts';
import {
  TUTORIAL_STEPS,
  createInitialTutorialState,
  dismissTutorial,
  evaluateTutorialProgress,
  getCurrentTutorialStep,
  getTutorialStepInstruction,
  skipCurrentTutorialStep,
  type TutorialUiContext,
} from '../tutorialSteps.ts';

function advanceSeconds(sim: GameSimulation, totalSeconds: number, dt = 0.5): void {
  const ticks = Math.ceil(totalSeconds / dt);
  for (let i = 0; i < ticks; i += 1) {
    sim.stepTick(dt);
  }
}

function makeUiContext(overrides: Partial<TutorialUiContext> = {}): TutorialUiContext {
  return {
    homePlanetId: 'system_starter_1_homeworld',
    homeSystemId: 'system_starter_1',
    selectedPlanetId: 'system_starter_1_homeworld',
    selectedSlotOccupied: false,
    firstEmptySlotIndex: 2,
    isOrbitalRingCollapsed: false,
    ...overrides,
  };
}

describe('Tutorial Step State Machine', () => {
  it('initializes active only for tutorial preset and inactive for other presets', () => {
    const tutorialState = createInitialTutorialState('tutorial');
    expect(tutorialState.status).toBe('active');
    expect(tutorialState.currentStepIndex).toBe(0);
    expect(getCurrentTutorialStep(tutorialState)?.id).toBe('build_refinery');

    for (const preset of [
      'blitz_skirmish',
      'standard_tactical',
      'grand_conquest',
    ] as const) {
      const otherState = createInitialTutorialState(preset);
      expect(otherState.status).toBe('inactive');
      expect(getCurrentTutorialStep(otherState)).toBeNull();
    }
  });

  it('advances step-by-step through a real tutorial GameSimulation to victory', () => {
    const sim = new GameSimulation('tutorial');
    expect(sim.getSlotConfig('player_1')).toEqual({ kind: 'human' });
    expect(sim.getSlotConfig('player_2')).toEqual({
      kind: 'ai',
      difficulty: 'cadet',
    });
    expect(sim.isPlayerSlotActive('player_3')).toBe(false);
    expect(sim.isPlayerSlotActive('player_4')).toBe(false);

    let state = createInitialTutorialState('tutorial');
    expect(getCurrentTutorialStep(state)?.id).toBe('build_refinery');

    expect(
      sim.submitCommand({
        type: 'BUILD_ORBITAL_STRUCTURE',
        playerId: 'player_1',
        planetId: 'system_starter_1_homeworld',
        slotIndex: 2,
        structureId: 'refinery',
      }).ok,
    ).toBe(true);
    advanceSeconds(sim, 20);
    state = evaluateTutorialProgress(state, sim, 'player_1');
    expect(getCurrentTutorialStep(state)?.id).toBe('queue_harvester');

    const p1Home = sim.getPlanetState('system_starter_1_homeworld');
    const p1Refinery = p1Home.structures.find((s) => s.structureId === 'refinery')!;
    expect(
      sim.submitCommand({
        type: 'QUEUE_SHIP',
        playerId: 'player_1',
        dockyardOrRefineryId: p1Refinery.id,
        shipClassId: 'harvester',
        autoRepeat: false,
      }).ok,
    ).toBe(true);
    state = evaluateTutorialProgress(state, sim, 'player_1');
    expect(getCurrentTutorialStep(state)?.id).toBe('build_dockyard');

    expect(
      sim.submitCommand({
        type: 'BUILD_ORBITAL_STRUCTURE',
        playerId: 'player_1',
        planetId: 'system_starter_1_homeworld',
        slotIndex: 3,
        structureId: 'orbital_dockyard',
      }).ok,
    ).toBe(true);
    advanceSeconds(sim, 30);
    state = evaluateTutorialProgress(state, sim, 'player_1');
    expect(getCurrentTutorialStep(state)?.id).toBe('create_fleet');

    expect(
      sim.submitCommand({
        type: 'CREATE_FLEET',
        playerId: 'player_1',
        rallySystemId: 'system_starter_1',
        rallyPosition: { x: 250, z: 0 },
      }).ok,
    ).toBe(true);
    const fleet = sim.getFleetsForPlayer('player_1')[0]!;
    expect(
      sim.submitCommand({
        type: 'UPDATE_FLEET_TEMPLATE',
        playerId: 'player_1',
        fleetId: fleet.id,
        desiredCounts: {
          destroyer: 3,
          cruiser: 0,
          carrier: 0,
          dreadnought: 0,
        },
      }).ok,
    ).toBe(true);
    state = evaluateTutorialProgress(state, sim, 'player_1');
    expect(getCurrentTutorialStep(state)?.id).toBe('tech_and_cruisers');

    const playerEconomy = sim.getPlayerState('player_1');
    playerEconomy.ore = 2500;
    playerEconomy.crystal = 1500;
    expect(
      sim.submitCommand({
        type: 'BUILD_ORBITAL_STRUCTURE',
        playerId: 'player_1',
        planetId: 'system_starter_1_homeworld',
        slotIndex: 5,
        structureId: 'tech_module',
      }).ok,
    ).toBe(true);
    advanceSeconds(sim, 25);
    expect(
      sim.submitCommand({
        type: 'UPDATE_FLEET_TEMPLATE',
        playerId: 'player_1',
        fleetId: fleet.id,
        desiredCounts: {
          destroyer: 3,
          cruiser: 2,
          carrier: 0,
          dreadnought: 0,
        },
      }).ok,
    ).toBe(true);
    state = evaluateTutorialProgress(state, sim, 'player_1');
    expect(getCurrentTutorialStep(state)?.id).toBe('assemble_fleet');

    advanceSeconds(sim, 90);
    state = evaluateTutorialProgress(state, sim, 'player_1');
    expect(getCurrentTutorialStep(state)?.id).toBe('invade_enemy_system');

    expect(
      sim.submitCommand({
        type: 'ORDER_FLEET_MOVE',
        playerId: 'player_1',
        fleetId: fleet.id,
        targetSystemId: 'system_central_hub',
        targetPosition: { x: 0, z: 0 },
      }).ok,
    ).toBe(true);
    state = evaluateTutorialProgress(state, sim, 'player_1');
    expect(getCurrentTutorialStep(state)?.id).toBe('defeat_cadet_ai');

    const p2Home = sim.getPlanetState('system_starter_2_homeworld');
    const p2Cnc = p2Home.structures.find(
      (s) => s.structureId === 'command_and_control',
    )!;
    expect(sim.destroyOrbitalStructure(p2Cnc.id)).toBe(true);
    state = evaluateTutorialProgress(state, sim, 'player_1');
    expect(state.status).toBe('completed');
    expect(state.completedStepIds).toEqual(TUTORIAL_STEPS.map((s) => s.id));
    expect(getCurrentTutorialStep(state)).toBeNull();
  });

  it('retroactively advances past already-completed steps in a single evaluation', () => {
    const sim = new GameSimulation('tutorial');
    let state = createInitialTutorialState('tutorial');

    expect(
      sim.submitCommand({
        type: 'BUILD_ORBITAL_STRUCTURE',
        playerId: 'player_1',
        planetId: 'system_starter_1_homeworld',
        slotIndex: 3,
        structureId: 'orbital_dockyard',
      }).ok,
    ).toBe(true);
    advanceSeconds(sim, 30);

    state = evaluateTutorialProgress(state, sim, 'player_1');
    expect(getCurrentTutorialStep(state)?.id).toBe('build_refinery');

    expect(
      sim.submitCommand({
        type: 'BUILD_ORBITAL_STRUCTURE',
        playerId: 'player_1',
        planetId: 'system_starter_1_homeworld',
        slotIndex: 2,
        structureId: 'refinery',
      }).ok,
    ).toBe(true);
    advanceSeconds(sim, 20);

    const p1Home = sim.getPlanetState('system_starter_1_homeworld');
    const p1Cnc = p1Home.structures.find(
      (s) => s.structureId === 'command_and_control',
    )!;
    expect(
      sim.submitCommand({
        type: 'QUEUE_SHIP',
        playerId: 'player_1',
        dockyardOrRefineryId: p1Cnc.id,
        shipClassId: 'harvester',
        autoRepeat: false,
      }).ok,
    ).toBe(true);

    state = evaluateTutorialProgress(state, sim, 'player_1');
    expect(getCurrentTutorialStep(state)?.id).toBe('create_fleet');
    expect(state.completedStepIds).toEqual([
      'build_refinery',
      'queue_harvester',
      'build_dockyard',
    ]);
  });

  it('supports skipCurrentTutorialStep and dismissTutorial', () => {
    let state = createInitialTutorialState('tutorial');
    state = skipCurrentTutorialStep(state);
    expect(getCurrentTutorialStep(state)?.id).toBe('queue_harvester');
    expect(state.completedStepIds).toEqual(['build_refinery']);

    const dismissed = dismissTutorial(state);
    expect(dismissed.status).toBe('dismissed');
    expect(getCurrentTutorialStep(dismissed)).toBeNull();

    let endState = createInitialTutorialState('tutorial');
    for (let i = 0; i < TUTORIAL_STEPS.length; i += 1) {
      endState = skipCurrentTutorialStep(endState);
    }
    expect(endState.status).toBe('completed');
    expect(getCurrentTutorialStep(endState)).toBeNull();
  });

  it('resolves contextual UI highlights for collapsed orbital ring, occupied slot, and wrong planet', () => {
    const sim = new GameSimulation('tutorial');
    const step1 = TUTORIAL_STEPS[0]!;

    expect(
      step1.resolveHighlight(
        sim,
        'player_1',
        makeUiContext({ selectedPlanetId: 'system_starter_1_planet_2' }),
      ),
    ).toEqual({ kind: 'planet', planetId: 'system_starter_1_homeworld' });

    expect(
      step1.resolveHighlight(
        sim,
        'player_1',
        makeUiContext({ isOrbitalRingCollapsed: true }),
      ),
    ).toEqual({ kind: 'section', sectionId: 'orbital_ring' });

    expect(
      step1.resolveHighlight(
        sim,
        'player_1',
        makeUiContext({ selectedSlotOccupied: true, firstEmptySlotIndex: 4 }),
      ),
    ).toEqual({ kind: 'slot', slotIndex: 4 });

    expect(step1.resolveHighlight(sim, 'player_1', makeUiContext())).toEqual({
      kind: 'build-struct',
      structureId: 'refinery',
    });
  });

  it('highlights the in-progress construction timer (or constructing slot/planet/system) instead of prompting to build again', () => {
    const sim = new GameSimulation('tutorial');
    const step1 = TUTORIAL_STEPS.find((s) => s.id === 'build_refinery')!;
    const step3 = TUTORIAL_STEPS.find((s) => s.id === 'build_dockyard')!;
    const step5 = TUTORIAL_STEPS.find((s) => s.id === 'tech_and_cruisers')!;

    // Step 1: start constructing Refinery on slot 2
    expect(
      sim.submitCommand({
        type: 'BUILD_ORBITAL_STRUCTURE',
        playerId: 'player_1',
        planetId: 'system_starter_1_homeworld',
        slotIndex: 2,
        structureId: 'refinery',
      }).ok,
    ).toBe(true);

    // Selected slot IS the constructing Refinery -> flash construction timer
    expect(
      step1.resolveHighlight(
        sim,
        'player_1',
        makeUiContext({
          activeSystemId: 'system_starter_1',
          selectedSlotIndex: 2,
          selectedSlotOccupied: true,
          firstEmptySlotIndex: 3,
        }),
      ),
    ).toEqual({ kind: 'construction-timer' });

    // Dynamic instruction says construction is in progress
    expect(getTutorialStepInstruction(step1, sim, 'player_1')).toContain(
      'under construction',
    );

    // Selected a different (empty) slot -> flash the constructing Refinery's slot pill (2), NOT empty slot (3) or build-struct
    expect(
      step1.resolveHighlight(
        sim,
        'player_1',
        makeUiContext({
          activeSystemId: 'system_starter_1',
          selectedSlotIndex: 3,
          selectedSlotOccupied: false,
          firstEmptySlotIndex: 3,
        }),
      ),
    ).toEqual({ kind: 'slot', slotIndex: 2 });

    // Orbital ring collapsed -> highlight orbital_ring expand toggle
    expect(
      step1.resolveHighlight(
        sim,
        'player_1',
        makeUiContext({
          activeSystemId: 'system_starter_1',
          selectedSlotIndex: 2,
          isOrbitalRingCollapsed: true,
        }),
      ),
    ).toEqual({ kind: 'section', sectionId: 'orbital_ring' });

    // Viewing another planet in same system -> highlight Homeworld planet card
    expect(
      step1.resolveHighlight(
        sim,
        'player_1',
        makeUiContext({
          activeSystemId: 'system_starter_1',
          selectedPlanetId: 'system_starter_1_planet_2',
        }),
      ),
    ).toEqual({ kind: 'planet', planetId: 'system_starter_1_homeworld' });

    // Viewing another star system -> highlight Home system nav button
    expect(
      step1.resolveHighlight(
        sim,
        'player_1',
        makeUiContext({
          activeSystemId: 'system_central_hub',
          selectedPlanetId: 'system_central_hub_super_earth',
        }),
      ),
    ).toEqual({ kind: 'system-nav', systemId: 'system_starter_1' });

    // Cancelling construction reverts back to build-struct prompt and default instruction
    const refinery = sim
      .getPlanetState('system_starter_1_homeworld')
      .structures.find((s) => s.structureId === 'refinery')!;
    expect(
      sim.submitCommand({
        type: 'CANCEL_ORBITAL_STRUCTURE',
        playerId: 'player_1',
        structureId: refinery.id,
      }).ok,
    ).toBe(true);
    expect(
      step1.resolveHighlight(
        sim,
        'player_1',
        makeUiContext({
          activeSystemId: 'system_starter_1',
          selectedSlotIndex: 2,
          selectedSlotOccupied: false,
          firstEmptySlotIndex: 2,
        }),
      ),
    ).toEqual({ kind: 'build-struct', structureId: 'refinery' });
    expect(getTutorialStepInstruction(step1, sim, 'player_1')).toBe(
      step1.instruction,
    );

    // Step 3: 2-slot Orbital Dockyard under construction on slots 3-4
    expect(
      sim.submitCommand({
        type: 'BUILD_ORBITAL_STRUCTURE',
        playerId: 'player_1',
        planetId: 'system_starter_1_homeworld',
        slotIndex: 3,
        structureId: 'orbital_dockyard',
      }).ok,
    ).toBe(true);
    expect(
      step3.resolveHighlight(
        sim,
        'player_1',
        makeUiContext({
          activeSystemId: 'system_starter_1',
          selectedSlotIndex: 3,
          selectedSlotOccupied: true,
          firstEmptySlotIndex: 2,
        }),
      ),
    ).toEqual({ kind: 'construction-timer' });
    expect(
      step3.resolveHighlight(
        sim,
        'player_1',
        makeUiContext({
          activeSystemId: 'system_starter_1',
          selectedSlotIndex: 4,
          selectedSlotOccupied: true,
          firstEmptySlotIndex: 2,
        }),
      ),
    ).toEqual({ kind: 'construction-timer' });
    expect(
      step3.resolveHighlight(
        sim,
        'player_1',
        makeUiContext({
          activeSystemId: 'system_starter_1',
          selectedSlotIndex: 2,
          selectedSlotOccupied: false,
          firstEmptySlotIndex: 2,
        }),
      ),
    ).toEqual({ kind: 'slot', slotIndex: 3 });
    expect(getTutorialStepInstruction(step3, sim, 'player_1')).toContain(
      'under construction',
    );

    // Step 5: Tech Module under construction on slot 5
    const p1 = sim.getPlayerState('player_1');
    p1.ore = 2000;
    p1.crystal = 1500;
    expect(
      sim.submitCommand({
        type: 'BUILD_ORBITAL_STRUCTURE',
        playerId: 'player_1',
        planetId: 'system_starter_1_homeworld',
        slotIndex: 5,
        structureId: 'tech_module',
      }).ok,
    ).toBe(true);
    expect(
      step5.resolveHighlight(
        sim,
        'player_1',
        makeUiContext({
          activeSystemId: 'system_starter_1',
          selectedSlotIndex: 5,
          selectedSlotOccupied: true,
          firstEmptySlotIndex: 2,
        }),
      ),
    ).toEqual({ kind: 'construction-timer' });
    expect(getTutorialStepInstruction(step5, sim, 'player_1')).toContain(
      'under construction',
    );

    // After Tech Module completes, Step 5 points to selecting fleet (if Homeworld is still selected) and then cruiser '+'
    advanceSeconds(sim, 30);
    expect(
      sim.submitCommand({
        type: 'CREATE_FLEET',
        playerId: 'player_1',
        rallySystemId: 'system_starter_1',
        rallyPosition: { x: 250, z: 0 },
      }).ok,
    ).toBe(true);
    const fleet = sim.getFleetsForPlayer('player_1')[0]!;
    expect(
      step5.resolveHighlight(
        sim,
        'player_1',
        makeUiContext({
          selectedFleetId: null,
        }),
      ),
    ).toEqual({ kind: 'select-fleet', fleetId: fleet.id });
    expect(
      step5.resolveHighlight(
        sim,
        'player_1',
        makeUiContext({
          selectedFleetId: fleet.id,
        }),
      ),
    ).toEqual({ kind: 'fleet-inc', hull: 'cruiser' });
    expect(getTutorialStepInstruction(step5, sim, 'player_1')).toContain(
      'Tech Module is ready',
    );
  });
});
