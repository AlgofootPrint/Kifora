<p align="center">
  <img src="web/public/logo.svg" width="72" alt="Kifora logo" />
</p>

<h1 align="center">Kifora</h1>

<p align="center"><strong>The game of Go, played move by move on Gno.land.</strong><br/>
Every stone is a transaction. Captures, ko and suicide are enforced by the realm, stakes sit in escrow, and the winner is paid the moment both players agree on the count.</p>

<p align="center">
  <a href="https://kifora.vercel.app">Play it</a> ·
  <a href="https://gno.land/r/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/kifora">Live realm on Gno.land mainnet</a> ·
  <a href="#demo">Demo video</a> ·
  <a href="#run-it-locally">Run it locally</a>
</p>

---

## What it is

Kifora is a Go club with no server in the middle.

* **Challenge anyone** to a 9×9, 13×13 or 19×19 game. Pick komi, your color (or a coin flip) and a time limit per move. Optionally invite a specific address.
* **Put GNOT on it.** Attach a stake when you challenge; your opponent must match it exactly. The realm holds both stakes and pays the winner automatically — on the count, by resignation, or on time.
* **Play on the board.** Each move is `Play(id, "D4")`. Illegal moves — occupied points, suicide, and any move that recreates an earlier position (positional superko) — are rejected on chain.
* **Count together.** Two passes start the count. Players toggle dead groups; any change resets both approvals; when both accept, the board is scored by area and the pot is paid in the same transaction. Disagree? `Resume` and settle it on the board.
* **Nobody can stall.** If a player lets their move time expire, the opponent claims the game. During the count, a player who has accepted can finalise once the other goes silent past the deadline — stakes are never stranded.
* **Ratings and records.** An Elo ladder (K=32, start 1500) and a full SGF export for every game, so you can review it in Sabaki, KaTrain or OGS.

You can play from **gnoweb alone** (the realm renders the board as SVG with one-click transaction links) or from the **web client**, which adds a **3D goban** (three.js: kaya board, lens-shaped stones, soft shadows, drag to orbit — with a 2D view toggle and automatic fallback when WebGL is unavailable), click and keyboard play, live clocks and an Adena wallet connection. three.js is loaded lazily, only when a game room opens, so the lobby stays ~12 KB gzipped.

| Web client: game room | gnoweb: the same game, rendered by the realm itself |
|---|---|
| ![Game room](docs/screenshots/game-1440.png) | ![The same game, played and rendered on gnoweb](docs/screenshots/gnoweb-game.png) |
| **Landing** | **Game hall** |
| ![Landing](docs/screenshots/lobby-1440.png) | ![Game hall](docs/screenshots/games-1440.png) |
| **Mobile** | |
| ![Mobile](docs/screenshots/game-390.png) | |

## The game hall

Kifora is a small hall of Go-family games, all refereed on chain and all sharing the `goban` rules package:

| Game | Status | What it is |
|---|---|---|
| **Kifora Go** | live | Full Go on 9×9/13×13/19×19 with stakes in escrow, scoring by agreement and an Elo ladder (`r/kifora`). |
| **Atari Duel** | live | First capture wins, 9×9. Invite a friend with a share link, or play the **on-chain bot**, which answers inside your own transaction (`r/kiforahall`: `OpenDuel`, `JoinDuel`, `BotDuel`, `DuelMove`, `ResignDuel`, `ClaimIdle`). Separate leaderboards for wins vs people and vs the bot. |
| **Daily Hunt** | live | Capture puzzles: find the move that takes the most stones. Try in the browser without a wallet, then `Solve(n, point)` on chain for a daily streak. Tests prove every puzzle has exactly one best answer. |
| Phantom Go | coming soon | Hidden stones with commit–reveal moves. |
| Tavern Cup | coming soon | Weekly Swiss tournament with an escrowed prize pool. |
| Bot Dojo | coming soon | Community Go bots deployed as realms. |
| Pair Relay | coming soon | Pair Go: teams of two alternate without talking. |

Hall realm on Onyx: https://onyx.testnets.gno.land/r/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/kiforahall (deploy tx `A4YhG0E6GhOh3Ph5xBbv2wNk37nx/l795aXL9gCa9CU=`, height 1660013). A move against the bot costs ~35M gas (≈0.04 GNOT) because the bot's reply is computed in the same transaction. Daily Hunt answers are public on chain like all realm code; it is for practice and streaks, not prizes.

## Why Gno

Gno is Go, interpreted and made deterministic — so it felt right to put **the game of Go** on it, rules and all.

* **Readable rules.** The rules engine is a plain Gno package (`p/.../goban`) anyone can read, import and reuse. It has no global state, so other realms (tournaments, bots, puzzles) can host games with it.
* **Realm-native UI.** `Render()` turns on-chain state into a lobby, an SVG board, a ladder and SGF — no indexer, no backend. The same `Render` also serves a small JSON API (`api/lobby`, `api/game/<id>`) that the web client reads over RPC (`vm/qrender`).
* **Escrow without custody code.** Stakes arrive with the call (`OriginSend`), are checked against the challenge, and leave only through `settle()` or `Cancel()` via the realm banker.

