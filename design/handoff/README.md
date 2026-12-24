# Handoff: Random Protocol — Valorant Agent & Loadout Randomizer

## Overview
Random Protocol is a single-page web tool inspired by League of Legends' "Ultimate Bravery",
adapted for VALORANT. It rolls a randomized challenge setup for a party of 1–5 players:

- One random **agent** per player (no duplicates within the squad)
- Three random **weapons** per player — one pistol, one eco gun, one full-buy gun
- Exactly one **shield** the player is allowed to buy for the whole match
- One **banned ability** (C / Q / E slot, named)
- One **dare** (self-imposed handicap, e.g. "ADS only")

Rolls respect VALORANT's real economy: the weapon in each slot must fit that slot's typical
round budget **plus** the player's shield, minus a reserve kept back for abilities. This is why
round 2 never produces a Vandal. Budgets switch between **Swiftplay** and **Unrated**.

Every roll is reproducible from a URL hash, so the whole squad can open the same roll.

## About the Design Files
The files in this bundle are **design references created in HTML** — a working prototype that
shows the intended look, content, and behavior. They are **not production code to copy directly**.

The task is to **recreate this design in the target codebase's existing environment** (React,
Vue, Svelte, SwiftUI, native, etc.) using its established patterns, component library, and
styling approach. If no environment exists yet, pick the most appropriate framework for the
project and implement the design there.

`Random Protocol.dc.html` is authored in a proprietary streaming-component format: markup lives
in an `<x-dc>` template with `{{ value }}` holes, and all logic lives in a `class Component`
whose `renderVals()` returns the template's inputs. Read it as **markup + view-model**, not as a
framework to reproduce. All styling is inline by design of that format — in a real codebase, use
the codebase's normal styling mechanism (CSS modules, Tailwind, styled-components, etc.).

## Fidelity
**High-fidelity.** Colors, typography, spacing, and copy are final. Recreate the UI to match
pixel-for-pixel, substituting the codebase's own primitives (buttons, badges, cards) where they
exist and can carry this styling. The two legacy files noted under *Files* are earlier
explorations and are **not** part of the spec.

---

## Screens / Views

There is a single screen. It has four horizontal bands, top to bottom:
**(1) header/toolbar → (2) rules strip → (3) player card grid → (4) footer reference.**

Page background: `radial-gradient(1200px 600px at 15% -10%, #1d2c3b 0%, #0e1620 60%)` over
`#0e1620`. Body bottom padding `72px`. Page has no max-width; bands are padded `32px` left/right.

### 1. Header / Toolbar
**Purpose:** identity + all global controls.

- Container: `border-bottom: 1px solid #22303d`, `background: rgba(14,22,32,.85)`,
  `padding: 22px 32px`, `display:flex`, `flex-wrap:wrap`,
  `align-items:center`, `justify-content:space-between`, `gap:20px`.
- **Brand block** (left): flex row, `gap:16px`.
  - Accent bar: `6px × 46px`, solid `#ff4655`, no radius.
  - Title: `Bebas Neue`, `38px`, `line-height:.95`, `letter-spacing:3px`, `#ece8e1` —
    text `RANDOM PROTOCOL`.
  - Subtitle: `Barlow`, `11px`, `letter-spacing:5px`, uppercase, `#7d8b99` —
    text `Agent · loadout · handicap randomizer`.
