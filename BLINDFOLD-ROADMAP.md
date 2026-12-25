# Pawnline Blindfold Trainer — Roadmap

## Why

Pawnline already teaches *which* moves to play. The Blindfold Trainer teaches
*where everything is* — holding the board in your head without looking at the
pieces. It exists because of a simple observation from blindfold voice chess:
knowing the Italian setup (e4, e5, Nf3, Nc6, bishops out, d3) is not the same
as being able to trace a bishop's diagonal or recall every piece's square once
the position leaves familiar territory (Sicilian, Caro-Kann, …). Square
memory is a trainable skill, and Pawnline's own lines are the perfect material:
you visualise the exact positions you are trying to learn.

## Drills

1. **Square Sense** — pieces are hidden. You are asked to click the square
   where a named piece stands in the current line position, to click a square
   sharing a diagonal with a given square (the c1-bishop problem), or to find
   a named coordinate. Immediate feedback, score and streak, optional reveal.
2. **Replay the Line** — step through the current variation move by move with
   pieces hidden; notation is shown as text. Every few plies you are quizzed:
   guess the square the next move lands on, or locate a piece from memory.
   **Peek** shows the board briefly and costs points. The board is revealed
   at the end of the line.
3. **Guess the Next Square** — folded into Replay's periodic quizzes in v1;
   may become a standalone drill later.

## Phases

- **v1 (this branch, `blindfold-trainer`)**: Blindfold toggle in the toolbar,
  Square Sense + Replay the Line, score/streak persisted in `localStorage`,
  Peek with a point cost, mobile-friendly, keyboard-accessible squares,
  existing modes (Flip / Pawns / Guess Move / navigation / theme) untouched.
- **v2 ideas**: difficulty levels (hide coordinates, longer hidden stretches,
  timed answers), voice readout of moves (browser text-to-speech), per-opening
  mastery stats, "what changed?" quizzes after a capture, full blindfold
  Guess Move (play the line without seeing pieces).
- **Later**: spaced repetition of weak squares/pieces, shareable challenge
  links, integration with a weekly coaching loop.

## v1 scope

**Includes:** the two drills above on all six existing openings, using the
current variation and position; no data changes; no build step; vanilla JS
in the existing style (`blindfold-logic.js` holds pure, testable quiz logic).

**Excludes:** accounts/sync, engine analysis, new openings or data, audio,
merging to `main` (the live site is unchanged until Vyomm approves).

## Test the branch locally

```bash
git clone -b blindfold-trainer https://github.com/Vyomm03/Pawnline.git
cd Pawnline
python3 -m http.server 8000
# open http://localhost:8000 and press "Blindfold"
```

Note: GitHub Pages serves `main`, so this branch is **not** live at
vyomm03.github.io/Pawnline until merged.

## Merge criteria

- Vyomm has tried both drills on desktop and phone and finds the prompts clear.
- Existing modes still work (Flip, Pawns, Guess Move, navigation, theme,
  opening/variation switching) with Blindfold on and off.
- No console errors; score persists across reloads; Peek/reveal behave.
- Vyomm explicitly approves merging `blindfold-trainer` into `main`.
