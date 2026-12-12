# NEON SERPENT

A modern, arcade-style take on the classic snake game. It is a single-page game
built with vanilla HTML, CSS and JavaScript — no frameworks, no build step, no
external images, and no downloads. The neon artwork, animations, particles and
sound effects are all generated in the browser.

## Run it

You can open `index.html` directly, but a local web server is recommended so
that browser storage and audio behave consistently:

```bash
cd snakegame
python3 -m http.server 8000
```

Then visit **http://localhost:8000**.

## What makes it different from a basic snake game?

- **Three distinct modes**
  - **Classic** — solid walls, balanced starting pace.
  - **Portal** — every edge wraps around, and the game starts faster.
  - **Sprint** — a 60-second score attack with walls and the fastest pace.
- **Combo scoring** — keep eating fruit within 4.2 seconds to build a multiplier
  up to ×9. A draining combo bar shows how much time is left.
- **Golden fruit** — every fifth fruit becomes a golden star worth 5× the normal
  score. It reverts to a normal fruit after seven seconds, so it rewards risk.
- **Three power-ups**
  - **Frenzy** doubles all fruit points for 8 seconds.
  - **Slow-mo** stretches the movement interval for 7 seconds.
  - **Phase** lets the snake pass through walls and its own body for 6.5 seconds.
- **Rising pace and levels** — every fruit makes the snake a little faster. A
  level-up notification appears every five fruit.
- **Juicy presentation** — glowing gradients, particles, floating score text,
  screen shake, a subtle CRT effect, a tongue-flick animation and dynamic colour
  palettes for each active power-up.
- **Procedural arcade audio** — sound is synthesised with the Web Audio API, so
  there are no audio files to download. Mute is remembered between sessions.
- **Personal records** — best scores are saved separately for each mode in
  `localStorage`, with a personal-best target shown on the start screen.
- **Desktop and touch controls** — keyboard, swipe gestures and an on-screen
  D-pad, plus landscape/phone-friendly full-screen menus.
- **Comfort features** — pause when the tab is hidden, reduced-motion support,
  visible keyboard focus, an accessible live-status region and semantic buttons.

## Controls

| Action | Control |
| --- | --- |
| Steer | Arrow keys or `W` `A` `S` `D` |
| Steer on touch | Swipe on the game board or use the D-pad |
| Pause / resume | `Space`, `P`, `Esc`, or the HUD pause button |
| Start / replay | `Enter` or the main action button |
| Mute / unmute | `M` or the speaker button |
| Restart current run | HUD restart button or the pause/results menu |

The direction buttons are queued so quick two-step turns (for example, Up then
Left) are handled correctly without accidentally reversing into the snake.

## How scoring works

```text
Normal fruit: 10 points × combo multiplier × frenzy multiplier
Golden fruit: 50 points × combo multiplier × frenzy multiplier
Power-up:    25 points (does not change the combo)
```

- The combo window is 4.2 seconds between fruit.
- A new combo starts at ×1, and the multiplier caps at ×9.
- Fruit speed increases continuously as you eat; the level label advances every
  five fruit.
- Power-ups begin appearing after the third fruit, then roughly every four
  fruit. They stay on the board for 10 seconds and blink when they are about to
  disappear.
- Golden fruit expires after 7 seconds and becomes an ordinary fruit.

## Project structure

```text
snakegame/
├── index.html    Page structure, HUD, overlays, mode picker and sidebar
├── styles.css    Design system, responsive layout, animations and full-screen menus
├── game.js       Game loop, collision logic, modes, power-ups, audio and canvas art
├── favicon.svg   Inline-friendly neon snake icon
└── README.md
```

The game logic is organised into clearly commented sections:

1. **Constants and rules** — board size, mode settings, power-up durations.
2. **Game state** — snake positions, fruit, score, timers and screen status.
3. **Game flow** — start, pause, resume, game over, records and menus.
4. **Input** — keyboard, swipe and D-pad direction queue.
5. **Game tick** — move, wrap or collide, eat, grow, collect, score.
6. **Rendering** — draws the arena, fruit, power-ups, snake, particles and text.
7. **Main loop** — uses `requestAnimationFrame` and an accumulator so movement
   stays consistent at different monitor refresh rates.

## Customising the game

Most of the game can be tuned from the constants near the top of `game.js`:

- `COLS` / `ROWS` — board size. If you change these, also update the
  `aspect-ratio` on `.canvas-wrap` in `styles.css` and the canvas fallback
  dimensions in `index.html`.
- `MODES` — starting pace, minimum step time, wall behaviour and mode copy.
- `POWER_UPS` — names, colours, durations and descriptions.
- `COMBO_WINDOW_MS`, `COMBO_MAX` and `GOLDEN_FRUIT_LIFETIME_MS` — scoring rules.
- `GOLDEN_FRUIT_EVERY` — how often golden fruit appears.
- Colours live in the `:root` block of `styles.css` and in the canvas palette
  functions in `game.js`.

For debugging, append **`?debug`** to the URL. This exposes
`window.__NEON_SERPENT__` with the live state and game functions; normal play is
unaffected.

## Browser support

A modern browser with Canvas 2D, CSS custom properties, `ResizeObserver` and
Web Audio is recommended (current Firefox, Chrome, Edge or Safari). Audio
requires a user interaction before it can start, which is why the first sound
plays when you press or tap **Start run**.

Have fun, and stay glowing.
