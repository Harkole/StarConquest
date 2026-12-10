# StarConquest

[![StarConquest CI/CD](https://github.com/Harkole/StarConquest/actions/workflows/node.js.yml/badge.svg?branch=main)](https://github.com/Harkole/StarConquest/actions/workflows/node.js.yml)

Play the latest build: [Star Conquest Latest](https://harkole.github.io/StarConquest/)

> **Blueprint & Source of Truth**: This document is the canonical design and technical blueprint for **StarConquest**. Every gameplay system, balance rule, visual standard, and architectural decision is recorded here and must be kept up to date as the project evolves. All 3D ship and orbital platform art decisions, reference sheets, and modeling rules are held in [docs/artstyle.md](./docs/artstyle.md) and must be used whenever generating or updating 3D models.

**StarConquest** is a browser-based, 4-player real-time strategy (RTS) game set in deep space. Presented in a **2.5D/3D space view with an orbital camera**, it combines **macro-focused tug-of-war fleet command** with **orbital base management**, **spatial tower defence**, and a **5-class Rock-Paper-Scissors (RPS) combat loop**.

Rather than relying on high-APM individual unit micro, players focus on grand strategy: securing asymmetric resource lines, customizing planetary orbital rings, fortifying wormhole choke points, configuring production queues, and setting fleet rally points and patrol routes.

---

## 1. Core Gameplay Pillars

1. **Macro-Focused Tug-of-War RTS**: Players command fleets via rally points, patrol routes, and automated engagement stances rather than twitch micro-management.
2. **Orbital Ring Base Building**: Planets have a fixed number of orbital slots based on their size. Every slot matters—forcing meaningful trade-offs between economy, ship production, tech specialization, and planetary defense.
3. **Depleting Starter Belts & Forced Expansion**: All 4 starter systems begin with an identical, fair **Ore-heavy / Crystal-scarce** resource profile and finite tiered reserves whose inner Homeworld ring runs dry quickly, compelling players to expand into the contested **Central Nexus** (where enriched high-yield deposits await).
4. **Tactical Choke-Point Fortification**: Wormholes are open spatial corridors. Players project power around them using fragile Logistics Hubs that enable forward Defence Towers and Fighter operations.
5. **Tactical Rock-Paper-Scissors Combat**: Five distinct combat ship classes interact through a directional counter-matrix driven by weapon tracking, shields vs. hull mechanics, and fleet screening.

---

## 2. Galaxy Topology & Star Systems

A match supports up to **4 players** across **5 star systems** arranged in a hub-and-spoke layout:

```mermaid
flowchart TD
    P1["Player 1 System<br/>(1 Large Homeworld + Small/Med Planets)"] <-->|Open Wormhole| HUB
    P2["Player 2 System<br/>(1 Large Homeworld + Small/Med Planets)"] <-->|Open Wormhole| HUB
    HUB["Central Neutral System<br/>(1 Super-Earth + Rich Asteroid Belts + Small/Med Planets)"]
    HUB <-->|Open Wormhole| P3["Player 3 System<br/>(1 Large Homeworld + Small/Med Planets)"]
    HUB <-->|Open Wormhole| P4["Player 4 System<br/>(1 Large Homeworld + Small/Med Planets)"]
```

### System Rules
* **Starter Systems (x4 — Identical Balanced Ore-Heavy / Crystal-Scarce Start)**:
  * Each player begins in a unique outer system containing a guaranteed **Large Homeworld** (10 orbital slots) and secondary **Small** (6 slots) and **Medium** (8 slots) planets.
  * Every starter system has the **exact same resource profile (`6,960` base Ore and `1,160` base Crystal — `6:1` Ore-to-Crystal ratio)** so all 4 players have an identical, fair start:
    * **Inner Homeworld Belt (`r ~ 420`)**: Fast-access early vein (`1,920` Ore and only `320` Crystal) that depletes within the first few minutes, forcing Harvesters away from the safety of the Homeworld C&C.
    * **Mid-System & Outer Pockets (`r ~ 1,120–1,620`)**: Mid-game reserves (`5,040` Ore and `840` Crystal) near the outer perimeter that also deplete as the game progresses.
    * Because **Crystals are strictly scarce in starter systems** (`1,160` total base Crystal), players can always build basic Ore-based defences and raiders at home, but **must venture outside their starter system** once local Crystals (or Ore) run dry to fund mid/late-game capital fleets (**Cruisers, Carriers, Dreadnoughts**) and **Hull Breaker Towers**.
* **Central Neutral System (x1 — Enriched High-Yield Hub)**:
  * A resource-rich contested hub anchored by a single **Super-Earth** (12 orbital slots) alongside secondary Small/Medium planets and massive, balanced asteroid belts (`22,800` base Ore and `22,800` base Crystal).
  * **Enriched High-Purity Deposits (`1.6x` Extraction Speed)**: Asteroid and Crystal clusters in the Central Nexus extract **`1.6x` faster** (`~7.8s` to fill a 40-unit Harvester cargo bay instead of `12.5s` in starter systems).
  * Always generates **4 wormholes**—one leading to each of the 4 player starter systems, even in matches with fewer than 4 human/AI players (allowing flanking or expansion into empty starter systems).
* **Wormholes & System Scale**:
  * Wormholes are **open spatial choke points** located on the outer perimeter of each star system (`1,850–2,050` units from the central planet), while secondary planets orbit `850–1,250+` units away in separate quadrants.
  * This wide spatial separation (`> 5x` structure sensor and weapon ranges) prevents instant firefights upon wormhole transit, gives fleets room to maneuver, and creates dark outer-rim corridors where **Harvesters and raiders can sneak past enemy sensor bubbles** to mine off-axis outer asteroid pockets without being detected.
  * Because any unit can transit freely, wormhole mouths are the primary flashpoints for forward **Logistics Hubs** and **Defence Towers**.

---

## 3. Economy & Resource Harvesting

### Resources
Resources are mined from asteroid belts scattered randomly throughout each star system:
* **Ore**: The foundational industrial resource. Primarily used for basic ship hulls (Fighters, Destroyers, Harvesters), basic orbital structures, and defensive towers.
* **Crystals**: The high-tech resource. Required for advanced capital ships (Cruisers, Carriers, Dreadnoughts), shield systems, heavy weaponry, and specialization modules.

### Refineries & Harvesters
* **Automated Harvesting**: Constructing a **Refinery** (or using the starting Command & Control's built-in drop-off) automatically provides **1 free Harvester**, with the option to queue additional Harvesters (`9s` build time, sequential 1-at-a-time queue capped at `5` orders; resources deducted upfront and refunded immediately if cancelled).
* **Mining Loop, Speeds & Single-Rock Lock**:
  * **Outward vs. Laden Speed**: Harvesters travel at `41.3 u/s` when empty (`-25%` from base cruise) and slow to `27.6 u/s` when full (`-50%` from base cruise), making laden Harvesters prime targets for raiders.
  * **12.5-Second Standard vs. 7.8-Second Enriched Extraction**: Each Harvester holds `40` Ore or Crystals per mining session. In starter systems (`1.0x` Standard Yield), extraction takes `12.5 seconds` (`3.2 u/s`); in the Central Nexus (`1.6x` Enriched Yield), high-purity deposits fill the 40-unit bay in **`~7.8 seconds`** (`5.12 u/s`). During extraction, the Harvester locks onto a **single specific Ore asteroid or Crystal cluster**, drifts alongside that rock as the belt rotates, and keeps its mining laser locked onto that rock's center.
  * **Visual Belt Depletion & Automatic Wormhole Expansion**: As a deposit's reserves are mined down, its 3D asteroid/crystal cluster visually shrinks and disappears completely when exhausted. Harvesters naturally deplete the nearby Inner Homeworld Belt (`r ~ 420`) first, then push out to the Mid/Outer pockets (`r ~ 1,120–1,620`), and **automatically transit the wormhole into the Central Nexus** once their starter system runs out of their target resource.
  * **Selection & Camera Pin**: Clicking a Harvester (or Planet) in 3D space—or an assigned Harvester chip in the inspector—pins the camera to follow it and displays its target resource and live cargo progress (`x / 40`); panning manually with the mouse or `WASD` breaks the camera pin. Single-clicking a Planet or Fleet in the Left Outliner selects it for remote management without moving the camera.
  * **Home Platform & Unload Rates**: Every Harvester docks directly at its originating **Refinery** (`10` units/sec unload) or **Command & Control** (`4` units/sec unload) orbital platform.
  * **Platform Docking Capacity (Queueing)**: A **Refinery** can unload **`2` Harvester frigates simultaneously** (`20/s` max) in Standard Tactical / Grand Conquest (**`4`** concurrent docks, `40/s` max in **Blitz Skirmish**), while a **Command & Control** is capped at **`1` concurrent Harvester dock** in Standard Tactical / Grand Conquest (`2` in **Blitz Skirmish**). Additional arriving Harvesters wait in a holding queue until a docking pad clears, making Refineries essential for scaling income.
  * **Platform Mining Focus**: Players can set each Refinery or C&C platform's mining target to **`Auto`**, **`Ore Only`**, or **`Crystal Only`**, directing all Harvesters assigned to that platform to focus on the needed resource.
  * **Fallback on Platform Destruction**: If a Harvester's assigned home platform is destroyed, it automatically reassigns to the closest friendly Refinery or C&C platform at the time of loss.
  * **C&C Emergency Harvester Recovery**: To prevent an unrecoverable soft-lock if all Harvesters are destroyed while bankrupt, a player's **Command & Control** automatically fabricates **1 free emergency Harvester** after `25 seconds` whenever the player has `0` live Harvesters, `0` Harvesters queued, and cannot afford the `100 Ore / 20 Crystal` Harvester cost (progress resets if a Harvester is gained, queued, or becomes affordable).
* **The Central Super-Earth Advantage**:
  * Mining in the Central Neutral System without a local base forces Harvesters to transit back through wormholes to their home system—making them slow and vulnerable to enemy raids.
  * Capturing the central **Super-Earth** (or a neutral secondary planet) and constructing a local **Refinery** allows Harvesters to process resources locally in the central hub, massively accelerating income.

---

## 4. Planetary Orbital Rings & Structures

Structures are built in a visible **orbital ring** around planets. Each planet class supports a maximum number of orbital slots:

| Planet Class | Orbital Slots | Typical Location |
| :--- | :---: | :--- |
| **Small Planet** | **6 Slots** | Secondary planets in starter & central systems *(deterministic layout; future randomization planned)* |
| **Medium Planet** | **8 Slots** | Secondary planets in starter & central systems *(deterministic layout; future randomization planned)* |
| **Large Planet** | **10 Slots** | Guaranteed starting Homeworld for each player |
| **Super-Earth** | **12 Slots** | Unique centerpiece of the Central Neutral System |

### Orbital Structure Types

| Structure | Slot Cost | Role & Mechanics |
| :--- | :---: | :--- |
| **Command & Control (C&C)** | **2 Slots** | **Unique Homeworld headquarters.** Massive HP pool, built-in basic resource drop-off, base Fleet Supply, and limited Point Defence turrets. **If a player's C&C is destroyed, they are defeated.** |
| **Planetary Outpost / Hub** | **1 Slot** | Required first structure to claim an unowned secondary planet (Small, Medium, or Super-Earth) and unlock its remaining orbital slots. |
| **Orbital Dockyard (Shipyard)** | **2 Slots** | Dual-bay dry-dock (`2` parallel slipways) that automatically constructs and resupplies ships for active **Fleet Composition Templates** (with a per-Dockyard `Fleet Building` enable/pause toggle in the HUD). Unlocks Cruisers (`1` Tech Module), Carriers (`2`), and Dreadnoughts (`2`). |
| **Refinery** | **1 Slot** | Local drop-off and processing center for Ore and Crystals. Spawns 1 free Harvester on completion and can queue additional Harvesters. |
| **Tech / Specialization Module** | **1 Slot** | Orbital expansion modules that unlock advanced ship hulls (Cruisers, Carriers, Dreadnoughts), increase **Fleet Supply**, or grant doctrine bonuses (e.g., enhanced fighter bays, heavy siege calibration, shield boosters). |
| **Heavy Defense Platform / Shield** | **2 Slots** | Fortifies the planet's orbital ring with heavy batteries (`65` Heavy DPS + `45` PD DPS) and **3 remote-controlled perimeter sentry turrets** rendered around the far sides of the planet (in simulation, full platform DPS currently fires from the main platform position without planetary LOS occlusion; destroying the main platform destroys its remote sentry turrets). |

* **Cancel & Decommission (`CANCEL_ORBITAL_STRUCTURE` / `DECOMMISSION_ORBITAL_STRUCTURE`)**: Selecting an under-construction orbital platform in the HUD allows cancelling construction for a **`100%` resource refund** and immediate slot release. Selecting a completed orbital platform (except **Command & Control**, or a planet's sole **Planetary Outpost** while other platforms remain on that planet) allows decommissioning it to reclaim orbital slots, refund any active ship queue orders, reassign Harvesters, and recover **`50%` salvage** resources.

---

## 5. Deep-Space Logistics & Tower Defence

Outside of planetary rings, players cannot build structures freely in open space. Instead, they must project an operational tether using **Logistics Hubs**.

### Logistics Hubs
* **Role**: Forward deep-space support stations placed near wormholes, asteroid belts, or staging zones.
* **3D Click-to-Place Deployment (`BUILD_DEEP_SPACE_STRUCTURE`)**: Selecting **+ Place Logistics Hub** in the HUD enters interactive 3D placement mode, projecting a holographic wireframe preview of the **Atlas Logistics Hub** and its `180`-unit operational radius ring onto the star system's orbital plane (`y = 0`). Clicking any valid deep-space coordinate (clear of planetary orbital rings and other installations) deducts `250 Ore / 100 Crystal` and begins its `20s` construction.
* **Attributes**: Moderate resource cost, low hull/shield durability, and a generous **Build & Operational Radius (`180` units)**.
* **Functions**:
  1. **Tower Construction Radius**: Enables the placement of Defence Towers within its radius.
  2. **Fighter Operations**: Acts as a forward carrier base, allowing short-range **Fighters** to operate and refuel in the area.
  3. **Fleet Logistics**: Increases the player's **Fleet Supply cap** and provides slow out-of-combat hull repair to nearby friendly ships.
* **Tactical Counterplay**: Because Logistics Hubs have low durability compared to planetary bases, an attacker can either batter through the defensive towers with siege ships or snipe the Logistics Hub to disable/strand the surrounding defences and fighters.

### Defence Towers
Must be constructed within the radius of a friendly Logistics Hub:
* **Point Defence (PD) Tower**:
  * **High tracking, rapid fire, low alpha damage.**
  * Excels at shredding **Fighters** and fast **Destroyers**, and steadily chipping away at light shields.
* **Hull Breaker Tower**:
  * **Very low tracking, slow reload, massive alpha strike.**
  * Designed to punish slow-moving capital ships (**Dreadnoughts**, **Carriers**, **Cruisers**), dealing devastating structural damage once their shields are stripped.

---

## 6. Combat Mechanics & Ship Classes

### Shields vs. Hull System
* **Shields** are present only on **Cruisers, Carriers, Dreadnoughts, and Orbital Structures**. Shields absorb incoming damage and regenerate over time when out of combat.
* **Hull** is the permanent structural health of every unit and building. **Fighters and Destroyers are Hull-only**, relying on speed, small profiles, and evasion rather than shields.
* **Shield Breaking vs. Hull Breaking**:
  * **Fighters** are specialized **Shield Breakers**, dealing heavy bonus damage against shields.
  * Once a capital ship's shields collapse, heavy anti-ship weapons and **Hull Breaker Towers** tear through its underlying Hull.

### The 5-Class Combat Matrix

```mermaid
flowchart LR
    F["Fighters<br/>(Fast / Shield Breakers)"] -->|Swarm & Strip Shields| DN["Dreadnoughts<br/>(Slow Siege Capitals)"]
    CA["Carriers<br/>(Long-Range Fighter Projection)"] -->|Launch Fighter Wings| DN
    DN -->|Heavy Alpha Crushes| CR["Cruisers<br/>(Balanced / Anti-Fighter PD)"]
    DN -->|Heavy Alpha Crushes| DD["Destroyers<br/>(Fast Hunters / Flankers)"]
    CR -->|PD Shreds| F
    CR -->|Out-Brawls| DD
    DD -->|Flanks & Snipes| CA
    DD -->|Secondary PD & Wolfpacks| F
```

| Ship Class | Defences | Speed | Weapons & Tracking | Tactical Role & Matchups |
| :--- | :--- | :--- | :--- | :--- |
| **Fighters** | Hull Only *(Extremely Fragile)* | Very Fast | Light Shield-Breaker Blasters *(High Tracking)* | **Shield Breakers & Screens.** Require a **Logistics Hub** or **Carrier** to operate. Swarm and defeat **Dreadnoughts** via "death by a thousand cuts" (evading slow heavy turrets while stripping shields). Shredded by **Cruiser/Destroyer Point Defence**. **Fighter-vs-Fighter** dogfights include controlled evasion/crit randomness ("pilot skill/luck") so clashes aren't purely deterministic. |
| **Destroyers** | Hull Only *(Fragile)* | Fast | Medium Cannons + Light Point Defence | **Fast Hunters & Raiders.** Built to rush past frontlines to hunt **Carriers**, harass Harvesters, and flank isolated **Cruisers**. Secondary PD helps clear **Fighters**. Crushed by **Dreadnought** heavy salvos and out-brawled head-on by massed **Cruisers**. |
| **Cruisers** | Shields + Medium Hull | Medium | Heavy Point Defence Arrays + Moderate Heavy Weapons | **Fleet Backbone & Anti-Air Screen.** The premier screen against **Fighters** and **Carrier** wings, while strong enough to defeat **Destroyers** in standard engagements. Lacks the heavy firepower to trade against **Dreadnoughts** or break heavily fortified bases alone. |
| **Carriers** | Shields + Heavy Hull | Slow | Fighter Hangar Bays *(Minimal Direct Weapons)* | **Mobile Airbase & Standoff Support.** Operates, launches, and replenishes **Fighter** squadrons anywhere on the map without needing a Logistics Hub. Counters **Dreadnoughts** from afar, but is vulnerable if fast **Destroyers** close the gap or if **Cruisers** neutralize its Fighter wings. |
| **Dreadnoughts** | Heavy Shields + Massive Hull | Very Slow | Capital Siege Batteries *(Very Low Tracking, High Alpha)* | **Linebreaker & Base Siege.** Devastates **Cruisers**, **Destroyers**, **Logistics Hubs**, **Defence Towers**, and **Command & Control** stations. Helpless when swarmed by uncontested **Fighters** (which strip its shields and evade its guns), leaving it exposed to **Hull Breakers**. |

### Fleet Management, Distributed Production & Command
* **Fleet-First Organization (No Single-Ship Micro)**: Players create and manage named **Fleets** rather than commanding individual hulls. Clicking any ship belonging to a fleet selects the **entire fleet**, and all Move, Attack, and Patrol orders apply fleet-wide. Players can also **split** ships off into a new fleet, **merge** two fleets via the target fleet picker modal, or **disband** a fleet (cancelling queued replacements for a `100%` refund and—after confirmation when live ships exist—scuttling live ships to immediately reclaim Fleet Supply and recover **`50%` Ore/Crystal salvage**).
* **Fleet Composition Templates & Distributed Dockyard Production**:
  * For each fleet, the player configures a desired **Fleet Composition Template** across the 4 shipyard-built hull classes (**Destroyer**, **Cruiser**, **Carrier**, **Dreadnought**).
  * **Fighters** are **not** manually added to Fleet Templates; they are auto-built and launched automatically by **Fleet Carriers** and **Atlas Logistics Hubs** at no manual queue micro.
  * Any available completed **Orbital Dockyards** (building up to 2 ships in parallel across their twin dry-dock slipways) automatically pull and build missing hulls for active fleets, prioritizing **smaller ships first** (`Destroyer → Cruiser → Carrier → Dreadnought`), governed by Ore, Crystal, Tech tier, and **Fleet Supply Cap**.
* **Rally Point & Auto-Resupply (`ON` / `OFF`)**:
  * Creating a fleet sets its initial **Rally Point** where newly constructed ships fly to form up.
  * Each fleet has an **Auto-Resupply** toggle (`ON` / `OFF`). When `ON`, whenever a ship in the fleet is destroyed, the nearest available Orbital Dockyard automatically builds a replacement and dispatches it straight to the **fleet's live current position** (or to its Rally Point if the fleet is currently empty).
* **Formation Cruise & Combat Breakaway**:
  * While cruising across a system or transiting a wormhole, ships in a fleet **match the speed of the slowest hull** so the formation arrives together. Once entering combat range, ships **break formation to individual hull speeds** so fast Destroyers can flank while heavy capitals hold the line.
* **Fleet Orders & Three Engagement Stances**:
  * Players direct selected fleets with right-click **Move**, right-click **Attack** (`ORDER_FLEET_ATTACK` on hostile combat ships, orbital platforms, deep-space structures, and Harvesters), **`Attack (Shift+A)`** targeting mode (Left-click a hostile to attack or empty space to Attack-Move), **Patrol Routes** (multi-waypoint loops, including across wormholes), and **Flee** retreat orders, paired with three clear **Fleet Stances**:
    1. **Aggressive**: Chases and engages any **visible** hostile ships anywhere in the **current star system** (ships will not engage hostiles outside friendly sensor rings in `sensor_range` Fog of War, and never chase unprompted through wormholes), then returns to its last ordered position / rally point once hostiles are cleared.
    2. **Hold the Line**: Holds its current position and engages any **visible** hostile that enters weapons range without moving to pursue.
    3. **Passive**: Neither moves to engage nor fires at hostiles.

---

## 7. Match Modes, Pre-Match Lobby & AI Opponents

Through the **Main Menu** (3×2 action grid: `Guided Tutorial`, `Start Single Player`, `Host Online Room`, `Join Online Room`, `Battle Simulator`, and GitHub Issues `Feedback`) and pre-match setup screens (`src/client/ui/menuController.ts`, with P2P room and KOTH helpers in `src/client/ui/lobbyController.ts`), players can launch the **Guided Tutorial** or **Battle Simulator** directly, configure Single Player Skirmish (enforcing one exclusive Human slot that swaps the previous Human sector to an AI Bot), or host/join a 4-player online room (**dedicated-server WebSocket room** when `VITE_MULTIPLAYER_SERVER_URL` is set at build time, otherwise WebRTC P2P) across four presets defined in `src/shared/config/presets.ts`, assign slots to **Human**, **AI Bot** (`Cadet`, `Standard`, or `Admiral` profiles in `src/shared/config/aiProfiles.ts`), or **Empty Sector** (whose starter system and wormhole remain open with an unclaimed 10-slot Large Homeworld colonizable via a 1-slot `Planetary Outpost`), and manage active matches via the **`PauseMenu`** (`Menu (Esc)` / `Escape`, pausing local single-player ticks while keeping online multiplayer running) and centered **`MatchOutcome`** (`VICTORY` / `DEFEAT` with `Rematch` and `Return to Main Menu`) overlays (`src/client/ui/matchOverlaysView.ts`):

1. **Guided Tutorial (10–15 Minutes)**
   * **Setup**: 1 Human (`player_1`) vs. 1 `Cadet` AI (`player_2`) with 2 Empty Sectors (`player_3`, `player_4`). The `Cadet` AI stays defensive in its home system until the player attacks or invades.
   * **Economy**: Accelerated starter resources (`900` Ore / `450` Crystal), `1.5x` harvesting rate, `1.0x` asteroid reserves, and expanded concurrent Harvester docking (`2` C&C / `3` Refinery).
   * **Visibility**: Open System Visibility (`open_occupied_systems`).
   * **Interactive Coach (`src/client/ui/tutorialController.ts` & `src/shared/sim/tutorialSteps.ts`)**: Walks new commanders through 8 interactive steps with live HUD target highlighting (`Build an Orbital Refinery`, `Scale Harvesters & Economy`, `Build an Orbital Dockyard`, `Create a Fleet & Queue Destroyers`, `Unlock & Queue Cruisers`, `Assemble Your Battle Fleet`, `Cross the Wormhole`, and `Destroy the Cadet AI Base`). When a step's required orbital structure (`Refinery`, `Orbital Dockyard`, or `Tech Module`) is already under construction, the coach updates its prompt to in-progress guidance and flashes the active construction timer (`[data-hud-field="struct-status"]`, or the building slot pill / planet / system if viewing elsewhere) instead of prompting to start a duplicate build.
   * **Victory Condition**: **Last Command & Control Standing**.
2. **Blitz Skirmish (15–30 Minutes)**
   * **Economy**: Higher starting resources (`800` Ore / `400` Crystal), `1.6x` accelerated harvesting and platform unload rate, and expanded concurrent Harvester docking (`2` C&C / `4` Refinery).
   * **Visibility**: **Open System Visibility** (`open_occupied_systems` — full vision in systems where you own a unit or structure; unvisited systems remain unexplored, and previously visited systems retain ghosted last-known-intel snapshots).
   * **Victory Condition**: **Last Command & Control Standing**.
3. **Standard Tactical (20–40 Minutes)**
   * **Economy**: Standard starting resources (`500` Ore / `250` Crystal), `1.0x` harvesting rate, `1.25x` asteroid reserves, and standard docking (`1` C&C / `2` Refinery).
   * **Visibility**: **Sensor-Range Fog of War** (`sensor_range` — live visibility limited to the radar radius of friendly units, orbital structures, and Logistics Hubs, with ghosted last-known-intel snapshots for previously observed structures and belt reserves).
   * **Victory Condition**: **Last Command & Control Standing**.
4. **Grand Conquest (45+ Minutes)**
   * **Economy**: Full strategic economy with `2.0x` asteroid reserves (`500` Ore / `250` Crystal start, `1.0x` harvest rate).
   * **Visibility**: **Sensor-Range Fog of War** (`sensor_range` with ghosted last-known-intel snapshots).
   * **Victory Conditions**:
     * **Last Command & Control Standing**, OR
     * **King of the Hill** (`centralSuperEarthKingOfTheHillSeconds: 600` in `presets.ts` and `reduceMatchOutcomeTick` in `gameSimulation.ts`): Capture the Central Neutral System's **Super-Earth** with a completed orbital structure and hold it uncontested (`> 320u` from hostile combat ships) for 10 minutes (`600s`; timer pauses while contested and resets if all structures on Super-Earth are destroyed).

---

## 8. Visual Direction & Space Atmosphere

A core goal of **StarConquest** is delivering rich, atmospheric 2.5D/3D space visuals directly in the browser using **Three.js**, **custom GLSL shaders**, and **Selective HDR Bloom (`postprocessing`)**:

1. **Deep Space & Procedural Nebulae**:
   * Each of the 5 star systems features a distinct color palette and lighting mood (e.g., cyan/magenta emission nebula, golden dust expanse, crimson rift).
   * Backgrounds combine **multi-layered procedural FBM (Fractional Brownian Motion) noise shaders**, volumetric-style nebula billboards, and multi-depth parallax starfields.
2. **Multi-Layered Living Planets**:
   * **Terran / Earth & Super-Earth Worlds**:
     * **Surface Layer**: Custom PBR/GLSL shader with distinct continents, relief/normal mapping, and specular ocean reflections that catch the system's star light.
     * **Habitation & Cityscapes**: Inhabited worlds with orbital platforms (such as starter Homeworlds) render textured grey urban cityscapes on the sunlit side that transition seamlessly into glowing warm-amber city lights as they rotate onto the night side. Unclaimed worlds with no orbital platforms (such as the Central Nexus Super-Earth before a Planetary Outpost is built) remain uninhabited wilderness with no cities until claimed.
     * **Drifting Cloud Layer**: A secondary, slightly larger transparent sphere rotating at an independent speed with cloud coverage and subtle shadow projection onto the surface below.
     * **Atmospheric Halo**: An outer Fresnel rim-lighting shader shell giving the planet horizon a realistic atmospheric scatter (azure blue for Earth/Super-Earth worlds).
   * **Rock / Volcanic / Lava Worlds**:
     * **Surface Layer**: Rugged, cratered dark basalt rock with normal/roughness detail.
     * **Animated Magma Fissures**: Emissive procedural lava cracks and caldera pools that slowly pulse and flow using UV/noise distortion, glowing brightly through the HDR bloom pass.
     * **Scorched Atmosphere**: Warm orange/ember Fresnel rim haze.
3. **Orbital Rings, Wormholes & Combat VFX**:
   * **Orbital Rings**: Sleek orbital ring tracks around every planet (`src/client/renderer/planetFactory.ts`) with visible slot nodes (`6`, `8`, `10`, or `12` slots) on empty slots where stations can be constructed. Once a 1-slot or 2-slot platform occupies a slot (such as the 2-slot Command & Control flagship station on starter Homeworlds), its blue orbital build slot marker is automatically hidden so only genuinely free slots remain visible.
   * **Wormholes (DS9-Style Proximity Opening Event)**: Wormholes (`src/client/shaders/wormholeShader.ts` & `src/client/renderer/spaceEnvironmentFactory.ts`) rest as a compact, shimmering subspace anomaly marker when idle. When a ship approaches within proximity (`240` units—or when triggered from the HUD for inspection), the wormhole erupts with a Deep Space 9-inspired gravimetric cross-flare and shockwave ring before unfurling into a 3D depth-displaced swirling cloud funnel and luminous tunnel throat.
   * **Selective HDR Bloom & Instancing**: HDR bloom illuminates ship engine trails, weapon salvos (rapid Point Defence tracers vs. heavy Hull Breaker plasma/rail shots), shield impact ripples, and planetary lava. Asteroid belts (`src/client/renderer/spaceEnvironmentFactory.ts`) use `THREE.InstancedMesh` to sustain 60 FPS (combat ships and VFX use grouped/pooled Three.js meshes).
4. **Orbital Camera & Sector Navigation (`src/client/renderer/orbitalCamera.ts`, `src/client/renderer/systemSceneManager.ts` & `src/client/ui/systemHud.ts`)**:
   * **Pan**: Left-drag, middle-drag, or `WASD` / Arrow keys across the star system plane.
   * **Orbit & Tilt**: Right-drag to rotate azimuth and polar viewing angles.
   * **Zoom & Target Focus**: Mouse wheel zooms smoothly from system-wide tactical overview down to close-up planetary surface/cloud inspection. Single-clicking a **Planet** or **Fleet** in the Left Outliner—or pressing **`1`–`9`** for the first 9 fleets (badged `[1]`–`[9]` in the outliner)—selects it in the bottom Contextual Inspector for remote queueing/management **without moving the camera** (or switching star systems for remote fleets). Camera focus is reserved for explicit actions: **double-clicking** the Planet or Fleet entry in the Left Outliner, clicking the **`Focus`** button in the Contextual Inspector, pressing the **`F`** hotkey for the currently selected entity, or clicking a target directly in 3D space. Clicking a star system in **Galaxy** switches sectors, and clicking a wormhole focuses its mouth.
   * **Time Speed & Modal Controls**: Press **`,` / `<`** or **`.` / `>`** during a match to step simulation speed across `1x`, `2x`, and `4x`. When any modal placement or order tool is active (Deep-Space placement, `Create Fleet`, `Rally Point`, `Patrol Route`, or `Attack (Shift+A)`), **Left-Click** confirms the action and **Right-Click** (short tap `<= 5px` drag) or **`Esc`** cancels the mode without issuing a fleet move/attack. When no modal tool is active and a fleet is selected, **Right-Click** issues direct context-sensitive Move, Attack (on hostile), or Wormhole Transit.
   * **Wormhole Transit & Split HUD**: Double-clicking a wormhole in 3D space or the Left Outliner switches the camera to the connected star system and focuses directly on the exit wormhole; right-clicking a wormhole while a fleet is selected orders the fleet to transit through and hold at the exit point. Galaxy navigation, Planets & Wormholes, and Fleets stay always visible in the Left Outliner, deep-space build actions (`+ Place Logistics Hub`, `+ Place Point Defence`, `+ Place Hull Breaker`), `Hub Mine`, and `Overview` live in the bottom-right Quick Action Dock, and the wide bottom-center Contextual Inspector (`min(800px, calc(100vw - 468px))`) shows only the currently selected Planet, Fleet (with stacked hull stepper cards), Harvester, or Deep-Space Station—collapsing to a subtle hint pill when clicking empty space.
5. **Ship & Orbital Platform 3D Art Style ([docs/artstyle.md](./docs/artstyle.md))**:
   * All 3D ship and orbital platform models follow the **Grounded Industrial Space Opera** style guide and master material palette defined in [docs/artstyle.md](./docs/artstyle.md) (gunmetal slate `#46505e`, weathered ochre `#cd8734`, dark charcoal iron `#242a33` ribbing, warm amber `#fbbf24` bridges, cool cyan `#38bdf8` / amber `#f59e0b` containment & thruster lighting, and per-player faction palette overrides in `src/client/renderer/factionColors.ts`).
   * Whenever generating or modifying any ship or orbital platform model, always consult and update [docs/artstyle.md](./docs/artstyle.md), building and approving one model at a time.

---

## 9. Technical Architecture, Local AI, P2P & Dedicated-Server Multiplayer

### Tech Stack
* **Language & Tooling**: **TypeScript (Strict Mode)** + **Vite** (HMR & GLSL shader bundling) + **Vitest** (unit & headless balance tests).
* **Rendering**: **Three.js** + **`postprocessing`** with a decoupled HTML/CSS tactical HUD overlay (`src/client/ui/systemHud.ts`) and 3D Harvester fleet renderer (`src/client/renderer/harvesterFleetRenderer.ts`).
* **Simulation Core (`src/shared/sim/gameSimulation.ts`)**: A pure TypeScript, fixed-tick authoritative simulation engine and AI bot controller (`src/shared/ai/aiController.ts`) with zero rendering or DOM dependencies, managing orbital ring slot construction (`1-slot` vs. `2-slot` occupancy, secondary planet `Planetary Outpost` claiming), Ore/Crystal stockpiles, Fleet Supply, and automated Harvester mining/wormhole transit loops.

### Hosting & Networking Model
Because the simulation core is **transport-agnostic** and interacts with players and AI exclusively via serializable `GameCommand` actions and `StateSnapshot` updates, the game supports three execution modes from the same codebase:

```mermaid
flowchart TD
    subgraph Mode1["1. Local AI Match (Purely Local)"]
        LB["Player's Browser"] --> LSIM["Local Simulation + AI Bots<br/>(Runs 100% in Browser / Web Worker)"]
    end
    subgraph Mode2["2. Online Multiplayer (Player-Hosted P2P)"]
        HB["Host Player's Browser<br/>(Runs Authoritative Sim + Any AI Slots)"] <-->|WebRTC DataChannels<br/>via Room Code| P2["Client Player 2 Browser"]
        HB <-->|WebRTC DataChannels| P3["Client Player 3 Browser"]
        HB <-->|WebRTC DataChannels| P4["Client Player 4 Browser"]
    end
    subgraph Mode3["3. Dedicated Headless Host (Implemented — Docker / Node.js)"]
        NS["Node.js Headless Host (src/server/)<br/>(Runs Shared Sim Core + AI Bots)"] <-->|"WebSockets (ws:// / wss:// via Caddy)"| C1["Up to 4 Player Browsers (WebSocketSimAdapter)"]
    end
```

1. **Local vs. AI Matches (100% Local in Browser — Implemented)**:
   * Runs **purely locally** inside the user's browser main thread via `LocalSimAdapter` (`src/client/net/localSimAdapter.ts`; Web Worker offloading optional in future).
   * Requires **zero servers and zero network traffic**—ideal for instant play, offline play, and rapid AI/balance tuning against table-driven `StandardAIBot` controllers (`Cadet`, `Standard`, and `Admiral` profiles in `src/shared/ai/aiController.ts`).
2. **Online Multiplayer (Player-Hosted P2P via WebRTC — Implemented)**:
   * One player creates a match and acts as the **Authoritative Listen-Server Host** directly in their browser (`WebRTCPeerAdapter` in `src/client/net/webrtcPeerAdapter.ts` implementing `ClientSimAdapter` and `MultiplayerRoomAdapter`).
   * Up to 3 other human players join peer-to-peer using a short **Room Code** (`SC-XXXX` via `BroadcastChannelSignalingTransport` for same-browser tabs or copy-paste manual SDP/ICE signal tokens for cross-network play) over reliable ordered **WebRTC DataChannels** (`starconquest-p2p`), with any remaining slots filled by AI bots running on the host or left as empty colonizable sectors.
   * The host broadcasts per-player Fog-of-War `StateSnapshot` packets (`src/shared/protocol/snapshots.ts`) at 20 Hz, and peer clients render via `SnapshotSimulationView` (`src/shared/sim/snapshotSimulationView.ts`) while submitting validated `GameCommand` packets back to the host.
   * Eliminates the need to run or pay for dedicated game simulation servers while keeping latency smooth for macro-focused RTS controls.
3. **Dedicated Headless Host (`src/server/` — Implemented, see [docs/master-server.md](./docs/master-server.md))**:
   * `src/server/` wraps `GameSimulation` and `StandardAIBot` in a lightweight Node.js + `ws` WebSocket server (`Dockerfile`, `docker-compose.yml`, `tsconfig.server.json`), listening on `PORT=8080` behind TLS termination (e.g., Caddy `wss://` on `TCP 443`).
   * Supports `SC-XXXX` room codes, `hostToken` lobby controls, `sessionToken` mid-match reconnects, `GET /healthz` readiness checks, origin allowlisting (`ALLOWED_ORIGINS`), and per-player Fog-of-War `StateSnapshot` broadcasts at 20 Hz.
   * When `VITE_MULTIPLAYER_SERVER_URL` is set at build time, `MenuController` creates a `WebSocketSimAdapter` (`src/client/net/wsSimAdapter.ts`, `mode: 'ws_client'`, `transportKind: 'websocket'`) instead of `WebRTCPeerAdapter`: the Host/Join lobbies show `ONLINE MULTIPLAYER (DEDICATED SERVER)`, a live RTT badge (`rttMs`), and hide the manual Invite/Answer token rows. Unset, the client falls back to WebRTC P2P. GitHub Actions defaults the variable to `wss://adhc.serveminecraft.net/starconquest` (overridable via repo variable `VITE_MULTIPLAYER_SERVER_URL`).
   * Server env vars (defaults): `PORT=8080`, `HOST=0.0.0.0`, `ALLOWED_ORIGINS` (comma-separated; empty = no origin check), `MAX_ROOMS=50`, `SNAPSHOT_HZ=20`, `SIM_TICK_HZ=20`, `MAX_PAYLOAD_BYTES=16384`, `MAX_COMMANDS_PER_SEC=30`, `IDLE_LOBBY_TTL_MS=600000`, `FINISHED_MATCH_TTL_MS=300000` (`src/server/config.ts`). The server validates every `player_command.playerId` against the connection's authenticated slot to prevent spoofing.
   * Production deployment: `docker-compose.yml` binds `127.0.0.1:8090 -> 8080`; Caddy `handle_path /starconquest*` reverse-proxies `wss://adhc.serveminecraft.net/starconquest` to it (see [docs/master-server.md](./docs/master-server.md)).

---

## 10. Initial Baseline Balance Tables (`src/shared/config/`)

All balance numbers live in `src/shared/config/` for rapid tuning and headless testing:

### Ship Class Baseline Stats (`src/shared/config/ships.ts`)

| Ship Class | Cost (Ore / Crystal) | Build Time | Supply | Shields (Regen/s) | Hull | Speed | Evasion | Sensor Range | Special Rules |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **Fighter Squadron** | 60 / 15 | 7s | 1 | 0 *(Hull Only)* | 110 | 95 | 0.85 | 100 | Requires Carrier/Hub; `2.5x` Shield Damage; `±25%` dogfight luck variance |
| **Destroyer** | 140 / 40 | 12s | 2 | 0 *(Hull Only)* | 420 | 68 | 0.55 | 162.5 | Medium guns (`1.35x` Hull mult) + light Flak PD |
| **Cruiser** | 260 / 140 | 20s | 4 | 450 (`8/s`) | 750 | 44 | 0.30 | 206.25 | Requires 1 Tech Module; Rapid PD (`0.96` tracking) + Dual Heavy Turrets |
| **Fleet Carrier** | 380 / 320 | 30s | 6 | 700 (`10/s`) | 1,100 | 28 | 0.15 | 137.5 | Requires 2 Tech Modules; supports 4 Fighter Squadrons anywhere |
| **Dreadnought** | 550 / 480 | 38s | 8 | 1,400 (`14/s`) | 2,400 | 18 | 0.05 | 300 | Requires 2 Tech Modules; Spinal Siege Batteries (`280` alpha, `0.14` tracking, forward arc) + Dorsal/Broadside Heavy Turrets (`115` alpha, `0.34` tracking) |
| **Resource Harvester** | 100 / 20 | 9s | 0 | 0 *(Hull Only)* | 300 | 41.3 / 27.6 | 0.20 | 140 | 1 spawned free with C&C and each Refinery; `40` cargo (`12.5s` mine), max queue `5` |

*All combat ship `sensorRange` values are derived as `maxWeaponRange * 1.25` (`+25%`), and ships only engage hostiles inside at least one friendly sensor ring.*

### Deep-Space Structures (`src/shared/config/structures.ts`)

| Structure | Cost (Ore / Crystal) | Build Time | Shields / Hull | Special / Weapon Profile |
| :--- | :---: | :---: | :---: | :--- |
| **Logistics Hub** | 250 / 100 | 20s | 500 / 900 | `180` Build Radius, Fighter Operations staging, `+15` Fleet Supply |
| **Point Defence Tower** | 150 / 50 | 14s | 400 / 850 | Requires Hub Radius; `0.95` tracking, `18` alpha every `0.35s` |
| **Hull Breaker Tower** | 220 / 180 | 22s | 600 / 1,200 | Requires Hub Radius; `0.15` tracking, `320` alpha every `3.5s` |

---

## 11. Development, Build Commands & Git Workflow

### Project Commands
* `npm install` — Install dependencies (`three`, `postprocessing`, `ws`, `vite`, `vitest`, `typescript`, `esbuild`).
* `npm run dev` — Start the Vite development server at `http://localhost:5173` (`base: '/'`).
* `npm run build` — Run strict TypeScript typechecking (`tsc --noEmit`) and bundle for production (`vite build`, using `base: '/StarConquest/'` in `vite.config.ts` for GitHub Pages static asset resolution).
* `npm test` — Execute the Vitest unit and balance invariant test suite (`vitest run`).
* `npm run server:typecheck` — Strict typecheck of `src/server/` via `tsconfig.server.json` (`tsconfig.json` excludes `src/server`).
* `npm run server:dev` — Run `node --watch src/server/index.ts` on `ws://localhost:8080`.
* `npm run server:build` — Typecheck (`tsc --noEmit -p tsconfig.server.json`) and bundle `src/server/index.ts` to `dist-server/index.mjs` via `esbuild`.
* `npm run server:start` — Run the bundled headless multiplayer server (`node dist-server/index.mjs` on `PORT=8080`).
* `docker compose up --build` — Build and run the production `node:22-alpine` headless server container on port `8080`.

### Git Branching & Pull Request Rules
* **Focused Topic Branches**: All new work must be done on a dedicated branch named after the specific feature, bug, or task being worked on:
  * `feature/<descriptive-name>` (e.g., `feature/planetary-shaders`, `feature/orbital-ring-slots`)
  * `fix/<descriptive-name>` (e.g., `fix/harvester-wormhole-pathing`)
  * `task/<descriptive-name>` (e.g., `task/scaffold-vite-three`)
* **Pre-Commit Verification**: Code must compile cleanly (`npm run build`) and pass all unit tests (`npm test`) prior to every commit on the working branch.
* **Human PR Approval**: All Pull Requests require human review and approval before merging into `main`.

---

## 12. Feature Roadmap & Future Work

### Known Bugs
* **WebRTC P2P Fallback Is Same-Machine Only & Needs Lobby Help (Dedicated Server Path Is Implemented)**:
  * **Root Cause**: With `VITE_MULTIPLAYER_SERVER_URL` unset, room-code signaling (`BroadcastChannelSignalingTransport`) only works across tabs on the same machine/origin, and manual SDP/ICE tokens can fail across strict NATs or incomplete ICE gathering (no TURN relay). Cross-network play is solved by the dedicated headless server (`wss://` on `TCP 443`, players need zero inbound ports).
  * **Firewall & Port Requirements (WebRTC fallback only)**: Allow **outbound UDP `19302`** (`stun:stun.l.google.com:19302`) and **outbound/ephemeral UDP `49152–65535`** for ICE hole-punching; static router port forwarding does not help. Symmetric NAT / strict corporate firewalls would need a TURN relay (**inbound `UDP/TCP 3478`**, **`TCP 5349` / `443`**, **`UDP 49152–65535`**).
  * **Lobby "Creating Room" Help Needed (WebRTC fallback only)**: The Host/Join lobbies (`src/client/ui/menuController.ts`) need clearer inline help for the manual Invite → Answer token exchange and common checks (disable VPNs/strict UDP blockers, verify both tokens are applied, Symmetric NAT / firewall rules).

### Planned Feature Execution Order
1. **In-Game Codex / Wiki & Interactive 3D Model Viewer (`feature/ingame-codex-wiki`)**
   * Build an in-game wiki/codex overlay accessible from the tactical HUD and Pre-Match Lobby.
   * **Interactive 3D Preview Viewport**: Render any ship (`ShipModelLibrary`) or orbital/deep-space platform (`StationModelLibrary`) in a dedicated Three.js canvas with full orbit, zoom, and pan controls.
   * **Live Data-Driven Unit & Structure Reference**: Pull costs, slot requirements, shields, hull, speed, tracking, RPS counters, and build times directly from `src/shared/config/`.
   * **How to Play & Victory Guide**: Document the 5-system galaxy, Ore/Crystal scarcity, Central Nexus escalation, macro fleet controls, and mode-specific victory conditions.
2. **Combat Sound Effects & Additional Soundtrack Tracks (`feature/combat-sfx-and-audio`)**
   * Implement Web Audio API weapon, shield impact, hull explosion, building, and UI sound effects per [docs/sounds.md](./docs/sounds.md).
   * Add additional `"ambient"` and `"combat"` tracks for playlist variety.
3. **Future Enhancements**
   * **Planet Layout Randomization**: Randomize secondary Small and Medium planet positions/configurations per match while keeping starter balance fair.
