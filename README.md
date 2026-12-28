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
- **Hollow Dead Forest** (south-east): grey ground, dense bare trees, stumps and fallen logs.
- **Greenfield Farms** (east): fields of wheat and crops, red barns and silos, and lakes.
- **Harbor Bay** by the docks, meadows between the regions, and sandy beaches all round the coast.
- Highways run out of the city in four directions and join a ring road (~4 km out) and a coast road (~7 km out). Traffic drives faster on them.
- Five country towns: **Pinewood**, **Timber Creek**, **Dust Hollow**, **Bayou Springs** and **Lakeside**. Each has houses, a gas station and a mix of a 24/7 store (robbable), a burger joint, a gun shop, a clinic (you respawn at the nearest one) and a sheriff's office.
- Cabins, farmsteads, desert trailers and swamp shacks dot the countryside.
- Off-road driving: cars tilt with the ground and slow down on climbs. Shallow water slows you down; drive into deep water and the engine floods. On foot you can wade and swim.
- Trees and boulders are solid. Police chase you across the fields, and the helicopter stays above the hills.

### The sea, islands and boats
The world is about 25 km across: open sea surrounds the main island, with six smaller islands in it.
- **Palm Cay** (beach resort) and **Gullhaven** (fishing village) have walk-in houses, a 24/7 store and a burger joint.
- **Verdant Isle** is jungle, **Lantern Rock** has a lighthouse on its summit, **Gravewood Isle** has dead woods and a shipwreck, and **Castaway Key** hides a chest. No ferry goes there.
- Three marinas (east, south and west, at the ends of the highways) and the city docks have piers with moored boats.
- **Boats**: dinghy, jet ski, speedboat, trawler and yacht. Press **F** to board from a pier or from the water. They bob, lean, leave a wake and run aground in the shallows (reverse to get off).
- Buy boats at the docks, marinas and villages. **C** brings your boat to the nearest dock.
- The **ferry** at every dock takes you to any other dock.
- Other boats sail around, and from 2 stars police boats chase you.
- Next to a pier, press **Space** to climb out of the water.

### Walk-in buildings
- All suburb and town houses, the homes you can own, and the 24/7 stores, gun shops, tool shops, clothes shops, burger joints, jewelry store and car dealer are open. There is no loading screen, and the inside is the same size as the outside.
- Houses have furnished rooms, and two-storey ones have stairs. The Skyline Penthouse has an elevator.
- Shop menus and store robberies are at the counter. People and police follow you inside.

### NPC crime
- Now and then people in the city commit crimes: muggings, street fights, car thefts, store robberies and rare shootings. They never affect your wanted level.
- Police respond and chase. **On-duty police players** get an alert and a map blip: stun the suspect, hold **E** to cuff, then walk them to a police car for a bonus or have them picked up.
- Only police can arrest. Arresting someone innocent is a strike, and three strikes gets you fired.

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
  - stun suspects, then hold **E** to cuff them
  - earn a salary, rank up from Officer to Chief, and toggle your siren with **G**
  - committing crimes on duty gets you fired
- **Gangs**:
  - join the **Serpents** (green) or the **Royals** (purple) at their hangouts
  - your gang has your back on its turf, and the rival gang shoots on sight
  - gang jobs: turf wars, product runs and protection money
  - rank up from Recruit to Boss
- **Car dealership**: Premium Motors has a showroom with 8 models, from a $9k hatchback to a $220k supercar. Owned cars and boats, including the car you start with, show on the map. Press **C** to have one delivered to the nearest road, or fetch it from any home garage.

### Crime
- Rob 24/7 Marts and bank vaults, or mug people (aim a gun at them, or pepper-spray them, then press **E**).
- **Mugging**: walk up to anyone and press **E**. With a gun it almost always works; bare-handed they may run or fight back. Wallets hold $20–$180, and now and then someone rich carries $300–$900.
- **Witnesses take time to call the cops**:
  - **Immediate:** murder, running someone over, attacking police and bank jobs, or any crime a cop sees.
  - **2–5 seconds**, while a witness phones it in: store robbery 2 s, carjacking and assault 3 s, mugging and gunshots 4 s, threatening 5 s. If the witness doesn't survive the call, nothing is reported.
  - A victim with no other witnesses only sometimes calls it in, and more slowly.
