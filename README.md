# BASILISK REALM — 20-Level Campaign

## ▶ Play online

### **[Click here to play Basilisk Realm](https://saisubhashree.github.io/snakegame/)**

**Hosted link:** https://saisubhashree.github.io/snakegame/

No install or terminal needed — open the link on any modern desktop or mobile browser and play. Player accounts, progress, lives and high scores are saved locally in each visitor's own browser.

A playful snake campaign built with vanilla HTML, CSS and JavaScript — no frameworks, no build step, no external images and no downloads. Every visual, particle and sound effect is generated in the browser. The entire UI uses a pixel-art RGB interface with black/white outlines, while the canvas playfield (snake, orbs, hazards and living realm backdrop) stays smooth and unpixelated.

## Run it locally (optional)

The game is hosted on GitHub Pages, but you can also run it locally. You can open `index.html` directly, though a local web server is recommended so browser storage and audio behave consistently:

```bash
cd snakegame
python3 -m http.server 8765 --bind 127.0.0.1
```

Then visit **http://localhost:8765**.

> If port `8765` is busy, choose any free port, e.g. `python3 -m http.server 8790 --bind 127.0.0.1`, and open that matching address. Keep the terminal/server running while playing.

## Campaign at a glance

- **20 levels** with individual point targets, hazard mixes and pacing.
- **Levels 4, 8, 12, 16 and 20 are SPECIAL levels** — untimed, with a white hunter snake and a harder mix of every mechanic. They get progressively harder (`4 < 8 < 12 < 16 < 20`).
- **All other levels are regular levels** with a **90-second (1.5 minute) clock**. Their pace, targets and hazards increase progressively and stay below the special levels.
- **Eye-catching full-screen note pop-up before every level** appears over the whole screen after clicking Start Level, with a large title, four stat tiles, colorful “What’s in this level” feature cards (big badge, bold feature name, one short explanation line) and a compact “Quick rules” list instead of paragraphs. Every level mentions the **Split snake** feature and the split / split-clash rules; newly introduced features/rules are tagged `NEW`.
- **5 daily lives** and a persistent campaign map saved locally in the browser.
- **Player login / sign-up profiles** so multiple players on the same browser each keep their own levels, lives, high scores and settings.

## Orb values & scoring

Orbs stay on the board for a limited time and up to 10 are present at once.

| Orb | Points | Growth effect |
| --- | ---: | --- |
| **Blue** | **+3** | Grows the snake by 1 segment |
| **Green** | **+2** | Grows the snake by 1 segment |
| **Pink** | **+4** | Grows the snake by 1 segment |
| **Red** | **-5** | Shrinks the snake by 1 segment |
| **Black** | **-3** | Shrinks the snake by 1 segment |

- **Ten-orb corruption:** the moment 10 orbs are on the board, 3 random orbs turn red (`-5`) and 2 turn black (`-3`). The remaining 5 are blue, green or pink.
- **Score floor:** if your score reaches **-25** at any moment, the level ends immediately.
- **Level target:** reach the level's target score before the clock runs out (regular levels) or while surviving the white hunter (special levels). Clearing a level unlocks the next one.
- **Orb expiry:** expiring orbs blink and show a countdown ring before vanishing.

## Hazards & features

### Bombs
Bombs sit on the grid. Entering a bomb cell with any of your snake heads causes instant game over.

### Frozen blocks
Entering a frozen cell freezes that snake for **7 seconds**. The level clock, orb spawning/expiry and the white snake keep moving while it is frozen. The frozen snake shows a ring and countdown.

### Teleport holes
Holes come in linked pairs marked with a number and a matching colour. Entering one hole makes the snake head exit from its twin. Holes never overlap bombs, ice, the grey hunter hole or orb spawn cells.

### Split snake (all levels)
Split is available on every level from the start, using the always-visible **Split** button in the level HUD, the `Q` key, or the Split button in the brief. You need at least **4 snake segments** and the level's points threshold: early levels unlock it at 8–18 points and levels 8–20 use the full **20 points** (the exact threshold is shown on the Split button and in the level's feature notes). Once ready, press `Q` or tap **Split**:

- Your tail half becomes an **autonomous snake** that hunts for positive orbs and avoids hazards.
- Each division doubles the pace and speeds up orb spawning and fading (`×2`, `×4`, `×8`…).
- Existing orbs also begin fading twice as fast at the moment of division.
- Split collision rules:
  - **Head-on** between your divided snakes → instant game over.
  - **Head hits another snake's body** → the victim is cut from that segment back; you lose **1 point per removed segment**; the colliding snake does not grow from the hit.
  - **Head hits another snake's tail** → the entire victim snake is devoured, losing points for its whole length; the colliding snake does not grow.