- **Control cluster** (right): flex row, `flex-wrap:wrap`, `gap:10px`. All buttons share
  `font-family:'Barlow Condensed'`, `font-weight:700`, `text-transform:uppercase`,
  `border-radius:2px`, `cursor:pointer`.
  1. **Mode segmented control** — one bordered wrapper (`1px solid #2a3846`, `border-radius:2px`,
     `overflow:hidden`) holding two buttons, `padding:11px 20px`, `font-size:17px`,
     `letter-spacing:2px`, no individual borders. Labels `Swiftplay`, `Unrated`.
     Selected: `background:#ff4655`, `color:#0e1620`. Unselected: transparent, `color:#8d9aa7`.
  2. **Squad size** — label `Squad` (`11px`, `letter-spacing:3px`, uppercase, `#7d8b99`) then a
     bordered wrapper with five buttons `1`–`5`, each `width:34px`, `padding:11px 0`,
     `font-size:17px`. Selected: `background:#2a3846`, `color:#ece8e1`;
     unselected: transparent, `color:#5f6d7a`.
  3. **Primary action** — `Roll squad`, `padding:11px 22px`, `background:#ff4655`,
     `color:#0e1620`, `font-size:18px`, `letter-spacing:3px`; hover `background:#ff6b78`.
  4. **Secondary action** — `Copy link`, `padding:11px 18px`, transparent,
     `border:1px solid #2a3846`, `color:#8d9aa7`, `font-size:17px`, `letter-spacing:2px`;
     hover `border-color:#3adbc1; color:#3adbc1`. Label becomes `✓ Copied` for 2000 ms after a
     successful copy.

### 2. Rules strip
**Purpose:** states the constraint of the whole game in one line.

- Row: `padding:28px 32px 0`, flex, wrap, `align-items:center`, `gap:10px`.
- Eyebrow: `12px`, `letter-spacing:3px`, uppercase, `#7d8b99` — `Rules of the roll`.
- Rule line: `height:1px`, `flex:1`, `min-width:20px`, `background:#22303d`.
- Body: `13px`, `#a9b4bf` — “One pistol · one eco gun · one full-buy gun · exactly one shield
  you may ever buy. Nothing else is allowed — no matter the round.”

### 3. Player card grid
- Grid: `padding:22px 32px 0`,
  `grid-template-columns: repeat(auto-fill, minmax(430px, 1fr))`, `gap:18px`.
  One card per player; card count = squad size (1–5).

#### Player card
- Card: `background: linear-gradient(180deg,#1a2534 0%,#161f2b 100%)`,
  `border:1px solid #26333f`, `border-left:4px solid <roleColor>`, `border-radius:3px`,
  `display:flex; flex-direction:column`.

**a) Card header** — `padding:18px 20px 16px`, flex row, `align-items:center`, `gap:14px`.
  - Agent chip: `56×56`, `border-radius:2px`, `background:<roleColor>`, centered
    `Bebas Neue` `28px`, `letter-spacing:1px`, `color:#0e1620`. Content = first two letters of the
    agent name, uppercased, with `/` stripped (`KAY/O → KA`).
  - Identity column (`flex:1`, `min-width:0`):
    - Player label: `10px`, `letter-spacing:4px`, uppercase, `#6d7b89` — `Player 1`…`Player 5`.
    - Agent name: `Bebas Neue`, `34px`, `line-height:1`, `letter-spacing:1px`, `#ece8e1`.
    - Role: `11px`, `font-weight:700`, `letter-spacing:3px`, uppercase, `color:<roleColor>`.
  - Action column (right, flex column, `gap:6px`, `align-items:flex-end`), both buttons
    `padding:6px 11px`, `border-radius:2px`, transparent background, `font-size:11px`,
    `font-weight:700`, `letter-spacing:2px`, uppercase:
    - **Lock toggle** — unlocked: label `○ Lock`, `border:1px solid #2a3846`, `color:#7d8b99`;
      locked: label `● Locked`, `border-color:#3adbc1`, `color:#3adbc1`.
    - **Reroll** — label `↻ Reroll`, `border:1px solid #2a3846`, `color:#7d8b99`;
      hover `border-color:#ff4655; color:#ff4655`.

