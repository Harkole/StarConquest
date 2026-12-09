import { describe, expect, it } from 'vitest';
import { GameSimulation } from '../../../shared/sim/gameSimulation.ts';
import { LocalSimAdapter } from '../../net/localSimAdapter.ts';
import type { SystemSceneManager } from '../../renderer/systemSceneManager.ts';
import {
  computeMainPanelSignature,
  createDefaultHudCollapsedState,
  isHudSectionId,
  mountSystemHud,
  toggleHudSection,
  type HudSectionId,
  type MainPanelSignatureParams,
} from '../systemHud.ts';

describe('systemHud — computeMainPanelSignature', () => {
  it('changes signature on final Harvester queue completion, platform completion, deep-space completion, and dock/reserve updates', () => {
    const sim = new GameSimulation('blitz_skirmish');
    const homeworld = sim.getPlanetState('system_starter_1_homeworld');
    const cnc = homeworld.structures[0];
    expect(cnc).toBeDefined();
    if (!cnc) {
      return;
    }

    const baseParams: MainPanelSignatureParams = {
      activeSystemId: 'system_starter_1',
      selectedPlanetId: homeworld.planet.id,
      selectedSlotIndex: 0,
      selectedHarvesterId: null,
      pendingDeepSpace: null,
      statusBannerMessage: '',
      wormholeStates: [{ id: 'wh_1', isOpen: false }],
    };

    // Stable when simulation state has not changed
    const idleSigA = computeMainPanelSignature(sim, baseParams);
    const idleSigB = computeMainPanelSignature(sim, baseParams);
    expect(idleSigA).toBe(idleSigB);

    // 1. Queue a Harvester, advance to 1s remaining, then finish -> signature MUST change on completion
    expect(
      sim.submitCommand({
        type: 'QUEUE_SHIP',
        playerId: 'player_1',
        dockyardOrRefineryId: cnc.id,
        shipClassId: 'harvester',
        autoRepeat: false,
      }).ok,
    ).toBe(true);
    sim.stepTick(8.2);
    const almostDoneQueueSig = computeMainPanelSignature(sim, baseParams);
    sim.stepTick(1.0);
    expect(cnc.productionQueue).toHaveLength(0);
    const finishedQueueSig = computeMainPanelSignature(sim, baseParams);
    expect(finishedQueueSig).not.toBe(almostDoneQueueSig);

    // 2. Build an orbital Refinery, advance to ~1s remaining, then finish -> signature MUST change on completion
    expect(
      sim.submitCommand({
        type: 'BUILD_ORBITAL_STRUCTURE',
        playerId: 'player_1',
        planetId: homeworld.planet.id,
        slotIndex: 2,
        structureId: 'refinery',
      }).ok,
    ).toBe(true);
    sim.stepTick(19.2);
    const almostDonePlatformSig = computeMainPanelSignature(sim, baseParams);
    sim.stepTick(1.2);
    const refinery = homeworld.structures.find((s) => s.structureId === 'refinery');
    expect(refinery?.isComplete).toBe(true);
    const finishedPlatformSig = computeMainPanelSignature(sim, baseParams);
    expect(finishedPlatformSig).not.toBe(almostDonePlatformSig);

    // 3. Build a deep-space Logistics Hub, advance to ~1s remaining, then finish -> signature MUST change
    const p1 = sim.getPlayerState('player_1');
    p1.ore = 2000;
    p1.crystal = 1000;
    expect(
      sim.submitCommand({
        type: 'BUILD_DEEP_SPACE_STRUCTURE',
        playerId: 'player_1',
        systemId: 'system_starter_1',
        position: { x: 500, z: 300 },
        structureId: 'logistics_hub',
      }).ok,
    ).toBe(true);
    sim.stepTick(19.2);
    const almostDoneHubSig = computeMainPanelSignature(sim, baseParams);
    sim.stepTick(1.2);
    const hub = sim.getDeepSpaceStructuresInSystem('system_starter_1')[0];
    expect(hub?.isComplete).toBe(true);
    const finishedHubSig = computeMainPanelSignature(sim, baseParams);
    expect(finishedHubSig).not.toBe(almostDoneHubSig);
  });

  it('keeps structural signature stable during continuous progress/cargo ticks so buttons are not recreated, and updates when Harvester membership changes', () => {
    const sim = new GameSimulation('standard_tactical');
    const homeworld = sim.getPlanetState('system_starter_1_homeworld');
    const cnc = homeworld.structures[0];
    expect(cnc).toBeDefined();
    if (!cnc) {
      return;
    }

    const cncParams: MainPanelSignatureParams = {
      activeSystemId: 'system_starter_1',
      selectedPlanetId: homeworld.planet.id,
      selectedSlotIndex: 0,
      selectedHarvesterId: null,
      pendingDeepSpace: null,
      statusBannerMessage: '',
      wormholeStates: [{ id: 'wh_1', isOpen: false }],
    };

    const initialSig = computeMainPanelSignature(sim, cncParams);
    const assigned = sim
      .getAllHarvesters()
      .find((h) => h.homeStructureId === cnc.id);
    expect(assigned).toBeDefined();
    if (!assigned) {
      return;
    }

    // Continuous cargo progress ticks must NOT trigger a full DOM innerHTML rebuild
    assigned.cargoAmount = 20;
    expect(computeMainPanelSignature(sim, cncParams)).toBe(initialSig);

    // Mid-build countdown progress on a queued Harvester must NOT trigger a full DOM rebuild either
    expect(
      sim.submitCommand({
        type: 'QUEUE_SHIP',
        playerId: 'player_1',
        dockyardOrRefineryId: cnc.id,
        shipClassId: 'harvester',
        autoRepeat: false,
      }).ok,
    ).toBe(true);
    const queuedSig = computeMainPanelSignature(sim, cncParams);
    expect(queuedSig).not.toBe(initialSig);

    sim.stepTick(3.0);
    expect(computeMainPanelSignature(sim, cncParams)).toBe(queuedSig);

    // Once the queued Harvester finishes and joins assigned Harvesters, structural signature MUST change
    sim.stepTick(6.5);
    expect(computeMainPanelSignature(sim, cncParams)).not.toBe(queuedSig);
  });

  it('updates structural signature when Dockyard Rally Point or combat fleet membership changes', () => {
    const sim = new GameSimulation('blitz_skirmish');
    const p1 = sim.getPlayerState('player_1');
    p1.ore = 2000;
    p1.crystal = 1000;
    const homeworld = sim.getPlanetState('system_starter_1_homeworld');

    expect(
      sim.submitCommand({
        type: 'BUILD_ORBITAL_STRUCTURE',
        playerId: 'player_1',
        planetId: homeworld.planet.id,
        slotIndex: 2,
        structureId: 'orbital_dockyard',
      }).ok,
    ).toBe(true);
    sim.stepTick(31);
    const dockyard = homeworld.structures.find(
      (s) => s.structureId === 'orbital_dockyard',
    );
    expect(dockyard).toBeDefined();
    if (!dockyard) return;

    const dockParams: MainPanelSignatureParams = {
      activeSystemId: 'system_starter_1',
      selectedPlanetId: homeworld.planet.id,
      selectedSlotIndex: 2,
      selectedHarvesterId: null,
      pendingDeepSpace: null,
      statusBannerMessage: '',
      wormholeStates: [{ id: 'wh_1', isOpen: false }],
    };

    const sigBeforeRally = computeMainPanelSignature(sim, dockParams);
    expect(
      sim.submitCommand({
        type: 'SET_RALLY_POINT',
        playerId: 'player_1',
        dockyardId: dockyard.id,
        targetSystemId: 'system_central_hub',
        targetPosition: { x: 200, z: 120 },
        stance: 'aggressive',
      }).ok,
    ).toBe(true);
    const sigAfterRally = computeMainPanelSignature(sim, dockParams);
    expect(sigAfterRally).not.toBe(sigBeforeRally);

    expect(
      sim.submitCommand({
        type: 'QUEUE_SHIP',
        playerId: 'player_1',
        dockyardOrRefineryId: dockyard.id,
        shipClassId: 'destroyer',
        autoRepeat: false,
      }).ok,
    ).toBe(true);
    const sigQueued = computeMainPanelSignature(sim, dockParams);
    expect(sigQueued).not.toBe(sigAfterRally);

    // Mid-build countdown tick must keep structural signature stable
    sim.stepTick(5.0);
    expect(computeMainPanelSignature(sim, dockParams)).toBe(sigQueued);

    // Ship launch changes structural signature
    sim.stepTick(7.5);
    expect(computeMainPanelSignature(sim, dockParams)).not.toBe(sigQueued);
  });
});

