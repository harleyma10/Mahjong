# Mahjong

A 3D mahjong game for the browser. Play online with friends using a room code, or alone against 3 bots.

## Two versions

- `game/` is the normal game, with the house rules enforced. It is served at `/`.
- `game/freedom/` is the no-rails table: draw and throw any time, sneak and swap tiles, call out cheaters (called Dragonlord's Table),
  and arrange your tiles freely on the table. It is served at `/freedom/`.

## Run it on your computer

```
npm install
npm run dev
```

Then open the address it prints. Playing alone also works by opening `game/index.html` directly.
You need to be online, because the 3D library (Three.js) and fonts load from the internet.

## Files

- `game/engine.js`: the rules, points and bots
- `game/room.js`: one table: seats, turn clocks, bots, and what each player is allowed to see
- `game/table3d.js`: the 3D table, tiles, dice and dragging
- `game/draw.js`: tile faces
- `game/app.js`: the screens, buttons and voice
- `server/worker.js`: the online server, for Cloudflare Workers. Each room is one Durable Object.
- `test/`: tests for the rules and the rooms

The full rules and points are on the Rules page in the game.

## Fair play

The server deals and keeps every hand. Each player's browser is only ever sent that player's own tiles
(`viewFor` in `game/room.js`, checked in `test/room.test.js`). The shuffle uses secure random
numbers. After a throw there is a short pause. It lasts longer when someone is deciding whether to take the tile.
Changes the host makes to points or scores are announced to the whole table.

## Test and publish

```
npm test
npm run deploy
```