**b) Weapon row** — three equal cells:
  `display:grid; grid-template-columns:repeat(3,1fr); gap:1px; background:#26333f;
  border-top:1px solid #26333f; border-bottom:1px solid #26333f` (the 1px gap + background
  produce the hairline dividers).
  Each cell: `background:#101a24`, `padding:14px 14px 16px`, flex column, `gap:7px`:
  - Slot label row: flex, `gap:6px`, `align-items:center` — a `7×7` dot,
    `border-radius:50%`, plus `10px` `letter-spacing:2px` uppercase `#7d8b99` text.
    Slots and dot tints: `Pistol` → `#8d9aa7`, `Eco gun` → `#3adbc1`, `Full buy` → `#ff4655`.
  - Weapon name: `Bebas Neue`, `29px`, `line-height:1`, `letter-spacing:1px`, `#ece8e1`.
  - Category: `11px`, uppercase, `letter-spacing:1px`, `#6d7b89`
    (`Sidearm`, `SMG`, `Rifle`, `Shotgun`, `Sniper`, `Machine gun`).
  - Price: `13px`, `font-weight:700`, `#e8c56a`, thousands-separated (en-US), followed by a
    `10px` `#8a7c52` `CR` suffix.

**c) Card footer** — `padding:16px 20px`, flex column, `gap:12px`. Three labeled rows; every
  badge is `font-size:10px`, `font-weight:800`, `letter-spacing:2px`, `padding:5px 9px`,
  `border-radius:2px`, uppercase:
  - **Shield** row — badge `background:#2c3d4d`, `color:#9fb0bf`. Then the shield name in
    `Barlow Condensed` `700`, `20px`, `letter-spacing:1px`, uppercase. Then a `12px` `#6d7b89`
    note: `"<price> Cr — the only shield you may ever buy"`, or, for `No shield`,
    `"you play the whole match unshielded"`.
  - **Banned** row — badge `background:#ff4655`, `color:#0e1620`; value `14px`, `font-weight:600`,
    formatted `"<C|Q|E> · <Ability name>"`.
  - **Dare** row — `align-items:flex-start`, badge `background:#e8c56a`, `color:#0e1620`,
    `flex-shrink:0`; value `14px`, `font-weight:600`, `line-height:1.4`, `text-wrap:pretty`.

### 4. Footer reference
- Row: `padding:26px 32px 0`, flex, wrap, `gap:26px`, `align-items:flex-start`.
- **Budget reference** column (`flex:1`, `min-width:280px`, flex column, `gap:8px`):
  - Eyebrow `11px`, `letter-spacing:3px`, uppercase, `#7d8b99` —
    `Budget reference · Swiftplay` / `· Unrated`.
  - Chips in a wrapping flex row, `gap:8px`. Chip: `padding:9px 13px`, `background:#141e29`,
    `border:1px solid #22303d`, `border-radius:2px`, flex column, `gap:2px`;
    key `10px letter-spacing:2px uppercase #7d8b99`,
    value `Barlow Condensed 700 19px #e8c56a` + ` CR`.
  - Swiftplay chips: `Round 1 / 800`, `Round 2 / 2,400`, `Pistol win / 3,000`, `Round 3+ / 4,250`.
  - Unrated chips: `Pistol / 800`, `After lost pistol / ~2,000`, `After won pistol / ~3,400`,
    `Full buy / 5,400`.
- **Explainer** paragraph: `12px`, `#5f6d7a`, `line-height:1.7`, `max-width:520px` —
  “The eco gun exists so round two is playable: you buy it whenever the full-buy gun plus your
  shield don't fit. Each roll keeps credits back for abilities, so nobody ends up with a rifle and
  an empty utility bar. Lock the cards you want to keep, then roll again — the link at the top
  always reproduces exactly what you see.”

---

## Interactions & Behavior

No routing, no server, no persistence beyond the URL hash. No entry/exit animations; only CSS
hover color changes on buttons (instant, no declared transition — a `120ms ease` transition is an
acceptable improvement).

| Control | Behavior |
|---|---|
| `Swiftplay` / `Unrated` | Sets mode. Because mode is part of every player's RNG input, all cards re-roll deterministically; seeds are untouched, so switching back reproduces the previous result exactly. Budget chips and footer eyebrow update. |
| Squad size `1`–`5` | Sets visible player count. Seeds for all five slots persist, so 5 → 2 → 5 restores the same three cards. |
| `Roll squad` | Generates a new seed for every **unlocked** player; locked players keep theirs. |
| Card `↻ Reroll` | New seed for that player only, regardless of lock state. |
| Card lock toggle | Flips that player's lock. Locks are UI-only and are **not** encoded in the URL. |
| `Copy link` | Writes `location.href` (with current hash) to the clipboard via `navigator.clipboard.writeText`. On success the label shows `✓ Copied` for 2000 ms. Provide a fallback (e.g. a selectable input) where the Clipboard API is unavailable or permission-blocked. |