describe('systemHud — collapsible sections state', () => {
  const allSections: readonly HudSectionId[] = [
    'battle_sim',
    'orbital_ring',
  ];

  it('defaults battle_sim to collapsed and orbital_ring to expanded', () => {
    const state = createDefaultHudCollapsedState();
    expect(Object.keys(state).sort()).toEqual([...allSections].sort());
    expect(state.battle_sim).toBe(true);
    expect(state.orbital_ring).toBe(false);
  });

  it('toggles individual sections immutably without affecting sibling sections', () => {
    const initial = createDefaultHudCollapsedState();
    for (const id of allSections) {
      const toggled = toggleHudSection(initial, id);
      expect(toggled).not.toBe(initial);
      expect(toggled[id]).toBe(!initial[id]);
      for (const other of allSections) {
        if (other !== id) {
          expect(toggled[other]).toBe(initial[other]);
        }
      }
      const restored = toggleHudSection(toggled, id);
      expect(restored).toEqual(initial);
    }
  });

  it('validates section ids via isHudSectionId', () => {
    for (const id of allSections) {
      expect(isHudSectionId(id)).toBe(true);
    }
    expect(isHudSectionId('deep_space')).toBe(false);
    expect(isHudSectionId('galaxy')).toBe(false);
    expect(isHudSectionId('fleet')).toBe(false);
    expect(isHudSectionId('planets_wormholes')).toBe(false);
    expect(isHudSectionId(undefined)).toBe(false);
    expect(isHudSectionId('')).toBe(false);
    expect(isHudSectionId('unknown_section')).toBe(false);
  });
});

describe('systemHud — fog-of-war intel projection', () => {
  it('hides unexplored system ownership/structures and tracks unexplored -> live -> last_known transitions in signature', () => {
    const sim = new GameSimulation('standard_tactical');
    const enemyHomeworld = sim.getPlanetState('system_starter_2_homeworld');
    expect(enemyHomeworld.ownerId).toBe('player_2');
    expect(enemyHomeworld.structures.length).toBeGreaterThan(0);

    const enemyParams: MainPanelSignatureParams = {
      playerId: 'player_1',
      activeSystemId: 'system_starter_2',
      selectedPlanetId: enemyHomeworld.planet.id,
      selectedSlotIndex: 0,
      selectedHarvesterId: null,
      pendingDeepSpace: null,
      statusBannerMessage: '',
      wormholeStates: [{ id: 'wh_2', isOpen: false }],
    };

    const unexploredView = sim.getPlayerSystemView('player_1', 'system_starter_2');
    expect(unexploredView.resourceSummary).toBeNull();
    const unexploredSig = computeMainPanelSignature(sim, enemyParams);
    expect(unexploredSig).toContain('system_starter_2_homeworld:unexplored:none:0');
    expect(unexploredSig).toContain('|unknown|');
    expect(unexploredSig).not.toContain('player_2');

    sim.stepTick(12);

    const p2Sig = computeMainPanelSignature(sim, {
      ...enemyParams,
      playerId: 'player_2',
    });
    expect(p2Sig).toContain('system_starter_2_homeworld:live:player_2:');
    expect(p2Sig).toContain('|known|');
    expect(p2Sig).not.toBe(unexploredSig);
  });
});

class FakeHudElement {
  public className = '';
  public dataset: Record<string, string> = {};
  public style: Record<string, string> = {};
  public textContent = '';
  public title = '';
  public parentElement: FakeHudElement | null = null;
  public children: FakeHudElement[] = [];
  private readonly attrs = new Map<string, string>();
  private readonly classSet = new Set<string>();
  public readonly classList = {
    add: (cls: string): void => {
      this.classSet.add(cls);
    },
    remove: (cls: string): void => {
      this.classSet.delete(cls);
    },
    toggle: (cls: string, force?: boolean): boolean => {
      const next = force !== undefined ? force : !this.classSet.has(cls);
      if (next) {
        this.classSet.add(cls);
      } else {
        this.classSet.delete(cls);
      }
      return next;
    },
    contains: (cls: string): boolean => this.classSet.has(cls),
  };
  private html = '';
  private readonly listeners = new Map<string, Set<() => void>>();
  private readonly interactiveBySelector = new Map<string, FakeHudElement[]>();

  public get innerHTML(): string {
    return this.html;
  }

  public set innerHTML(value: string) {
    this.html = value;
    this.interactiveBySelector.clear();
  }

  public append(...nodes: FakeHudElement[]): void {
    for (const node of nodes) {
      node.parentElement = this;
      this.children.push(node);
    }
  }

  public remove(): void {}

  public setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  public removeAttribute(name: string): void {
    this.attrs.delete(name);
  }

  public addEventListener(type: string, cb: () => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(cb);
    this.listeners.set(type, set);
  }

  public click(): void {
    for (const fn of this.listeners.get('click') ?? []) {
      fn();
    }
  }

  public dblclick(): void {
    for (const fn of this.listeners.get('dblclick') ?? []) {
      fn();
    }
  }

  public getBoundingClientRect(): { right: number; top: number; left: number; bottom: number } {
    return { left: 0, top: 0, right: 400, bottom: 600 };
  }

  public querySelector<T = FakeHudElement>(selector: string): T | null {
    const list = this.querySelectorAll<T>(selector);
    return list[0] ?? null;
  }