- **Wanted level (1–5 stars)**: cops arrest and tase at 1 star and shoot at 2+, then come SWAT vans and a helicopter with a searchlight.
- **Police cars** slow down and stop beside you instead of running you over. Lightly bumping one is not a crime: a medium hit gets a warning, and a second one soon after or a hard ram gives a star.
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
- Full map (**M**) of the main island, the sea and the other islands with place names, zoom, clickable waypoints and a legend. GPS routes follow the highways, and the sea lanes between docks.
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

### Accounts
**LOG IN / GUEST** in the main menu:
- **Sign up** with a username and password (no email). Your progress is saved to your account and follows you to any device. A new account starts with the progress on your device.
- **Play as guest** with just a name. You can use multiplayer, and your progress stays on that device.
- Your save also stays on the device, so you can keep playing offline. If you played on two devices at once, the game asks which save to use.
- There is no email, so a forgotten password can't be reset from the game.

Accounts use [Supabase](https://supabase.com/). The key in `js/account.js` is the public one. The rules in `supabase/migrations/` let each player reach only their own save.

### Multiplayer (beta)
Play with 2 to 6 players. There is no server to host: the players' browsers connect directly to each other.
1. One player (the host) opens **MULTIPLAYER** in the main or pause menu and presses **HOST A GAME**. The game shows a 6-digit code.
2. Everyone else opens **MULTIPLAYER**, types the code and presses **JOIN**. The same code works for all of them while the host's game is open.

- You share the same streets, people, cars, explosions and time of day. You can ride in each other's cars, and press **GO TO** in the multiplayer menu to join someone.
- Everyone keeps their own money, missions, wanted level and save. The host chooses whether players can hurt each other.
- The world keeps running while you're in a menu. If the host leaves, the game carries on as single player for everyone else.
- The host's device passes everything on, so a computer with good Wi-Fi should host. Everyone needs the same game version.
- The free public PeerJS service (`0.peerjs.com`) looks up the 6-digit codes, and public STUN servers (Google, Cloudflare) tell each browser its own address. They help players connect; no game data goes through them. If PeerJS is down, the menu offers an invite link instead.
- Players can see each other's internet address: only share your code with people you trust. The host can remove a player, which also changes the code.
- Some school, work and mobile networks block direct connections.
- Not shared yet: police helicopters, shop clerks, and arresting a suspect from a friend's game.

### Difficulty
Choose **Easy**, **Medium** or **Hard** in Settings (main menu or pause menu):

| | Easy | Medium | Hard |
|---|---|---|---|
| Damage you take | 60% | 100% | 150% |
| Enemy accuracy | 70% | 100% | 130% |
| Police units | fewer | normal | more |
| Police health / damage / accuracy | 70% / 70% / 80% | 100% | 135% / 120% / 115% |
| Police speed | 88% | 100% | 110% |
| Time between police reinforcements | longer | normal | shorter |
| Wanted level gained per crime | 75% | 100% | 125% |
| Police helicopter arrives at | 5 stars | 4 stars | 3 stars |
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
| Space | Jump / handbrake / climb out of the water |
| F or Enter | Enter / exit / carjack a vehicle or boat |
| Left / right mouse | Shoot / aim |
| 1–9, 0, Q, mouse wheel | Switch weapon |
| R | Reload |
| E | Interact (missions, shops, jobs, rob, arrest) |
| Right mouse at people | Make them put their hands up |
| E next to people | Mug them |
| G | Police siren (in a police car) |
| H | Horn |
| V | Camera distance |
| C | Call one of your cars or boats |
| J | Phone: contracts, tips and waypoints to heists |
| M | Island map (click to set a waypoint) |
| Esc / P | Pause |

## Performance

These keep the frame rate smooth:

- The city is split into chunks. Only chunks within view distance are drawn, and small details only up close.
- The countryside streams in as 640 m terrain tiles around you (one per frame, spread over two frames) and far tiles are freed, so the huge island costs about the same as a small one. Open sea is one flat piece per tile.
- Trees, plants, rocks and lamps are instanced and grouped in small cells. Only the cells on screen are drawn: full models up close, light ones further away.
- People and cars that are off screen or fully behind buildings are not drawn or animated. They keep moving, so nothing changes in the game.
- Rooms are built only when you come close, a bit per frame, and removed when you leave.
- Buildings, roads and props are merged into a few large meshes per chunk.
- Each car and person is built from a handful of vertex-coloured meshes. A typical frame uses about 40–170 draw calls.
- Traffic and crowds spawn and despawn around the player.
- If the frame rate drops below 45 FPS, the game lowers its render resolution automatically.
- The **Graphics** setting has Low, Medium and High levels, which change shadows, render resolution and view distance.
- **Ultra** is a separate graphics mode: real clouds, haze that matches the sky, waves with reflections and foam, leafy trees and grass that move in the wind, detailed ground and roads, windows with rooms behind them, contact shadows, light shafts, soft glow and a film-style finish. Motion blur has its own switch. Low, Medium and High are not affected by it. The strength of every effect is set in `CFG` at the top of `js/ultra.js`.
- Cars, people and weapons also have detailed models in Ultra: windows you can see through, seats and drivers, real wheel rims, faces, hands, and knees and elbows that bend. Their size stays the same, so driving and aiming don't change. The switches are at the top of `js/ultra.js` (`models`, `carDistance`, `peopleDistance`).
- Everything also moves better in Ultra. People plant their feet when they walk and run, lean into turns, breathe, hold weapons with both hands, reload, swim, stumble, fall and get up again. Drivers turn the wheel, you climb in and out of cars, cars rock on their springs, boats ride the swell, the helicopter leans into turns, and cash flies to you when you pick it up. It only changes the picture, not how the game plays. The switch is `motion` at the top of `js/ultra.js`; the numbers are in `js/ultraanim.js` and `js/ultramotion.js`.
- Ultra is remembered per device, so logging in on a phone never switches it on there.

## Project layout

```
index.html        UI markup, menus
css/style.css     HUD and menu styling
lib/              three.js and PeerJS (both MIT)
js/main.js        renderer, game loop, menus, save, death/arrest
js/world.js       city generation, colliders
js/land.js        island layout: road network + pathfinding, biomes, terrain height
js/terrain.js     streamed terrain tiles, vegetation, highways, country towns, water, island map
js/scatter.js     draws trees, plants, rocks and lamps (only what is on screen)
js/shadowcull.js  leaves out shadows that can't land on the screen (same picture, less work)
js/treeshadows.js Ultra: keeps tree shadows and redraws a tenth of them each frame
js/culling.js     skips people and cars that can't be seen
js/interiors.js   walk-in houses and shops: rooms, stairs, doors, furniture
js/islands.js     marinas, docks, island villages, lighthouse
js/boats.js       boats, NPC and police boats, boat shop, ferry
js/gps.js         map routes along roads, round lakes and over the sea
js/account.js     accounts, guest name and cloud saves
js/net.js         multiplayer (beta): shares players, people and cars
js/rtc.js         direct browser connections, invite and reply codes
js/room.js        6-digit game codes (uses lib/peerjs.min.js, MIT license)
js/netui.js       multiplayer menu
js/crime.js       crimes committed by NPCs, suspects and arrests
js/textures.js    procedural canvas textures
js/sky.js         sky dome, sun/moon, day-night cycle
js/ultra.js       Ultra graphics: sky, water, surfaces, final picture
js/ultraswap.js   Ultra graphics: puts the detailed cars, people and weapons in and out
js/ultracars.js   Ultra graphics: detailed cars and wheels
js/ultrapeople.js Ultra graphics: detailed people and weapons
js/ultraanim.js   Ultra graphics: how people move
js/ultramotion.js Ultra graphics: how cars, boats, the helicopter, doors and pickups move
js/ultrashape.js  Ultra graphics: tools for building smooth models
js/ultramodels.js Ultra graphics: trees, plants, grass and rocks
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
