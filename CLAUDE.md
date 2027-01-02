# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Two games, one repository

VioletNova is an educational arcade game: a ship flies through gaps in obstacles on nine worlds, each with its own gravity, while the assistant NOVA-22 teaches astronomy. It exists twice, and the two share no code:

- **Root (`main.py`, `src/`, `assets/`)**: the original, Python + Pygame, 2D.
- **`jogo-3d/`**: the full 3D remake for the browser. TypeScript, Three.js, Vite and Bun; no UI framework, no physics engine, no backend. It deploys to Vercel from `main`, with `jogo-3d` as Root Directory.

The Python game is the reference for the 3D one: rules, numbers and texts come from it. Every intentional difference is listed in `jogo-3d/README.md` under "O que é diferente"; update that list when a rule diverges.

## Directives for both

- UI text, code comments and docs are in Brazilian Portuguese. Identifiers are in English, except ids such as `terra` and `facil` in the 3D game.
- Educational content must be scientifically accurate. In the 3D game every fact needs its source in `jogo-3d/docs/ciencia.md`, and a test checks that.
- Keep colour choices and text accessible.
- World order: Terra, Mercúrio, Vênus, Marte, Júpiter, Saturno, Lua, Urano, Netuno. The Moon comes after Saturn.

## Python game

```bash
pip install -r requirements.txt
python main.py          # run from the repository root: asset paths are relative
```

There are no tests and no linter. To check that it starts without a display:

```bash
SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy timeout 10 python main.py
```

### Architecture

`src/main.py` runs the 60 fps loop: `input_handler.handle_events()`, `game.update()`, `game.draw()`. `Game` (`src/game.py`) owns all the mutable state, and each manager (`state_manager`, `input_handler`, `ui_manager`, `game_mechanics`, `collision_manager`, `weapon_system`, `visual_effects`) takes the `Game` instance and reads and writes its attributes directly. States are integer constants in `src/config.py`. Gravity, quiz questions, hints and score goals per planet are in `src/planet_data.py`; planets are keyed by English name and translated with `PLANET_NAME_PT`.

Cycle of a world: reach the goal in `LEVEL_PROGRESSION_THRESHOLDS` → `QUIZ` → right answer → `TRANSITION` (welcome voice) → `game.reset(new_planet=True)` → `PLAYING`. A wrong answer goes through `QUIZ_FAILURE` and back to `PLAYING`.

### Things that bite

- Change state with `state_manager.change_state()`. Assigning `game.state` alone does not update `state_manager.current_state` or its timers.
- Use `import src.config as config` and read `config.GAME_FONT`. The fonts are `None` until `src/main.py` creates them, so `from src.config import *` copies `None`.
- `Game.update()` catches `AttributeError`, prints `Error in update: ...` and carries on. A typo looks like a frozen game: read the console.
- Reaching the goal is handled in three places that behave differently: `GameMechanics.check_progression` (passing an obstacle), `CollisionManager._check_level_progression` (collectibles) and `WeaponSystem.update` (shots). `GameMechanics.handle_collectible_effect` is not called by anyone; the live one is in `CollisionManager`.
- Difficulty changes lives, item chances and the time between obstacles, not their speed. Speed grows 10% per planet.
- `PlanetTracker.save` in `src/highscore.py` has its own planet list, with the Moon in a different position from `create_planet_data()`.
- Playing on Easy rewrites `planet_progress.json`, which is tracked by git. Don't commit that change by accident.

## 3D game

Run everything from `jogo-3d/`:

```bash
bun install
bun run dev                                  # http://localhost:5173
bun run typecheck
bun run build                                # typecheck + static site in dist/
bun test                                     # everything, about 90 s
bun test tests/flow.test.ts                  # one file
bun test tests/flow.test.ts -t "volta curta" # tests whose name matches
```

There is no linter; `tsconfig.json` is strict and rejects unused locals and parameters.

### Architecture

`App` (`src/app.ts`) is the only place where everything meets. Each frame (`App.step`):

1. **`src/flow/`** decides which screen comes next, lives, progress and when NOVA-22 speaks. `Flow` knows nothing about rendering, sound or clocks: it takes `Action`s and simulation events, changes `state`, and queues `FlowEvent`s that `App.handle` carries out.
2. **`src/sim/`** is the physics, gates, items and weapon, with no drawing. Fixed step of 1/120 s and seeded randomness, so the same seed gives the same course. It reports `SimEvent`s.
3. **`src/flight.ts`** joins one `Sim` to the ship, camera, sound and world, and builds the `Frame` that every visual `Part` reads (`src/render/types.ts`).
4. **`src/scenes/`** (menu, cabin, dialogue, victory) cover the flight; **`src/ui/`** is plain DOM drawn from `state`.

Because flow and simulation are pure, most behaviour is tested without a browser. Put new rules there, not in the UI or in `App`.

- **Tuning**: every number that changes the feel is in `src/config.ts`. `CFG.original` holds the Pygame values in pixels per frame, converted to metres.
- **Content**: worlds, levels, facts, dialogue, songs and credits are data in `src/data/`.
- **Worlds**: `src/worlds/<id>/index.ts` exports `make(tier)`, which returns a `WorldScene` (light, parts and how formations react to hits). Each one is a separate chunk loaded on demand, and only the current and the next world stay in memory. Shared pieces are in `src/worlds/kit/`. The sun and the camera direction are the same in every world, so light and shadow are baked into the textures.
- **Quality**: `Tier` 0, 1 or 2 (weak device, phone, computer) picks geometry and files, often with a `-0`, `-1` or `-2` suffix. `AutoQuality` (`src/quality.ts`) then lowers sharpness, lens and shadows if the frame rate drops. Heavy work on the main thread must call `breath()` (`src/pace.ts`) between pieces, so loading the next world does not stall the flight.

### Trying things out

URL parameters open a flight directly and never touch the saved progress: `?mundo=marte&nivel=medio&controle=toque&piloto&semente=7&q=0`. The README explains them, and these are missing there:

- `?parado`: time only advances with `jogo.step(1 / 60)` in the console (`window.jogo` is the `App`).
- `?tela=pausa&mundo=marte` (dev server only): one UI screen, without the game. `?cena=viagem&mundo=marte`: the whole game already on that screen. The names are in `src/ui/gallery.ts`.

`scripts/fotos.cjs` takes repeatable flight screenshots with Playwright, with the dev server running.

### Generated files

Almost everything in `public/` comes from `scripts/`, and the top of each script says which originals and packages it needs; the originals are not in the repository. Terrain heights live in TypeScript (`heightfield.ts` or `relief.ts` in the Moon, Mercury, Mars and Venus folders) and the ground textures are baked from them: changing the heights or the sun means baking again. New third-party assets go into `public/licencas.txt`.

### Product decisions

- Hold to thrust is the default; one impulse per tap is the alternative.
- No quiz in this version: its explanations became facts told by NOVA-22.
- Violet, the cat astronaut, appears only in scenes outside the flight.
- The HUD is minimal: no boxes, at most three text sizes per screen, white plus a single alert colour. The rule is at the top of `src/ui/base.css`.
- Frame rate comes before looks when the two conflict.
