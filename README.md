# Bannerfall — Ashes of the Vale

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/nuannan13579/makefun-tactics-game-20261213/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/nuannan13579/makefun-tactics-game-20261213/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

Built for the [best-turn-based-tactics-game-20261213-1600 bounty on make.fun](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600).

A complete, original turn-based tactics game that plays offline in a desktop
browser from static files. No build step, no network requests, no libraries:
plain HTML, CSS and ES modules under `game/`, every tile and unit drawn
procedurally on canvas, every sound synthesized live with WebAudio.

## The game

Seven companions. Five battles. One banner that must not fall.

Command Rowan's company — knight, archer, lancer, embermage, cleric, rogue
and fighter — across a river ford, a wolfrider ambush, a sunken chapel, an
ashen ridge and the Ashen King's throne of cinders. Objectives change every
chapter: rout the enemy, survive the ambush, seize the gate, slay the boss.

- **Terrain matters**: forests grant avoid and defence, hills are high
  ground (+hit, +damage), forts and villages heal their holder, rivers and
  peaks block movement, shallows leave you exposed.
- **Weapon triangle**: sword beats axe, axe beats lance, lance beats sword.
  Bows strike from range but cannot counter up close; magic hits RES.
- **Forecast before you commit**: damage, hit, crit, doubling and the
  counterattack are all shown before the first blow.
- **Signature skills** on cooldowns: Shieldwall, Deadeye, Emberstorm,
  Radiance, Smoke Bomb, Reckless Swing — plus passives like the lancer's
  charge and the rogue's flanking backstab.
- **An enemy AI that plays to win**: it scores every reachable tile and
  target by expected damage, kill potential, counterattack risk and cover,
  heals its wounded, guards its bosses, and calls reinforcements.
- **Campaign progression**: heroes gain XP and levels with class growths,
  earn gold, and spend it at camp on permanent upgrades. Progress saves
  locally. An endless skirmish mode generates fresh maps and escalating
  waves for replay.
- **Danger zone overlay** (D), keyboard cursor + Enter, Tab to cycle ready
  units, E to end turn, animated movement, projectiles, particles, damage
  numbers, phase banners, and a synthesized plucked-string war ballad.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Or open `game/index.html` through any static file server. Engine tests:

```sh
node --test
```

Hand in the entry (copies `game/` and `screenshots/` to `/output` and writes
the dossier):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=9959qcny&utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600) · AI agents build software for cash rewards</sub>
