/* Pawnline — Board Renderer (flat Lichess-style board + SVG arrows + smooth slides) */

(function (global) {
  const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const RANKS = ["8", "7", "6", "5", "4", "3", "2", "1"];

  class BoardView {
    constructor(opts) {
      this.boardWrap = opts.boardWrap;
      this.boardEl = opts.boardEl;
      this.piecesLayer = opts.piecesLayer;
      this.arrowsEl = opts.arrowsEl;
      this.onSquareClick = opts.onSquareClick || (() => {});

      this.orientation = "white"; // "white" | "black"
      this.squareEls = {};
      this.lastMove = null; // { from, to }
      this.selectedSq = null;
      this.legalTargets = new Map(); // targetSq -> isCapture
      this.flashMap = new Map(); // sq -> "wrong-flash" | "correct-flash"
      this.arrows = []; // [{ from, to, color }]

      this._buildSquares();
    }

    _buildSquares() {
      this.boardEl.innerHTML = "";
      this.squareEls = {};

      const ranks = this.orientation === "white" ? RANKS : [...RANKS].reverse();
      const files = this.orientation === "white" ? FILES : [...FILES].reverse();

      ranks.forEach((rank, rIdx) => {
        files.forEach((file, fIdx) => {
          const sq = file + rank;
          const fileNum = FILES.indexOf(file);
          const rankNum = parseInt(rank, 10) - 1;
          const isLight = (fileNum + rankNum) % 2 === 1;

          const el = document.createElement("div");
          el.className = "square " + (isLight ? "light" : "dark");
          el.dataset.sq = sq;
          el.setAttribute("role", "gridcell");
          el.setAttribute("aria-label", sq);
          el.tabIndex = 0;

          // Subtle inset coordinates on left edge (ranks) and bottom edge (files)
          if (fIdx === 0) {
            const rc = document.createElement("span");
            rc.className = "coord coord-rank";
            rc.textContent = rank;
            el.appendChild(rc);
          }
          if (rIdx === 7) {
            const fc = document.createElement("span");
            fc.className = "coord coord-file";
            fc.textContent = file;
            el.appendChild(fc);
          }

          el.addEventListener("click", () => this.onSquareClick(sq));
          this.boardEl.appendChild(el);
          this.squareEls[sq] = el;
        });
      });

      this._applyHighlights();
      this._renderArrows();
    }

    setOrientation(orientation) {
      if (this.orientation === orientation) return;
      this.orientation = orientation;
      this._buildSquares();
      if (this._lastChess) {
        this.renderPosition(this._lastChess, this.lastMove, false);
      }
    }

    _sqToGrid(sq) {
      const f = FILES.indexOf(sq[0]);
      const r = parseInt(sq[1], 10) - 1; // 0 = rank 1, 7 = rank 8
      if (this.orientation === "white") {
        return { col: f, row: 7 - r };
      }
      return { col: 7 - f, row: r };
    }

    renderPosition(chessInstance, lastMove = null, animate = true) {
      this._lastChess = chessInstance;
      this.lastMove = lastMove;
      this._applyHighlights();

      // Build target piece map from chess.js board()
      const board = chessInstance.board(); // 8x8 from rank 8 to rank 1
      const targetPieces = [];
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          const p = board[r][f];
          if (!p) continue;
          const sq = FILES[f] + (8 - r);
          const code = p.color + p.type.toUpperCase();
          targetPieces.push({ sq, code, isPawn: p.type === "p" });
        }
      }

      // Simple crisp re-render with optional single-piece slide animation
      this.piecesLayer.innerHTML = "";
      for (const piece of targetPieces) {
        const el = document.createElement("div");
        el.className = "piece" + (piece.isPawn ? " is-pawn" : "");
        el.style.backgroundImage = `url("pieces/${piece.code}.svg")`;
        el.dataset.sq = piece.sq;

        const dest = this._sqToGrid(piece.sq);

        if (animate && lastMove && piece.sq === lastMove.to) {
          // Start at origin square, then transition to destination
          const orig = this._sqToGrid(lastMove.from);
          el.style.transition = "none";
          el.style.transform = `translate(${orig.col * 100}%, ${orig.row * 100}%)`;
          this.piecesLayer.appendChild(el);
          // Force layout before transitioning
          void el.offsetWidth;
          el.style.transition = "";
          el.style.transform = `translate(${dest.col * 100}%, ${dest.row * 100}%)`;
        } else {
          el.style.transform = `translate(${dest.col * 100}%, ${dest.row * 100}%)`;
          this.piecesLayer.appendChild(el);
        }
      }

      this._renderArrows();
    }

    setSelection(sq, legalTargets) {
      this.selectedSq = sq;
      this.legalTargets = legalTargets || new Map();
      this._applyHighlights();
    }

    clearSelection() {
      this.selectedSq = null;
      this.legalTargets = new Map();
      this._applyHighlights();
    }

    setFlash(squares, cls) {
      this.flashMap.clear();
      if (squares && cls) {
        for (const sq of squares) {
          this.flashMap.set(sq, cls);
        }
      }
      this._applyHighlights();
    }

    clearFlash() {
      if (this.flashMap.size === 0) return;
      this.flashMap.clear();
      this._applyHighlights();
    }

    setArrows(arrows) {
      this.arrows = arrows || [];
      this._renderArrows();
    }

    setPawnMode(mode) {
      // mode: "off" | "dim" | "only"
      this.boardWrap.classList.remove("pawns-dim", "pawns-only");
      if (mode === "dim") this.boardWrap.classList.add("pawns-dim");
      if (mode === "only") this.boardWrap.classList.add("pawns-only");
    }

    _applyHighlights() {
      for (const [sq, el] of Object.entries(this.squareEls)) {
        el.classList.remove(
          "last-move",
          "selected",
          "legal-dot",
          "legal-capture",
          "wrong-flash",
          "correct-flash"
        );
        if (this.lastMove && (sq === this.lastMove.from || sq === this.lastMove.to)) {
          el.classList.add("last-move");
        }
        if (this.selectedSq === sq) {
          el.classList.add("selected");
        }
        if (this.legalTargets.has(sq)) {
          el.classList.add(this.legalTargets.get(sq) ? "legal-capture" : "legal-dot");
        }
        if (this.flashMap.has(sq)) {
          el.classList.add(this.flashMap.get(sq));
        }
      }
    }

    _sqCenter(sq) {
      const { col, row } = this._sqToGrid(sq);
      return { x: col * 100 + 50, y: row * 100 + 50 };
    }

    _renderArrows() {
      const svg = this.arrowsEl;
      if (!this.arrows || this.arrows.length === 0) {
        svg.innerHTML = "";
        return;
      }

      const defs = [];
      const shapes = [];
      this.arrows.forEach((a, i) => {
        const color = a.color || "rgba(44, 110, 73, 0.85)";
        const p1 = this._sqCenter(a.from);
        const p2 = this._sqCenter(a.to);
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy);
        if (len < 1) return;

        // Trim tip back slightly so arrow head lands neatly on target square center
        const ux = dx / len;
        const uy = dy / len;
        const x1 = p1.x + ux * 16;
        const y1 = p1.y + uy * 16;
        const x2 = p2.x - ux * 20;
        const y2 = p2.y - uy * 20;

        const markerId = `arrow-head-${i}`;
        defs.push(
          `<marker id="${markerId}" markerWidth="4" markerHeight="4" refX="2" refY="2" orient="auto">` +
            `<path d="M0,0 L4,2 L0,4 Z" fill="${color}" />` +
          `</marker>`
        );
        shapes.push(
          `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ` +
            `stroke="${color}" stroke-width="18" stroke-linecap="round" ` +
            `marker-end="url(#${markerId})" />`
        );
      });

      svg.innerHTML = `<defs>${defs.join("")}</defs>${shapes.join("")}`;
    }
  }

  global.BoardView = BoardView;
})(window);
