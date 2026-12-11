# SoliStation

Kestrel Outpost, a living survey station on the violet world of Serath. An
explorable, interactive, toon-shaded three.js world with ink outlines and
halftone shadow bands. Walk the observation bay, hallway, and round pod; greet
autonomous survey drones; scan bioluminescent Serath crystal fields with a 3D
radar pulse scanner; drive the rover down the road to activate Mining Camp 04;
transit to the two-deck *Shearwater* in orbit; or fly the Ibis-7 shuttle up
through the asteroid belt's luminous telemetry gates, recover the derelict
KSO-R4 black box, and physically dock on the *Shearwater*'s Starboard Orbital
Flight Deck.

Everything in the scene is generated procedurally at load time. The visual
style takes inspiration from cel-shaded games such as Rollerdrome and from the
look of a few web demos, but no code, models, textures, or audio from any other
project are used.

## Run

Requires Node.js 18 or newer. There are no dependencies to install and nothing
is fetched at runtime: three.js is bundled in `vendor/three/` and resolved
through an import map, so the game runs with no network at all.

```bash
npm run dev
```

Then open <http://localhost:5173/>. Stop the server with Ctrl+C. Any static file
server works too, for example `npx serve .`, but the page must be served over
HTTP rather than opened from `file://` because it uses ES modules.

