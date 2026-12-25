/* Pawnline — Blindfold Trainer pure quiz logic (no DOM; testable in Node) */

(function (global) {
  "use strict";

  var FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
  var PIECE_NAMES = {
    k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn",
  };

  function isSquare(sq) {
    return typeof sq === "string" && /^[a-h][1-8]$/.test(sq);
  }

  function squareColor(sq) {
    // a1 is a dark square; (file + rank) even => dark.
    var f = FILES.indexOf(sq[0]);
    var r = parseInt(sq[1], 10) - 1;
    return (f + r) % 2 === 0 ? "dark" : "light";
  }

  function diagonalSquares(sq) {
    if (!isSquare(sq)) return [];
    var f = FILES.indexOf(sq[0]);
    var r = parseInt(sq[1], 10) - 1;
    var out = [];
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (d) {
      var nf = f + d[0];
      var nr = r + d[1];
      while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
        out.push(FILES[nf] + (nr + 1));
        nf += d[0];
        nr += d[1];
      }
    });
    return out.sort();
  }

  function pieceLabel(piece) {
    var color = piece.color === "w" ? "White" : "Black";
    return color + " " + (PIECE_NAMES[piece.type] || piece.type);
  }

  // board: chess.js board() shape — 8 rows, rank 8 first, cells {type,color}|null
  function listPieces(board) {
    var pieces = [];
    for (var r = 0; r < 8; r++) {
      for (var f = 0; f < 8; f++) {
        var p = board[r] && board[r][f];
        if (p) pieces.push({ sq: FILES[f] + (8 - r), type: p.type, color: p.color });
      }
    }
    return pieces;
  }

  function pick(arr, rng) {
    return arr[Math.floor((rng || Math.random)() * arr.length)];
  }

  /**
   * Build one Square Sense question for a position.
   * opts: { rng, preferColor: "w"|"b"|null, kinds: [...] }
   * Returns { kind, prompt, answers: [sq,...], revealSq }
   */
  function makeSquareSenseQuestion(board, opts) {
    opts = opts || {};
    var rng = opts.rng || Math.random;
    var kinds = opts.kinds || ["locate", "locate", "diagonal", "coordinate"];
    var kind = pick(kinds, rng);
    var pieces = listPieces(board);

    if (kind === "coordinate") {
      var sq = pick(FILES, rng) + (1 + Math.floor(rng() * 8));
      return {
        kind: kind,
        prompt: "Click the square " + sq + " (" + squareColor(sq) + " square).",
        answers: [sq],
        revealSq: sq,
      };
    }

    if (kind === "diagonal") {
      var bishops = pieces.filter(function (p) { return p.type === "b"; });
      var from = bishops.length && rng() < 0.75
        ? pick(bishops, rng).sq
        : pick(FILES, rng) + (1 + Math.floor(rng() * 8));
      var answers = diagonalSquares(from);
      return {
        kind: kind,
        prompt: "Click any square on a diagonal with " + from + ".",
        answers: answers,
        revealSq: answers[0],
      };
    }

    // locate: prefer a non-pawn of the repertoire colour so the question
    // trains piece tracking, but fall back gracefully.
    var pool = pieces.filter(function (p) { return p.type !== "p"; });
    if (opts.preferColor) {
      var own = pool.filter(function (p) { return p.color === opts.preferColor; });
      if (own.length >= 3) pool = own;
    }
    if (!pool.length) pool = pieces;
    var target = pick(pool, rng);
    // If the same piece type+colour exists twice, name the square's file side
    // only via accepting either square — ambiguity is unfair blindfold.
    var twins = pieces.filter(function (p) {
      return p.type === target.type && p.color === target.color;
    });
    return {
      kind: "locate",
      prompt: "Where is the " + pieceLabel(target) + "? Click its square.",
      answers: twins.map(function (p) { return p.sq; }),
      revealSq: target.sq,
    };
  }

  function checkAnswer(question, sq) {
    return !!question && question.answers.indexOf(sq) !== -1;
  }

  // Scoring: +10 per correct answer, streak bonus +2 per streak step (cap +10),
  // peek costs 2. Pure so it can be unit-tested.
  function scoreAnswer(stats, correct) {
    var next = {
      score: stats.score || 0,
      correct: stats.correct || 0,
      total: stats.total || 0,
      streak: stats.streak || 0,
      bestStreak: stats.bestStreak || 0,
      peeks: stats.peeks || 0,
    };
    next.total += 1;
    if (correct) {
      next.correct += 1;
      next.streak += 1;
      next.bestStreak = Math.max(next.bestStreak, next.streak);
      next.score += 10 + Math.min(10, (next.streak - 1) * 2);
    } else {
      next.streak = 0;
    }
    return next;
  }

  function scorePeek(stats) {
    var next = Object.assign({}, stats);
    next.peeks = (next.peeks || 0) + 1;
    next.score = Math.max(0, (next.score || 0) - 2);
    return next;
  }

  var api = {
    FILES: FILES,
    isSquare: isSquare,
    squareColor: squareColor,
    diagonalSquares: diagonalSquares,
    pieceLabel: pieceLabel,
    listPieces: listPieces,
    makeSquareSenseQuestion: makeSquareSenseQuestion,
    checkAnswer: checkAnswer,
    scoreAnswer: scoreAnswer,
    scorePeek: scorePeek,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.PawnlineBlindfoldLogic = api;
})(typeof window !== "undefined" ? window : globalThis);
