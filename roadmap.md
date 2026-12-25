# Pawnline — Implementation Roadmap

> **Proposed Name:** **Pawnline**  
> *Minimal, chess-native, and highlights the two pillars of the app: understanding the **pawn** structure and mastering the core **lines**.*  
> *(Alternatives if you prefer a different feel: **CoreLines**, **PlanBoard**, **SquareOne**)*

---

## Product Goal & Design Principles

- **Target level:** **1500 Elo** — serious, accurate, full Stockfish depth-30 evals, complete variation trees, no beginner hand-holding.
- **Visual style:** Plain, minimal, Chess.com / Lichess-inspired layout. **Light mode default**, optional **Dark mode** toggle (persisted in `localStorage`).
- **Zero-friction scaling:** Adding 8–10 more Chesstoteles folders to `1 OPENINGS/` requires running **one script** (`python build_data.py`), with no code changes.
- **Lightweight stack:** No React/Webpack/npm bloat. Pure **HTML + CSS + Vanilla JS** with clean SVG chess pieces and a self-contained Python data builder using `python-chess` and `pypdf` (both already installed).

---

## Target Layout (Desktop)

```text
┌──────────────────────────────────────────────────────────────────────┐
│ Pawnline   [Opening ▾] [Variation ▾] [Sort ▾]   [Start Move]  [◐]   │
├────┬────────────────────────────────┬────────────────────────────────┤
│    │                                │  Moves (2-column, clickable)   │
│ E  │                                │  1. e4      e5                 │
│ V  │                                │  2. Nf3     Nc6                │
│ A  │        8×8 Flat Board          │  3. Bc4     Bc5                │
│ L  │   (subtle 1–8 / a–h coords,    │  4. c3      Nf6                │
│    │    auto-flip for Black)        │  ...                           │
│ B  │                                ├────────────────────────────────┤
│ A  │                                │  Commentary (active move)      │
│ R  │                                │  Stockfish eval · Move note    │
│    │                                │  [Opening Overview toggle]     │
├────┴────────────────────────────────┴────────────────────────────────┤
│ [|◀] [◀] [▶] [▶|]   [Flip]  [Pawns]  [Guess Move]   Status / Score  │
└──────────────────────────────────────────────────────────────────────┘
```

---

## Phased Roadmap

### Phase 1 — Data Pipeline (`build_data.py`)
**Goal:** Turn raw Chesstoteles folders into fast, structured JSON ready for the browser.

1. Auto-scan every subfolder in `1 OPENINGS/`.
2. Detect repertoire color (`WHITE` / `BLACK`), ECO code, and clean opening name from the folder name.
3. Parse the `.en.pgn` variation tree using `python-chess`:
   - Flatten every root-to-leaf variation while storing shared moves compactly (or per-line arrays with move-level metadata).
   - Extract per-move **SAN**, **UCI**, **FEN**, **plain-English commentary**, and **Stockfish `[%eval]`**.
   - Extract stated branch percentages (e.g., `52%`, `88%`) from comments where present.
   - Compute **largest single-move eval swing** per variation for the optional tactical/trap sort.
   - Capture the **opening overview** comment from the root/starting node.
4. Parse `-summary.en.pdf` and `-lines.en.pdf` using `pypdf`:
   - Match the **15 curated summary lines** (`isCore: true`) so they always appear first in the dropdown.
   - Match canonical chapter/variation numbers (`1.1`, `1.2`, …, `2.5`) from `-lines.en.pdf`.
5. Output:
   - `app/data/manifest.json` — lightweight index of all openings (loads instantly).
   - `app/data/<opening-slug>.json` — lazy-loaded when the user selects that opening.

**Milestone check:** All 6 existing openings (1,635 lines) convert cleanly with verified move counts, evals, commentary, and top-15 core flags.

---

### Phase 2 — Core Board, Layout & Manual Stepping (v1.0)
**Goal:** Usable, distraction-free opening explorer matching Lichess/Chess.com ergonomics.

1. **Responsive split layout:** Eval bar flush-left, 8×8 board center-left, move list + commentary panel on the right.
2. **Standard flat board:**
   - Clean, muted light/dark square palette (separate tuned palettes for Light and Dark mode).
   - Crisp SVG chess pieces (standard Staunton-style vector set bundled locally—works offline).
   - Inset `1–8` / `a–h` coordinates (~11–12px, color-matched to opposite square tone).
   - Highlight **last move** origin & destination squares.
   - Smooth CSS slide transition when stepping between positions.
   - Auto-flip board when switching to a Black opening (plus manual `Flip` button).
3. **Vertical evaluation bar:**
   - Smooth height transition mapped from centipawn score (logistic/clamped scale around ±6.0).
   - Crisp numeric readout (`+0.20`, `−0.45`, `M3`, etc.) anchored to the leading side.
   - Flips correctly when viewing from Black's side.
4. **Controls & Navigation:**
   - **Opening dropdown** (grouped by White / Black).
   - **Variation dropdown** with **Top 15 Core lines first**, then the rest in canonical chapter order.
   - **Sort toggle:** `Core 15 → Chapter` (default) · `Biggest Eval Swing` · `Chapter / ECO`.
   - **Start-from-move** selector (e.g., jump straight past `3. Bc4` to ply 6 / move 4).
   - Manual step buttons: **`|◀` Start · `◀` Back · `▶` Forward · `▶|` End** + **Arrow keys (`←` / `→`, `Home` / `End`)**.
   - Clickable **2-column move list** synced with the board and auto-scrolled.
