# SoliStation

Kestrel Outpost, a survey station on the violet world of Serath. An explorable,
toon-shaded three.js world with ink outlines and halftone shadow bands. Walk the
observation bay, the hallway, and the round pod; step out through the airlock
onto the apron; transit between the pod and the *Shearwater* in orbit above
Serath; drive the rover down the road to the mining camp; or climb into the
Ibis-7 shuttle, lift off through the atmosphere into an asteroid belt, and land
back on the pad (or anywhere else).

Everything in the scene is generated procedurally at load time. The visual
style takes inspiration from cel-shaded games such as Rollerdrome and from the
look of a few web demos, but no code, models, textures, or audio from any other
project are used.

## Run

Requires Node.js 18 or newer. There are no dependencies to install; three.js is
loaded from a CDN through an import map.

```bash
npm run dev
```

Then open <http://localhost:5173/>. Stop the server with Ctrl+C. Any static file
server works too, for example `npx serve .`, but the page must be served over
HTTP rather than opened from `file://` because it uses ES modules.

`npm run check` runs a syntax check over every module.

To run it under PM2 instead, use `pm2 start ecosystem.config.cjs`, which serves
it at <http://localhost:5573/>.

## Controls

| Input | On foot | Rover | Shuttle |
| --- | --- | --- | --- |
| W / S | Walk | Drive / reverse | Thrust forward / back |
| A / D | Strafe | Steer | Turn |
| Mouse or drag | Look | Orbit the camera | Pitch and turn |
| Space | Jump | | Lift off, then climb |
| Shift | Hurry | Boost | Descend |
| E | Enter the rover when next to it | Get out | |
| F | Take the pilot seat when in the cockpit | | Leave the seat (when landed) |
| T | Transit between the pod and the Shearwater (on a pad) | | |
| O | Toggle outside view of the Shearwater (while aboard; Esc also returns) | | |
| V | | | Toggle cockpit and chase view |
| M | Mute / unmute sound | Mute / unmute sound | Mute / unmute sound |
| I / R | Panel / back to the bay | | |
| Left thumb (touch) | Walk | Drive / steer | Thrust / turn |
| Right thumb (touch) | Look | Orbit the camera | Pitch and turn |
| JUMP (touch) | Jump | Get out | Lift off, hold to climb |
| DOWN (touch) | | | Hold to descend |
| HURRY (touch) | Toggle hurry | | |
| ACTION (touch) | ENTER rover / SEAT in cockpit | EXIT | LEAVE (when landed) |

Click the scene to capture the mouse; Esc releases it. If the browser refuses
pointer lock, hold and drag to look. On touch screens the left thumb walks,
drives, or flies, the right thumb looks or pitches, JUMP hops, gets out of the
rover, or lifts off and climbs, DOWN descends in flight, HURRY toggles running
on foot, and the contextual ACTION button enters or leaves vehicles.

Landing: slow down, level off, and sink until the skids touch. Below about
7 m/s the shuttle settles and the pilot seat can be left. Above 300 m the sky
fades to stars, gravity lets go, and the asteroid belt begins; the belt and a
derelict relay are solid, so fly around them.

## Panel

- **View mode**: *Walk the bay*, *Cinematic drift* (a slow loop through the
  bay), *Window gaze* (fixed at the window, drag to pan, scroll to zoom).
- **Walking pace**, **Exposure**, **Sun height**.
- **Enter hallway**, **Visit the pod**, **Board the shuttle**, **Fly the
  shuttle**, **Drive the rover**, **Transit to the Shearwater**, **Outside
  view** (enabled while aboard; drag to orbit, scroll or pinch to zoom),
  **Back to the bay**, **Reset all**.
- **Style**: outline strength, line weight, toon steps, halftone amount, grain.
- **Sound**: master volume and mute (or press **M**).
- **Advanced**: field of view, render scale, frame-rate and draw-call readout.
  If the first seconds run under 40 fps the render scale steps down on its own
  unless you have set it; add `?autoquality=0` to the URL to disable that.

Settings persist in `localStorage` per browser.

## The Shearwater (Main Deck)

In orbit above Kestrel Outpost, the *Shearwater* (KSO-1) is organized around a
central **Main Spine** running forward from the **Arrival Concourse** to the
**Bridge**:

- **Concourse**: transit pad, emblem plaque, benches, and a full-height angled
  viewport overlooking Serath.
