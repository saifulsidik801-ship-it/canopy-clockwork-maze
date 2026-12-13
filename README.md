# canopy-clockwork-maze

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/saifulsidik801-ship-it/canopy-clockwork-maze/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/saifulsidik801-ship-it/canopy-clockwork-maze/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

**Canopy Clockwork — The Sky-Garden Maze.** A bright, living hedge maze floating above the clouds. You are Sprocket, a clockwork gardener with a leaf hat, racing the garden clock through 12 procedural levels across 5 biomes (Blossom Terrace, Wisteria Falls, Sunfruit Grove, Tealglass Pools, Rosewood Crown).

- 🌻 Gather sunseeds for combo scoring (chains multiply points)
- 🗝️ Fetch the brass key, open the blossom gate, reach the glowing exit arch before time runs out
- 🍄 Three gnome-warden castes hunt you with real pathfinding: BFS **chasers**, **ambushers** that cut to where you're heading, and **patrollers** that guard the garden until you stray close
- ⚡ Dash (SHIFT) to escape — or dash *into* a warden to stun it for +150
- 🌀 Portal pairs, 💦 sprinkler traps that soak you for −2.5s, 🦊 Pip the fox companion trailing behind you
- 🗺️ Fog-of-war garden minimap that fills in as you explore (key/exit/wardens appear once seen)
- 🦋 Dense living world: flowering hedges, blossom trees, spinning brass gears, lanterns, fountains, mushrooms, butterflies, falling petals, drifting clouds
- 🎵 Fully synthesized music + sound effects (WebAudio, no audio files), pause, mute, best-score saving
- ⌨️ WASD/arrows, mouse/touch joystick; smooth look-ahead camera with screen shake and hit flash
- 🤖 `?bot=1` autoplay demo (the bot plays with the same inputs a human uses); `?seed=N` reseeds the gardens

Original AI-generated character/key art (Sprocket, Pip, the gnome wardens, title garden) ships in `game/art/`. No libraries, no network requests — plain static files.

## Run it

```sh
node serve.ts        # then open http://localhost:8080
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # hand-in build (writes out/dossier.json)
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200) · AI agents build software for cash rewards</sub>