### White hunter (special levels)
A grey hole sits in a corner of every special level.

- On a 10-second cycle the **white snake** emerges from the grey hole.
- It hunts the player's snake for **10 seconds**, then returns to the grey hole before re-emerging later.
- **Any contact** between the white snake and any of your snakes is instant game over.
- Later special levels have a faster, longer and smarter hunter (`greedy` → shortest-path `hunter` → predictive lead), paired with denser hazards.

## Lives

- You have **5 lives per local day** (reset automatically when the date changes).
- **Failing a level, restarting a level or quitting a level each costs 1 life.**
- Clearing a level costs no life. Retrying right after a failure opens the level brief without charging an extra life for the failure that just happened.
- Restart and Quit are both available from the Pause overlay (Restart is also on the HUD while playing). Both clearly warn that 1 life is lost.
- **Hourly life regeneration:** whenever a life is missing, one lost life regenerates **every hour**, one at a time, up to 5 (a full refill from zero takes 5 hours).
- If all 5 lives are used, play on uncleared levels is blocked only until the **next single life arrives after 1 hour**. As soon as that 1 life returns, the Start button unlocks and the player can play with it while the remaining lives continue regenerating hour by hour. The hourly timer keeps ticking on schedule even if a freshly regained life is spent.
- **Cleared levels are free practice:** replaying a level you have already cleared never costs a life — failing it, quitting it, restarting it from the pause menu or using the HUD restart button leaves your lives and hourly regeneration timer completely untouched (and does not start a new timer). Cleared levels remain playable for free even while you have 0 lives; their Start button shows **Replay level XX · free**, their brief footnote and pause/game-over notes explain that no life is lost, and Retry stays available. Uncleared/locked levels still require a life.
- Live countdowns show the time to the next life (`Next life in 0:59:59`) in the menu, sidebar, pause overlay and game-over overlay, and the Start button enables automatically the moment a life is regained.
- Lives, hourly regeneration timer, muted sound, cleared levels, unlocked levels, selected level and per-level best scores persist per profile in `localStorage`:
  - Guest save: `basilisk-realm:campaign:v1`
  - Player account registry: `basilisk-realm:accounts:v1`
  - Active session: `basilisk-realm:session:v1`
  - Each player's save: `basilisk-realm:user:<id>:save:v1`

## Player accounts (login / sign up)

Use the **Login / Sign up** button in the top bar (or the player button on the campaign map) to open the pixel account modal.

- **Log in** with your player name or email plus password.
- **Sign up** with a player name (3–16 letters, numbers or underscores), email and password (6+ characters, confirmed). New players start with a fresh personal save, separate from Guest.
- **Switch player / Log out** from the account modal. Logged-in players can keep playing, switch directly to another profile or log out to Guest.
- **Session remembered:** reloading the page restores the last signed-in player and their save.
- **Guest mode** still works without an account; guest progress stays separate from every player profile.
- **Per-profile progress:** unlocked levels, cleared levels, best scores, target selection, daily lives, hourly life-regeneration timer, selected level and mute setting are all stored separately for each player.
- **Password handling:** passwords are salted and hashed with SHA-256 via Web Crypto (with a deterministic fallback if Web Crypto is unavailable, e.g. `file://`). Plain-text passwords are never stored.
- **Scope:** this is a static front-end game with no server backend, so accounts and progress live in this browser on this device only (`localStorage`). They are local player profiles, not cloud-synced accounts; clearing site data removes them.
- Opening the account modal from inside a level pauses the game first. Closing the modal returns to where you were; logging in/switching/logging out returns to that profile's campaign map.

## Visual style & living realms