5. **Per-move commentary panel:**
   - Updates live to show the note for the move currently on the board.
   - Subtle indicator when a move has no note; one-click button to view the full opening overview.
   - Flags significant eval swings (mistakes/inaccuracies) directly in the move list.
6. **Theme switcher:** Light mode default, Dark mode toggle persisted in `localStorage`.

**Milestone check:** Open the app, pick any of the 6 openings, jump to move 4, step smoothly through all moves with arrow keys, and read every move's commentary and eval.

---

### Phase 3 — Pawn Structure View & "Guess the Next Move" (v1.1)
**Goal:** Turn the viewer into an active 1500-level visual training tool.

1. **`Pawns` toggle button:**
   - **On:** Keeps all pawns crisp at 100% opacity; dims K/Q/R/B/N to ~`18%` opacity so the pawn skeleton pops immediately while preserving positional context.
   - **Secondary pure-skeleton mode** (e.g., `Shift+Click` or small icon toggle): Hides non-pawn pieces completely for cross-opening structure recognition.
   - Persists nicely across move stepping so you can watch pawn structures evolve.
2. **`Guess Move` toggle button:**
   - Easy on/off switch in the bottom toolbar.
   - **Click-to-move interaction:** Click a piece to highlight it and its **legal destination squares**, then click the target square (supports castling, en passant, and promotion).
   - **Smart flow:** By default, you guess your **repertoire color's moves** while the opponent's reply auto-plays after a short beat (~350 ms).
   - **Correct guess:** Plays the move with subtle green feedback, updates eval/commentary, advances to the next prompt.
   - **Wrong guess:** Briefly marks the attempted move in red/orange, draws an arrow showing the **course move**, plays it on the board, and displays its **commentary** so you see *why*.
   - Compact session streak/accuracy readout while active (e.g., `6 / 8 correct`).

**Milestone check:** Test yourself on any variation from a chosen starting move using click-to-move, with instant visual feedback and commentary.

---

### Phase 4 — Pawn Structure & Lever Enrichment (v1.2)
**Goal:** Pull the rich strategic insights from `-structures.en.pdf` directly onto the board.

1. Extend `build_data.py` to parse typical pawn structure names, frequencies, W/D/B rates, and **typical pawn levers** (e.g., `d4`, `c6`, `…d5`) from `-structures.en.pdf`.
2. When `Pawns` mode is active, display a compact card showing matching structure(s) for the opening and optionally render **subtle lever arrows** on the board.
3. Optional tab to browse the key middlegame themes from `-games.en.pdf` per opening.

---

### Phase 5 — Tactical Feature Radar (v2.0)
**Goal:** Dynamically detect and visualize tactical motifs at any position.

Client-side analyzer module (`tactics.js`) inspecting the current board state with toggleable SVG overlays:
- **Hanging / undefended pieces** (subtle red outline)
- **Attacked vs. defended imbalance** (pieces with more attackers than defenders, or attacked by a lower-value piece)
- **Absolute & relative pins** (line overlay linking pinner → pinned piece → king/queen)
- **Forks** (double-attack arrows originating from the attacking piece)
- **Trapped pieces** (low-mobility pieces with no safe escape squares)

---

### Phase 6 — Scaling & Study Tracking (v2.1)
**Goal:** Keep the app fast and rewarding as your library grows to 15–16+ openings.

- Lazy-loading per-opening JSON (already built into Phase 1) keeps startup instant even at 5,000+ variations.
- Quick variation **search/filter** box inside the selector (filter by move sequence, chapter, or keyword in commentary).
- Lightweight `localStorage` mastery log: mark variations as *Reviewed* or track *Guess Move* accuracy per opening.

---

## Proposed File Structure

```text
e:\Chess\LEARN CHESS\
├── 1 OPENINGS\                 ← Your source folders (untouched; add 8–10 more anytime)
├── build_data.py               ← One-command scanner/parser -> generates app/data/
└── app\
    ├── index.html              ← Main shell & layout
    ├── styles.css              ← Minimal light/dark themes, board, eval bar, controls
    ├── chess-rules.js          ← Lightweight legal move generator for Guess mode
    ├── board.js                ← Board rendering, coordinates, arrows, dim overlay, slides
    ├── app.js                  ← State, stepping, variation sorting, commentary, Guess mode
    ├── pieces\                 ← Local SVG Staunton pieces (offline-ready)
    └── data\
        ├── manifest.json       ← Index of all openings
        └── <opening>.json      ← Generated per-opening variation trees & metadata
```

> **Note on running locally:** Because browsers block `fetch()` from `file://` URLs, a tiny 1-line local server command (`python -m http.server`) launches the app locally—fast, zero installs, completely offline.

---

## Suggested Build Order Right Now

To get a genuinely useful tool in your hands quickly:
1. Build **Phase 1 + Phase 2 + Phase 3 together** as a clean first release (**Pawnline v1**)—so you immediately get the layout, eval bar, manual stepping, per-move commentary, `Core 15 → Chapter` sorting, `Pawns` dim toggle, and `Guess Move` mode.
2. Add **Phase 4** (pawn lever arrows from `-structures.en.pdf`) and **Phase 5** (tactical radar) once you've lived with v1 for a bit and see which visuals help your study most.
