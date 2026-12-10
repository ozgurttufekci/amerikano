# Amerikano

Amerikano is a rummy game played over thirteen rounds. Every round has a contract, such as a set
of three and a run of three, that you must lay down before you can do anything else, and the
contracts get harder as the game goes on. This is an online table for it: two to six players,
on phones or computers, with computer players to fill the empty seats.

Play it at <https://amerikano-game.vercel.app>.

## What you get

- Tables you join with a four-letter code or a link. No accounts.
- Computer players, for a full table or a game on your own.
- The whole game: all thirteen contracts, jokers that can be swapped back out of a meld,
  stealing the discard out of turn, and the last round that is won from the hand.
- A table that only offers legal moves and tells you why a move is not possible.
- A turn timer, a score sheet, a summary after each round, reactions, and sound.
- English and Turkish, with the rules in both.
- Your seat is kept when you reload, lose the connection or lock your phone. While you are
  away the host can let the computer play for you; you take over again with one tap.
- It can be installed on a phone like an app.

## The rules in short

| Round | Contract            | Round | Contract            |
| ----- | ------------------- | ----- | ------------------- |
| 1     | Set of 3            | 8     | Set of 4 + run of 4 |
| 2     | Run of 3            | 9     | Two sets of 4       |
| 3     | Set of 3 + run of 3 | 10    | Two runs of 4       |
| 4     | Two sets of 3       | 11    | Run of 5            |
| 5     | Two runs of 3       | 12    | Two runs of 5       |
| 6     | Set of 4            | 13    | Finish from hand    |
| 7     | Run of 4            |       |                     |

- Two decks and four jokers for up to four players, three decks and six jokers for five or six.
  Thirteen cards each.
- On your turn you draw from the stock or take the top discard, lay cards down if you can, and
  discard one card.
- Your first meld in a round must be exactly the contract. From your next turn on you may lay
  down new melds, add to any meld on the table, and swap a joker for the card it stands for.
- With three or more players a discard can be stolen out of turn for the price of one penalty
  card. The player whose turn it is has first choice.
- You go out by discarding your last card. Everyone else scores the cards they still hold: joker
  25, ace 11, ten and picture cards 10, the rest their number. Going out on a joker doubles it.
- Round 13 has no contract: you win it by melding your whole hand at once.
- The lowest total after thirteen rounds wins.

The full rules are in the app under **How to play**.

## Run it locally

You need Node.js 20.19 or newer (22 and 24 work too).

```sh
npm install
npm run dev
```

Open <http://localhost:5173>. Add computer players in the lobby. To take a second seat yourself,
open the table link in a private window or in another browser: a browser remembers its seat, so
a second normal window shows the same seat again. In development games are kept in memory.

To run the production build instead:

```sh
npm run build
npm start        # http://localhost:3000
```

## Commands

| Command              | What it does                                                       |
| -------------------- | ------------------------------------------------------------------ |
| `npm run dev`        | The app with live reload; the API runs inside the dev server       |
| `npm run build`      | Builds the client, the standalone server and the Vercel deployment |
| `npm start`          | Serves the production build on one port                            |
| `npm test`           | Unit and integration tests                                         |
| `npm run test:redis` | Tests of the Redis store against a throwaway Redis in Docker       |
| `npm run e2e`        | Builds, then plays the game in a real browser with Playwright      |
| `npm run check`      | Type check, lint and unit tests                                    |
| `npm run format`     | Formats the code with Prettier                                     |
| `npm run icons`      | Renders the app icons from `public/icon.svg`                       |

The first time you run the browser tests, install the browser with
`npx playwright install chromium`.

## How it is built

```
src/engine     The rules: cards, melds, contracts, turns, scoring, timers, computer players.
               Pure functions on plain data, with no I/O.
src/protocol   What travels between browser and server.
src/server     Tables, seats and the HTTP API; stores for memory and Redis.
src/client     The React app.
tests, e2e     Unit and integration tests; browser tests.
```

- **One rules engine, used three times.** The server uses it to decide what happens, the
  computer players to choose moves, and the browser to offer only legal moves. The browser
  never decides anything: every move is checked on the server.
- **Each player only receives what they may see.** The server builds a separate view of the
  table for every seat; other hands and the stock never leave the server.
- **Moves are requests, updates are a stream.** A move is a `POST`. Changes arrive as complete
  snapshots over a server-sent event stream, so a browser that reconnects is up to date with
  the first message.
- **It runs as a serverless function.** Streams close themselves before the platform's time
  limit and the browser reconnects at once. Tables live in Redis, every change is a
  version-checked write, and the automatic steps (timers, computer players) are run by
  whichever instance has a player connected, so several instances can serve one table.
- **It expects connections to fail.** A server that loses its listening connection to Redis
  reads its tables again when it is back. A browser whose table has stopped moving although
  the server owes a move opens a fresh connection, which makes the server catch up.

## Deploy to Vercel

1. In Vercel choose **Add New → Project** and import this repository. Leave the root directory
   at the repository root; `vercel.json` sets the build.
2. Open the project's **Storage** tab, create an **Upstash Redis** database (the free plan is
   enough) and connect it to the project for Production and Preview. This sets `REDIS_URL`.
3. Redeploy, so that the function picks up the database.
4. Open `/diag` on the deployment, on the phone and network you play on. It shows whether the
   server is using Redis, whether a message gets through Redis and back (the way every move
   reaches the other players), and whether live updates arrive as they are sent.

Without a database the game still starts, but tables are kept in the memory of one function
instance and can vanish at any moment; the start page says so.

Choose a function region close to the Redis region (project **Settings → Functions**).

A project that already exists may need two settings changed. The event streams stay open for
up to 300 seconds, which needs **Fluid compute** (new projects have it switched on). And the
root directory and framework preset must not be left over from another layout: the root
directory is the repository root, and the preset is **Other**.

### Settings

| Variable              | Meaning                                             |
| --------------------- | --------------------------------------------------- |
| `REDIS_URL`, `KV_URL` | Redis connection (TCP, `redis://` or `rediss://`)   |
| `PORT`                | Port of the standalone server; default 3000         |
| `AMK_STREAM_MAX_MS`   | How long an event stream stays open; default 270000 |

The remaining `AMK_` variables in `src/server/context.ts` speed the game up for tests.

## Tests

- `tests/engine`: the rules, including whole games played by computer players and randomly
  generated moves that must never break the game's invariants.
- `tests/server`: tables, the API and the event stream, and the Redis store with two server
  instances sharing one database, including what happens when its connections drop. Also the
  route table of the Vercel deployment, run through a model of Vercel's router.
- `tests/client`: which moves the table offers for a selection of cards.
- `e2e`: a robot plays rounds and a whole game through the real interface, at desktop and
  phone size, and covers joining, reloading, losing the connection, leaving and handing a
  seat to the computer. The test servers cut their event streams every few seconds, so every
  test also covers reconnecting.

## Changing the rules

| What                                  | Where                                     |
| ------------------------------------- | ----------------------------------------- |
| The contracts                         | `src/engine/contracts.ts`                 |
| Card points, number of decks          | `src/engine/cards.ts`                     |
| Time to steal, pause between rounds   | `DEFAULT_CONFIG` in `src/engine/types.ts` |
| Turn timer choices                    | `TURN_SECONDS` in `src/protocol/types.ts` |
| How often the discards are reshuffled | `MAX_RESHUFFLES` in `src/engine/game.ts`  |

If you change a rule, change its description in `src/client/i18n/en.ts` and `tr.ts` too.