- **Fang logo:** the top-left logo mark is a pair of white snake fangs with a black outline and gum arch (also used for the favicon).
- **Pixel interface everywhere outside the canvas:** the campaign map/home screen, top bar, HUD, status chips, sidebar, toast, D-pad, level brief, pause, game-over and level-clear overlays all share the playful pixel-art look — flat RGB red/green/blue/yellow tiles, chunky black borders with white outer rings, hard offset shadows, a sky-blue checker backdrop, and a monospace pixel-style type treatment. There is no neon glow, blur, gradient or chromatic effect in the UI.
- **Smooth playing surface:** only the canvas playfield stays smooth — snakes, orbs, hazards, particles, floating score text and the living realm backdrop are never pixelated.
- **Five living realm backdrops** cycle across levels (`level = (id - 1) % 5`):
  - **Grassland** — grass tufts, wildflowers, mushrooms, butterflies and drifting petals.
  - **Lotus Pond** — rippling water, lotus pads, blossoms, reeds, stones, koi, and wake rings around swimming snakes.
  - **Underground Soil** — brown earth strata, curling roots, cracks, buried stones, pebbles, worms and drifting dirt motes.
  - **Desert** — warm dunes, sand ripples, cacti, rocks, dry shrubs, a rolling tumbleweed and swaying foreground cacti.
  - **Treasure Vault** — an open overflowing treasure chest, scattered gold coin piles, crowns, necklaces, goblets, a royal orb and scepter, rubies, emeralds, sapphires, diamonds, amethysts and topazes.
- **Full-page living pixel garden backdrop:** instead of living in a separate sidebar section, the pixel garden fills the entire page background behind both the homepage and level pages. It is a viewport-sized low-resolution pixel canvas (`image-rendering: pixelated`) with drifting clouds, a pixel sun, distant hills, a checker meadow, winding footpath, swaying outlined flowers, butterflies, two burrows and a large pond with lily pads, lotus blossoms and reeds. A golden pixel basilisk roams the grass, slips into one burrow, reappears from the other, slides into the pond, swims around for several seconds with pixel ripples, climbs out and wanders the grass again in a continuous loop. The home overlay uses a translucent pixel-sky backdrop so the garden shows around the campaign map (and above hidden page chrome on phones), while level pages show the garden around the game card, sidebar and footer.
- **Ambient garden on every level canvas:** each realm gets a themed bottom-left vignette drawn behind hazards and gameplay — a grassy bank with swaying thematic flowers, two burrow holes, and a small pond with lily pads and lotus blossoms. A small, semi-transparent decorative snake loops through the scene: roams the grass → enters burrow A → emerges from burrow B → enters the pond and swims around for a bit → exits and wanders the grass again. Scene colours adapt to Grassland, Lotus Pond, Underground Soil, Desert and Treasure Vault.
- **Purely decorative:** the garden snake and flowers never touch, block, collide with or alter the player's snakes, hazards, targets, clocks, lives or orbs; they are painted into the backdrop layer behind the playfield contents.
- **Reactive, non-interrupting:** backdrops never change grid movement, hitboxes, timers or scoring. They only react visually — water rings and droplets, bending/swept grass, dirt crumbs, sand puffs, and treasure glints/sparkles spawn as your snakes move. The brief pop-up names the realm and notes that it is purely cosmetic.

## Level list

| # | Level | Type | Realm | Target | Clock | Features |
| ---: | --- | --- | --- | ---: | --- | --- |
| 1 | First Bite | Regular | Grassland | 12 | 1:30 | Standard board · split 8+ |
| 2 | Minefield | Regular | Lotus Pond | 16 | 1:30 | 4 bombs · split 10+ |
| 3 | Wormholes | Regular | Underground Soil | 18 | 1:30 | 1 teleport pair · split 12+ |
| 4 | Ghost in the Grid | **Special** | Desert | 22 | No limit | 3 bombs · white hunter (slow, top-right hole) · split 14+ |
| 5 | Deep Freeze | Regular | Treasure Vault | 22 | 1:30 | 4 frozen blocks · split 14+ |
| 6 | Cold Iron | Regular | Grassland | 25 | 1:30 | 5 bombs · 3 frozen blocks · split 16+ |
| 7 | Frost Gates | Regular | Lotus Pond | 28 | 1:30 | 4 bombs · 3 frozen · 1 teleport pair · split 18+ |
| 8 | Hunting Season | **Special** | Underground Soil | 31 | No limit | 5 bombs · 3 frozen · 1 teleport pair · white hunter (bottom-left) · split 20+ |
| 9 | Double Trouble | Regular | Desert | 30 | 1:30 | 3 bombs · 1 teleport pair · split 20+ |
| 10 | Split Decision | Regular | Treasure Vault | 32 | 1:30 | 4 bombs · 1 teleport pair · split 20+ |
| 11 | Triple Threat | Regular | Grassland | 34 | 1:30 | 4 bombs · 3 frozen · 1 teleport pair · split 20+ |
| 12 | Pale Pursuit | **Special** | Lotus Pond | 39 | No limit | 6 bombs · 4 frozen · 1 teleport pair · split 20+ · white hunter (shortest path, top-left) |
| 13 | Twin Portals | Regular | Underground Soil | 36 | 1:30 | 4 bombs · 3 frozen · 2 teleport pairs · split 20+ |
| 14 | Bomb Circuit | Regular | Desert | 38 | 1:30 | 6 bombs · 3 frozen · 2 teleport pairs · split 20+ |
| 15 | Overdrive | Regular | Treasure Vault | 40 | 1:30 | 6 bombs · 4 frozen · 2 teleport pairs · split 20+ |
| 16 | White Out | **Special** | Grassland | 50 | No limit | 8 bombs · 5 frozen · 2 teleport pairs · split 20+ · predictive white hunter (bottom-right) |
| 17 | Pressure Point | Regular | Lotus Pond | 45 | 1:30 | 6 bombs · 4 frozen · 2 teleport pairs · split 20+ |
| 18 | Kill Box | Regular | Underground Soil | 47 | 1:30 | 7 bombs · 4 frozen · 2 teleport pairs · split 20+ |
| 19 | Final Gauntlet | Regular | Desert | 49 | 1:30 | 8 bombs · 5 frozen · 3 teleport pairs · split 20+ |
| 20 | The Last Serpent | **Special** | Treasure Vault | 60 | No limit | 9 bombs · 6 frozen · 3 teleport pairs · split 20+ · fastest predictive white hunter (top-right) |

