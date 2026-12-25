/* Pawnline — Main Application Logic (uses chess.js for all legal move validation) */

(function () {
  "use strict";

  // DOM refs
  const els = {
    openingSelect: document.getElementById("openingSelect"),
    sortSelect: document.getElementById("sortSelect"),
    variationSelect: document.getElementById("variationSelect"),
    startMoveSelect: document.getElementById("startMoveSelect"),
    themeToggle: document.getElementById("themeToggle"),
    themeIcon: document.getElementById("themeIcon"),

    evalBar: document.getElementById("evalBar"),
    evalFill: document.getElementById("evalFill"),
    evalScore: document.getElementById("evalScore"),

    boardWrap: document.getElementById("boardWrap"),
    board: document.getElementById("board"),
    piecesLayer: document.getElementById("piecesLayer"),
    boardArrows: document.getElementById("boardArrows"),
    promoOverlay: document.getElementById("promoOverlay"),
    promoDialog: document.getElementById("promoDialog"),

    btnStart: document.getElementById("btnStart"),
    btnBack: document.getElementById("btnBack"),
    btnForward: document.getElementById("btnForward"),
    btnEnd: document.getElementById("btnEnd"),
    btnFlip: document.getElementById("btnFlip"),
    btnPawns: document.getElementById("btnPawns"),
    btnGuess: document.getElementById("btnGuess"),
    btnBlindfold: document.getElementById("btnBlindfold"),
    blindfoldPanel: document.getElementById("blindfoldPanel"),
    bfTabSquare: document.getElementById("bfTabSquare"),
    bfTabReplay: document.getElementById("bfTabReplay"),
    bfScore: document.getElementById("bfScore"),
    bfPrompt: document.getElementById("bfPrompt"),
    bfPrimary: document.getElementById("bfPrimary"),
    bfPeek: document.getElementById("bfPeek"),
    bfReveal: document.getElementById("bfReveal"),
    bfHideCoords: document.getElementById("bfHideCoords"),

    statusText: document.getElementById("statusText"),
    guessStats: document.getElementById("guessStats"),

    ecoBadge: document.getElementById("ecoBadge"),
    lineTitle: document.getElementById("lineTitle"),
    coreBadge: document.getElementById("coreBadge"),
    lineSubmeta: document.getElementById("lineSubmeta"),
    movesBox: document.getElementById("movesBox"),
    movesBody: document.getElementById("movesBody"),
    commentMoveLabel: document.getElementById("commentMoveLabel"),
    commentEvalPill: document.getElementById("commentEvalPill"),
    commentaryBody: document.getElementById("commentaryBody"),
    btnOverview: document.getElementById("btnOverview"),
  };

  // App state
  const state = {
    manifest: [],
    cache: new Map(), // slug -> opening data
    opening: null,
    sortMode: "core", // "core" | "swing" | "chapter"
    sortedLines: [],
    currentLine: null,
    lineNodes: [], // array of node objects from root (idx 0) to leaf (idx = len)
    ply: 0, // current half-move index (0 = start position)
    startPly: 0, // jump target when loading a line
    orientation: "white",
    pawnMode: "off", // "off" | "dim" | "only"
    showingOverview: false,

    // Guess Move mode
    guessMode: false,
    selectedSq: null,
    guessCorrect: 0,
    guessTotal: 0,
    awaitingNext: false, // brief pause after wrong guess reveal or opponent reply
    revealedWrongPly: null,
    autoTimer: null,
    pendingPromo: null, // { from, to, color }

    // Blindfold Trainer
    blindfold: {
      on: false,
      drill: "square", // "square" | "replay"
      question: null, // active quiz {kind, prompt, answers, revealSq, advanceAfter}
      answered: false,
      revealed: false,
      peeking: false,
      internalNav: false,
      timer: null,
      peekTimer: null,
      replayActive: false,
      replayDone: false,
      stats: { score: 0, correct: 0, total: 0, streak: 0, bestStreak: 0, peeks: 0 },
    },
  };

  // chess.js instance representing current position
  const chess = new Chess();

  const boardView = new BoardView({
    boardWrap: els.boardWrap,
    boardEl: els.board,
    piecesLayer: els.piecesLayer,
    arrowsEl: els.boardArrows,
    onSquareClick: handleSquareClick,
  });

  // ---------------------------------------------------------------------------
  // Theme (Light default, Dark optional, persisted)
  // ---------------------------------------------------------------------------
  function initTheme() {
    const saved = localStorage.getItem("pawnline-theme") || "light";
    setTheme(saved);
  }

  function setTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    els.themeIcon.textContent = theme === "dark" ? "☀" : "☾";
    localStorage.setItem("pawnline-theme", theme);
  }

  els.themeToggle.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme");
    setTheme(cur === "dark" ? "light" : "dark");
  });

  // ---------------------------------------------------------------------------
  // Data loading
  // ---------------------------------------------------------------------------
  async function init() {
    initTheme();
    try {
      const res = await fetch("data/manifest.json");
      if (!res.ok) throw new Error("manifest.json not found");
      const json = await res.json();
      state.manifest = json.openings || [];
      if (state.manifest.length === 0) {
        els.commentaryBody.textContent = "No openings found. Run python build_data.py first.";
        return;
      }
      populateOpeningSelect();
      await loadOpening(state.manifest[0].slug);
    } catch (err) {
      els.commentaryBody.innerHTML =
        `<span class="commentary-empty">Could not load opening data. Serve the <code>app/</code> folder with a local server (e.g. <code>python -m http.server</code>) and ensure <code>build_data.py</code> has been run.</span>`;
      console.error(err);
    }
  }

  function populateOpeningSelect() {
    els.openingSelect.innerHTML = "";
    const whites = state.manifest.filter((o) => o.color === "white");
    const blacks = state.manifest.filter((o) => o.color === "black");

    const addGroup = (label, items) => {
      if (!items.length) return;
      const og = document.createElement("optgroup");
      og.label = label;
      for (const o of items) {
        const opt = document.createElement("option");
        opt.value = o.slug;
        const eco = o.eco ? `${o.eco} · ` : "";
        opt.textContent = `${eco}${o.name} (${o.totalLines})`;
        og.appendChild(opt);
      }
      els.openingSelect.appendChild(og);
    };

    addGroup("White Repertoire", whites);
    addGroup("Black Repertoire", blacks);
  }

  async function loadOpening(slug) {
    clearPendingTimers();
    let data = state.cache.get(slug);
    if (!data) {
      const meta = state.manifest.find((o) => o.slug === slug);
      if (!meta) return;
      els.commentaryBody.innerHTML = `<span class="commentary-empty">Loading ${meta.name}…</span>`;
      const res = await fetch(meta.file);
      data = await res.json();
      state.cache.set(slug, data);
    }

    state.opening = data;
    els.openingSelect.value = slug;

    // Auto-flip board for Black openings
    state.orientation = data.color === "black" ? "black" : "white";
    boardView.setOrientation(state.orientation);
    updateEvalBarFlip();

    // Default start move: right at the end of common opening prefix
    populateStartMoveSelect(data.maxPlies, data.commonPlies);
    state.startPly = Math.min(data.commonPlies, data.maxPlies);
    els.startMoveSelect.value = String(state.startPly);

    // Populate variations with active sort
    sortAndPopulateVariations();

    // Reset guess stats per opening
    resetGuessStats();

    // Load first variation in sorted list
    if (state.sortedLines.length > 0) {
      loadVariation(state.sortedLines[0].id);
    }
  }

  function populateStartMoveSelect(maxPlies, defaultPly) {
    els.startMoveSelect.innerHTML = "";
    const opt0 = document.createElement("option");
    opt0.value = "0";
    opt0.textContent = "Move 1 (start)";
    els.startMoveSelect.appendChild(opt0);

    const maxFull = Math.ceil(maxPlies / 2);
    for (let m = 1; m <= maxFull; m++) {
      // Starting right before White's move m => ply = (m - 1) * 2
      // Starting right after commonPlies => exact ply
      const plyAfterWhite = m * 2 - 1;
      const optW = document.createElement("option");
      optW.value = String(plyAfterWhite);
      optW.textContent = `After ${m}. (White)`;
      els.startMoveSelect.appendChild(optW);

      const plyAfterBlack = m * 2;
      if (plyAfterBlack <= maxPlies) {
        const optB = document.createElement("option");
        optB.value = String(plyAfterBlack);
        optB.textContent = `After ${m}... (Black)`;
        els.startMoveSelect.appendChild(optB);
      }
    }

    // Ensure defaultPly exists as an option
    if (!els.startMoveSelect.querySelector(`option[value="${defaultPly}"]`)) {
      const opt = document.createElement("option");
      opt.value = String(defaultPly);
      opt.textContent = `Ply ${defaultPly}`;
      els.startMoveSelect.appendChild(opt);
    }
  }

  function formatEval(ev) {
    if (ev === null || ev === undefined) return "—";
    if (typeof ev === "string") return ev.startsWith("M") ? "#" + ev.slice(1) : ev;
    const sign = ev > 0 ? "+" : "";
    return sign + ev.toFixed(2);
  }

  function evalToNumeric(ev) {
    if (ev === null || ev === undefined) return 0;
    if (typeof ev === "string" && ev.startsWith("M")) {
      const n = parseInt(ev.slice(1), 10);
      return n >= 0 ? 10 : -10;
    }
    return Number(ev) || 0;
  }

  function sortAndPopulateVariations() {
    if (!state.opening) return;
    const lines = [...state.opening.lines];

    if (state.sortMode === "core") {
      lines.sort((a, b) => {
        if (a.core !== b.core) return a.core ? -1 : 1;
        if (a.ch !== b.ch) return a.ch - b.ch;
        return parseFloat(a.id.split(".")[1]) - parseFloat(b.id.split(".")[1]);
      });
    } else if (state.sortMode === "swing") {
      lines.sort((a, b) => {
        if (b.maxSwing !== a.maxSwing) return b.maxSwing - a.maxSwing;
        return a.ch - b.ch;
      });
    } else {
      // chapter order
      lines.sort((a, b) => {
        if (a.ch !== b.ch) return a.ch - b.ch;
        return parseFloat(a.id.split(".")[1]) - parseFloat(b.id.split(".")[1]);
      });
    }

    state.sortedLines = lines;
    els.variationSelect.innerHTML = "";

    const formatOptionText = (lm) => {
      const ev = formatEval(lm.endEval);
      const sw = state.sortMode === "swing" && lm.maxSwing > 0 ? ` [Δ${lm.maxSwing.toFixed(2)}]` : "";
      const pct = lm.pct ? ` · ${lm.pct}%` : "";
      return `${lm.id}  ${lm.preview}${pct}  (${ev})${sw}`;
    };

    if (state.sortMode === "core") {
      const coreLines = lines.filter((l) => l.core);
      const restLines = lines.filter((l) => !l.core);

      const gCore = document.createElement("optgroup");
      gCore.label = `Core / Most Played (${coreLines.length})`;
      coreLines.forEach((lm) => {
        const opt = document.createElement("option");
        opt.value = lm.id;
        opt.textContent = formatOptionText(lm);
        gCore.appendChild(opt);
      });
      els.variationSelect.appendChild(gCore);

      if (restLines.length > 0) {
        const gRest = document.createElement("optgroup");
        gRest.label = `All Other Lines (${restLines.length})`;
        restLines.forEach((lm) => {
          const opt = document.createElement("option");
          opt.value = lm.id;
          opt.textContent = formatOptionText(lm);
          gRest.appendChild(opt);
        });
        els.variationSelect.appendChild(gRest);
      }
    } else {
      lines.forEach((lm) => {
        const opt = document.createElement("option");
        opt.value = lm.id;
        opt.textContent = (lm.core ? "★ " : "") + formatOptionText(lm);
        els.variationSelect.appendChild(opt);
      });
    }
  }

  function loadVariation(lineId) {
    clearPendingTimers();
    const lm = state.opening.lines.find((l) => l.id === lineId);
    if (!lm) return;

    state.currentLine = lm;
    state.showingOverview = false;
    state.revealedWrongPly = null;
    els.variationSelect.value = lineId;

    // Reconstruct path of nodes from root to leaf
    const path = [];
    let cur = lm.leaf;
    const nodes = state.opening.nodes;
    while (cur !== -1) {
      path.push(nodes[cur]);
      cur = nodes[cur].par;
    }
    path.reverse();
    state.lineNodes = path;

    // Update header badges
    if (state.opening.eco) {
      els.ecoBadge.textContent = state.opening.eco;
      els.ecoBadge.classList.remove("hidden");
    } else {
      els.ecoBadge.classList.add("hidden");
    }
    els.lineTitle.textContent = `${state.opening.name} · Line ${lm.id}`;
    els.coreBadge.classList.toggle("hidden", !lm.core);
    const swingTxt = lm.maxSwing >= 0.4 ? ` · Max swing Δ${lm.maxSwing.toFixed(2)}` : "";
    els.lineSubmeta.textContent = `Branch ${lm.chLabel} · ${lm.len} plies (${(lm.len / 2).toFixed(1)} moves)${swingTxt}`;

    const targetPly = Math.min(state.startPly, state.lineNodes.length - 1);
    goToPly(targetPly, false);
    maybeTriggerOpponentAutoPlay();
  }

  // ---------------------------------------------------------------------------
  // Position stepping (uses chess.js!)
  // ---------------------------------------------------------------------------
  function goToPly(targetPly, animate = true) {
    clearPendingTimers();
    const maxPly = state.lineNodes.length - 1;
    const clamped = Math.max(0, Math.min(targetPly, maxPly));
    const movingForwardOne = animate && clamped === state.ply + 1;

    state.ply = clamped;
    state.showingOverview = false;
    state.selectedSq = null;
    boardView.clearSelection();
    boardView.clearFlash();
    boardView.setArrows([]);

    // Rebuild chess.js position cleanly from start up to current ply
    chess.reset();
    let lastMove = null;
    for (let i = 1; i <= clamped; i++) {
      const nd = state.lineNodes[i];
      const res = chess.move(nd.m);
      if (res && i === clamped) {
        lastMove = { from: res.from, to: res.to };
      }
    }

    boardView.renderPosition(chess, lastMove, movingForwardOne);
    updateEvalBar();
    renderMoveList();
    renderCommentary();
    updateNavButtons();
    updateStatusPrompt();
    onBlindfoldPositionChange();
  }

  function stepForward() {
    if (state.blindfold.on && state.blindfold.drill === "replay") {
      if (state.blindfold.replayDone) startReplay(); else nextReplay();
      return;
    }
    if (state.guessMode) {
      // Allow manually revealing / stepping past if stuck at end or after wrong reveal
      if (state.ply < state.lineNodes.length - 1 && !isUserTurnToGuess()) {
        goToPly(state.ply + 1, true);
        maybeTriggerOpponentAutoPlay();
      } else if (state.ply < state.lineNodes.length - 1) {
        // Reveal next move if user clicks Forward explicitly while guessing
        revealCourseMove("Skipped — course move shown.");
      }
      return;
    }
    if (state.ply < state.lineNodes.length - 1) {
      goToPly(state.ply + 1, true);
    }
  }

  function stepBack() {
    if (state.ply > 0) {
      state.revealedWrongPly = null;
      goToPly(state.ply - 1, false);
    }
  }

  function updateNavButtons() {
    const maxPly = state.lineNodes.length - 1;
    els.btnStart.disabled = state.ply <= 0;
    els.btnBack.disabled = state.ply <= 0;
    els.btnForward.disabled = state.ply >= maxPly;
    els.btnEnd.disabled = state.ply >= maxPly;
  }

  // ---------------------------------------------------------------------------
  // Eval bar
  // ---------------------------------------------------------------------------
  function getActiveEval() {
    for (let i = state.ply; i >= 1; i--) {
      if (state.lineNodes[i] && state.lineNodes[i].e !== undefined) {
        return state.lineNodes[i].e;
      }
    }
    return 0;
  }

  function updateEvalBarFlip() {
    els.evalBar.classList.toggle("flipped", state.orientation === "black");
  }

  function updateEvalBar() {
    const ev = getActiveEval();
    const numeric = evalToNumeric(ev);
    // Smooth tanh-like mapping so ±6 pawns fills ~96% of the bar
    const clamped = Math.max(-10, Math.min(10, numeric));
    const whitePct = 50 + 50 * Math.tanh(clamped / 3.4);
    els.evalFill.style.height = `${whitePct.toFixed(1)}%`;

    els.evalScore.textContent = formatEval(ev);
    const whiteLeads = numeric >= 0;
    const scoreAtTop =
      (state.orientation === "white" && !whiteLeads) ||
      (state.orientation === "black" && whiteLeads);
    els.evalScore.classList.toggle("top", scoreAtTop);
  }

  // ---------------------------------------------------------------------------
  // Move list rendering
  // ---------------------------------------------------------------------------
  function renderMoveList() {
    els.movesBody.innerHTML = "";
    const nodes = state.lineNodes;
    if (nodes.length <= 1) return;

    const totalMoves = Math.ceil((nodes.length - 1) / 2);

    // Precompute big swings
    const swingSet = new Set();
    let prevEv = null;
    for (let i = 1; i < nodes.length; i++) {
      if (nodes[i].e !== undefined) {
        const curEv = evalToNumeric(nodes[i].e);
        if (prevEv !== null && Math.abs(curEv - prevEv) >= 0.45) {
          swingSet.add(i);
        }
        prevEv = curEv;
      }
    }

    for (let m = 1; m <= totalMoves; m++) {
      const tr = document.createElement("tr");
      const numTd = document.createElement("td");
      numTd.className = "move-num";
      numTd.textContent = `${m}.`;
      tr.appendChild(numTd);

      const wPly = m * 2 - 1;
      const bPly = m * 2;

      for (const plyIdx of [wPly, bPly]) {
        const td = document.createElement("td");
        td.className = "move-cell";
        if (plyIdx < nodes.length) {
          const nd = nodes[plyIdx];
          const hideInGuess =
            (state.guessMode || (state.blindfold.on && state.blindfold.replayActive && !state.blindfold.revealed)) &&
            plyIdx > state.ply;
          if (hideInGuess) {
            td.classList.add("hidden-move");
            td.textContent = "•••";
          } else {
            td.textContent = nd.m;
            if (nd.c) {
              const dot = document.createElement("span");
              dot.className = "note-dot";
              td.appendChild(dot);
              td.classList.add("has-note");
            }
            if (swingSet.has(plyIdx)) {
              td.classList.add("swing-high");
            }
            if (plyIdx === state.ply) {
              td.classList.add("active");
            }
            td.addEventListener("click", () => {
              state.revealedWrongPly = null;
              goToPly(plyIdx, false);
            });
          }
        }
        tr.appendChild(td);
      }
      els.movesBody.appendChild(tr);
    }

    // Auto-scroll active move into view
    const activeCell = els.movesBody.querySelector(".move-cell.active");
    if (activeCell) {
      activeCell.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }

  // ---------------------------------------------------------------------------
  // Per-move Commentary panel
  // ---------------------------------------------------------------------------
  function renderCommentary() {
    if (state.showingOverview) {
      els.commentMoveLabel.textContent = `${state.opening.name} — Overview`;
      els.commentEvalPill.textContent = state.opening.color.toUpperCase();
      els.commentaryBody.textContent = state.opening.overview || "No overview available.";
      els.btnOverview.textContent = "Active move";
      return;
    }

    els.btnOverview.textContent = "Overview";

    if (state.ply === 0) {
      els.commentMoveLabel.textContent = "Starting position";
      els.commentEvalPill.textContent = "0.00";
      els.commentaryBody.textContent =
        state.opening.overview || "Step forward to inspect the line and move commentary.";
      return;
    }

    const nd = state.lineNodes[state.ply];
    const moveNum = Math.ceil(state.ply / 2);
    const prefix = state.ply % 2 === 1 ? `${moveNum}. ` : `${moveNum}... `;
    els.commentMoveLabel.textContent = prefix + nd.m;
    els.commentEvalPill.textContent = nd.e !== undefined ? formatEval(nd.e) : "—";

    if (nd.c) {
      els.commentaryBody.textContent = nd.c;
    } else {
      els.commentaryBody.innerHTML =
        `<span class="commentary-empty">No specific note for this move in the PGN.</span>`;
    }
  }

  els.btnOverview.addEventListener("click", () => {
    state.showingOverview = !state.showingOverview;
    renderCommentary();
  });

  // ---------------------------------------------------------------------------
  // Guess the Next Move Mode (powered by chess.js)
  // ---------------------------------------------------------------------------
  function isUserTurnToGuess() {
    if (!state.guessMode) return false;
    if (state.ply >= state.lineNodes.length - 1) return false;
    // User guesses their repertoire color's moves
    const turnColor = chess.turn() === "w" ? "white" : "black";
    return turnColor === state.opening.color;
  }

  function updateStatusPrompt() {
    if (!state.guessMode) {
      els.guessStats.classList.add("hidden");
      if (state.ply >= state.lineNodes.length - 1) {
        els.statusText.innerHTML = "End of variation. Pick another line or press <strong>|◀</strong>.";
      } else {
        els.statusText.textContent = "Use ◀ / ▶ or arrow keys to step through moves.";
      }
      return;
    }

    els.guessStats.classList.remove("hidden");
    const acc = state.guessTotal > 0 ? Math.round((state.guessCorrect / state.guessTotal) * 100) : 0;
    els.guessStats.textContent =
      state.guessTotal > 0 ? `${state.guessCorrect}/${state.guessTotal} (${acc}%)` : "0/0";

    if (state.ply >= state.lineNodes.length - 1) {
      els.statusText.innerHTML = `<span class="ok">Line complete!</span> Pick another variation or press |◀ to retry.`;
    } else if (isUserTurnToGuess()) {
      const side = state.opening.color === "white" ? "White" : "Black";
      els.statusText.textContent = `Your turn (${side}) — click a piece and move it.`;
    } else {
      els.statusText.textContent = "Opponent's reply…";
    }
  }

  function resetGuessStats() {
    state.guessCorrect = 0;
    state.guessTotal = 0;
    updateStatusPrompt();
  }

  function clearPendingTimers() {
    if (state.autoTimer) {
      clearTimeout(state.autoTimer);
      state.autoTimer = null;
    }
    state.awaitingNext = false;
    hidePromoDialog();
  }

  function maybeTriggerOpponentAutoPlay() {
    if (!state.guessMode) return;
    if (state.ply >= state.lineNodes.length - 1) return;
    if (isUserTurnToGuess()) return;

    state.awaitingNext = true;
    updateStatusPrompt();
    state.autoTimer = setTimeout(() => {
      state.autoTimer = null;
      state.awaitingNext = false;
      if (state.guessMode && state.ply < state.lineNodes.length - 1 && !isUserTurnToGuess()) {
        goToPly(state.ply + 1, true);
        updateStatusPrompt();
      }
    }, 360);
  }

  function handleSquareClick(sq) {
    if (state.blindfold.on) {
      answerBlindfold(sq);
      return;
    }
    if (!state.guessMode || state.awaitingNext) return;
    if (!isUserTurnToGuess()) return;

    const piece = chess.get(sq);
    const turn = chess.turn();

    // If a piece is already selected, try moving to clicked square
    if (state.selectedSq) {
      if (sq === state.selectedSq) {
        state.selectedSq = null;
        boardView.clearSelection();
        return;
      }

      const legalMoves = chess.moves({ square: state.selectedSq, verbose: true });
      const matching = legalMoves.filter((m) => m.to === sq);

      if (matching.length > 0) {
        // Check pawn promotion
        if (matching.some((m) => m.flags.includes("p"))) {
          showPromoDialog(state.selectedSq, sq, turn);
          return;
        }
        attemptUserMove(state.selectedSq, sq, undefined);
        return;
      }
    }

    // Select a piece belonging to the side to move
    if (piece && piece.color === turn) {
      state.selectedSq = sq;
      const legalMoves = chess.moves({ square: sq, verbose: true });
      const targets = new Map();
      for (const m of legalMoves) {
        targets.set(m.to, m.flags.includes("c") || m.flags.includes("e"));
      }
      boardView.setSelection(sq, targets);
    } else {
      state.selectedSq = null;
      boardView.clearSelection();
    }
  }

  function showPromoDialog(from, to, color) {
    state.pendingPromo = { from, to, color };
    els.promoDialog.innerHTML = "";
    const choices = ["q", "r", "b", "n"];
    choices.forEach((p) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "promo-btn";
      btn.style.backgroundImage = `url("pieces/${color}${p.toUpperCase()}.svg")`;
      btn.setAttribute("aria-label", `Promote to ${p}`);
      btn.addEventListener("click", () => {
        hidePromoDialog();
        attemptUserMove(from, to, p);
      });
      els.promoDialog.appendChild(btn);
    });
    els.promoOverlay.classList.remove("hidden");
  }

  function hidePromoDialog() {
    els.promoOverlay.classList.add("hidden");
    state.pendingPromo = null;
  }

  function attemptUserMove(from, to, promotion) {
    state.selectedSq = null;
    boardView.clearSelection();

    const expectedNode = state.lineNodes[state.ply + 1];
    if (!expectedNode) return;

    const attemptedUci = from + to + (promotion || "");
    const isCorrect = attemptedUci === expectedNode.u;

    state.guessTotal += 1;

    if (isCorrect) {
      state.guessCorrect += 1;
      goToPly(state.ply + 1, true);
      boardView.setFlash([from, to], "correct-flash");
      els.statusText.innerHTML = `<span class="ok">Correct! ${expectedNode.m}</span>`;
      updateEvalBar();
      setTimeout(() => {
        boardView.clearFlash();
        maybeTriggerOpponentAutoPlay();
      }, 420);
    } else {
      // Show wrong attempt briefly, then reveal the course move + arrow + commentary
      const attemptedMove = chess.move({ from, to, promotion });
      const triedSan = attemptedMove ? attemptedMove.san : attemptedUci;
      chess.undo();

      boardView.setFlash([from, to], "wrong-flash");
      const fromSq = expectedNode.u.slice(0, 2);
      const toSq = expectedNode.u.slice(2, 4);
      boardView.setArrows([{ from: fromSq, to: toSq, color: "rgba(44, 110, 73, 0.88)" }]);

      els.statusText.innerHTML =
        `<span class="warn">Not ${triedSan} — course move is ${expectedNode.m}.</span>`;

      state.awaitingNext = true;
      state.autoTimer = setTimeout(() => {
        state.autoTimer = null;
        state.awaitingNext = false;
        goToPly(state.ply + 1, true);
        boardView.setArrows([{ from: fromSq, to: toSq, color: "rgba(44, 110, 73, 0.65)" }]);
        els.statusText.innerHTML =
          `<span class="warn">Played ${expectedNode.m} (you tried ${triedSan}).</span> Press ▶ for next move.`;
      }, 750);
    }

    // Update stats immediately
    const acc = Math.round((state.guessCorrect / state.guessTotal) * 100);
    els.guessStats.textContent = `${state.guessCorrect}/${state.guessTotal} (${acc}%)`;
  }

  function revealCourseMove(msg) {
    if (state.ply >= state.lineNodes.length - 1) return;
    const nd = state.lineNodes[state.ply + 1];
    const fromSq = nd.u.slice(0, 2);
    const toSq = nd.u.slice(2, 4);
    goToPly(state.ply + 1, true);
    boardView.setArrows([{ from: fromSq, to: toSq, color: "rgba(44, 110, 73, 0.72)" }]);
    els.statusText.textContent = msg || `Course move: ${nd.m}`;
  }

  // ---------------------------------------------------------------------------
  // Blindfold Trainer (Square Sense + Replay the Line)
  // ---------------------------------------------------------------------------
  const BF = window.PawnlineBlindfoldLogic;

  function loadBlindfoldStats() {
    try {
      const saved = JSON.parse(localStorage.getItem("pawnline-blindfold-v1") || "null");
      if (saved && typeof saved.score === "number") state.blindfold.stats = saved;
    } catch (e) { /* fresh stats */ }
    renderBlindfoldScore();
  }

  function saveBlindfoldStats() {
    try { localStorage.setItem("pawnline-blindfold-v1", JSON.stringify(state.blindfold.stats)); } catch (e) {}
    renderBlindfoldScore();
  }

  function renderBlindfoldScore() {
    const s = state.blindfold.stats;
    els.bfScore.textContent =
      `${s.score} pts · ${s.correct}/${s.total} · streak ${s.streak} (best ${s.bestStreak})`;
  }

  function bfPrompt(html) { els.bfPrompt.innerHTML = html; }

  function applyBlindfoldVisibility() {
    const bf = state.blindfold;
    const hide = bf.on && !bf.revealed && !bf.peeking;
    els.boardWrap.classList.toggle("blindfold-hidden", hide);
    els.boardWrap.classList.toggle("blindfold-no-coords", bf.on && els.bfHideCoords.checked);
    els.evalBar.style.opacity = hide ? "0.25" : "";
  }

  function clearBlindfoldTimer() {
    if (state.blindfold.timer) { clearTimeout(state.blindfold.timer); state.blindfold.timer = null; }
  }

  function setBlindfold(on) {
    const bf = state.blindfold;
    clearBlindfoldTimer();
    bf.on = on;
    bf.question = null;
    bf.answered = false;
    bf.revealed = false;
    bf.peeking = false;
    bf.replayActive = false;
    bf.replayDone = false;
    els.btnBlindfold.classList.toggle("active", on);
    els.btnBlindfold.setAttribute("aria-pressed", String(on));
    els.blindfoldPanel.classList.toggle("hidden", !on);
    boardView.clearFlash();
    boardView.clearSelection();
    if (on && state.guessMode) {
      state.guessMode = false;
      els.btnGuess.classList.remove("active");
      clearPendingTimers();
    }
    applyBlindfoldVisibility();
    renderMoveList();
    updateStatusPrompt();
    if (on) startBlindfoldDrill(bf.drill);
  }

  function startBlindfoldDrill(drill) {
    const bf = state.blindfold;
    clearBlindfoldTimer();
    bf.drill = drill;
    bf.question = null;
    bf.answered = false;
    bf.revealed = false;
    bf.replayActive = false;
    bf.replayDone = false;
    els.bfTabSquare.classList.toggle("active", drill === "square");
    els.bfTabReplay.classList.toggle("active", drill === "replay");
    applyBlindfoldVisibility();
    renderMoveList();
    if (drill === "square") {
      els.bfPrimary.textContent = "New question";
      newSquareQuestion();
    } else {
      els.bfPrimary.textContent = "Start replay";
      bfPrompt("Replay this line blind, move by move. Press <strong>Start replay</strong>.");
    }
  }

  function newSquareQuestion() {
    const bf = state.blindfold;
    if (!bf.on || bf.drill !== "square") return;
    clearBlindfoldTimer();
    bf.revealed = false;
    bf.answered = false;
    boardView.clearFlash();
    bf.question = BF.makeSquareSenseQuestion(chess.board(), {
      preferColor: state.opening && state.opening.color === "black" ? "b" : "w",
    });
    bfPrompt(bf.question.prompt);
    els.bfPrimary.textContent = "New question";
    applyBlindfoldVisibility();
  }

  function answerBlindfold(sq) {
    const bf = state.blindfold;
    if (!bf.question || bf.answered) return;
    const q = bf.question;
    const correct = BF.checkAnswer(q, sq);
    bf.answered = true;
    bf.stats = BF.scoreAnswer(bf.stats, correct);
    saveBlindfoldStats();
    boardView.setFlash(correct ? [sq] : [sq, q.revealSq], correct ? "correct-flash" : "wrong-flash");
    const answerTxt = q.answers.length > 1 && q.kind === "diagonal"
      ? `e.g. ${q.revealSq}` : q.answers.join(" or ");
    bfPrompt(correct
      ? `<span class="ok">Correct — ${sq}.</span> ${q.advanceAfter ? "" : "Next question coming up…"}`
      : `<span class="warn">Not ${sq} — answer: ${answerTxt}.</span>`);
    if (q.advanceAfter) {
      bf.timer = setTimeout(() => { bf.timer = null; advanceReplay(); }, 900);
    } else if (bf.drill === "square") {
      bf.timer = setTimeout(newSquareQuestion, 1400);
    } else {
      els.bfPrimary.textContent = "Next move";
    }
  }

  // Replay the Line ------------------------------------------------------------
  function startReplay() {
    const bf = state.blindfold;
    clearBlindfoldTimer();
    bf.replayActive = true;
    bf.replayDone = false;
    bf.revealed = false;
    bf.question = null;
    bf.answered = false;
    bf.internalNav = true;
    goToPly(0, false);
    bf.internalNav = false;
    applyBlindfoldVisibility();
    renderMoveList();
    els.bfPrimary.textContent = "Next move";
    bfPrompt("Starting position. Hold it in your head, then press <strong>Next move</strong>.");
  }

  function moveLabel(ply) {
    const nd = state.lineNodes[ply];
    const num = Math.ceil(ply / 2);
    return (ply % 2 === 1 ? `${num}. ` : `${num}... `) + nd.m;
  }

  function nextReplay() {
    const bf = state.blindfold;
    if (!bf.replayActive) { startReplay(); return; }
    if (bf.question && !bf.answered) return; // answer the quiz first
    if (state.ply >= state.lineNodes.length - 1) { finishReplay(); return; }
    const nextPly = state.ply + 1;
    // Every 4th ply: guess the destination square before the move is shown.
    if (nextPly % 4 === 0) {
      const nd = state.lineNodes[nextPly];
      bf.answered = false;
      bf.question = {
        kind: "guess-next",
        answers: [nd.u.slice(2, 4)],
        revealSq: nd.u.slice(2, 4),
        advanceAfter: true,
      };
      bfPrompt(`Guess the next square: ${nextPly % 2 === 1 ? "White" : "Black"} to move — click where the move lands.`);
      els.bfPrimary.textContent = "Answer on the board…";
      return;
    }
    advanceReplay();
  }

  function advanceReplay() {
    const bf = state.blindfold;
    bf.revealed = false;
    bf.question = null;
    bf.answered = false;
    bf.internalNav = true;
    goToPly(state.ply + 1, false);
    bf.internalNav = false;
    boardView.clearFlash();
    applyBlindfoldVisibility();
    if (state.ply >= state.lineNodes.length - 1) { finishReplay(); return; }
    els.bfPrimary.textContent = "Next move";
    // Periodic locate quiz (offset from the guess-next checkpoints).
    if (state.ply >= 6 && state.ply % 4 === 2) {
      bf.question = BF.makeSquareSenseQuestion(chess.board(), {
        kinds: ["locate"],
        preferColor: state.opening && state.opening.color === "black" ? "b" : "w",
      });
      bfPrompt(`${moveLabel(state.ply)} played. ${bf.question.prompt}`);
      els.bfPrimary.textContent = "Answer on the board…";
    } else {
      bfPrompt(`${moveLabel(state.ply)} played. Next move when ready.`);
    }
  }

  function finishReplay() {
    const bf = state.blindfold;
    bf.replayDone = true;
    bf.revealed = true;
    bf.question = null;
    applyBlindfoldVisibility();
    renderMoveList();
    els.bfPrimary.textContent = "Replay again";
    bfPrompt(`<span class="ok">${state.ply > 0 ? moveLabel(state.ply) + " played. " : ""}Line complete — board revealed.</span> Score ${bf.stats.score} pts, streak ${bf.stats.streak}.`);
  }

  function onBlindfoldPositionChange() {
    const bf = state.blindfold;
    if (!bf.on || bf.internalNav) return;
    // Manual navigation / opening or variation change: reset the drill state
    // to match the position now on screen.
    clearBlindfoldTimer();
    bf.question = null;
    bf.answered = false;
    bf.revealed = false;
    if (bf.drill === "replay") {
      bf.replayActive = false;
      bf.replayDone = false;
      els.bfPrimary.textContent = "Start replay";
      bfPrompt("Position changed. Press <strong>Start replay</strong> to replay this line blind.");
      applyBlindfoldVisibility();
      renderMoveList();
    } else {
      newSquareQuestion();
    }
  }

  els.btnBlindfold.addEventListener("click", () => setBlindfold(!state.blindfold.on));
  els.bfTabSquare.addEventListener("click", () => startBlindfoldDrill("square"));
  els.bfTabReplay.addEventListener("click", () => startBlindfoldDrill("replay"));
  els.bfHideCoords.addEventListener("change", applyBlindfoldVisibility);
  els.bfPrimary.addEventListener("click", () => {
    const bf = state.blindfold;
    if (bf.drill === "square") { newSquareQuestion(); return; }
    if (bf.replayDone) { startReplay(); return; }
    nextReplay();
  });
  els.bfPeek.addEventListener("click", () => {
    const bf = state.blindfold;
    if (!bf.on || bf.revealed || bf.peeking) return;
    bf.stats = BF.scorePeek(bf.stats);
    saveBlindfoldStats();
    bf.peeking = true;
    applyBlindfoldVisibility();
    if (bf.peekTimer) clearTimeout(bf.peekTimer);
    bf.peekTimer = setTimeout(() => {
      bf.peekTimer = null;
      bf.peeking = false;
      applyBlindfoldVisibility();
    }, 1800);
  });
  els.bfReveal.addEventListener("click", () => {
    const bf = state.blindfold;
    bf.revealed = true;
    if (bf.question) boardView.setFlash([bf.question.revealSq], "correct-flash");
    applyBlindfoldVisibility();
    renderMoveList();
    bfPrompt(bf.question
      ? `Revealed — answer was ${bf.question.answers.join(" or ")}.`
      : "Revealed. Press the main button to continue blind.");
    if (bf.drill === "square") els.bfPrimary.textContent = "New question";
    else if (!bf.replayDone) els.bfPrimary.textContent = bf.replayActive ? "Next move" : "Start replay";
  });

  loadBlindfoldStats();

  // ---------------------------------------------------------------------------
  // Event wiring
  // ---------------------------------------------------------------------------
  els.openingSelect.addEventListener("change", (e) => loadOpening(e.target.value));
  els.sortSelect.addEventListener("change", (e) => {
    state.sortMode = e.target.value;
    sortAndPopulateVariations();
    if (state.currentLine) {
      els.variationSelect.value = state.currentLine.id;
    }
  });
  els.variationSelect.addEventListener("change", (e) => loadVariation(e.target.value));
  els.startMoveSelect.addEventListener("change", (e) => {
    state.startPly = parseInt(e.target.value, 10) || 0;
    if (state.currentLine) {
      goToPly(Math.min(state.startPly, state.lineNodes.length - 1), false);
      maybeTriggerOpponentAutoPlay();
    }
  });

  els.btnStart.addEventListener("click", () => {
    goToPly(0, false);
    maybeTriggerOpponentAutoPlay();
  });
  els.btnBack.addEventListener("click", stepBack);
  els.btnForward.addEventListener("click", stepForward);
  els.btnEnd.addEventListener("click", () => goToPly(state.lineNodes.length - 1, false));

  els.btnFlip.addEventListener("click", () => {
    state.orientation = state.orientation === "white" ? "black" : "white";
    boardView.setOrientation(state.orientation);
    updateEvalBarFlip();
    updateEvalBar();
  });

  // Pawns toggle: click toggles dim (18%); Shift+click toggles pure skeleton (hide non-pawns)
  els.btnPawns.addEventListener("click", (e) => {
    if (e.shiftKey) {
      state.pawnMode = state.pawnMode === "only" ? "off" : "only";
    } else {
      state.pawnMode = state.pawnMode === "off" ? "dim" : state.pawnMode === "dim" ? "off" : "dim";
    }
    boardView.setPawnMode(state.pawnMode);
    els.btnPawns.classList.toggle("active", state.pawnMode === "dim");
    els.btnPawns.classList.toggle("active-alt", state.pawnMode === "only");
    els.btnPawns.textContent = state.pawnMode === "only" ? "Pawns Only" : "Pawns";
  });

  els.btnGuess.addEventListener("click", () => {
    clearPendingTimers();
    if (!state.guessMode && state.blindfold.on) setBlindfold(false);
    state.guessMode = !state.guessMode;
    els.btnGuess.classList.toggle("active", state.guessMode);
    state.selectedSq = null;
    boardView.clearSelection();
    boardView.setArrows([]);
    renderMoveList();
    updateStatusPrompt();
    if (state.guessMode) {
      maybeTriggerOpponentAutoPlay();
    }
  });

  // Keyboard shortcuts: Left / Right / Home / End
  document.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "SELECT" || tag === "INPUT" || tag === "TEXTAREA") return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      stepForward();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      stepBack();
    } else if (e.key === "Home") {
      e.preventDefault();
      goToPly(0, false);
      maybeTriggerOpponentAutoPlay();
    } else if (e.key === "End") {
      e.preventDefault();
      goToPly(state.lineNodes.length - 1, false);
    }
  });

  // Keyboard answering: Enter/Space on a focused square clicks it.
  els.board.addEventListener("keydown", (e) => {
    const sq = e.target && e.target.dataset && e.target.dataset.sq;
    if (sq && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      handleSquareClick(sq);
    }
  });

  // Start!
  init();
})();