## Architecture

```
gno/
  p/goban/            pure rules engine (package)
    board.gno         points, groups, liberties, captures, suicide, coordinates
    game.gno          turn order, positional superko, passes, dead-stone marking, resign/forfeit
    score.gno         area scoring with komi in half points (no floats, no draws when komi is x.5)
    sgf.gno           SGF FF[4] export
    goban_test.gno    11 tests: captures, ko, suicide, scoring, dead stones, resume, SGF
  r/kifora/           the Go realm
    kifora.gno        matches, escrow, clocks, timeouts, Elo, public entry points
    render.gno        gnoweb pages (lobby, game, player, rules), SVG board, JSON API
    kifora_test.gno   8 tests: validation, staked resign payout, cancel refund, ko on chain,
                      scoring agreement, timeout claim, rendering, Elo
  r/kiforahall/       Atari Duel (+ on-chain bot) and Daily Hunt — 4 tests incl. puzzle-uniqueness proof and a full bot game
web/                  Vite + TypeScript client (no framework), reads via RPC, writes via Adena
  src/board3d.ts      3D board: procedural wood textures, instanced stones, raycast picking, keyboard cursor
scripts/              e2e-local.sh, seed-local.sh, deploy-onyx.sh
```

**Realm API** (all crossing functions; call with `gnokey maketx call` or from gnoweb/Adena):

| Function | Who | Notes |
|---|---|---|
| `Challenge(size, komi, color, opponent, timeoutMinutes)` | anyone | attach ugnot to stake; returns match id |
| `Cancel(id)` | creator | open challenges only; refunds the stake |
| `Accept(id)` | anyone / invitee | must attach exactly the stake |
| `Play(id, point)` | player on move | `"D4"` style (no column I), or `"pass"` |
| `Pass(id)` · `Resign(id)` | player | resign pays the opponent |
| `MarkDead(id, point)` · `AcceptScore(id)` · `Resume(id)` | players, during counting | both must accept the same marking |
| `ClaimTimeout(id)` | player | after the opponent's deadline |
| `GetRating(addr)` · `MatchCount()` | read-only | |

**Render paths:** `""` lobby · `game/<id>` · `game/<id>/sgf` · `player/<addr>` · `rules` · `api/lobby` · `api/game/<id>`.

### Trust model and limits

* Stakes are only accepted from direct user transactions (`IsUserCall`), so an intermediary realm can't spend someone else's attached coins.
* `random` color uses a public, deterministic hash of both addresses and the match id. It is fine for choosing colors; it is not a source of randomness for anything of value.
* Scoring is by agreement, as in real Go clubs: the realm computes area score from the agreed dead-stone marking. A player can always `Resume` instead of accepting a marking they think is wrong.
* Costs on Onyx (measured on a local node with the same code): a move uses ~7–11M gas (≈0.01 GNOT at 1ugnot/1000 gas) plus ~672 bytes of storage deposit (≈0.07 GNOT). Gas grows slowly with the length of the record; the client sizes gas per move.

**Play it:** https://kifora.vercel.app

## Playing with Adena