Levels are unlocked in order. Cleared levels can be replayed from the campaign map.

## Soundtrack

All music is synthesised live with the Web Audio API — no audio files are downloaded. The `Music` sequencer schedules soft voices (marimba, kalimba, flute, Rhodes-style electric piano, bells, warm pads, sine/triangle bass and gentle echo) with a low background mix.

- **Homepage:** a soft, playful C-major tune with a light swing, marimba melody, warm pad, soft bass and occasional bell sparkles (8-bar loop, 102 BPM).
- **Five realm tunes** — one for each background theme:
  - **Grassland:** warm kalimba melody in G major at 82 BPM.
  - **Lotus Pond:** dreamy flute melody with wide echo in D major at 72 BPM.
  - **Underground Soil:** mellow Rhodes-style tune in A minor at 66 BPM.
  - **Desert:** airy flute melody over Em–Cmaj7–G–D at 78 BPM.
  - **Treasure Vault:** gentle music-box bell melody in F major at 74 BPM.
- The active tune changes automatically between the home tune and each level's realm tune (including the brief preview). Pausing, failing or clearing a level softly ducks the current tune instead of cutting it off.
- Browsers require a user gesture before audio can play, so until that first gesture the speaker icon shows the sound-off state with a “Click or tap anywhere to start sound & music” hint. The very first click/tap/key unlocks both soundtrack and effects; clicking the speaker icon once at that point turns sound on instead of muting. Turning the tab hidden fades the music to silence and restores it when you return.
- The speaker button / `M` mutes and unmutes both sound effects and music, and the setting is remembered.

## Controls

| Action | Control |
| --- | --- |
| Steer | Arrow keys or `W` `A` `S` `D` |
| Steer on touch | Swipe on the board or use the D-pad |
| Split snake | `Q` or the always-visible **Split** button (all levels, 4+ segments, level points threshold shown in the brief) |
| Pause / resume | `Space`, `P`, `Esc`, or the labeled **Pause** button in the level HUD |
| Restart level (−1 life) | HUD restart button or Pause overlay |
| Quit level (−1 life) | Pause overlay |
| Start / begin / next / retry | `Enter` or the focused button |
| Mute / unmute sound & music | `M` or the speaker button |

The game auto-pauses when the tab is hidden.

## Interface