**Responsive:** the grid is `auto-fill minmax(430px, 1fr)`, so cards reflow from up to 4-across
on a wide desktop down to a single column below ~495px of content width. The header and footer
bands wrap via `flex-wrap`. Below ~430px the weapon row's three columns become tight — if mobile
matters, stack the three weapon cells vertically at that breakpoint (not covered by this design).

**Empty / loading / error states:** none exist. There is no network I/O, nothing is fetched, and a
roll always yields a complete card (all pools have guaranteed fallbacks).

---

## State Management

All state is client-side and synchronous.

```
mode:   'swift' | 'unrated'         // default 'swift'
count:  1..5                        // default 5
seeds:  string[5]                   // 6-char base36, one per player slot
locks:  boolean[5]                  // default all false
copied: boolean                     // transient, drives the Copy link label
```

### URL hash (share format)
`#s=<seed>-<seed>-<seed>-<seed>-<seed>&m=<swift|unrated>&p=<1..5>`

Written with `history.replaceState` (never `pushState`) after mount and after every state change
that affects the roll. Parsed on mount; `s` is accepted only when it splits into exactly 5
non-empty parts, `m` only for the two literals, `p` only for 1–5. Anything invalid falls back to
the defaults. `locks` and `copied` are intentionally not serialized.

### Deterministic generation
Randomness must be seeded, not `Math.random`, or shared links break.

1. **Hash:** FNV-1a 32-bit over the string `` `${seed}|${mode}|${playerIndex}` ``.
2. **PRNG:** mulberry32 seeded with that hash, returning floats in `[0,1)`.
3. **Pick:** `arr[Math.floor(rng() * arr.length)]`.
4. **Draw order per player is fixed and must not change** (any reordering invalidates every
   previously shared link): agent → shield → pistol → eco gun → full-buy gun → banned-ability
   slot → dare.

### Roll rules
- **Agents are unique per squad.** Build players in index order against a running `taken` set;
  each player draws from the not-yet-taken agents (fall back to the full list if it were ever
  exhausted — 29 agents vs. max 5 players means this never happens in practice).
- **Ability reserve** (`abilityReserve`, default `400` Cr, tunable 0–1200 in steps of 50) is
  subtracted from each slot's budget before weapon filtering, so a roll always leaves utility money.
- **Pistol slot:** sidearms priced `≤ pistolBudget − 150` (i.e. ≤ 650 Cr at 800).
- **Eco slot:** eco guns where `weaponPrice + shieldPrice ≤ ecoBudget − reserve`.
- **Full-buy slot:** full-buy guns where `weaponPrice + shieldPrice ≤ fullBudget − reserve`.
- Every filtered pool falls back to its first entry if it comes out empty (e.g. Heavy Shield plus
  a high reserve in Swiftplay), so a card is never blank.
- **Banned ability:** slot index `0|1|2` maps to `C|Q|E` and indexes the agent's three
  non-ultimate abilities. Ultimates are never banned.

### Budgets

| | Swiftplay | Unrated |
|---|---|---|
| pistol | 800 | 800 |
| eco | 2,400 | 2,400 |
| full | 4,250 | 5,400 |

Swiftplay's full budget of 4,250 is what keeps the Operator (4,700 Cr) out of Swiftplay rolls
entirely; it can appear in Unrated.

---

## Data