  public querySelectorAll<T = FakeHudElement>(selector: string): T[] {
    let matches = this.interactiveBySelector.get(selector);
    if (!matches) {
      matches = [];
      if (selector.startsWith('[data-action="')) {
        const action = selector.slice('[data-action="'.length, -2);
        if (this.html.includes(`data-action="${action}"`)) {
          const el = new FakeHudElement();
          el.dataset.action = action;
          matches.push(el);
        }
      } else if (selector.startsWith('[data-overlay-action="')) {
        const action = selector.slice('[data-overlay-action="'.length, -2);
        if (this.html.includes(`data-overlay-action="${action}"`)) {
          const el = new FakeHudElement();
          el.dataset.overlayAction = action;
          matches.push(el);
        }
      } else if (selector === '[data-place-deepspace]') {
        const regex = /data-place-deepspace="([^"]+)"/g;
        for (const m of this.html.matchAll(regex)) {
          const el = new FakeHudElement();
          el.dataset.placeDeepspace = m[1]!;
          matches.push(el);
        }
      } else if (selector === '[data-fleet-merge-open]') {
        const regex = /data-fleet-merge-open="([^"]+)"/g;
        for (const m of this.html.matchAll(regex)) {
          const el = new FakeHudElement();
          el.dataset.fleetMergeOpen = m[1]!;
          matches.push(el);
        }
      } else if (selector === '[data-fleet-merge-src]') {
        const regex = /data-fleet-merge-src="([^"]+)"\s+data-fleet-merge-dst="([^"]+)"/g;
        for (const m of this.html.matchAll(regex)) {
          const el = new FakeHudElement();
          el.dataset.fleetMergeSrc = m[1]!;
          el.dataset.fleetMergeDst = m[2]!;
          matches.push(el);
        }
      } else if (selector === '[data-fleet-merge-close]') {
        const regex = /data-fleet-merge-close/g;
        for (const _m of this.html.matchAll(regex)) {
          matches.push(new FakeHudElement());
        }
      } else if (selector === '[data-fleet-disband]') {
        const regex = /data-fleet-disband="([^"]+)"/g;
        for (const m of this.html.matchAll(regex)) {
          const el = new FakeHudElement();
          el.dataset.fleetDisband = m[1]!;
          matches.push(el);
        }
      } else if (selector === '[data-fleet-disband-confirm]') {
        const regex = /data-fleet-disband-confirm="([^"]+)"/g;
        for (const m of this.html.matchAll(regex)) {
          const el = new FakeHudElement();
          el.dataset.fleetDisbandConfirm = m[1]!;
          matches.push(el);
        }
      } else if (selector === '[data-fleet-disband-close]') {
        const regex = /data-fleet-disband-close/g;
        for (const _m of this.html.matchAll(regex)) {
          matches.push(new FakeHudElement());
        }
      } else if (selector === '[data-planet-id]') {
        const regex = /data-planet-id="([^"]+)"/g;
        for (const m of this.html.matchAll(regex)) {
          const el = new FakeHudElement();
          el.dataset.planetId = m[1]!;
          matches.push(el);
        }
      } else if (selector === '[data-select-fleet]') {
        const regex = /data-select-fleet="([^"]+)"/g;
        for (const m of this.html.matchAll(regex)) {
          const el = new FakeHudElement();
          el.dataset.selectFleet = m[1]!;
          matches.push(el);
        }
      } else if (selector === '[data-planet-focus]') {
        const regex = /data-planet-focus="([^"]+)"/g;
        for (const m of this.html.matchAll(regex)) {
          const el = new FakeHudElement();
          el.dataset.planetFocus = m[1]!;
          matches.push(el);
        }
      } else if (selector === '[data-fleet-focus]') {
        const regex = /data-fleet-focus="([^"]+)"/g;
        for (const m of this.html.matchAll(regex)) {
          const el = new FakeHudElement();
          el.dataset.fleetFocus = m[1]!;
          matches.push(el);
        }
      } else if (selector === '[data-fleet-attack]') {
        const regex = /data-fleet-attack="([^"]+)"/g;
        for (const m of this.html.matchAll(regex)) {
          const el = new FakeHudElement();
          el.dataset.fleetAttack = m[1]!;
          matches.push(el);
        }
      } else if (selector === '[data-focus-deepspace]') {
        const regex = /data-focus-deepspace="([^"]+)"/g;
        for (const m of this.html.matchAll(regex)) {
          const el = new FakeHudElement();
          el.dataset.focusDeepspace = m[1]!;
          matches.push(el);
        }
      } else if (selector === '[data-slot-index]') {
        const regex = /data-slot-index="([^"]+)"/g;
        for (const m of this.html.matchAll(regex)) {
          const el = new FakeHudElement();
          el.dataset.slotIndex = m[1]!;
          matches.push(el);
        }
      } else if (selector === '[data-build-struct]') {
        const regex = /data-build-struct="([^"]+)"/g;
        for (const m of this.html.matchAll(regex)) {
          const el = new FakeHudElement();
          el.dataset.buildStruct = m[1]!;
          matches.push(el);
        }
      } else if (selector === '[data-fleet-inc]') {
        const regex = /data-fleet-inc="([^"]+)"\s+data-fleet-id="([^"]+)"/g;
        for (const m of this.html.matchAll(regex)) {
          const el = new FakeHudElement();
          el.dataset.fleetInc = m[1]!;
          el.dataset.fleetId = m[2]!;
          matches.push(el);
        }
      }
      this.interactiveBySelector.set(selector, matches);
    }
    const childMatches = this.children.flatMap((child) =>
      child.querySelectorAll<FakeHudElement>(selector),
    );
    return [...matches, ...childMatches] as unknown as T[];
  }
}