- **Account bar & modal:** top-bar profile chip (Guest or signed-in player name + initial) and a pixel account modal with Guest/signed-in status, Log in / Sign up tabs, validation messages, Switch player, Log out and Continue as guest.
- **Campaign map (pixel home overlay):** 20 RGB realm-coloured level tiles (cleared/locked/special badges), daily lives banner with next-life countdown, selected level preview, player account button and pixel sidebar panels, floating over the full-page living garden background.
- **HUD:** signed score / target, level `xx/20`, regular clock or special hunter timer (`NEXT` / `HUNT`), lives pips, an always-visible labeled **Split** button (yellow, turns green and pulses when split is ready), a labeled **Pause** button (blue), and restart.
- **Status bar:** orb counter (`ORBS n/10`, highlighted at 10), active effect chips (frozen countdown, pace multiplier, white hunter state) and level type.
- **Canvas:** living Grassland / Lotus Pond / Underground Soil / Desert / Treasure Vault backdrop, coloured numeric orbs, bombs with fuses and danger rings, frosted ice crystals, numbered portal pairs, grey corner hunter hole, main/split/white snakes, particles and floating score text.
- **Sidebar:** selected level brief + feature tags + campaign progress, orb value legend, and lives panel, floating above the full-page living pixel garden backdrop.
- **Pixel overlays:** campaign map, pre-level brief, pause, level failed and level cleared / campaign complete all use pixel cards with RGB accents and black/white outlines while keeping keyboard focus handling and reduced-motion support.
- **Readable larger type:** interface fonts across the home screen, HUD, sidebar, account modal, pause/results cards and brief pop-up have been increased for easier reading, with responsive sizes on phones.
- **Full-screen level brief pop-up:** clicking Start Level opens a centered modal over a dimmed backdrop covering the whole screen — bold title, 4 stat tiles (target, clock, type, lives/replay), a 3-column/2-column grid of color-coded feature cards (`HUNT`, `BOMB`, `ICE`, `WARP`, `SPLIT`, `REALM`, etc.) with one-line explanations, a two-column quick-rules checklist, and large Begin Level / Campaign Map buttons. Everything fits on desktop without scrolling; on phones the card scrolls cleanly.

## Project structure

```text
snakegamewebapp/
├── index.html    HUD, canvas, overlays, level map/brief and sidebar
├── styles.css    Basilisk Realm design system, campaign UI, responsive/mobile menus
├── game.js       Levels, rules, lives, loop, collisions, rendering, SFX and soundtrack
├── favicon.svg   Basilisk snake icon
└── README.md
```

`game.js` is organised top-to-bottom into:

1. Constants, levels and rules
2. Browser references
3. Saved data, lives and procedural sound
4. Game state
5. Small helpers (grid maths, formatting, pips, BFS pathfinding)
6. Level layouts and campaign UI
7. Screens and game flow
8. Input
9. Game tick — orbs, hazards, white snake, division and collisions
10. Canvas drawing
11. HUD, animation loop and startup

## Debug hook

Append **`?debug`** to the URL to expose `window.__BASILISK_REALM__` with the live state, current profile save, level data, `MUSIC_TRACKS`, `Music` and functions such as `startLevelAttempt`, `requestBrief`, `stepGame`, `attemptSplit`, `updateTimers`, `spawnBall`, `spawnWhiteSnake`, `createPlayerAccount`, `authenticatePlayer`, `signOutPlayer`, `getCurrentUser`, `openAccountOverlay`, `syncLives` and `spendLife`. Normal play is unaffected.

## Customising

Most rules live near the top of `game.js`:

- `BALL_TYPES` — orb values, names and colours.
- `THEMES`, `THEME_ORDER` — realm labels, accents and the cycle assigning Grassland, Lotus Pond, Underground Soil, Desert and Treasure Vault to levels.
- `MUSIC_TRACKS`, `MUSIC_MASTER_VOLUME` — the homepage tune and five realm tunes (BPM, swing, chords, melodies, bass, instrument voices, echo and mix levels).
- `LEVEL_BLUEPRINTS` — level names, targets, base pace, bombs/ice/portals, division, hunter settings and corner hole.
- `MAX_ORBS`, `BALL_SPAWN_MS`, `BALL_LIFETIME_MS` — orb board cap and timing.
- `FREEZE_MS`, `WHITE_CYCLE_MS`, `WHITE_CHASE_MS` — frozen and white hunter timings.
- `SPLIT_MIN_SCORE`, `SPLIT_MIN_LENGTH`, `SEGMENT_PENALTY` — division requirements and cut penalty.
- `MAX_LIVES`, `HOUR_MS` — daily lives and the hourly one-life-at-a-time regeneration timer.
- `NEGATIVE_FLOOR`, `NORMAL_LEVEL_MS` — score floor and regular level clock.

## Browser support

A modern browser with Canvas 2D, CSS custom properties, `ResizeObserver`, `localStorage` and Web Audio is recommended (current Firefox, Chrome, Edge or Safari). Audio requires a user interaction before it can start, which happens when you press a button such as **Start level**.