`npm run check` runs a syntax check over every module, and `npm test` plays the
whole game through in headless Chrome (see [Testing](#testing)).

Once it has loaded over HTTPS or from localhost, a service worker keeps a copy
of every file, so the game keeps working offline and can be installed as an app
from the browser's install button.

To run it under PM2 instead, use `pm2 start ecosystem.config.cjs`, which serves
it at <http://localhost:5573/>.

## Controls

| Input | On foot | Rover | Shuttle | Spacewalk |
| --- | --- | --- | --- | --- |
| W / S | Walk (or stand up when seated) | Drive / reverse | Thrust forward / back | Thrust forward / back |
| A / D | Strafe | Steer | Turn | Strafe |
| Mouse or drag | Look | Orbit the camera | Pitch and turn | Look |
| Space | Jump | | Lift off / undock, then climb | Go up |
| Shift | Hurry | Boost | Descend | Go down |
| E | Interact with targeted object, scan crystals, greet drones, sit in command chair, or enter rover | Scan nearby targets or get out | Download KSO-R4 telemetry (when close) | Recalibrate a hull sensor node (or the airlock) |
| Q | 3D radar pulse scanner (marks nearby unscanned crystals) | Ground radar pulse | Orbital range pulse | Ping nearest node |
| F | Take the pilot seat when in the cockpit | | Engage Shearwater docking autopilot (in corridor) or leave seat when landed/docked | Return to the airlock |
| L | | Toggle volumetric headlights | Toggle nose searchlight | Toggle helmet lamp |
| T | Transit between the pod and the *Shearwater* (on a pad) | | | |
| O | Toggle outside view of the *Shearwater* (while aboard; Esc also returns) | | | |
| V | | | Toggle cockpit and chase view | |
| Tab | Open / close Field Survey Codex & Crew Logs | Open / close Codex | Open / close Codex | Open / close Codex |
| P | Toggle Photo Mode (hides HUD chrome) | Toggle Photo Mode | Toggle Photo Mode | Toggle Photo Mode |
| Enter | Capture a photo in Photo Mode | Capture a photo in Photo Mode | Capture a photo in Photo Mode | Capture a photo in Photo Mode |
| M | Mute / unmute sound | Mute / unmute sound | Mute / unmute sound | Mute / unmute sound |
| I / R | Panel / back to the bay | | | |
| Esc | Pause menu (resume, codex, settings, full screen, quit to title) | Pause menu | Pause menu | Pause menu |
| Left thumb (touch) | Walk | Drive / steer | Thrust / turn | Thrust |
| Right thumb (touch) | Look | Orbit the camera | Pitch and turn | Look |
| JUMP / DOWN (touch) | Jump | Get out | Lift off / climb / descend | Up / down |
| PING (touch) | Radar pulse scanner | Ground radar pulse | Orbital pulse | Ping nearest node |
| HURRY (touch) | Toggle hurry | | | |
| LAMP (touch) | | | | Toggle helmet lamp |
| ACTION (touch) | Context action (SCAN, USE, WAVE, SIT, TRANSIT, ENTER, SEAT) | SCAN or EXIT | DOCK, LINK, or LEAVE | ALIGN or AIRLOCK |

Click the scene to capture the mouse; Esc releases it and opens the pause menu,
which also lists every control. If the browser refuses pointer lock, hold and
drag to look.

### Title screen and saved progress

The game opens on a title screen drifting through the observation bay. Codex
progress and the spot where you were last standing are saved in the browser, so
**Continue expedition** puts you back where you left off, on the surface or
aboard the *Shearwater*. **New expedition** wipes progress after a confirmation
— codex, milestones, toys and records, the campaign, and the world itself: the
rover and Ibis-7 are parked back in their boot spots (gear and ramp deployed,
searchlight off, docked state cleared), the Shearwater's core and mood return
to Cruise/Standard, the photo ledger is reset, and the finish-state is fully
torn down.

### Gamepad

Any standard-mapping controller works as soon as you press a button on it, and
the on-screen hints switch to controller labels while you use it.

| Gamepad | On foot | Rover | Shuttle | Spacewalk |
| --- | --- | --- | --- | --- |
| Left stick | Walk | Drive / steer | Thrust / turn | Thrust |
| Right stick | Look | Orbit the camera | Pitch and turn | Look |
| A | Jump | | Lift off / climb | Up |
| X | Interact / enter rover | Scan or get out | Download telemetry | Recalibrate node |
| Y | Take the pilot seat | | Dock / leave seat | Return to the airlock |
| LB | Radar pulse | Ground radar pulse | Orbital pulse | Ping nearest node |
| RB | Transit (on a pad) | Headlights | Searchlight | Helmet lamp |
| RT / LT | Hurry | Boost | Climb / descend | Up / down |
| View | Field Survey Codex | Codex | Codex | Codex |
| Guide | Mission Help | Mission Help | Mission Help | Mission Help |
| D-pad | Missions ↑ · synth ↓ · outside view ← · photo → | | Cockpit view ← | |
| Menu | Pause | Pause | Pause | Pause |

In menus the D-pad or left stick moves the highlight, A selects and B backs out.

### Spacewalk

On Deck 02 of the *Shearwater*, walk into **Life Support & EVA** and use the
airlock hatch (**E**) to suit up and float out on a 120 m tether. The thruster
pack follows your view: **W / S** thrust forward and back, **A / D** strafe,
**Space / Shift** go up and down, and the suit slows itself when you let go. The
hull is solid. Five amber sensor nodes sit around the ship (dorsal spine, bow,
port flank, keel and the engineering block); fly up to each and press **E** to
recalibrate it. **Q** pings the nearest one you have not done, **L** toggles the
helmet lamp (a volumetric searchlight plus a warm work light that follows
your view, and a **LAMP** button on touch screens), and **F** returns you to
the airlock from anywhere; aligning
all five earns the *Hull Whisperer* milestone and completes the Deck 02
spacewalk objective in Chapter 4 of the Operation Harmonic Dawn campaign
(*Heart of the Shearwater*).

### Flying & Orbital Docking

Take off from Kestrel Pad with **Space**. Above 300 m the sky fades to stars,
gravity lets go, and the asteroid belt begins — follow the six glowing **Orbital
Telemetry Gates** for a velocity boost up through the belt and fly past derelict
relay **KSO-R4** (`E` to recover its black-box archive).

Keep climbing past 2000 m as the surface smoothly gives way to Serath in orbit
and the *Shearwater* (KSO-1) looms ahead with solid hull collisions. Approach
its illuminated Starboard Orbital Flight Deck below 34 m/s until the HUD reads
`[F] DOCK READY`, then press **F** to hand over to the docking autopilot. Once
docked, press **F** to leave the seat and walk straight across the Flight Deck
into Deck 02. Press **Space** in the cockpit to undock and fly back down to
Serath.

## Interactive World & Field Survey Codex

Aim the center reticle at objects across both realms and press **E**:

- **Kestrel Outpost**: cycle station lighting moods (*Standard*, *Amber Survey*,
  *Night Shift*) at the bay command console; inspect the sealed bulkhead hatch;
  cycle four animated 3D projections on the Observation Pod holo table; greet
  patrolling helper drones **PIP-1** (bay) and **TERN-2** (apron).
- **Serath Surface & Mining Camp 04**: press **Q** to fire a 3D ground radar
  pulse marking up to six nearby unscanned crystal formations; scan clusters to
  catalogue five harmonic crystal species; toggle Mining Camp 04's spinning
  deep-core laser extractor and ore conveyor; enjoy Serath's planetary ring,
  companion moon, drifting clouds, shooting stars, and twilight bioluminescence
  via **Living sky cycle** or the Sun height slider.
- **The Shearwater**: greet **GULL-3** along the spine; take the **Bridge
  Command Chair**; pulse the bridge astrogation plot; brew steaming *Serath
  Roast* or print rations in the Wardroom; run harmonic crystal assays in the
  Survey Lab; activate the Medbay bioscan curtain; read four original crew logs
  in Cabins 1–4; modulate the two-storey **Harmonic Drive Core** (*Standby*,
  *Cruise*, *Overdrive*) in Engineering; trigger **Botanical Mist** in
  Hydroponics; and cycle the EVA airlock for a tethered spacewalk around the hull.

### Photo Mode & Capture

Press **P** (or the camera button in the top bar) to hide the HUD chrome and enter Photo Mode. A small capture strip appears — press **Enter** (or click **CAPTURE**) to save a PNG of the current view to your downloads folder; the photo count shows next to the button. The shutter plays a soft mechanical click, and the PNG keeps the game's full toon-shaded treatment, glow and grain. Press **P** again to restore the interface. Captures can also be triggered programmatically via `capturePhoto()` on the debug handle (`?debug=1`), which returns the PNG data URL.

Press **Tab** (or click the **SURVEY** badge) to inspect the **Field Survey
Codex** — tracking zones visited, crystal species, recovered crew logs, orbital
gates, expedition milestones, and pinnable compass waypoints.

### Grav-Orb Streak Chain

The **Grav-Orb** toy in Kestrel Bay and the Shearwater Concourse scores
goals through the floating hoop. Consecutive goals without the orb ever
settling build a streak — the goal toast and the Codex **Toys** tab track
`BEST STREAK` alongside the usual `BEST SCORE`, and the streak resets once
the orb is still for a moment, so a long chain is a genuinely earned combo.

## The Shearwater (Two-Deck Starships & Live Displays)

In orbit above Kestrel Outpost, the *Shearwater* (KSO-1) spans **Deck 01** and
**Deck 02**, connected by a walkable switchback stairwell and furnished with
live diegetic displays (throttled to <= 4 canvas redraws/sec total, only for
visible zones), doorway nameplates, and "you are here" deck directories:

- **Deck 01 — Habitation & Bridge**:
  - **Arrival Concourse**: transit pad, emblem plaque, benches, Serath viewport,
    and an armored aft observation window overlooking the two-storey Drive Core.
  - **Main Spine**: central corridor with live Deck Directory and automatic
    doors.
  - **Bridge**: interactive command chair, live orbital plot, live Ibis-7
    telemetry console, animated astrogation table, and wraparound canopy.
  - **Wardroom & Galley**, **Survey Lab**, **Medbay**, **Crew Quarters** (four
    cabins with personal crew logs), and **Stairwell Head**.
- **Deck 02 — Engineering & Hangar**:
  - **Engineering**: two-storey animated **Harmonic Drive Core** with
    counter-rotating gyro rings, coolant manifolds, and interactive Core Control
    Console.
  - **Hangar Prep Bay & Starboard Orbital Flight Deck**: overhead gantry crane,
    live shuttle ops displays, atmospheric containment barrier, and full landing
    cradle where the Ibis-7 physically docks and disembarks.
  - **Cargo Hold**: stenciled crystal-ore crate racks, cargo lift, and live ore
    manifest.
  - **Hydroponics**: tiered UV-lit violet/emerald grow racks, Serath viewport,
    live grow-cycle screen, and animated botanical mist.
  - **Life Support & EVA**: scrubber towers, hanging EVA pressure suits, and
    vacuum airlock hatch.

A fixed pool of 6 point lights smoothly re-targets as you move between zones,
and per-zone culling renders only your current compartment and its immediate
neighbours.

## Panel

- **Explore**: View mode (*Walk*, *Cinematic drift*, *Window gaze*), Station
  mood, **Living sky cycle**, Sun height, Walking pace, Exposure, Transit to
  Shearwater, Outside view, Fly Ibis-7, Drive rover, Field Survey Codex, Back to
  the bay.
- **Fast Travel**: direct jumps to Outpost Hallway, Observation Pod, Ibis-7,
  Mining Camp 04, Shearwater Bridge, Drive Core, Hydroponics, and Flight Deck.
- **Style**: outline strength, line weight, toon steps, halftone amount, glow
  (bloom around lamps, screens, holograms, crystals and the sun), vignette, grain.
- **Controls**: look sensitivity, invert vertical look, head bob.
- **Sound**: master volume, **Ambient synth** toggle, and mute (**M**).
- **Advanced**: field of view, render scale, FPS/draw-call readout, Reset all &
  codex.

Settings and Codex progress persist in `localStorage` per browser.

## Sound

All audio is synthesized procedurally in the browser with Web Audio API
(`src/audio.js`) and starts after the first click, tap, or key press: room tone
and Sabine convolution reverb per compartment, surface-specific footsteps,
Serath wind, rover motor, shuttle thrusters, EVA thruster pack hiss, a quiet
suit-interior ambience for the spacewalk, a quiet 3D-panned crystal resonance
hum for the nearest Serath crystal cluster (unscanned clusters hum brighter,
scanned clusters settle into a lower shimmer), 3D-panned
doors, Engineering Drive Core harmonic drone, a distinct docking-autopilot
engage cue (soft ascending chime over a low rumble, replacing the generic door
swoosh at the start of a dock/undock),
a transit-pad cue for the Pod/Concourse beam jump (a rising airy whoosh with a
two-note warm chime, distinct from the door swoosh),
and a distinct fast-travel cue for the panel/mission-guide direct jumps (a
short falling airy swipe over a low warm anchor and one faint high shimmer,
distinct from the rising transit cue),
a distinct milestone fanfare for survey milestones (a warm low anchor, a rising
arpeggio and a shimmering top octave, fired by the codex milestone toast),
a struck-lattice crystal ping for every marked cluster that answers the Serath
radar pulse (pitched to its species frequency, panned to its position, with a
gentle cascade-in delay),
distinct cues for the Observation Pod holo projector (a crisp rising zap over a
wobbled shimmer), the Wardroom galley printer (short servo ticks over a paper
nudge) and the Hydroponics nutrient-mist sprayers (a low airy haze with faint
droplet plinks),
interactive scan/chime/drone/coffee/bioscan/radar/relay
cues, and a toggleable generative pentatonic space-ambient synth pad. While
Operation Harmonic Dawn is burning, the generative pad switches to the Serath
harmonic chord set (the 5-crystal tones of the grand finale) on a tighter ~6.5 s
breathing rhythm so the aurora feels audibly awake. Audio
suspends automatically when hidden or muted.

## Diagnostics

URL parameters for testing: `?autoquality=0` disables automatic render-scale
step-down, `?debug=1` exposes runtime handles on `window.__lilac` (and skips the
title screen and service worker), `?title=1` / `?title=0` force the title screen
on or off, `?nosw=1` skips the service worker, `?renderscale=0.5` renders fewer pixels,
`?stocktoon=1` uses unmodified three.js toon shading, `?nomsaa=1` disables
multisampling, `?depth=24` adds a stencil buffer, and `?near=0.5` overrides the
camera near plane.

## Testing

`npm test` launches headless Chrome and plays the game end to end with real
movement and collisions: every zone on the surface and both decks, every
interactable, the rover, the flight to orbit and docking, the spacewalk (hull
collision, tether, all five sensor nodes) and the campaign finale. It needs a
local Chrome or Chromium; set `CHROME_PATH` if it is somewhere unusual. `npm run
test:headed` shows the run in a window. Runs are muted; add `--audio`
(`node test/speedrun.mjs --headed --audio`) to hear them. GitHub Actions runs `npm run check` and
`npm test` on every push to `main` and every pull request. The runner's
budgets are tunable: `SPEEDRUN_START_MS` (default 30000) bounds how long
Chrome takes to start its DevTools endpoint, `SPEEDRUN_LOAD_MS` (default
120000) bounds how long the scene takes to load, and `SPEEDRUN_TIMEOUT_MS`
(default 60000) bounds the in-world run; on slow software-rendered machines
these are worth raising, for example `SPEEDRUN_START_MS=60000 SPEEDRUN_LOAD_MS=180000
SPEEDRUN_TIMEOUT_MS=600000 npm test`.

## How it is built

```
index.html        page shell, import map, HUD, panel & codex markup
styles.css        UI, compass, reticle, codex & photo-mode styling
serve.js          zero-dependency static dev server
src/main.js       bootstraps renderer, builds world, runs loop & interactions
src/builder.js    toon material factory (halftone shader) and geometry merger
src/materials.js  violet & starship toon/emissive palette
src/textures.js   procedural canvas textures: speckle, decals, emblem, motes
src/screens.js    throttled live canvas displays, nameplates & deck directories
src/codex.js      Field Survey Codex, original lore, milestones & persistence
src/interact.js   analytical gaze targeting, 3D radar pulse & scan beams
src/life.js       autonomous drones, 4-mode holo, mining rig, cosmic sky, gates
src/greebles.js   wall dressing generator: plates, screens, pipes, vents, pads
src/props.js      reusable furniture, grow racks, crate racks, EVA suits, scrubbers
src/room.js       observation bay, mood lighting, hallway door, airlock & ramp
src/hallway.js    west corridor and archway into the observation pod
src/annex.js      round observation pod: wraparound windows, holo table, pad
src/ship.js       Ibis-7 shuttle: hollow hull, live cockpit, wings, spotlight
src/rover.js      six-wheel surface rover with spinning wheels & headlights
src/vehicles.js   rover driving, shuttle flight, orbital docking autopilot
src/outside.js    terrain, mesas, road, mining camp, crystals, twilight sky rig
src/space.js      asteroid belt, interactive derelict relay, stars, Serath orbit
src/starship.js   two-deck Shearwater: hull, 20 zones, stairwell, core, flight deck
src/post.js       normal/depth pass plus ink, masked bloom, vignette, exposure, grain
src/controls.js   walking, seated view, vehicle modes, storey-aware collision
src/ui.js         panel, reticle, compass, zone banner, codex modal, touch HUD
src/audio.js      procedural Web Audio engine: reverb, footsteps, SFX, synth pad
src/menu.js       title screen and pause menu
src/gamepad.js    controller input, mapped onto the keyboard bindings
src/eva.js        spacewalk: hull ray collision, tether, exterior sensor nodes
src/missions.js   Operation Harmonic Dawn campaign chapters and ranks
src/toys.js       grav-orbs, rover circuit, crystal synth, aurora finale
src/speedrun.js   in-page automated playthrough used by the test runner
src/util.js       seeded RNG and value noise
sw.js             network-first service worker for offline play
vendor/three/     bundled three.js 0.170 (MIT)
```

## License

Code in this repository is released under the MIT License (see `LICENSE`).
three.js is MIT licensed and bundled unmodified in `vendor/three/` with its
license. No other third-party assets are included; all textures, geometry, and
audio are generated in code.
