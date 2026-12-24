# Random Protocol

A deterministic VALORANT agent, loadout, and handicap randomizer for squads of one to five players.

## Features

- German and English interface with language-preserving share links
- Current playable agent roster with locally bundled portraits
- Official localized German role and ability names
- 200 matched, gameplay-disrupting handicap dares in both German and English
- A precise, game-appropriate next-round punishment for every dare violation
- Editable player names that are preserved in shared links
- Current weapon artwork, including the Bandit sidearm and Warden rifle
- Unique agents per squad, on request with every role covered
- **My agents**: only agents a player has unlocked come up for them
- Difficulty from Iron to Radiant, and an optional limit on rerolls
- A card-by-card reveal, with sound that is generated in the browser and off by default
- The whole squad as one image to paste into a chat
- Broken rules counted together in a live session, with a report at the end
- Swiftplay and Unrated economy-aware loadouts
- Optional 18+ party pool with 150 extra dares, off by default and encoded in the share link
- Live sessions: everybody holding the room link sees every reroll instantly
- Live members pick a username and claim a card of their own, one card per person
- Per-player locks and rerolls
- Shareable, deterministic URL hashes
- Responsive desktop and mobile layouts
- Clipboard fallback and keyboard-visible controls
- Prerendered HTML for both languages, with `/` in English and `/de/` in German
- Canonical tags, hreflang alternates, sitemap, FAQ and HowTo structured data
- No runtime game-data API dependency; the Node room server supports optional live sessions

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

Live sessions need the room server. Start it in a second terminal — the dev server proxies `/ws` to it:

```bash
npm run live
```

To run the production bundle exactly like the container does:

```bash
npm run build
npm start
```

The server then serves `dist/` and the room WebSocket from the same port (`PORT`, default `8787`).

## Quality checks

```bash
npm run lint
npm test
npm run build
```

`npm run build` runs three steps: the client bundle, an SSR bundle of
`src/entry-server.js`, and `scripts/prerender.mjs`. The last one renders the app
to static HTML once per language and writes `dist/index.html`,
`dist/de/index.html` and `dist/sitemap.xml`.

Set the public origin when it changes — it ends up in canonical tags, hreflang
alternates and the sitemap:

```bash
SITE_URL=https://your-domain.tld npm run build
```

The default lives in `src/seo.js`. `npm run build:client` skips the prerender if
you only want the bundle.

## Adding dares

The dare tables are plain JSON in `src/data/`:

| File | Content |
| --- | --- |
| `dares.json` | the standard pool |
| `dares-18plus.json` | the pool behind the 18+ switch |
| `punishments.json` | the punishments both pools draw from |

A dare needs an id, a category, a difficulty and both languages:

```json
{
  "id": "no-scope-only",
  "category": "aim",
  "level": 3,
  "en": "Scoping in with a sniper is forbidden — no-scope only",
  "de": "Zielen mit dem Scope ist verboten — nur No-Scope-Schüsse"
}
```

Categories are `aim`, `movement`, `positioning`, `abilities`, `economy`,
`comms`, `objective`, `meta`, `party` and `edate`. The last two only appear in
`dares-18plus.json`: `party` is the drinking-and-forfeits flavour, `edate` is the
e-dating one Valorant lobbies are full of. Both ride the same 18+ switch, and the
category is there so they can be split apart later without touching the wording.

`level` is what the difficulty switch filters by:

| Level | Rank | What it does |
| --- | --- | --- |
| 1 | Iron | harmless: announcements and small habits |
| 2 | Gold | noticeable: it gets in the way |
| 3 | Immortal | hard: it costs duels |
| 4 | Radiant | brutal: it costs rounds |

Entries in `dares-18plus.json` carry a `tier` from 1 to 4 instead, which says how
far the dare goes rather than what it is about. The difficulty switch treats it
like a level:

| Tier | Ceiling |
| --- | --- |
| 1 | gameplay handicaps, silly announcements, drinking |
| 2 | embarrassing: a name change, a voice message, a screenshot in the group chat |
| 3 | flirty: compliments, confessions, would-you-rather |
| 4 | spicy: one item of clothing, hinted-at physical contact |

