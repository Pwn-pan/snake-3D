# 3D Snake (Unity)

A snake game that lives in a cube — you can move forward, sideways, **and up and down**.

![Menu](docs/screenshots/menu.png)
![Gameplay](docs/screenshots/gameplay.png)

[中文说明](README.md)

## Download

Windows 64-bit build (unzip and run `Snake3D.exe` — Unity is not required):

| Version | Highlights | Download |
|---|---|---|
| **v1.4** | Server-side score verification (anti-cheat), easy-mode farming fix, stability improvements | **[Download](https://github.com/Pwn-pan/snake-3D/releases/download/v1.4/3Dsnake_v1.4.zip)** (28 MB) |
| v1.3 | Skin system, Laoda theme, second-person camera, translucent UI | [Download](https://github.com/Pwn-pan/snake-3D/releases/download/v1.3/3Dsnake_v1.3.zip) (28 MB) |
| v1.1 | Cloud leaderboard, nickname, audio volume control | [Download](https://github.com/Pwn-pan/snake-3D/releases/download/v1.1/3D._v11_.zip) (26 MB) |
| v1.0 | Difficulty & map selection, pause, game-over screen | [Download](https://github.com/Pwn-pan/snake-3D/releases/download/v1.0/3D._v10_.zip) (26 MB) |
| v0.9 | First playable version | [Download](https://github.com/Pwn-pan/snake-3D/releases/download/v0.9/3D._v9_.zip) (25 MB) |

> Latest release is recommended; older builds are kept for reference.

Requirements: Windows 10 / 11 (64-bit) and a DX11-capable GPU. **No Unity installation or runtime is required.**

## Controls

| Input | Action |
|---|---|
| `A` / `D` | Turn left / right 90° relative to the current heading |
| `W` / `S` | Keep climbing / descending (press `A`/`D` to level out) |
| `Shift` | Boost — the body lights up |
| Left mouse drag | Orbit the camera (free view) |
| Mouse wheel | Zoom |
| `Esc` / `P` | Pause |
| `R` | Restart after game over |
| `L` | Toggle the layer highlight (debug) |

## Rules

- You spawn at the exact centre of the map. The starting length depends on difficulty (1 / 3 / 5 segments).
- The body grows segment by segment; eating food adds one more.
- Hitting a wall or your own body **does not kill you instantly** — the snake stops and a grace window opens (about one move interval). Turn into a free direction to escape; run out of time and the run ends.
- Reaching the target score wins the run.

## Difficulty & Maps

| Difficulty | Target score | Start length |
|---|---|---|
| Easy | 20% of all cells | 1 segment |
| Normal | 30% of all cells | 3 segments |
| Hard | 50% of all cells | 5 segments |

| Map | Food | Easy / Normal / Hard target |
|---|---|---|
| 3×3×3 | 1 | 5 / 8 / 14 |
| 5×5×5 | 2 | 25 / 38 / 62 |
| 7×7×7 | 3 | 69 / 103 / 172 |

> Targets use `Mathf.RoundToInt` (ties round to even), so 5×5×5 Hard is 62, not 63.

## Features

- **Grid logic, smooth visuals** — the simulation steps one cell every 0.5 s while the renderer interpolates between cells; turns are only accepted on grid points.
- **A body that fills its path** — every visited cell has solid geometry, with extra filler blocks at corners, so the snake never shows gaps.
- **Procedurally synthesised audio** — a 16-second looping soundtrack (chords, bass, melody, percussion) and every sound effect are synthesised at runtime. The Laoda theme additionally ships a face texture, an iced-tea model and its own sound effects.
- **Two camera modes** — a fixed third-person view that orbits the head on a circle (the head stays centred), or a free orbit view around the map.
- **Real-time lighting** — a directional light that follows the camera, a point light attached to the head, fog, soft shadows.
- **Layer highlight** — the horizontal layer containing the head is outlined with translucent blocks and a wireframe box, making height easy to judge.
- **Cheat-resistant leaderboard** — one board per difficulty + map, storing nickname, score and run time; a name keeps only its best run. The score is computed by the server, which replays the run — the client cannot inflate it (see below).
- Settings (volumes, speed, camera responsiveness, view mode) persist through `PlayerPrefs`.

## Leaderboard anti-cheat

The leaderboard does not take the client's reported score at face value — editing it in memory would be
trivial. Instead the client records the **run seed** and **every step direction** (3 bits per step),
and the server replays the whole run to **compute the true score itself**. If the two disagree, the
submission is rejected.

For this to work, food placement moved to a dedicated deterministic random stream (the global one gets
consumed by particle effects and camera shake, so it cannot be reproduced), letting the server recreate
exactly the same food positions.

The server also validates that the trail is legal, that the score stays within the map's bounds, that
the elapsed time is long enough to cover those steps, and rejects resubmitting the same run via a
`runId`.

> Deployment and rule-sync notes: **[docs/排行榜部署.md](docs/排行榜部署.md)**.
> The game rules exist twice — client and server — and must be kept in sync.
> `tools/simcheck/` verifies that they agree.

## Opening in Unity

1. Install **Unity 2022.3 LTS** (developed on 2022.3.62f3c1).
2. Unity Hub → Add → select this folder.
3. **The first open takes 1–2 minutes** — Unity generates `Library/` and imports assets. This is expected.
4. Open `Assets/Scenes/Game.unity`.
5. Press Play.

The scene is already wired up:

```
Main Camera   + CameraOrbit + LightFollowCamera + AudioListener
Directional Light
Game          + SnakeGame + MenuUI + AudioManager
```

## Building for Windows

From the editor menu:

```
Snake → Build Windows
```

Or headless, with the editor closed:

```bash
Unity.exe -batchmode -quit -projectPath "<repo path>" -executeMethod SnakeBuild.BuildWindows
```

Output goes to `Builds/Win64/Snake3D.exe`. `Snake → Setup Scene` regenerates a fully configured scene.

## Project layout

```
Assets/
├── Snake/
│   ├── SnakeGame.cs          Core: grid movement, collision, rendering, lighting, layer highlight
│   ├── MenuUI.cs             Code-built UI: menu, difficulty, map, settings, pause, results
│   ├── CameraOrbit.cs        Fixed and free camera modes
│   ├── LightFollowCamera.cs  Directional light that tracks the camera
│   ├── AudioManager.cs       Procedural music and sound effects
│   ├── GameSettings.cs       PlayerPrefs-backed settings
│   ├── LeaderboardClient.cs  Leaderboard client (including the local board)
│   ├── Skins.cs              Skin definitions and procedurally generated patterns
│   ├── SliderReleaseSound.cs Plays a preview when a slider is released
│   └── Sim/                  Leaderboard verifiability (rules must match the cloud function)
│       ├── DeterministicRng.cs  Deterministic RNG (food placement)
│       ├── SnakeSim.cs          Reference implementation of the game rules
│       └── TrailCodec.cs        Move-trail encoding
├── Editor/
│   ├── SnakeBuild.cs         One-click scene setup + player build
│   └── ShaderIncluder.cs     Adds custom shaders to the build (otherwise stripped)
├── Resources/                Audio and texture assets
├── Scenes/Game.unity         Ready-to-play scene
└── *.shader                  Outline / sky / soft-shade and other custom shaders

cloudfunctions/snake/         Leaderboard cloud function (Tencent CloudBase)
├── index.js                  Entry point: GET /top, POST /submit
├── lib/sim.js                Reference implementation of the game rules (server side)
├── lib/rng.js                Deterministic RNG
├── lib/trail.js              Move-trail encoding
├── lib/validate.js           Server-side validation
└── test/validate.test.js     Unit tests for the validation logic

tools/simcheck/               Consistency verification (needs the dotnet SDK)
├── UnityReplica.cs           A replica of SnakeGame's behaviour
├── Program.cs                Generates test cases
└── check.js                  JS-side comparison

docs/排行榜部署.md            Leaderboard deployment and rule-sync notes
```

## License

MIT