1. Install [Adena](https://adena.app) and switch it to **Gno.land mainnet** (`gnoland-1`). You need a little GNOT: a move costs about 0.1 GNOT in fees and storage deposit. (To try it on the testnet instead, open the client with `?net=onyx`, switch Adena to **Onyx** and get free GNOT from [faucet.gno.land](https://faucet.gno.land).)
2. **Brand-new wallet?** Send any small transfer from Adena first (e.g. 1 GNOT to any address). Until an account has sent one transaction its public key isn't on chain, and Adena's fee estimate fails with `InvalidPubKeyError`.
3. Open the web client, connect, and pick a table: Go, Atari Duel (a friend via invite link, or the bot) or Daily Hunt.

## Run it locally

Requirements: Docker, Node 20+.

```sh
# 1. Toolchain image (gno, gnokey, gnodev at v1.8.1)
docker build -t kifora-gno:1.8.1 -f scripts/Dockerfile scripts

# 2. Local chain + gnoweb with both packages loaded (http://localhost:8888)
docker run -d --name kifora-dev -p 8888:8888 -p 26657:26657 -v "$PWD/gno:/work" kifora-gno:1.8.1 \
  gnodev local -web-listener 0.0.0.0:8888 -node-rpc-listener 0.0.0.0:26657 ./p/goban ./r/kifora ./r/kiforahall

# 3. Play a full staked game end to end, then seed demo games
docker cp scripts/e2e-local.sh kifora-dev:/tmp/ && docker exec kifora-dev sh /tmp/e2e-local.sh
docker cp scripts/seed-local.sh kifora-dev:/tmp/ && docker exec kifora-dev sh /tmp/seed-local.sh

# 4. Web client against the local chain
cd web && npm install && npm run dev     # open http://localhost:5173/?net=local
```

Tests:

```sh
docker run --rm -v "$PWD/gno:/work" kifora-gno:1.8.1 gno test ./p/goban ./r/kifora ./r/kiforahall
cd web && npm test && npm run build
```

> Windows note: the native `gno` CLI on Windows mishandles package paths for remote dependencies, which is why the toolchain runs in a Linux container.

## Live deployment (Gno.land mainnet, `gnoland-1`)

| | |
|---|---|
| Web client | https://kifora.vercel.app |
| Go realm (gnoweb) | https://gno.land/r/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/kifora |
| Hall realm (gnoweb) | https://gno.land/r/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/kiforahall |
| Rules package | https://gno.land/p/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/goban |
| `addpkg goban` tx | `rgN6GECbZf6KIAkomKtrEh79WoqczFKO7Fcg997J1Pg=` (height 2233269) |
| `addpkg kifora` tx | `5bGVQa8bTec9QRe9yCnD7auL3r6PbTqBs+KpvGB6vh8=` (height 2233271) |
| `addpkg kiforahall` tx | `DN5VPAs7oBE3AeyDmkVDaaEffnbb40rCvVS8NsycfFg=` (height 2233273) |

Live on mainnet: a Daily Hunt solve, a full duel against the house bot (won by capture on move 21), and an open friendly 9×9 challenge and an open Atari Duel that anyone can join.

### Earlier deployment (Onyx testnet, `onyx-1`)

| | |
|---|---|
| Web client | https://kifora.vercel.app |
| Go realm (gnoweb) | https://onyx.testnets.gno.land/r/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/kifora |
| Hall realm (gnoweb) | https://onyx.testnets.gno.land/r/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/kiforahall |
| Rules package | https://onyx.testnets.gno.land/p/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/goban |
| `addpkg goban` tx | `ifQSvB0RTQ/6YnF8UIdy4WbEVu/3ljMLDaIZCZcGMQA=` (height 1645671) |
| `addpkg kifora` tx | `A+S0LIsxrywCQM9JsGFunC54RBNCYan2KOpZXggqBP4=` (height 1660010) |
| `addpkg kiforahall` tx | `A4YhG0E6GhOh3Ph5xBbv2wNk37nx/l795aXL9gCa9CU=` (height 1660013) |

Verified on Onyx after deployment: a full staked game (challenge → accept → 18 moves → illegal move rejected → two passes → both accept → **W+7.5, 2 GNOT paid to the winner**), an on-chain ko rejection (game #2: the immediate retake is refused and never recorded), a full game against the bot (the bot won by capture on move 8), an open duel waiting for an invite, and a Daily Hunt solve. The games you see in the lobby right after launch were played by the maintainer's two test keys to exercise every state; open challenges are real and can be accepted by anyone.

## Deploy your own

Package paths live under the deployer's address namespace (`gno.land/{p,r}/g1…/`). With a funded key:

```sh
docker run --rm -it -v "$PWD/gno:/work" -v "$PWD/scripts:/scripts" -v "<your keybase>:/keys" \
  -e KEY=<key name> kifora-gno:1.8.1 sh /scripts/deploy-onyx.sh
```

The web client defaults to mainnet (`?net=onyx` for the testnet, `?net=local` for gnodev). `npm run build` produces a static site in `web/dist`.

## Demo

<a id="demo"></a>Demo video: _link added at submission_.

## Why every move is signed

Each stone is a signed transaction, which is why nobody — not even us — can change a game's record. The realm checks every move (captures, suicide, ko) and stores it, and in bot games the bot's reply runs inside the same transaction, so it is one signature per turn. Daily Hunt needs a single signature, and only after your answer has been checked in the browser; watching games and trying puzzles needs no wallet at all.

## Next steps

* **Session keys.** Approve a temporary in-browser key once per game and let it sign the moves, so long games don't need a wallet prompt per stone. The realm side is small (authorize a session address per match, bounded by time and match id); the client needs an in-browser Gno transaction signer, and the session key needs a little GNOT for fees — so it is planned rather than rushed.
* **Coming-soon tables:** Phantom Go (commit–reveal hidden moves), Tavern Cup (weekly Swiss with an escrowed prize pool), Bot Dojo (community bots deployed as realms), Pair Relay (team Pair Go).
* **Scale the read API:** paginate Daily Hunt solver counts so `api/hunt` stays cheap with many players; add a draw rule for Atari Duel when the board fills.

## License

MIT — see [LICENSE](LICENSE). Fonts (Shippori Mincho B1, IBM Plex Sans/Mono) are loaded from Google Fonts under the SIL Open Font License. Kifora is an independent project and is not affiliated with or endorsed by Gno.land or NewTendermint.