Tier 4 is the ceiling, not the starting point. Nothing explicit, no nudity, no
photo or video dares of your own body, nothing meant to leave the round. Every
dare has to be doable inside a single round and has to be refusable without
breaking the game, so they are written as prompts and never as conditions.

Run `npm run check-dares` after editing a table. It checks kebab-case IDs,
normalized duplicate wording across both pools, pool-specific categories,
language versions, invalid field types, levels, tiers, punishment references and
bilingual punishment text. It also checks language length gaps above 30 % and
entries whose translations have different sentence counts.

Spike actions and urgent callouts take priority. A punishment overrides a
conflicting dare for its stated duration, while loadout and ability bans remain
in effect. The free Classic is allowed when the assigned pistol is unaffordable.
Party tasks are optional and skipping them does not trigger a punishment.
The punishment is derived from the id,
so inserting a dare never changes what any other dare is paired with. Add
`"punishment": "pistolOnly"` to pick one explicitly.

Share links reproduce a roll against the current game data and dare pools.
Adding weapons or dares can change the result of an older seed; the link does
not store a snapshot of the old content.

`npm test` validates the tables: unique ids, both languages present, no
duplicated wording, known categories and existing punishment keys.

## Refresh game assets

Agent and weapon data/artwork are sourced from [Valorant-API.com](https://valorant-api.com/) and bundled locally:

```bash
npm run sync-assets
```

This also runs `scripts/optimize-assets.mjs`, which downscales the artwork to
the size the page paints it at — the API ships 1024×1024 agent portraits for a
62px frame, which is 12 MB of Largest Contentful Paint for nothing. It needs
ImageMagick on `PATH`; without it the sync still works and just leaves the
originals in place. The large portraits behind the cards stay as they were then,
and only a new agent has none.

A new agent also has to be appended to `AGENT_ORDER` in `src/agentPool.js`, and a
test fails until that is done. Append only: what a player has not unlocked is
stored as positions in that list.

Run the quality checks again after refreshing the generated data.

## Sitemap and Search Console

The build writes `dist/sitemap.xml`, and `robots.txt` points crawlers to it. To
check it from anywhere:

```bash
curl -sI https://random-protocol.eu/sitemap.xml
```

`200` with `application/xml` means crawlers get it. Search Console can still say
**Couldn't fetch**: that status describes Google's last attempt, not the file as
it is now. Google retries for a few days and then
[gives up on the address](https://support.google.com/webmasters/answer/7451001)
until it is submitted again, so a sitemap handed in on the day the domain went
live can stay red for months. An empty **Last read** and the type **Unknown**
are the sign of it. The live test of the URL inspection does not reset it.

1. Under **Sitemaps**, open each failed entry and remove it. `sitemaps.xml` with
   an *s* does not exist and always fails.
2. Submit `sitemap.xml` again and give Google a few days.
3. If it stays red, submit `sitemap.xml?v=2`. The server ignores the query, but
   to Google it is an address without a history.

A missing sitemap does not keep the pages out of the index. Requesting indexing
for `/` and `/de/` in the URL inspection works independently of it.

## CapRover deployment

CapRover deploys the `main` branch via a GitHub push webhook. Set **Captain Definition Path** to `./random-protocol/captain-definition`. CapRover 1.16 uses the directory containing that file as the Docker build context.

For a manual deployment, run this from `random-protocol/` to build a timestamped upload archive:

```bash
bash scripts/make_tarball.sh
```

Artifacts are written to:

```text
TMP for Caprover Tarballs/YYYY-MM-DD/HH-MM-SS/random-protocol_YYYY-MM-DD_HH-MM-SS.tar.gz
```

Upload the generated `.tar.gz` through CapRover's deployment interface. The Docker image builds the Vite app with Node 22 and serves the static bundle plus the live-room WebSocket from a single Node process on port 80. No environment variables or persistent directories are required.

Enable **Websocket Support** in the CapRover app's HTTP settings — without it the live sessions fall back to "no connection" and every client keeps rolling on its own.

## Analytics

Plausible is optional and off unless it is configured. Two pieces have to line up:

- `PLAUSIBLE_DOMAIN` — a build argument, baked into the HTML at prerender time. It is the site name as Plausible knows it, and an empty value ships no snippet at all.
- `PLAUSIBLE_URL` — a runtime variable on the container, pointing at the Plausible instance. The Node server proxies `/js/script.js` and `/api/event` through this origin so ad blockers, which know every Plausible host by name, see first-party requests. Without it those two routes answer `503` and nothing is ever counted.

### Live sessions in the dashboard

The page fires one pageview, at load. The live room lives in the URL hash and is
swapped in with `history.replaceState`, which Plausible ignores — so on its own
the dashboard shows a squad for a second and then loses them, and Plausible's
"current visitors" counts only people seen in the last five minutes.

`src/analytics.js` closes that gap with three custom events:

| Event | Fires when |
| --- | --- |
| `Live: Host` | somebody opens a room and the socket connects |
| `Live: Join` | somebody connects to a room they followed a link to |
| `Live: Heartbeat` | every four minutes, for as long as the socket stays up |

Presence follows the WebSocket rather than tab visibility: a player alt-tabbed
into a match still has the room open, while an abandoned tab loses its
connection eventually and stops beating by itself.

Custom events do not touch the pageview count. To see them, add each one under
**Site Settings → Goals → Add goal → Custom event** in Plausible, spelled
exactly as above — events without a matching goal are recorded but never shown.

### Checking it from the browser

The page says in the console whether it is being counted, so the question does
not have to be answered by staring at a dashboard that may simply never move.
On load it prints one of three lines, and every event it sends prints another:

```text
[analytics] on — Plausible is counting this page
[analytics] blocked — the snippet is in the page but script.js never loaded. …
[analytics] off — no snippet in this build
[analytics] Live: Host
```

`blocked` means the inline stub is present but `script.js` never ran — an ad
blocker, or `PLAUSIBLE_URL` missing on the container. `off` is every dev build.

## Live sessions

### Reverse proxy requirements

The room server shares the HTTP port and upgrades `/ws` to a WebSocket. Any
proxy in front of it must forward the `Upgrade` and `Connection` headers over
HTTP/1.1. In CapRover that is **Apps → your app → HTTP Settings → Websocket
Support**; behind a hand-written nginx it is:

```nginx
location /ws {
  proxy_pass http://app;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_read_timeout 3600s;
}
```

Verify from anywhere:

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://your-domain.tld/ws
```

`426` means the app is healthy and only the handshake matters — if live sessions
still fail, the proxy is dropping the upgrade. Anything else (`200`, `404`,
`502`) means the request never reached the app. The page says the same thing in
plain language under the roll rules when a session cannot connect.

Pressing **Live** asks for a username and then creates a room code that is appended to the share link (`&r=…`). Everyone who opens that link is asked for a username too, and any member's roll, lock, squad size, mode or 18+ toggle is mirrored to the rest. Rooms live in memory only: they disappear when the last member leaves and are never persisted. One address may hold 50 connections at a time, so that a single visitor cannot occupy every room; `MAX_CLIENTS_PER_IP` on the container changes that. The server charges it to the last entry of `X-Forwarded-For`, which is the visitor only while exactly one proxy sits in front — with a CDN before it, raise the limit. Incoming payloads are validated on both ends, so a manipulated client cannot inject anything the app would not have rolled itself.

### Adopting the room squad

A member that has just connected holds whatever squad it rolled on its own, and
the room holds the one people are actually playing. Until the server has said
which is which — a `sync` with the room's state, or an `empty` for a room that
has none yet — the new member sends nothing. Skipping that wait is how a fourth
player walking into a room of three used to reroll everybody's agents on the way
in.

### What the room shares

The shared payload is the whole roll: seeds, mode, squad size, names, the 18+
switch — and the locks. A lock is a promise to the room that a card stays put,
so it has to travel with everything else; kept to one browser it is no promise
at all, because the next person to roll never hears about it and wipes the card
its owner had just kept. A payload from a client that predates shared locks
simply carries none, and reads as five open cards.

### One order for everybody

The room keeps the last squad it received. The server passes it on to everybody
else and answers its sender with an `ack`. Until that answer arrives, whatever
the sender hears from the room was taken in earlier and is already replaced, so
it is skipped. Two people rolling at the same moment therefore end up on the
same squad.

A roll made while the connection was down goes to the room once it is back, as
long as the room still holds the squad it held before. If anybody changed
something in the meantime, a lock included, the room wins. A server restart
empties every room; whoever rolled during it goes first, and members with
nothing new wait a moment before they hand in the old squad.

### House rules

Difficulty, the balanced squad and the reroll limit belong to the room and travel
with the squad. What a member has unlocked belongs to them: it is part of the
roster, stays in their browser, and whoever rolls respects it for everybody.

None of this changes which agent and loadout a seed means. The rules only decide
which seeds a roll picks (`src/reroll.js`), so a link shows the same cards to
everybody, a trade never rerolls anything, and links from before the rules existed
look as they did. The one exception is the difficulty: it chooses the pool the
dare is drawn from and travels in the link, so switching it changes the dare on
every card at once.

Another mode gives every seed another agent, and a larger squad brings in cards
nobody rolled. Those that break a rule because of it are rerolled on the spot.
Being able to play the agent comes first, then not disturbing other cards, then
covering the roles.

A squad roll refills the rerolls. A card whose player has not unlocked its agent
rerolls for free.

### Broken rules

Every member can tap **Rule broken** on every card. The server keeps the count,
so two taps at the same moment both count. It moves along when two people trade
cards or somebody claims another one, and waits under their name when they leave:
whoever gets the card next starts at zero, and coming back brings the count back.
**End match** opens the report on every screen, **New match** clears the count and
rolls the squad. After a server restart the first member to come back hands in
the match it remembers.

### Trading cards

Wanting the agent somebody else got is the most common thing that happens in a
room, and rerolling for it costs everybody their own card. So a trade moves the
two people instead of the squad: ask whoever holds the card, and if they accept,
the two of you swap seats. The roll never changes — no seeds move, nothing is
rerolled, and the rest of the room sees two names trade places.

The server decides it, not the clients: it keeps the pending request, checks
that it is still live when the answer arrives, and swaps the two slots itself.
Two people accepting at the same moment cannot both win, an `accept` that
answers no request does nothing, and asking a second person withdraws the first
ask. A request expires after two minutes and dies with whoever made it.

Somebody watching a full room holds no card, so they have nothing to trade —
the button does not appear for them, and the server refuses the request anyway.

### Usernames and cards

Joining a room claims a card. The server hands every arriving member the lowest
card nobody holds and broadcasts the roster, so the name shows up on that card
on every screen in the room — marked **You** on your own. The rules:

- Only the member holding a card may rename it; the others read it.
- A free card inside the squad offers **Claim**, which also moves a member who
  already holds one. A card somebody else holds cannot be taken.
- The squad grows to cover the cards in use and cannot be shrunk below them.
- Past the fifth member there is no card left to hand out and the session says
  so; those members still see and drive every roll.
- Leaving frees the card immediately, and the next arrival gets it.
- Coming back after a dropped connection returns the same card. The server hands
  every member a token that only they see, and whoever presents it takes over
  from the old connection, which may linger for up to a minute. If the old one
  is already gone, the member asks for the card it held and gets it while free.
  Somebody who was only watching comes back watching.

Names travel on the room's own channel, not in the roll state, so two people
typing at once cannot overwrite each other. The name is kept in `localStorage`
to prefill the next session and never leaves the browser otherwise. Nothing
about a member is persisted on the server.

## Sound

`src/sound.js` computes every sound with the Web Audio API when it plays. There
are no audio files and nothing to license or credit. Sounds from the game itself
are off limits for a fan page, so please do not add any.

## Disclaimer

Random Protocol is an unofficial fan project and is not endorsed by Riot Games. VALORANT and its artwork are property of Riot Games.