### Agents (29) — `[name, role, [C, Q, E]]`
Duelist: Jett `[Cloudburst, Updraft, Tailwind]` · Phoenix `[Blaze, Curveball, Hot Hands]` ·
Reyna `[Leer, Devour, Dismiss]` · Raze `[Boom Bot, Blast Pack, Paint Shells]` ·
Yoru `[Fakeout, Blindside, Gatecrash]` · Neon `[Fast Lane, Relay Bolt, High Gear]` ·
Iso `[Contingency, Undercut, Double Tap]` · Waylay `[Saturate, Lightspeed, Refract]`

Initiator: Sova `[Owl Drone, Shock Bolt, Recon Bolt]` · Breach `[Aftershock, Flashpoint, Fault Line]` ·
Skye `[Regrowth, Trailblazer, Guiding Light]` · KAY/O `[FRAG/ment, FLASH/drive, ZERO/point]` ·
Fade `[Prowler, Seize, Haunt]` · Gekko `[Mosh Pit, Wingman, Dizzy]` ·
Tejo `[Special Delivery, Guided Salvo, Stealth Drone]`

Controller: Brimstone `[Stim Beacon, Incendiary, Sky Smoke]` · Viper `[Snake Bite, Poison Cloud, Toxic Screen]` ·
Omen `[Shrouded Step, Paranoia, Dark Cover]` · Astra `[Gravity Well, Nova Pulse, Nebula]` ·
Harbor `[Cascade, Cove, High Tide]` · Clove `[Pick-Me-Up, Meddle, Ruse]` ·
Miks `[M-pulse, Harmonize, Waveform]`

Sentinel: Sage `[Barrier Orb, Slow Orb, Healing Orb]` · Cypher `[Trapwire, Cyber Cage, Spycam]` ·
Killjoy `[Nanoswarm, Alarmbot, Turret]` · Chamber `[Trademark, Headhunter, Rendezvous]` ·
Deadlock `[GravNet, Sonic Sensor, Barrier Mesh]` · Vyse `[Razorvine, Shear, Arc Rose]` ·
Veto `[Crosscut, Chokehold, Interceptor]`

Roster is current as of VALORANT patch 12.x (Miks, added March 2026, is the newest agent). Riot
adds agents roughly every two acts, so the list will need extending — keep it as data, not code.

### Weapons
- **Pistols (sidearm):** Classic 0 · Shorty 300 · Frenzy 450 · Ghost 500 · Sheriff 800
- **Eco guns:** Bucky 850 (Shotgun) · Marshal 950 (Sniper) · Stinger 1100 (SMG) ·
  Spectre 1600 (SMG) · Ares 1600 (Machine gun) · Judge 1850 (Shotgun)
- **Full-buy guns:** Bulldog 2050 (Rifle) · Guardian 2250 (Rifle) · Outlaw 2400 (Sniper) ·
  Phantom 2900 (Rifle) · Vandal 2900 (Rifle) · Odin 3200 (Machine gun) · Operator 4700 (Sniper)

### Shields
Heavy Shield 1000 · Regen Shield 650 · Light Shield 400 · No shield 0

### Dares (14, one per player, may repeat across players)
ADS only — no hip fire, ever · Use your ultimate the moment it comes up · Always jump while
peeking · Attack the same site every single round · Knife out while rotating · Crouch every time
you shoot · You are the entry — first onto site, every round · Swap to the victim's gun after
every kill · No abilities in the first 30 seconds of a round · A different path to site every
round · Never reload while an enemy could still be alive · Plant and defuse only while crouched ·
Call every play in a movie-trailer voice · Never buy the same gun two rounds in a row

---

## Design Tokens

