# Mahjong

A 3D mahjong game for the browser. You play against 3 bots. Online rooms for friends are not built yet.

## Play

Open `game/index.html` in a browser. You need to be online, because the 3D library (Three.js) and fonts load from the internet.

## Files

- `game/engine.js`: the rules, points and bots. No screen code.
- `game/table3d.js`: the 3D table, tiles, dice and dragging
- `game/draw.js`: tile faces
- `game/app.js`: turns, clock, voice, buttons and score screens
- `game/engine.test.js`: rule tests

The full rules and points are on the Rules page in the game.

## Test

```
cd game
node --test
```
