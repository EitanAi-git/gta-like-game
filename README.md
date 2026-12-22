# Harbor City Hustle

An open-world 3D crime sandbox that runs in the browser. It's built with [three.js](https://threejs.org/), and everything is generated in code: no image, model or audio files.

## Run it

ES modules need a local web server. Opening `index.html` straight from disk won't work. From the project folder, run one of these:

```bash
python3 -m http.server 8000
```

```bash
npx serve .
```

Then open <http://localhost:8000>. three.js is bundled in `lib/`, so the game works offline. It also works as-is on GitHub Pages.

## Features

### A big city
- 28×28 blocks, about 2.3 km across, built procedurally.
- Districts:
  - a downtown of glass towers
  - midtown shops with awnings
  - an industrial port
  - suburbs of pitched-roof houses with lawns and driveways
  - parks and palm-lined beaches
- Street furniture: traffic lights, benches, bins and hydrants.
- Day/night cycle: lit windows, stars and moon, street-lamp light on the road, car headlights.

### The island
Harbor City sits in the middle of an island about 17 km across, roughly 50 times the land of the city alone, with room for a lot of players.
- **Frostpeak Mountains** (north): peaks over 300 m with snow caps, rocky cliffs and pine forests.
- **Whispering Woods** (west): dense oak and pine forest.
- **Sundown Desert** (south-west): dunes, red mesas, cactus and scrub.
- **Blackwater Swamp** (south): murky shallow water, mossy cypress, dead trees and reeds.
- **Greenfield Farms** (east): fields of wheat and crops, red barns and silos, and lakes.
- **Harbor Bay** by the docks, meadows between the regions, and sandy beaches all round the coast.
- Highways run out of the city in four directions and join a ring road (~4 km out) and a coast road (~7 km out). Traffic drives faster on them.
- Five country towns: **Pinewood**, **Timber Creek**, **Dust Hollow**, **Bayou Springs** and **Lakeside**. Each has houses, a gas station and a mix of a 24/7 store (robbable), a burger joint, a gun shop, a clinic (you respawn at the nearest one) and a sheriff's office.
- Cabins, farmsteads, desert trailers and swamp shacks dot the countryside.
- Off-road driving: cars tilt with the ground and slow down on climbs. Shallow water slows you down; drive into deep water and the engine floods. On foot you can wade and swim.
- Trees and boulders are solid. Police chase you across the fields, and the helicopter stays above the hills.

### Living the life you want
- **Normal life**:
  - drive taxi shifts (get in any cab and press **E**)
  - deliver food for Big Bite Burgers
  - buy a house (sleep and save, fetch your cars from its garage)
  - buy new outfits at Threads
  - eat to heal
- **Police career**:
  - join at any police station
  - go on duty for a uniform, taser and pepper spray
  - respond to callouts: fleeing suspects, armed robberies and violent drunks
  - stun suspects, then press **E** to arrest them
  - earn a salary, rank up from Officer to Chief, and toggle your siren with **G**
  - committing crimes on duty gets you fired
- **Gangs**:
  - join the **Serpents** (green) or the **Royals** (purple) at their hangouts
  - your gang has your back on its turf, and the rival gang shoots on sight
  - gang jobs: turf wars, product runs and protection money
  - rank up from Recruit to Boss
- **Car dealership**: Premium Motors has a showroom with 8 models, from a $9k hatchback to a $220k supercar. Owned cars, including the car you start with, show on the map. Press **C** to have one delivered to the nearest road, or fetch it from any home garage.

### Crime
- Rob 24/7 Marts and bank vaults, or mug people (aim a gun at them, or pepper-spray them, then press **E**).
- **Mugging**: walk up to anyone and press **E**. With a gun it almost always works; bare-handed they may run or fight back. Wallets hold $20–$180, and now and then someone rich carries $300–$900.
- **Witnesses take time to call the cops**:
  - **Immediate:** murder, running someone over, attacking police and bank jobs, or any crime a cop sees.
  - **2–5 seconds**, while a witness phones it in: store robbery 2 s, carjacking and assault 3 s, mugging and gunshots 4 s, threatening 5 s. If the witness doesn't survive the call, nothing is reported.
  - A victim with no other witnesses only sometimes calls it in, and more slowly.
- **Wanted level (1–5 stars)**: cops arrest and tase at 1 star and shoot at 2+, then come SWAT vans and a helicopter with a searchlight.
- Lose the cops by leaving the search circle or using Paint & Spray.

### Weapons
- Fists, baseball bat, knife, pepper spray, taser (police), pistol, SMG, shotgun, assault rifle and rocket launcher.
- Shooting a car sets it on fire and it explodes; hit the fuel tank at the back for extra damage.
- Gangs, cops and criminals fight each other as well as you.

### Driving
- Arcade physics with drifting, damage, smoke and fire.
- Rounded car models with wheel arches, sloped windshields and spoked wheels.
- Traffic that follows lanes, and parked cars in driveways and lots.

### Story
- Five story missions, started at the yellow marker at the Den.

### Interface and sound
- Minimap with GPS route and gang territories.
- Full map (**M**) of the whole island with place names, zoom, clickable waypoints and a legend. GPS routes follow the highways.
- Synthesized sound, and saving to `localStorage`.

