# Fleet Command

Fleet Command lets a player create a fleet with a 3D rally point, configure desired hull counts built smallest-first across all enabled Orbital Dockyards, control stances and Auto-Resupply, focus the camera on any fleet, issue right-click Move orders, and collapse the Fleet Command panel to save screen space.

## Sub-features

- `fleet-create` places a new fleet rally beacon in 3D space and adds a fleet tab (`Fleet #1`).
- `fleet-template-build` increments desired hull counts (`destroyer`, `cruiser`, `carrier`, `dreadnought`) and triggers parallel dual-bay Dockyard construction smallest-first.
- `fleet-rally-formup` flies every newly spawned ship to the green rally point (not an intermediate sibling position).
- `fleet-stance-resupply` toggles `Aggressive` / `Hold the Line` / `Passive` stances and `Resupply: ON ↻` / `OFF`.
- `fleet-focus-move` selects the fleet on single-click in the left outliner or via `1`–`9` hotkeys (`[1]`–`[9]` badges on the first 9 rows) without moving the camera (or switching systems), jumps camera to the fleet on left-outliner double-click, `Focus` button click, or `F` hotkey, moves the whole fleet on short right-click in open 3D space, issues `ORDER_FLEET_ATTACK` when right-clicking a visible hostile ship or structure, supports `Attack (Shift+A)` targeting mode (Left-click hostile or empty space for Attack-Move), and cancels any active modal order mode (`create_fleet`, `fleet_patrol`, `fleet_attack`) on short right-click (`<= 5px`) or `Esc`.

## How to get to it (user POV)

- Click `+ New` (`[data-action="create-fleet"]`) in the **Fleets** section of `.hud-left-outliner` inside `#hud-root`, then left-click open 3D space on `#app-canvas`.
- Single-click any fleet row (`Fleet #1`) in `.hud-left-outliner` to select the fleet without moving the camera (double-click it, click `Focus`, or press `F` to focus the camera), or click any combat ship in 3D space to select and focus the entire fleet; `.hud-bottom-inspector` switches to a strictly Fleet-only contextual view (`[data-inspector-kind="fleet"]`, omitting the Orbital Ring Builder) with stacked two-row hull cards (`[data-fleet-hull-card]`).
- Use `−`/`+` steppers, `Focus`, `Resupply`, `Aggressive`/`Hold the Line`/`Passive`, `Attack (Shift+A)` (`[data-fleet-attack]`), `Patrol Route (2 Clicks)`, `Flee` (`[data-fleet-flee]`), `Split`, `Merge` (`[data-fleet-merge-open]` opening the target fleet picker modal showing 4 fleets without scrolling and scrolling for 5+), `Disband` (`[data-fleet-disband]`, disbanding immediately if empty or opening a confirmation modal when live ships exist to scuttle for 50% salvage & supply recovery), and `Close` in `.hud-bottom-inspector`, or click empty 3D space to collapse the inspector to a hint pill.
- Press `1`–`9` during a match to select the corresponding fleet without moving the camera, or press `Shift+A` with a fleet selected to enter Attack targeting mode (Left-click to confirm; short Right-click or `Esc` to cancel).

## Driving it with browser

Preconditions:

- StarConquest is healthy at `http://127.0.0.1:5179/` (Doctor passed).
- At least one completed Orbital Dockyard exists on the Homeworld (build one at `4x` speed per [Orbital Ring Builder](./orbital-ring-builder.md)) with `Fleet Building` enabled.

- **Create a fleet.** Click `[data-action="create-fleet"]`. Button text changes to `Click 3D Rally...`. Left-click open 3D space on `#app-canvas` away from the `#hud-root` perimeter panels. A green rally ring appears in 3D space and `[data-select-fleet]` (`Fleet #1`) appears in `.hud-left-outliner` with badge `0/0 ↻`.
- **Configure template & verify dual-bay build.** Click `[data-select-fleet]` if not already selected, then click `[data-fleet-inc="destroyer"]` twice. Badge updates to `0/2 ↻`. Switch to `[data-speed="4"]` and wait `~4s`. Both Destroyers build in parallel in the Titan Dockyard's two dynamic slipways and launch; the fleet tab badge updates to `2/2 ↻`.
- **Verify rally form-up.** Wait `~4s` at `4x` for both Destroyers to fly out. Confirm both ships converge near the green rally beacon in 3D space (not stuck near the dockyard/asteroid belt).
- **Toggle stance & Resupply.** Click `[data-fleet-stance="hold_the_line"]` and `[data-fleet-resupply]`. `Hold the Line` becomes `active`, `Resupply` changes to `OFF`, and the `↻` symbol disappears from the fleet tab badge.
- **Select without moving camera, then explicitly Focus & right-click Move.** Click `[data-action="overview"]` to pull the camera back, then single-click `[data-select-fleet]` and verify the camera stays at overview while the Fleet Command inspector stays open. Next, double-click `[data-select-fleet]`, click `[data-fleet-focus]`, or press `F` to jump the camera back to `Fleet #1`. Perform a short right-click (`<= 5px` drag) on open 3D space to order the whole fleet to move.
- **Proof.** Capture screenshots of `.hud-left-outliner` and `.hud-bottom-inspector` with `2/2` Destroyers formed up at the rally beacon and `0` console errors.

## Gotchas

- Clicking `#app-canvas` while the pointer is over a `#hud-root` panel hits the HUD instead of placing the rally point; always click open canvas space away from the perimeter panels.
- Cruisers require `1` completed Tech Module (`tech_module`), Carriers require `2`, and Dreadnoughts require `2`; incrementing them before Tech Modules exist updates the template count, but Dockyards will hold production until tech/resources/supply are satisfied.
- Right-dragging `> 5px` orbits the camera instead of issuing a fleet Move order; right-click Move requires a short tap (`<= 5px` movement).
