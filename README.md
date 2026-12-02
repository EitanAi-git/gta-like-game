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

- **City**: a procedurally generated 9×9-block city with a downtown of glass towers, brick neighbourhoods, parks, a central plaza, beaches and a container port.
- **Day/night cycle**: one in-game day lasts 16 real minutes. The sky changes colour, windows light up, there are stars and a moon, street lamps light the road, and cars have working headlights.
- **On foot**: walk, sprint, jump, punch, and use a pistol, SMG or shotgun. Aim over the shoulder with a crosshair, reload, and get recoil.
- **Driving**: arcade physics with weight transfer, handbrake drifts, tyre smoke, damage, smoke and fire, and explosions. Eight vehicle types including a sports car, muscle car, van, taxi, police cruiser and SWAT van.
- **Vehicles**: enter, exit or carjack any car with **F**. Drivers get pulled out and run away.
- **Traffic AI**: cars stay in the right-hand lane, turn at intersections, brake for obstacles and pedestrians, and honk when stuck.
- **Pedestrians**: they walk the sidewalks and cross streets, flee from gunfire, fight back sometimes, drop cash, and get thrown when hit by a car.
- **Wanted level (1–5 stars)**: crimes need witnesses. Police respond with:
  - patrol cars, then pursuit cars that ram you
  - cops on foot who arrest you at 1 star and shoot at 2+
  - SWAT vans at 4+ stars
  - a helicopter with a searchlight at 4+ stars
- **Losing the cops**: get out of the flashing search circle on the minimap and stay hidden, or use the Paint & Spray shop.
- **Busted / Wasted**: you respawn at the police station or hospital and pay a fee.
- **Money**:
  - rob 24/7 Marts (hold **E**)
  - crack bank vaults (hold **E**; guards show up and the heat goes to 4 stars)
  - mug people, pick up hidden cash packages, and earn mission rewards
- **Gun shop**: buy weapons, ammo, armor and first aid.
- **Five story missions**, started from the yellow marker at the Den:
  1. Wheels of Fortune: steal a sports car against the clock
  2. Special Delivery: a package run with the police on your tail
  3. Loose Ends: take out a gang boss and his bodyguards
  4. Downtown Dash: a checkpoint race across the city
  5. The Big Score: rob the National Bank and escape
- **HUD**: rotating minimap with GPS route, full city map (**M**) with clickable waypoints, health and armor bars, stars, money counter, speedometer and mission timer.
- **Sound**: every effect is synthesized with Web Audio (engine, siren, guns, explosions, UI).
- **Saving**: progress saves automatically to `localStorage`.

## Controls

| Key | Action |
| --- | --- |
| W A S D | Move / drive |
| Mouse | Look (click the game to lock the mouse) |
| Shift | Sprint |
| Space | Jump / handbrake |
| F or Enter | Enter / exit / carjack a vehicle |
| Left / right mouse | Shoot / aim |
| 1–4, Q, mouse wheel | Switch weapon |
| R | Reload |
| E | Interact (start missions, rob, shop, respray) |
| H | Horn |
| V | Camera distance |
| M | City map (click to set a waypoint) |
| Esc / P | Pause |

## Performance

These keep the frame rate smooth:

- Buildings, roads and props are merged into a few large meshes.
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
js/world.js       city generation, colliders, road graph + pathfinding
js/textures.js    procedural canvas textures
js/sky.js         sky dome, sun/moon, day-night cycle
js/vehicle.js     car models, physics, collisions, traffic AI
js/character.js   humanoid model + animation
js/peds.js        pedestrians, cops on foot, NPC combat
js/player.js      player controller + third-person camera
js/combat.js      weapons, hit detection, explosions
js/police.js      wanted system, police AI, helicopter
js/missions.js    story missions, robberies, shops, markers
js/hud.js         HUD, minimap, map, shop UI
js/audio.js       synthesized audio
js/pickups.js     cash / health / armor / ammo pickups
```