### Big money (high risk)
Press **J** (or the PHONE button) to open your phone:
- **Armored trucks** carry $9k–$16k. Damage one until it stops, beat the guards, then hold **E** at the back doors. Wreck it and the cash burns.
- **Diamond Exchange heist**: smash 6 display cases for up to $40k. You get 3 stars at once, guards appear, and SWAT arrives halfway through.
- **Street races** at the Midnight Runners meet: bet $1k / $5k / $25k against 3 AI racers. 1st place pays 3×, 2nd gets your bet back, and the cops may show up.
- **Export orders**: steal a tracked sports car (2 stars) and ship it at the docks. Pays up to $32k, minus damage.
- **Hit contracts**: kill a target with 2–4 armed bodyguards, then lose the cops. Pays $10k–$15k.
- **Lucky 7 Casino**: roulette (2× or 36×) and slots.
- **Businesses**: a car wash ($40k), warehouse ($90k) or nightclub ($180k) earns money every in-game hour into a safe. Gangs may raid it, and you have 100 seconds to defend it.

### Mobile
On a phone or tablet, the game shows touch controls automatically. Buttons are labelled with their keyboard keys (F, E, Q, R, SPACE…, FIRE stays FIRE); switch to word labels in the editor.
- **Customize Controls** (pause menu or main menu): drag any button or the joystick, resize buttons, set opacity, and edit on-foot and in-car layouts separately. Saved on the device.
- **Aim lock**: quick-tap the aim button (RMB) to lock aiming on; tap again to unlock. Holding it aims temporarily.
- **iPhone fullscreen**: Safari on iPhone can't make web pages fullscreen. Use **Share → Add to Home Screen** and open the game from the icon to play fullscreen; the game shows this tip once. Android goes fullscreen and locks landscape automatically.

The controls are:
- a joystick to walk and drive
- drag on the right side to look around
- buttons for fire, aim, jump/brake, car, interact, weapon and reload
- a top bar with map, phone, call car, camera and pause

Graphics default to Low for speed. Play in landscape.

### Difficulty
Choose **Easy**, **Medium** or **Hard** in Settings (main menu or pause menu):

| | Easy | Medium | Hard |
|---|---|---|---|
| Damage you take | 60% | 100% | 150% |
| Enemy accuracy | 70% | 100% | 130% |
| Police units | fewer | normal | more |
| Time to lose the cops | shorter | normal | longer |
| Witness call delay | 1.6× slower | normal | faster |
| Health regenerates to | 75 | 50 | 25 |
| Mission timers | +30% | normal | −15% |
| Mission rewards | normal | normal | +25% |

## Controls

| Key | Action |
| --- | --- |
| W A S D | Move / drive |
| Mouse | Look (click the game to lock the mouse) |
| Shift | Sprint |
| Space | Jump / handbrake |
| F or Enter | Enter / exit / carjack a vehicle |
| Left / right mouse | Shoot / aim |
| 1–9, 0, Q, mouse wheel | Switch weapon |
| R | Reload |
| E | Interact (missions, shops, jobs, rob, arrest) |
| Right mouse at people | Make them put their hands up |
| E next to people | Mug them |
| G | Police siren (in a police car) |
| H | Horn |
| V | Camera distance |
| C | Call one of your cars (starter car or bought ones) |
| J | Phone: contracts, tips and waypoints to heists |
| M | Island map (click to set a waypoint) |
| Esc / P | Pause |

## Performance

These keep the frame rate smooth:

- The city is split into chunks. Only chunks within view distance are drawn, and small details only up close.
- The countryside streams in as 640 m terrain tiles around you (one per frame, spread over two frames) and far tiles are freed, so the huge island costs about the same as a small one. Forests are instanced, and their density follows the Graphics setting.
- Buildings, roads and props are merged into a few large meshes per chunk.
- Street lamps and trees are drawn with GPU instancing.
- Each car and person is built from a handful of vertex-coloured meshes. A typical frame uses about 40–170 draw calls.
- Distant cars and pedestrians are culled, and traffic and crowds spawn and despawn around the player.
- If the frame rate drops below 45 FPS, the game lowers its render resolution automatically.
- The **Graphics** setting has Low, Medium and High levels, which change shadows, render resolution and view distance.

## Project layout

```
index.html        UI markup, menus
css/style.css     HUD and menu styling
lib/              three.js (MIT)
js/main.js        renderer, game loop, menus, save, death/arrest
js/world.js       city generation, colliders
js/land.js        island layout: road network + pathfinding, biomes, terrain height
js/terrain.js     streamed terrain tiles, vegetation, highways, country towns, water, island map
js/textures.js    procedural canvas textures
js/sky.js         sky dome, sun/moon, day-night cycle
js/vehicle.js     car models, physics, collisions, traffic AI
js/character.js   humanoid model + animation
js/peds.js        pedestrians, cops on foot, NPC combat
js/player.js      player controller + third-person camera
js/combat.js      weapons, hit detection, explosions
js/police.js      wanted system, police AI, helicopter
js/missions.js    story missions, robberies, respray, markers, job runner
js/careers.js     police / gang / civilian careers, jobs, shops, dealership, houses
js/hustles.js     armored trucks, jewelry heist, street races, exports, hits, casino, businesses
js/touch.js       mobile joystick, look pad and buttons
js/geom.js        merges primitives into single vertex-coloured meshes
js/hud.js         HUD, minimap, map, shop UI
js/audio.js       synthesized audio
js/pickups.js     cash / health / armor / ammo pickups
```