- **Main Spine**: central corridor with automatic sliding doors to every
  compartment.
- **Bridge (forward)**: raised command chair, helm and navigation consoles, an
  astrogation table, and a wraparound canopy looking out at Serath and the stars.
- **Wardroom & Galley (port)**: mess table with benches, galley counter with a
  food printer and hot-drink station, lockers, and a long window bench facing
  Serath.
- **Survey Lab (port)**: crystal-sample racks with glowing pink and cyan
  specimens, an assay bench with a scanner arch, and a core-sample freezer.
- **Medbay (starboard)**: exam bed with an overhead scanner, supply cabinets,
  and a med console.
- **Stairwell Head (starboard, midpoint)**: railed-off shaft opening reserved
  for the lower deck.
- **Crew Quarters (starboard)**: short side corridor off the spine serving four
  distinct crew cabins, each with a bunk, locker, fold-down desk, personal
  screen, and outer-hull porthole.

A fixed pool of 6 point lights smoothly re-targets as you move between zones,
and per-zone culling renders only your current compartment and its immediate
neighbours.

## Sound

All audio is synthesized in the browser with Web Audio API (`src/audio.js`) and
starts after the first click, tap, or key press. Station room tone, Serath wind,
and the shuttle cabin hum crossfade by zone; the wind rises with altitude and
fades out above the atmosphere. The rover motor, shuttle thrusters (with
lift-off and landing cues), and 3D-panned sliding doors respond to world state.
Audio suspends automatically when the tab is hidden or muted, and degrades
silently if Web Audio is unavailable.

## Diagnostics

URL parameters for testing: `?autoquality=0` disables the automatic render-scale
step-down, `?debug=1` exposes the controls, vehicles, materials, and renderer on
`window.__lilac`, `?stocktoon=1` uses the unmodified three.js toon shader,
`?nomsaa=1` disables multisampling, `?depth=24` adds a stencil buffer to the
scene target, and `?near=0.5` overrides the camera near plane.

## How it is built

```
index.html        page shell, import map, panel markup
styles.css        UI styling
serve.js          zero-dependency static dev server
src/main.js       bootstraps the renderer, builds the world, runs the loop
src/builder.js    toon material factory (shared gradient map, halftone shader
                  injection) and a geometry merger that also emits ink edges
src/materials.js  the violet palette
src/textures.js   procedural canvas textures: speckle, screens, hazard stripes
src/greebles.js   wall dressing generator: plates, screens, pipes, vents, lamps
src/props.js      reusable furniture and prop builders with deck-scoped obstacles
src/room.js       the observation bay, hallway door, airlock tower and ramp
src/hallway.js    the corridor behind the door and the archway into the pod
src/annex.js      the round observation pod: wraparound windows, holo table
src/ship.js       the Ibis-7: hollow hull, canopy, wings, cabin, cockpit
src/rover.js      the six-wheel rover with spinning wheels
src/vehicles.js   rover driving, shuttle flight, chase camera
src/outside.js    terrain, mesas, road, mining camp, crystals, sky rig, motes
src/space.js      asteroid belt, derelict relay, star field, orbit backdrop
src/starship.js   the Shearwater in orbit: hull shell, main-deck zones, light pool, culling
src/post.js       normal and depth pass plus the ink, exposure, and grain composite
src/controls.js   walking with gravity and jumps, vehicle modes, region solver
src/ui.js         panel bindings, hints, HUD, loading screen, settings
src/audio.js      procedural Web Audio engine: ambient beds, machines, 3D doors
src/util.js       seeded RNG and value noise
```

Rendering is three passes per frame: a normal and depth pass of the solid world
(layer 0), the lit scene with `MeshToonMaterial`, and a full-screen composite
that draws outlines where depth or normals jump, applies exposure, and adds
grain. Collision uses simple regions (rectangles, circles, rings) with floor heights;
regions can carry a frame so they move with the shuttle. Overlapping regions at
different storeys are resolved by height `near` (feet height): candidate floors
in `(near + 0.7, near + 2.0)` block the move as too tall a step, while otherwise
the highest floor `<= near + 0.7` wins; obstacles accept optional vertical
`y0`/`y1` spans so upper decks never block storeys below.

## License

Code in this repository is released under the MIT License (see `LICENSE`).
three.js is MIT licensed and loaded from jsDelivr. No third-party assets are
bundled; all textures and geometry are generated in code.