describe('systemHud — battle simulator section visibility', () => {
  function runWithFakeDom<T>(fn: () => T): T {
    const prevDoc = (globalThis as { document?: unknown }).document;
    const prevWin = (globalThis as { window?: unknown }).window;
    (globalThis as { document?: unknown }).document = {
      createElement: () => new FakeHudElement(),
    };
    (globalThis as { window?: unknown }).window = {
      innerWidth: 1440,
      setInterval: () => 1,
      clearInterval: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    try {
      return fn();
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
      (globalThis as { window?: unknown }).window = prevWin;
    }
  }

  function createFakeSceneManager(adapter: LocalSimAdapter): SystemSceneManager {
    const activeSystem = adapter.simulation.galaxy.systems[0]!;
    let pendingDeepSpace: string | null = null;
    let pendingFleetOrder: {
      readonly mode: 'rally' | 'patrol' | 'create_fleet' | 'fleet_patrol' | 'fleet_attack';
      readonly fleetId?: string;
      readonly waypointCount: number;
    } | null = null;
    let selectedPlanetId: string | null = activeSystem.planets[0]?.id ?? null;
    let selectedFleetId: string | null = null;
    let selectedHarvesterId: string | null = null;
    let selectedDeepSpaceId: string | null = null;
    const selectionCallbacks: Array<() => void> = [];
    const notify = (): void => {
      for (const cb of selectionCallbacks) {
        cb();
      }
    };
    const callLog = {
      selectPlanet: [] as (string | null)[],
      focusPlanet: [] as string[],
      selectFleet: [] as (string | null)[],
      focusFleet: [] as string[],
      focusDeepSpace: [] as string[],
      selectAndPinHarvester: [] as (string | null)[],
      startFleetAttackPlacement: [] as string[],
    };
    return {
      simAdapter: adapter,
      callLog,
      getActiveSystem: () => activeSystem,
      getSelectedPlanetId: () => selectedPlanetId,
      getSelectedHarvesterId: () => selectedHarvesterId,
      getSelectedFleetId: () => selectedFleetId,
      getSelectedDeepSpaceId: () => selectedDeepSpaceId,
      getPendingDeepSpacePlacement: () => pendingDeepSpace,
      startDeepSpacePlacement: (dsId: string | null) => {
        pendingDeepSpace = dsId;
      },
      clearSelection: () => {
        selectedPlanetId = null;
        selectedFleetId = null;
        selectedHarvesterId = null;
        selectedDeepSpaceId = null;
        notify();
      },
      getPendingFleetOrder: () => pendingFleetOrder,
      startFleetAttackPlacement: (fId: string) => {
        callLog.startFleetAttackPlacement.push(fId);
        pendingDeepSpace = null;
        pendingFleetOrder = {
          mode: 'fleet_attack',
          fleetId: fId,
          waypointCount: 0,
        };
        notify();
      },
      startFleetPatrolPlacement: (fId: string) => {
        pendingDeepSpace = null;
        pendingFleetOrder = {
          mode: 'fleet_patrol',
          fleetId: fId,
          waypointCount: 0,
        };
        notify();
      },
      cancelFleetOrderPlacement: () => {
        pendingFleetOrder = null;
        notify();
      },
      getPendingRallyDockyardId: () => null,
      getActiveWormholes: () => [],
      getLastMatchSystemId: () => activeSystem.id,
      onSelectionChange: (cb: () => void) => {
        selectionCallbacks.push(cb);
      },
      triggerSelectionChange: () => {
        notify();
      },
      onDeepSpacePlacementResult: () => {},
      loadSystem: () => {},
      selectPlanet: (planetId: string | null) => {
        callLog.selectPlanet.push(planetId);
        selectedPlanetId = planetId;
        if (planetId) {
          selectedFleetId = null;
          selectedHarvesterId = null;
          selectedDeepSpaceId = null;
        }
        notify();
      },
      focusPlanet: (planetId: string) => {
        callLog.focusPlanet.push(planetId);
        selectedPlanetId = planetId;
        selectedFleetId = null;
        selectedHarvesterId = null;
        selectedDeepSpaceId = null;
        notify();
      },
      selectHarvester: (hId: string | null) => {
        selectedHarvesterId = hId;
        if (hId) {
          selectedPlanetId = null;
          selectedFleetId = null;
          selectedDeepSpaceId = null;
        }
        notify();
      },
      selectAndPinHarvester: (hId: string | null) => {
        callLog.selectAndPinHarvester.push(hId);
        selectedHarvesterId = hId;
        if (hId) {
          selectedPlanetId = null;
          selectedFleetId = null;
          selectedDeepSpaceId = null;
        }
        notify();
      },
      selectFleet: (fId: string | null) => {
        callLog.selectFleet.push(fId);
        selectedFleetId = fId;
        if (fId) {
          selectedPlanetId = null;
          selectedHarvesterId = null;
          selectedDeepSpaceId = null;
        }
        notify();
      },
      focusFleet: (fId: string) => {
        callLog.focusFleet.push(fId);
        selectedFleetId = fId;
        selectedPlanetId = null;
        selectedHarvesterId = null;
        selectedDeepSpaceId = null;
        notify();
      },
      focusDeepSpaceStructure: (dsId: string) => {
        callLog.focusDeepSpace.push(dsId);
        selectedDeepSpaceId = dsId;
        selectedPlanetId = null;
        selectedFleetId = null;
        selectedHarvesterId = null;
        notify();
      },
      focusWorldPoint: () => {},
      focusWormhole: () => {},
      enterSystemOverview: () => {},
      cameraController: {
        isPinned: () => false,
      },
      resetMatch: (presetOrSetup: Parameters<LocalSimAdapter['resetMatch']>[0]) =>
        adapter.resetMatch(presetOrSetup),
    } as unknown as SystemSceneManager;
  }

  function readSubtreeHtml(node: FakeHudElement): string {
    return [node.innerHTML, ...node.children.map((c) => readSubtreeHtml(c))].join('');
  }

  it('mounts the five perimeter HUD regions and controls battle_sim visibility inside hud-bottom-inspector', () => {
    runWithFakeDom(() => {
      const adapter = new LocalSimAdapter('standard_tactical');
      const sceneManager = createFakeSceneManager(adapter);

      const normalContainer = new FakeHudElement();
      const normalHud = mountSystemHud(
        normalContainer as unknown as HTMLElement,
        adapter.simulation.galaxy,
        sceneManager,
      );
      expect(normalContainer.children.map((c) => c.className)).toEqual([
        'hud-top-bar',
        'hud-left-outliner',
        'hud-bottom-inspector',
        'hud-quick-dock',
        'hud-top-right-slot',
        'hud-modal-layer',
      ]);
      const normalBottomInspector = normalContainer.children.find(
        (c) => c.className === 'hud-bottom-inspector',
      )!;
      const normalInspectorHtml = readSubtreeHtml(normalBottomInspector);
      expect(normalInspectorHtml).not.toContain('data-hud-section="battle_sim"');
      expect(normalInspectorHtml).not.toContain('Launch Battle in Void Arena');

      const quickDock = normalContainer.children.find(
        (c) => c.className === 'hud-quick-dock',
      )!;
      expect(quickDock.innerHTML).toContain('data-action="toggle-hub-mining"');
      expect(quickDock.innerHTML).toContain('data-action="overview"');
      expect(quickDock.innerHTML).toContain('data-place-deepspace="logistics_hub"');
      expect(quickDock.innerHTML).toContain('data-place-deepspace="point_defence_tower"');
      expect(quickDock.innerHTML).toContain('data-place-deepspace="hull_breaker_tower"');
      expect(normalInspectorHtml).not.toContain('data-place-deepspace=');
      expect(normalInspectorHtml).not.toContain('Deep-Space Installations');
      normalHud.dispose();

      let quitCalls = 0;
      const simContainer = new FakeHudElement();
      const simHud = mountSystemHud(
        simContainer as unknown as HTMLElement,
        adapter.simulation.galaxy,
        sceneManager,
        undefined,
        {
          isBattleSimulator: true,
          onQuitToMainMenu: () => {
            quitCalls += 1;
          },
        },
      );
      const simBottomInspector = simContainer.children.find(
        (c) => c.className === 'hud-bottom-inspector',
      )!;
      const simInspectorHtml = readSubtreeHtml(simBottomInspector);
      expect(simInspectorHtml).toContain('data-hud-section="battle_sim"');
      expect(simInspectorHtml).toContain('Launch Battle in Void Arena');
      expect(simInspectorHtml).toContain('Return to Main Menu');

      const exitBtn = simBottomInspector.querySelector('[data-action="exit-battle-sim"]');
      expect(exitBtn).not.toBeNull();
      exitBtn!.click();
      expect(quitCalls).toBe(1);
      simHud.dispose();
    });
  });

  it('places Deep-Space controls in hud-quick-dock with Logistics Hub radius gating and cancel action', () => {
    runWithFakeDom(() => {
      const adapter = new LocalSimAdapter('standard_tactical');
      const sceneManager = createFakeSceneManager(adapter);
      const container = new FakeHudElement();

      const hud = mountSystemHud(
        container as unknown as HTMLElement,
        adapter.simulation.galaxy,
        sceneManager,
      );

      const quickDock = container.children.find(
        (c) => c.className === 'hud-quick-dock',
      )!;
      const bottomInspector = container.children.find(
        (c) => c.className === 'hud-bottom-inspector',
      )!;

      // Deep-space placement lives in quick dock, never in bottom inspector
      expect(readSubtreeHtml(bottomInspector)).not.toContain('data-place-deepspace=');
      expect(quickDock.innerHTML).toMatch(
        /data-place-deepspace="logistics_hub"[^>]*>(?!.*disabled)/,
      );
      expect(quickDock.innerHTML).toMatch(
        /data-place-deepspace="point_defence_tower"[^>]*disabled/,
      );
      expect(quickDock.innerHTML).toMatch(
        /data-place-deepspace="hull_breaker_tower"[^>]*disabled/,
      );

      // Clicking Place Logistics Hub activates placement and renders Cancel Placement in quick dock
      const hubBtn = quickDock
        .querySelectorAll('[data-place-deepspace]')
        .find((b) => b.dataset.placeDeepspace === 'logistics_hub')!;
      hubBtn.click();
      expect(sceneManager.getPendingDeepSpacePlacement()).toBe('logistics_hub');
      expect(quickDock.innerHTML).toContain('data-action="cancel-deepspace"');

      const cancelBtn = quickDock.querySelector('[data-action="cancel-deepspace"]')!;
      cancelBtn.click();
      expect(sceneManager.getPendingDeepSpacePlacement()).toBeNull();
      expect(quickDock.innerHTML).not.toContain('data-action="cancel-deepspace"');

      // Completing a friendly Logistics Hub unlocks PD Tower and Hull Breaker buttons
      const p1 = adapter.simulation.getPlayerState('player_1');
      p1.ore = 2000;
      p1.crystal = 1000;
      expect(
        adapter.simulation.submitCommand({
          type: 'BUILD_DEEP_SPACE_STRUCTURE',
          playerId: 'player_1',
          systemId: 'system_starter_1',
          position: { x: 500, z: 300 },
          structureId: 'logistics_hub',
        }).ok,
      ).toBe(true);
      adapter.simulation.stepTick(21);

      (sceneManager as unknown as { triggerSelectionChange: () => void }).triggerSelectionChange();

      expect(quickDock.innerHTML).not.toMatch(
        /data-place-deepspace="point_defence_tower"[^>]*disabled/,
      );
      expect(quickDock.innerHTML).not.toMatch(
        /data-place-deepspace="hull_breaker_tower"[^>]*disabled/,
      );

      hud.dispose();
    });
  });

  it('renders contextual bottom inspector strictly per selection (planet, fleet-only with stacked hull cards, deep_space, harvester, and empty hint collapse)', () => {
    runWithFakeDom(() => {
      const adapter = new LocalSimAdapter('standard_tactical');
      const p1 = adapter.simulation.getPlayerState('player_1');
      p1.ore = 2000;
      p1.crystal = 1000;

      expect(
        adapter.simulation.submitCommand({
          type: 'CREATE_FLEET',
          playerId: 'player_1',
          rallySystemId: 'system_starter_1',
          rallyPosition: { x: 180, z: 120 },
          stance: 'aggressive',
          autoResupply: true,
        }).ok,
      ).toBe(true);
      const fleet = adapter.simulation.getFleetsForPlayer('player_1')[0]!;

      expect(
        adapter.simulation.submitCommand({
          type: 'BUILD_DEEP_SPACE_STRUCTURE',
          playerId: 'player_1',
          systemId: 'system_starter_1',
          position: { x: 500, z: 300 },
          structureId: 'logistics_hub',
        }).ok,
      ).toBe(true);
      const hub = adapter.simulation.getDeepSpaceStructuresInSystem('system_starter_1')[0]!;
      const harvester = adapter.simulation.getAllHarvesters().find((h) => h.ownerId === 'player_1')!;

      const sceneManager = createFakeSceneManager(adapter);
      const container = new FakeHudElement();
      const hud = mountSystemHud(
        container as unknown as HTMLElement,
        adapter.simulation.galaxy,
        sceneManager,
      );

      const bottomInspector = container.children.find(
        (c) => c.className === 'hud-bottom-inspector',
      )!;

      // 1. Default selection: Planet (shows Orbital Ring Builder, no Fleet details)
      const planetHtml = readSubtreeHtml(bottomInspector);
      expect(planetHtml).toContain('data-inspector-kind="planet"');
      expect(planetHtml).toContain('Orbital Ring Builder');
      expect(planetHtml).toContain('data-slot-index=');
      expect(planetHtml).not.toContain('data-inspector-kind="fleet"');
      expect(bottomInspector.classList.contains('is-empty')).toBe(false);

      // 2. Fleet selected: strictly Fleet-only (stacked hull cards incl. Dreadnought, zero Orbital Ring Builder)
      sceneManager.focusFleet(fleet.id);
      const fleetHtml = readSubtreeHtml(bottomInspector);
      expect(fleetHtml).toContain('data-inspector-kind="fleet"');
      expect(fleetHtml).toContain('fleet-hull-grid');
      expect(fleetHtml).toContain('data-fleet-hull-card="dreadnought"');
      expect(fleetHtml).toContain('data-fleet-inc="destroyer"');
      expect(fleetHtml).toContain('data-fleet-inc="dreadnought"');
      expect(fleetHtml).not.toContain('Orbital Ring Builder');
      expect(fleetHtml).not.toContain('data-slot-index=');
      expect(bottomInspector.classList.contains('is-empty')).toBe(false);

      // 3. Deep-Space Structure selected: strictly Deep-Space details
      sceneManager.focusDeepSpaceStructure(hub.id);
      const dsHtml = readSubtreeHtml(bottomInspector);
      expect(dsHtml).toContain('data-inspector-kind="deep_space"');
      expect(dsHtml).toContain('Logistics Hub');
      expect(dsHtml).not.toContain('Orbital Ring Builder');
      expect(dsHtml).not.toContain('data-inspector-kind="fleet"');

      // 4. Harvester selected: strictly Harvester telemetry
      sceneManager.selectAndPinHarvester(harvester.id);
      const harvHtml = readSubtreeHtml(bottomInspector);
      expect(harvHtml).toContain('harvester-telemetry-card');
      expect(harvHtml).not.toContain('Orbital Ring Builder');
      expect(harvHtml).not.toContain('data-inspector-kind="fleet"');
      expect(harvHtml).not.toContain('data-inspector-kind="deep_space"');

      // 5. Empty selection: collapses to hint pill
      sceneManager.clearSelection();
      const emptyHtml = readSubtreeHtml(bottomInspector);
      expect(emptyHtml).toContain('data-inspector-kind="none"');
      expect(emptyHtml).toContain('hud-empty-hint-pill');
      expect(emptyHtml).not.toContain('Orbital Ring Builder');
      expect(emptyHtml).not.toContain('data-inspector-kind="fleet"');
      expect(bottomInspector.classList.contains('is-empty')).toBe(true);

      hud.dispose();
    });
  });

  it('renders PauseMenu via Menu (Esc) or Escape key and centered MatchOutcome overlay with Rematch and Return to Main Menu', () => {
    const keyListeners = new Set<(e: KeyboardEvent) => void>();
    const prevDoc = (globalThis as { document?: unknown }).document;
    const prevWin = (globalThis as { window?: unknown }).window;
    (globalThis as { document?: unknown }).document = {
      createElement: () => new FakeHudElement(),
    };
    (globalThis as { window?: unknown }).window = {
      innerWidth: 1440,
      setInterval: () => 1,
      clearInterval: () => {},
      addEventListener: (type: string, cb: (e: KeyboardEvent) => void) => {
        if (type === 'keydown') keyListeners.add(cb);
      },
      removeEventListener: (type: string, cb: (e: KeyboardEvent) => void) => {
        if (type === 'keydown') keyListeners.delete(cb);
      },
    };

    try {
      const adapter = new LocalSimAdapter('standard_tactical');
      const sceneManager = createFakeSceneManager(adapter);
      const container = new FakeHudElement();
      let appState: import('../../app/appStateMachine.ts').AppScreenState = {
        kind: 'in_match',
        session: {
          sessionKind: 'single_player',
          presetId: 'standard_tactical',
          isMultiplayer: false,
          roomCode: null,
        },
      };
      let pauseCount = 0;
      let resumeCount = 0;
      let rematchCount = 0;
      let quitCount = 0;
      let musicMuted = false;

      const hud = mountSystemHud(
        container as unknown as HTMLElement,
        adapter.simulation.galaxy,
        sceneManager,
        {
          isMuted: () => musicMuted,
          toggleMute: () => {
            musicMuted = !musicMuted;
          },
        } as unknown as import('../../audio/ambientMusicPlayer.ts').AmbientMusicPlayer,
        {
          getAppState: () => appState,
          onPauseMatch: () => {
            pauseCount += 1;
            appState = { kind: 'pause_menu', session: appState.kind === 'in_match' ? appState.session : { sessionKind: 'single_player', presetId: 'standard_tactical', isMultiplayer: false, roomCode: null } };
            hud.syncAppState(appState);
          },
          onResumeMatch: () => {
            resumeCount += 1;
            appState = { kind: 'in_match', session: { sessionKind: 'single_player', presetId: 'standard_tactical', isMultiplayer: false, roomCode: null } };
            hud.syncAppState(appState);
          },
          onRematch: () => {
            rematchCount += 1;
          },
          onQuitToMainMenu: () => {
            quitCount += 1;
          },
        },
      );

      const modalLayer = container.children.find(
        (c) => c.className === 'hud-modal-layer',
      )!;
      expect(modalLayer.style.display).toBe('none');

      // Press Escape -> opens PauseMenu
      for (const listener of keyListeners) {
        listener({ key: 'Escape', defaultPrevented: false } as KeyboardEvent);
      }
      expect(pauseCount).toBe(1);
      expect(modalLayer.style.display).toBe('flex');
      expect(modalLayer.innerHTML).toContain('data-app-overlay="pause_menu"');
      expect(modalLayer.innerHTML).toContain('Simulation Paused');
      expect(modalLayer.innerHTML).toContain('data-overlay-action="restart-match"');

      // Toggle Mute Music inside PauseMenu
      modalLayer.querySelector('[data-overlay-action="toggle-music"]')!.click();
      expect(musicMuted).toBe(true);
      expect(modalLayer.innerHTML).toContain('Unmute Music');

      // Press Escape again -> resumes match and hides PauseMenu
      for (const listener of keyListeners) {
        listener({ key: 'Escape', defaultPrevented: false } as KeyboardEvent);
      }
      expect(resumeCount).toBe(1);
      expect(modalLayer.style.display).toBe('none');

      // Sync centered MatchOutcome overlay
      appState = {
        kind: 'match_outcome',
        session: {
          sessionKind: 'single_player',
          presetId: 'standard_tactical',
          isMultiplayer: false,
          roomCode: null,
        },
        outcome: {
          winnerId: 'player_1',
          localPlayerWon: true,
          reason: 'command_and_control',
        },
      };
      hud.syncAppState(appState);
      expect(modalLayer.style.display).toBe('flex');
      expect(modalLayer.innerHTML).toContain('data-app-overlay="match_outcome"');
      expect(modalLayer.innerHTML).toContain('VICTORY');

      modalLayer.querySelector('[data-overlay-action="rematch"]')!.click();
      expect(rematchCount).toBe(1);

      modalLayer.querySelector('[data-overlay-action="quit-to-main-menu"]')!.click();
      expect(quitCount).toBe(1);

      hud.dispose();
      expect(keyListeners.size).toBe(0);
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
      (globalThis as { window?: unknown }).window = prevWin;
    }
  });

  it('opens a target fleet picker modal on Merge click and merges into the chosen fleet', () => {
    runWithFakeDom(() => {
      const adapter = new LocalSimAdapter('standard_tactical');
      const sim = adapter.simulation;
      const sceneManager = createFakeSceneManager(adapter);
      const container = new FakeHudElement();

      // Create 6 fleets so the modal lists 5 target fleets (> 4 scrollable threshold)
      for (let i = 1; i <= 6; i++) {
        expect(
          sim.submitCommand({
            type: 'CREATE_FLEET',
            playerId: 'player_1',
            name: `Fleet #${i}`,
            rallySystemId: 'system_starter_1',
            rallyPosition: { x: 100 + i * 20, z: 0 },
            stance: 'aggressive',
            autoResupply: false,
          }).ok,
        ).toBe(true);
      }

      const fleets = sim.getFleetsForPlayer('player_1');
      expect(fleets).toHaveLength(6);
      const sourceFleet = fleets[0]!;
      const targetFleet = fleets[4]!;

      const hud = mountSystemHud(
        container as unknown as HTMLElement,
        sim.galaxy,
        sceneManager,
      );
      sceneManager.selectFleet(sourceFleet.id);

      // Inspector renders a single Merge button instead of per-fleet inline merge buttons
      const mergeOpenBtn = container.querySelector('[data-fleet-merge-open]');
      expect(mergeOpenBtn).not.toBeNull();
      expect(mergeOpenBtn?.dataset.fleetMergeOpen).toBe(sourceFleet.id);

      const modalLayer = container.children.find(
        (c) => c.className === 'hud-modal-layer',
      )!;
      expect(modalLayer).toBeDefined();
      expect(modalLayer.style.display).toBe('none');

      // Clicking Merge opens the modal listing the other 5 fleets
      mergeOpenBtn!.click();
      expect(modalLayer.style.display).toBe('flex');
      expect(modalLayer.innerHTML).toContain('hud-merge-fleet-list');
      const targetBtns = modalLayer.querySelectorAll('[data-fleet-merge-src]');
      expect(targetBtns).toHaveLength(5);

      // Clicking Cancel closes without merging
      modalLayer.querySelector('[data-fleet-merge-close]')!.click();
      expect(modalLayer.style.display).toBe('none');
      expect(sim.getFleetsForPlayer('player_1')).toHaveLength(6);

      // Reopen and click Fleet #5 -> merges sourceFleet into targetFleet and selects targetFleet
      mergeOpenBtn!.click();
      const pickTarget = modalLayer
        .querySelectorAll('[data-fleet-merge-src]')
        .find((b) => b.dataset.fleetMergeDst === targetFleet.id);
      expect(pickTarget).toBeDefined();
      pickTarget!.click();

      expect(modalLayer.style.display).toBe('none');
      expect(sim.getFleetsForPlayer('player_1')).toHaveLength(5);
      expect(sceneManager.getSelectedFleetId()).toBe(targetFleet.id);

      hud.dispose();
    });
  });

  it('disbands empty fleets immediately and shows a scuttle/salvage confirmation modal for fleets with live ships', () => {
    runWithFakeDom(() => {
      const adapter = new LocalSimAdapter('standard_tactical');
      const sim = adapter.simulation;
      const p1 = sim.getPlayerState('player_1');
      p1.ore = 2000;
      p1.crystal = 1000;

      expect(
        sim.submitCommand({
          type: 'CREATE_FLEET',
          playerId: 'player_1',
          name: 'Empty Fleet',
          rallySystemId: 'system_starter_1',
          rallyPosition: { x: 100, z: 0 },
          stance: 'aggressive',
          autoResupply: false,
        }).ok,
      ).toBe(true);
      expect(
        sim.submitCommand({
          type: 'CREATE_FLEET',
          playerId: 'player_1',
          name: 'Armed Fleet',
          rallySystemId: 'system_starter_1',
          rallyPosition: { x: 200, z: 0 },
          stance: 'aggressive',
          autoResupply: false,
        }).ok,
      ).toBe(true);

      const emptyFleet = sim.getFleetsForPlayer('player_1')[0]!;
      const armedFleet = sim.getFleetsForPlayer('player_1')[1]!;
      // Build an Orbital Dockyard and produce 1 Destroyer for armedFleet
      expect(
        sim.submitCommand({
          type: 'BUILD_ORBITAL_STRUCTURE',
          playerId: 'player_1',
          planetId: 'system_starter_1_homeworld',
          slotIndex: 2,
          structureId: 'orbital_dockyard',
        }).ok,
      ).toBe(true);
      sim.stepTick(35);
      expect(
        sim.submitCommand({
          type: 'UPDATE_FLEET_TEMPLATE',
          playerId: 'player_1',
          fleetId: armedFleet.id,
          desiredCounts: { destroyer: 1 },
        }).ok,
      ).toBe(true);
      sim.stepTick(0.5);
      sim.stepTick(15);
      expect(sim.getShipsInFleet(armedFleet.id)).toHaveLength(1);

      const sceneManager = createFakeSceneManager(adapter);
      const container = new FakeHudElement();
      const hud = mountSystemHud(
        container as unknown as HTMLElement,
        sim.galaxy,
        sceneManager,
      );
      const modalLayer = container.children.find(
        (c) => c.className === 'hud-modal-layer',
      )!;

      // 1. Empty fleet disbands immediately with no modal
      sceneManager.selectFleet(emptyFleet.id);
      container.querySelector('[data-fleet-disband]')!.click();
      expect(modalLayer.style.display).toBe('none');
      expect(sim.getFleetsForPlayer('player_1')).toHaveLength(1);

      // 2. Fleet with live ships opens confirmation modal
      sceneManager.selectFleet(armedFleet.id);
      container.querySelector('[data-fleet-disband]')!.click();
      expect(modalLayer.style.display).toBe('flex');
      expect(modalLayer.innerHTML).toContain('Scuttle &amp; Disband');
      expect(modalLayer.innerHTML).toContain('50% salvage');

      // Cancel keeps fleet & ship intact
      modalLayer.querySelector('[data-fleet-disband-close]')!.click();
      expect(modalLayer.style.display).toBe('none');
      expect(sim.getFleetsForPlayer('player_1')).toHaveLength(1);
      expect(sim.getShipsInFleet(armedFleet.id)).toHaveLength(1);

      // Reopen & confirm scuttles ship and removes fleet
      container.querySelector('[data-fleet-disband]')!.click();
      modalLayer.querySelector('[data-fleet-disband-confirm]')!.click();
      expect(modalLayer.style.display).toBe('none');
      expect(sim.getFleetsForPlayer('player_1')).toHaveLength(0);
      expect(
        sim.getAllCombatShips().filter((s) => s.ownerId === 'player_1'),
      ).toHaveLength(0);

      hud.dispose();
    });
  });

  it('single-clicks left outliner planets and fleets without auto-focusing camera, while double-click, Focus buttons, and F hotkey focus explicitly', () => {
    const keyListeners = new Set<(e: KeyboardEvent) => void>();
    const prevDoc = (globalThis as { document?: unknown }).document;
    const prevWin = (globalThis as { window?: unknown }).window;
    const prevNow = Date.now;
    let fakeNowMs = 10000;
    Date.now = () => fakeNowMs;
    (globalThis as { document?: unknown }).document = {
      createElement: () => new FakeHudElement(),
    };
    (globalThis as { window?: unknown }).window = {
      innerWidth: 1440,
      setInterval: () => 1,
      clearInterval: () => {},
      addEventListener: (type: string, cb: (e: KeyboardEvent) => void) => {
        if (type === 'keydown') keyListeners.add(cb);
      },
      removeEventListener: (type: string, cb: (e: KeyboardEvent) => void) => {
        if (type === 'keydown') keyListeners.delete(cb);
      },
    };

    try {
      const adapter = new LocalSimAdapter('standard_tactical');
      const sim = adapter.simulation;
      const p1 = sim.getPlayerState('player_1');
      p1.ore = 2000;
      p1.crystal = 1000;

      expect(
        sim.submitCommand({
          type: 'CREATE_FLEET',
          playerId: 'player_1',
          name: 'Vanguard Fleet',
          rallySystemId: 'system_central_hub',
          rallyPosition: { x: 240, z: -120 },
          stance: 'aggressive',
          autoResupply: true,
        }).ok,
      ).toBe(true);
      const fleet = sim.getFleetsForPlayer('player_1')[0]!;

      expect(
        sim.submitCommand({
          type: 'BUILD_DEEP_SPACE_STRUCTURE',
          playerId: 'player_1',
          systemId: 'system_starter_1',
          position: { x: 500, z: 300 },
          structureId: 'logistics_hub',
        }).ok,
      ).toBe(true);
      const hub = sim.getDeepSpaceStructuresInSystem('system_starter_1')[0]!;

      const sceneManager = createFakeSceneManager(adapter);
      const callLog = (
        sceneManager as unknown as {
          callLog: {
            selectPlanet: (string | null)[];
            focusPlanet: string[];
            selectFleet: (string | null)[];
            focusFleet: string[];
            focusDeepSpace: string[];
            selectAndPinHarvester: (string | null)[];
          };
        }
      ).callLog;

      const container = new FakeHudElement();
      const hud = mountSystemHud(
        container as unknown as HTMLElement,
        sim.galaxy,
        sceneManager,
      );

      const leftOutliner = container.children.find(
        (c) => c.className === 'hud-left-outliner',
      )!;
      const bottomInspector = container.children.find(
        (c) => c.className === 'hud-bottom-inspector',
      )!;

      const activePlanets = sceneManager.getActiveSystem().planets;
      const homePlanet = activePlanets[0]!;
      const secondaryPlanet = activePlanets[1]!;

      // 1. Single-clicking a planet in the left outliner selects it WITHOUT focusing camera
      const secondaryBtn = leftOutliner
        .querySelectorAll('[data-planet-id]')
        .find((b) => b.dataset.planetId === secondaryPlanet.id)!;
      secondaryBtn.click();

      expect(callLog.selectPlanet).toEqual([secondaryPlanet.id]);
      expect(callLog.focusPlanet).toEqual([]);
      expect(sceneManager.getSelectedPlanetId()).toBe(secondaryPlanet.id);
      expect(readSubtreeHtml(bottomInspector)).toContain(secondaryPlanet.name);
      expect(readSubtreeHtml(bottomInspector)).toContain(`data-planet-focus="${secondaryPlanet.id}"`);

      // 2. Interleaved click (Planet -> Fleet -> Planet within 450ms) does NOT falsely double-click focus
      fakeNowMs += 150;
      const fleetBtn = leftOutliner
        .querySelectorAll('[data-select-fleet]')
        .find((b) => b.dataset.selectFleet === fleet.id)!;
      fleetBtn.click();

      expect(callLog.selectFleet).toEqual([fleet.id]);
      expect(callLog.focusFleet).toEqual([]);
      expect(sceneManager.getSelectedFleetId()).toBe(fleet.id);
      expect(readSubtreeHtml(bottomInspector)).toContain('data-inspector-kind="fleet"');

      // Remote fleet queueing works immediately after single-click without focusing camera
      const incDestroyerBtn = bottomInspector
        .querySelectorAll('[data-fleet-inc]')
        .find((b) => b.dataset.fleetInc === 'destroyer')!;
      incDestroyerBtn.click();
      expect(sim.getFleetById(fleet.id)?.desiredCounts.destroyer).toBe(1);
      expect(callLog.focusFleet).toEqual([]);

      fakeNowMs += 150;
      const secondaryBtnAfter = leftOutliner
        .querySelectorAll('[data-planet-id]')
        .find((b) => b.dataset.planetId === secondaryPlanet.id)!;
      secondaryBtnAfter.click();
      expect(callLog.focusPlanet).toEqual([]);
      expect(sceneManager.getSelectedPlanetId()).toBe(secondaryPlanet.id);

      // 3. Single-clicking Homeworld selects it and lets us remotely queue a Refinery without focusing camera
      fakeNowMs += 600;
      const homeBtn = leftOutliner
        .querySelectorAll('[data-planet-id]')
        .find((b) => b.dataset.planetId === homePlanet.id)!;
      homeBtn.click();
      expect(callLog.focusPlanet).toEqual([]);
      const slot2Btn = bottomInspector
        .querySelectorAll('[data-slot-index]')
        .find((b) => b.dataset.slotIndex === '2')!;
      slot2Btn.click();
      const buildRefineryBtn = bottomInspector
        .querySelectorAll('[data-build-struct]')
        .find((b) => b.dataset.buildStruct === 'refinery')!;
      buildRefineryBtn.click();
      expect(
        sim.getPlanetState(homePlanet.id).structures.some((s) => s.structureId === 'refinery'),
      ).toBe(true);
      expect(callLog.focusPlanet).toEqual([]);

      // 4. Rapid double-click on Planet in left outliner focuses camera (and native dblclick immediately after is deduped)
      fakeNowMs += 600;
      leftOutliner
        .querySelectorAll('[data-planet-id]')
        .find((b) => b.dataset.planetId === homePlanet.id)!
        .click();
      expect(callLog.focusPlanet).toEqual([]);
      fakeNowMs += 180;
      const homeBtnSecondClick = leftOutliner
        .querySelectorAll('[data-planet-id]')
        .find((b) => b.dataset.planetId === homePlanet.id)!;
      homeBtnSecondClick.click();
      homeBtnSecondClick.dblclick();
      expect(callLog.focusPlanet).toEqual([homePlanet.id]);

      // 5. Rapid double-click on Fleet in left outliner focuses camera
      fakeNowMs += 600;
      leftOutliner
        .querySelectorAll('[data-select-fleet]')
        .find((b) => b.dataset.selectFleet === fleet.id)!
        .click();
      expect(callLog.focusFleet).toEqual([]);
      fakeNowMs += 150;
      leftOutliner
        .querySelectorAll('[data-select-fleet]')
        .find((b) => b.dataset.selectFleet === fleet.id)!
        .click();
      expect(callLog.focusFleet).toEqual([fleet.id]);

      // 6. Dedicated Focus button in bottom inspector focuses Fleet and Planet
      const fleetFocusBtn = bottomInspector.querySelector('[data-fleet-focus]')!;
      fleetFocusBtn.click();
      expect(callLog.focusFleet).toEqual([fleet.id, fleet.id]);

      fakeNowMs += 600;
      leftOutliner
        .querySelectorAll('[data-planet-id]')
        .find((b) => b.dataset.planetId === secondaryPlanet.id)!
        .click();
      const planetFocusBtn = bottomInspector.querySelector('[data-planet-focus]')!;
      planetFocusBtn.click();
      expect(callLog.focusPlanet).toEqual([homePlanet.id, secondaryPlanet.id]);

      // 7. F hotkey focuses currently selected entity (Planet, Fleet, Deep Space) and ignores Ctrl+F or INPUT focus
      const fireKey = (event: Partial<KeyboardEvent>): void => {
        for (const listener of keyListeners) {
          listener({
            defaultPrevented: false,
            ctrlKey: false,
            metaKey: false,
            altKey: false,
            preventDefault: () => {},
            ...event,
          } as KeyboardEvent);
        }
      };

      // Planet selected -> F focuses planet
      fireKey({ key: 'f' });
      expect(callLog.focusPlanet).toEqual([
        homePlanet.id,
        secondaryPlanet.id,
        secondaryPlanet.id,
      ]);

      // Ctrl+F and typing inside an INPUT do NOT trigger camera focus
      fireKey({ key: 'f', ctrlKey: true });
      fireKey({ key: 'F', target: { tagName: 'INPUT' } as unknown as EventTarget });
      expect(callLog.focusPlanet).toHaveLength(3);

      // Fleet selected -> F focuses fleet
      sceneManager.selectFleet(fleet.id);
      fireKey({ key: 'F' });
      expect(callLog.focusFleet).toEqual([fleet.id, fleet.id, fleet.id]);

      // Deep-Space station selected -> F focuses deep-space station
      sceneManager.focusDeepSpaceStructure(hub.id);
      fireKey({ key: 'f' });
      expect(callLog.focusDeepSpace).toEqual([hub.id, hub.id]);

      hud.dispose();
    } finally {
      Date.now = prevNow;
      (globalThis as { document?: unknown }).document = prevDoc;
      (globalThis as { window?: unknown }).window = prevWin;
    }
  });

  it('keeps Guided Tutorial selection and target progression working without auto-focusing camera on outliner single-click', () => {
    runWithFakeDom(() => {
      const adapter = new LocalSimAdapter('tutorial');
      const sim = adapter.simulation;
      const sceneManager = createFakeSceneManager(adapter);
      const callLog = (
        sceneManager as unknown as {
          callLog: {
            selectPlanet: (string | null)[];
            focusPlanet: string[];
            selectFleet: (string | null)[];
            focusFleet: string[];
          };
        }
      ).callLog;

      const container = new FakeHudElement();
      const hud = mountSystemHud(
        container as unknown as HTMLElement,
        sim.galaxy,
        sceneManager,
      );

      const leftOutliner = container.children.find(
        (c) => c.className === 'hud-left-outliner',
      )!;
      const bottomInspector = container.children.find(
        (c) => c.className === 'hud-bottom-inspector',
      )!;
      const topRightSlot = container.children.find(
        (c) => c.className === 'hud-top-right-slot',
      )!;

      // Tutorial Step 1 is active
      expect(readSubtreeHtml(topRightSlot)).toContain('Build an Orbital Refinery');

      // Select secondary planet then single-click Homeworld from left outliner -> selects Homeworld without auto-focusing
      const homePlanetId = 'system_starter_1_homeworld';
      const secondaryPlanetId = sceneManager.getActiveSystem().planets[1]!.id;
      leftOutliner
        .querySelectorAll('[data-planet-id]')
        .find((b) => b.dataset.planetId === secondaryPlanetId)!
        .click();
      expect(sceneManager.getSelectedPlanetId()).toBe(secondaryPlanetId);

      leftOutliner
        .querySelectorAll('[data-planet-id]')
        .find((b) => b.dataset.planetId === homePlanetId)!
        .click();
      expect(sceneManager.getSelectedPlanetId()).toBe(homePlanetId);
      expect(callLog.focusPlanet).toEqual([]);

      // Build Refinery on Slot 2 remotely -> completes Step 1 once finished
      bottomInspector
        .querySelectorAll('[data-slot-index]')
        .find((b) => b.dataset.slotIndex === '2')!
        .click();
      bottomInspector
        .querySelectorAll('[data-build-struct]')
        .find((b) => b.dataset.buildStruct === 'refinery')!
        .click();
      expect(
        sim.getPlanetState(homePlanetId).structures.some((s) => s.structureId === 'refinery'),
      ).toBe(true);
      expect(callLog.focusPlanet).toEqual([]);

      hud.dispose();
    });
  });

  it('supports time speed keybinds (< / > and , / .), fleet selection hotkeys (1-9), and Shift+A attack mode', () => {
    const prevDoc = (globalThis as { document?: unknown }).document;
    const prevWin = (globalThis as { window?: unknown }).window;

    const keyListeners: Array<(e: KeyboardEvent) => void> = [];
    (globalThis as { document?: unknown }).document = {
      createElement: () => new FakeHudElement(),
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    (globalThis as { window?: unknown }).window = {
      setInterval: () => 1,
      clearInterval: () => {},
      addEventListener: (type: string, cb: (e: KeyboardEvent) => void) => {
        if (type === 'keydown') {
          keyListeners.push(cb);
        }
      },
      removeEventListener: (type: string, cb: (e: KeyboardEvent) => void) => {
        if (type === 'keydown') {
          const idx = keyListeners.indexOf(cb);
          if (idx >= 0) {
            keyListeners.splice(idx, 1);
          }
        }
      },
    };

    try {
      const adapter = new LocalSimAdapter('standard_tactical');
      const sim = adapter.simulation;
      const sysId = sim.galaxy.systems[0]!.id;
      expect(
        adapter.submitPlayerCommand({
          type: 'CREATE_FLEET',
          playerId: 'player_1',
          rallySystemId: sysId,
          rallyPosition: { x: 200, z: 0 },
          stance: 'aggressive',
          autoResupply: true,
        }).ok,
      ).toBe(true);
      expect(
        adapter.submitPlayerCommand({
          type: 'CREATE_FLEET',
          playerId: 'player_1',
          rallySystemId: sysId,
          rallyPosition: { x: -200, z: 0 },
          stance: 'aggressive',
          autoResupply: true,
        }).ok,
      ).toBe(true);
      const fleets = sim.getFleetsForPlayer('player_1');
      expect(fleets).toHaveLength(2);
      const fleet1 = fleets[0]!;
      const fleet2 = fleets[1]!;

      const sceneManager = createFakeSceneManager(adapter);
      const callLog = (
        sceneManager as unknown as {
          callLog: {
            selectFleet: (string | null)[];
            focusFleet: string[];
            startFleetAttackPlacement: string[];
          };
        }
      ).callLog;

      let appStateKind: 'in_match' | 'pause_menu' = 'in_match';
      const container = new FakeHudElement();
      const hud = mountSystemHud(
        container as unknown as HTMLElement,
        sim.galaxy,
        sceneManager,
        undefined,
        {
          getAppState: () =>
            ({ kind: appStateKind }) as unknown as ReturnType<
              NonNullable<NonNullable<Parameters<typeof mountSystemHud>[4]>['getAppState']>
            >,
        },
      );

      const fireKey = (event: Partial<KeyboardEvent>): void => {
        for (const listener of keyListeners) {
          listener({
            defaultPrevented: false,
            ctrlKey: false,
            metaKey: false,
            altKey: false,
            shiftKey: false,
            preventDefault: () => {},
            ...event,
          } as KeyboardEvent);
        }
      };

      // 1. Time speed keybinds: . / > step up, , / < step down, clamped to [1, 2, 4]
      expect(adapter.simSpeedMultiplier).toBe(1);
      fireKey({ key: '.' });
      expect(adapter.simSpeedMultiplier).toBe(2);
      fireKey({ key: '>', shiftKey: true });
      expect(adapter.simSpeedMultiplier).toBe(4);
      fireKey({ key: '.' });
      expect(adapter.simSpeedMultiplier).toBe(4);
      fireKey({ key: ',' });
      expect(adapter.simSpeedMultiplier).toBe(2);
      fireKey({ key: '<', shiftKey: true });
      expect(adapter.simSpeedMultiplier).toBe(1);
      fireKey({ key: ',' });
      expect(adapter.simSpeedMultiplier).toBe(1);

      // Modifiers, editable inputs, and non-in_match ignore speed keybinds
      fireKey({ key: '.', ctrlKey: true });
      fireKey({ key: '.', target: { tagName: 'INPUT' } as unknown as EventTarget });
      appStateKind = 'pause_menu';
      fireKey({ key: '.' });
      expect(adapter.simSpeedMultiplier).toBe(1);
      appStateKind = 'in_match';

      // 2. Fleet selection hotkeys 1-9 select fleet without moving camera
      fireKey({ key: '2' });
      expect(sceneManager.getSelectedFleetId()).toBe(fleet2.id);
      expect(callLog.selectFleet).toEqual([fleet2.id]);
      expect(callLog.focusFleet).toEqual([]);

      fireKey({ key: '1' });
      expect(sceneManager.getSelectedFleetId()).toBe(fleet1.id);
      expect(callLog.selectFleet).toEqual([fleet2.id, fleet1.id]);
      expect(callLog.focusFleet).toEqual([]);

      // Out-of-range index or modifiers do not change selection
      fireKey({ key: '9' });
      fireKey({ key: '2', ctrlKey: true });
      fireKey({ key: '2', target: { tagName: 'TEXTAREA' } as unknown as EventTarget });
      expect(sceneManager.getSelectedFleetId()).toBe(fleet1.id);

      // 3. Shift+A enters Attack targeting mode for selected fleet; plain 'a' does not
      fireKey({ key: 'a', shiftKey: false });
      expect(callLog.startFleetAttackPlacement).toEqual([]);
      expect(sceneManager.getPendingFleetOrder()).toBeNull();

      fireKey({ key: 'A', shiftKey: true });
      expect(callLog.startFleetAttackPlacement).toEqual([fleet1.id]);
      expect(sceneManager.getPendingFleetOrder()?.mode).toBe('fleet_attack');

      const bottomInspector = container.children.find(
        (c) => c.className === 'hud-bottom-inspector',
      )!;
      const inspectorHtml = readSubtreeHtml(bottomInspector);
      expect(inspectorHtml).toContain(`data-fleet-attack="${fleet1.id}"`);
      expect(inspectorHtml).toContain('Attack Target...');
      expect(inspectorHtml).toContain('Shift+A');

      // Clicking Attack (Shift+A) button in inspector also triggers startFleetAttackPlacement
      sceneManager.cancelFleetOrderPlacement();
      sceneManager.selectFleet(fleet2.id);
      const attackBtn = bottomInspector
        .querySelectorAll('[data-fleet-attack]')
        .find((b) => b.dataset.fleetAttack === fleet2.id)!;
      attackBtn.click();
      expect(callLog.startFleetAttackPlacement).toEqual([fleet1.id, fleet2.id]);
      expect(sceneManager.getPendingFleetOrder()?.mode).toBe('fleet_attack');

      hud.dispose();
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
      (globalThis as { window?: unknown }).window = prevWin;
    }
  });
});