### Colors
| Token | Hex | Use |
|---|---|---|
| bg-base | `#0e1620` | page background, text on accent fills |
| bg-glow | `#1d2c3b` | radial gradient origin, top-left |
| surface-card-top | `#1a2534` | card gradient start |
| surface-card-bottom | `#161f2b` | card gradient end |
| surface-well | `#101a24` | weapon cells |
| surface-chip | `#141e29` | budget chips |
| surface-badge | `#2c3d4d` | shield badge |
| border-soft | `#22303d` | band dividers, chip borders |
| border-card | `#26333f` | card border, weapon hairlines |
| border-control | `#2a3846` | button/segment borders, selected squad chip |
| text-primary | `#ece8e1` | headings, weapon names |
| text-body | `#a9b4bf` | rules-strip body |
| text-badge | `#9fb0bf` | shield badge label |
| text-muted | `#8d9aa7` | inactive control labels, pistol dot |
| text-dim | `#7d8b99` | eyebrows, slot labels |
| text-dimmer | `#6d7b89` | player label, category, shield note |
| text-faint | `#5f6d7a` | footer explainer, unselected squad digits |
| accent-red | `#ff4655` | brand, primary button, active mode, Duelist, full-buy slot |
| accent-red-hover | `#ff6b78` | primary button hover |
| accent-teal | `#3adbc1` | Initiator, locked state, eco slot, copy-link hover |
| accent-gold | `#e8c56a` | Sentinel, credit values, Dare badge |
| accent-gold-dim | `#8a7c52` | `CR` suffix |
| accent-violet | `#8b7ff0` | Controller |

Role → color: Duelist `#ff4655` · Initiator `#3adbc1` · Controller `#8b7ff0` · Sentinel `#e8c56a`.

### Typography
- **Bebas Neue** (400) — display: page title 38px/.95/3px, agent name 34px/1/1px,
  agent chip 28px/1px, weapon name 29px/1/1px.
- **Barlow Condensed** (600, 700) — control and stat labels: buttons 17–18px/2–3px uppercase,
  shield name 20px/1px uppercase, budget value 19px.
- **Barlow** (400, 500, 600, 700, 800) — everything else: body 13–14px, badges 10px/800,
  eyebrows 10–12px with 2–5px letter-spacing uppercase, prices 13px/700.

All three from Google Fonts. Letter-spacing is load-bearing throughout — the small uppercase
labels read as noise without it.

### Spacing
`1px` (hairlines) · `2px` · `6px` · `7px` · `8px` · `10px` · `12px` · `14px` · `16px` · `18px` ·
`20px` · `22px` · `26px` · `28px` · `32px` (band gutter) · `72px` (page bottom).

### Radius
`0` (accent bar) · `2px` (buttons, badges, chips, agent chip) · `3px` (cards) · `50%` (slot dots).

### Shadows
None. Depth comes from the card gradient, the 1px borders, and the 4px role-colored left edge.

### Other
Card left accent `4px solid <roleColor>`. Weapon divider technique: `gap:1px` over a
`#26333f` grid background. `text-wrap: pretty` on the dare line.

---

## Assets
None. No images, icons, or SVGs — every glyph is a text character
(`↻`, `○`, `●`, `✓`, `·`) and the agent "avatar" is a two-letter monogram on a role-colored tile.

If the real product should show official agent portraits and weapon art, source them from
Riot's public VALORANT assets (e.g. valorant-api.com) and swap the monogram tile for a portrait
at the same `56×56`/`border-radius:2px` footprint — the layout needs no other change.

## Files
- `Random Protocol.dc.html` — **the design of record.** Full markup + roll logic.
- `Valorant Ultimate Bravery v2.dc.html` — earlier exploration: fixed buy-plan table per player,
  no shield restriction. Superseded; included for context only.
- `Valorant Ultimate Bravery.dc.html` — earliest exploration: single-player interactive
  round-by-round economy tracker (win/loss buttons, kill counter, running credit total, round
  history). Superseded, but the economy model in it is the reference if a live in-match tracker is
  ever wanted: Unrated win +3,000 Cr, loss +1,900/2,400/2,900 by loss streak, +200 Cr per kill,
  9,000 Cr cap; Swiftplay fixed 800 → 2,400 (+600 pistol-win bonus) → 4,250, 5,000 in sudden death.

## Naming note
The tool is called **Random Protocol** (a nod to the VALORANT Protocol). "Ultimate Bravery" is the
League of Legends community's name for the original format and was deliberately dropped — don't
reintroduce it in UI copy. This is an unofficial fan tool: it should not use Riot's logos, fonts,
or brand marks, and should carry a "not endorsed by Riot Games" line if published.
