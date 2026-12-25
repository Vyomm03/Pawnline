#!/usr/bin/env python3
"""
Pawnline Data Pipeline (build_data.py)
Scans `1 OPENINGS/` for Chesstoteles opening folders and generates:
  - app/data/manifest.json
  - app/data/<slug>.json  (compact tree-based JSON per opening)

Run anytime you add new opening folders:
    python build_data.py
"""

import glob
import json
import os
import re
import sys
from pathlib import Path

import chess
import chess.pgn

ROOT_DIR = Path(__file__).resolve().parent
OPENINGS_DIR = ROOT_DIR / "1 OPENINGS"
OUT_DIR = ROOT_DIR / "app" / "data"

EVAL_RE = re.compile(r"\[%eval\s+([^\]]+)\]")
PCT_RE = re.compile(r"\b(\d{1,3})\s*%")
ECO_RE = re.compile(r"\b([A-E]\d{2})\b")


def slugify(text: str) -> str:
    s = text.lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s


def parse_eval(comment: str):
    """Return (eval_val, clean_comment) where eval_val is float (pawns), 'M#', or None."""
    if not comment:
        return None, ""
    m = EVAL_RE.search(comment)
    eval_val = None
    if m:
        raw = m.group(1).strip()
        if raw.startswith("#"):
            eval_val = "M" + raw[1:]
        else:
            try:
                eval_val = round(float(raw), 2)
            except ValueError:
                eval_val = None
    clean = EVAL_RE.sub("", comment)
    # Collapse line breaks from wrapped PGN comments
    clean = re.sub(r"\s+", " ", clean).strip()
    return eval_val, clean


def eval_to_cp_approx(ev):
    """Convert numeric eval or 'M#' to pawns float for swing calculation."""
    if ev is None:
        return None
    if isinstance(ev, (int, float)):
        return float(ev)
    if isinstance(ev, str) and ev.startswith("M"):
        try:
            n = int(ev[1:])
            return 10.0 if n >= 0 else -10.0
        except ValueError:
            return None
    return None


def extract_branch_pct(clean_comment: str):
    """Extract a percentage stated for this specific move, if any."""
    if not clean_comment:
        return None
    # Prefer parenthetical like "(52 % of the games)" or "(88 %)"
    m = re.search(r"\((\d{1,3})\s*%", clean_comment)
    if m:
        val = int(m.group(1))
        if 1 <= val <= 100:
            return val
    # Fallback: "88 % of the games"
    m = re.search(r"\b(\d{1,3})\s*%\s+of\s+the\s+games", clean_comment, re.I)
    if m:
        val = int(m.group(1))
        if 1 <= val <= 100:
            return val
    return None


def detect_folder_meta(folder_name: str, event_title: str):
    upper = folder_name.upper()
    if upper.startswith("WHITE "):
        color = "white"
        rest = folder_name[6:].strip()
    elif upper.startswith("BLACK "):
        color = "black"
        rest = folder_name[6:].strip()
    else:
        color = "black" if "for black" in event_title.lower() else "white"
        rest = folder_name.strip()

    eco_m = ECO_RE.search(rest)
    eco = eco_m.group(1) if eco_m else ""
    clean_name = re.sub(r"\b[A-E]\d{2}\b", "", rest).strip()
    clean_name = clean_name.title()
    # Fix common capitalization
    clean_name = clean_name.replace("Caro-Kann", "Caro-Kann").replace("Giuoco", "Giuoco")

    if event_title and event_title != "?":
        display_name = re.sub(r"^The\s+", "", event_title)
        display_name = re.sub(r"\s+for\s+(White|Black)$", "", display_name, flags=re.I).strip()
    else:
        display_name = clean_name

    return color, eco, display_name


def extract_summary_target_count(folder_path: Path) -> int:
    """Check -summary.en.pdf for how many curated core lines it lists (defaults to 15)."""
    try:
        from pypdf import PdfReader
    except ImportError:
        return 15
    pdfs = sorted(folder_path.glob("*-summary.en.pdf"))
    if not pdfs:
        return 15
    try:
        reader = PdfReader(str(pdfs[0]))
        if reader.pages:
            t = reader.pages[0].extract_text() or ""
            m = re.search(r"The\s+(\d+)\s+most\s+important", t, re.I)
            if m:
                return int(m.group(1))
    except Exception:
        pass
    return 15


def build_core_indices(lines_meta, nodes, children_map, target_count=15):
    """
    Pick the top `target_count` (15) most representative/most-played lines using
    the PGN tree's mainline-first ordering and stated branch frequencies.
    Scores each line by:
      1. Product of branch weights along its path (mainline child index 0 gets highest priority).
      2. Explicit percentage hints when available.
      3. Mild preference for depth/substantive lines (avoiding tiny early transpositions as core).
    """
    # Map each line's node path
    def get_path(leaf_idx):
        path = []
        cur = leaf_idx
        while cur != -1:
            path.append(cur)
            cur = nodes[cur]["par"]
        path.reverse()
        return path

    scored = []
    for idx, line in enumerate(lines_meta):
        path = get_path(line["leaf"])
        # Penalize explicit transposition/end-early stubs when selecting core repertoire lines
        last_comment = nodes[line["leaf"]].get("c", "").lower()
        is_transposition = "transposition:" in last_comment or "carry on there" in last_comment

        # Compute mainline priority score (lower = more main-line / more played)
        rank_score = 0.0
        for step in range(1, len(path)):
            parent = path[step - 1]
            node_id = path[step]
            siblings = children_map.get(parent, [])
            if len(siblings) <= 1:
                continue
            pos = siblings.index(node_id)
            pct = nodes[node_id].get("p")
            # Earlier siblings are mainline / more frequent in Chesstoteles PGNs.
            # Earlier branch splits matter much more than late move-14 splits.
            depth_weight = 1.0 / (step ** 1.35)
            if pct is not None:
                # Higher % -> smaller penalty
                rank_score += depth_weight * ((100 - pct) / 100.0) * 3.0
            else:
                rank_score += depth_weight * (pos * 0.9)

        if is_transposition:
            rank_score += 2.5
        if line["len"] < 10:
            rank_score += 0.8

        scored.append((rank_score, idx))

    scored.sort(key=lambda x: (x[0], x[1]))
    return set(idx for _, idx in scored[:target_count])


def process_opening(folder_path: Path):
    pgns = sorted(folder_path.glob("*.en.pgn"))
    if not pgns:
        pgns = sorted(folder_path.glob("*.pgn"))
    if not pgns:
        return None

    pgn_path = pgns[0]
    with open(pgn_path, "r", encoding="utf-8", errors="replace") as fh:
        game = chess.pgn.read_game(fh)
    if game is None:
        return None

    event_title = game.headers.get("Event", folder_path.name)
    color, eco, display_name = detect_folder_meta(folder_path.name, event_title)
    slug = slugify(f"{color}-{display_name}")

    # Build flat compact tree
    nodes = [{"m": None, "u": None, "e": None, "par": -1}]
    children_map = {0: []}
    leaves = []

    def dfs(pgn_node, parent_idx, board, ply, overview_holder):
        if not pgn_node.variations:
            leaves.append((parent_idx, ply))
            return

        for child in pgn_node.variations:
            move = child.move
            san = board.san(move)
            uci = move.uci()
            ev, clean_c = parse_eval(child.comment)
            pct = extract_branch_pct(clean_c)

            # Capture the longest early comment (usually move 3-5) as opening overview
            if ply <= 8 and len(clean_c) > len(overview_holder["text"]):
                if len(clean_c) > 220:
                    overview_holder["text"] = clean_c

            node_idx = len(nodes)
            entry = {"m": san, "u": uci, "par": parent_idx}
            if ev is not None:
                entry["e"] = ev
            if clean_c:
                entry["c"] = clean_c
            if pct is not None:
                entry["p"] = pct
            nodes.append(entry)
            children_map.setdefault(parent_idx, []).append(node_idx)

            board.push(move)
            dfs(child, node_idx, board, ply + 1, overview_holder)
            board.pop()

    overview_holder = {"text": ""}
    root_comment_ev, root_comment = parse_eval(game.comment)
    if root_comment:
        overview_holder["text"] = root_comment

    dfs(game, 0, game.board(), 0, overview_holder)

    # Determine common starting prefix (single-child chain from root)
    common_plies = 0
    cur = 0
    while len(children_map.get(cur, [])) == 1:
        cur = children_map[cur][0]
        common_plies += 1

    # Also detect chapter roots: first split level after common prefix
    chapter_map = {}
    chapter_order = []
    if len(children_map.get(cur, [])) > 1:
        for ch_idx, ch_node in enumerate(children_map[cur], start=1):
            chapter_map[ch_node] = ch_idx
            chapter_order.append((ch_idx, ch_node))

    def get_path(leaf_idx):
        p = []
        c = leaf_idx
        while c != -1:
            p.append(c)
            c = nodes[c]["par"]
        p.reverse()
        return p

    # Build line metadata
    lines_meta = []
    chapter_counters = {}

    for leaf_idx, length in leaves:
        path = get_path(leaf_idx)
        # Find chapter
        ch_num = 1
        ch_move_label = "Main"
        for node_id in path:
            if node_id in chapter_map:
                ch_num = chapter_map[node_id]
                # Full move number for that node
                ply_idx = path.index(node_id)
                m_num = (ply_idx + 1) // 2
                dots = "." if ply_idx % 2 == 1 else "..."
                ch_move_label = f"{m_num}{dots}{nodes[node_id]['m']}"
                break

        chapter_counters[ch_num] = chapter_counters.get(ch_num, 0) + 1
        sub_num = chapter_counters[ch_num]
        line_id = f"{ch_num}.{sub_num}"

        # Compute max single-move eval swing & final eval
        prev_cp = None
        max_swing = 0.0
        swing_ply = 0
        last_ev = None
        pct_hint = None

        for ply_i in range(1, len(path)):
            nd = nodes[path[ply_i]]
            ev = nd.get("e")
            if ev is not None:
                last_ev = ev
                cp = eval_to_cp_approx(ev)
                if cp is not None:
                    if prev_cp is not None:
                        sw = abs(cp - prev_cp)
                        if sw > max_swing:
                            max_swing = round(sw, 2)
                            swing_ply = ply_i
                    prev_cp = cp
            if pct_hint is None and ply_i > common_plies and nd.get("p") is not None:
                pct_hint = nd["p"]

        # Short distinguishing preview (up to 4 moves starting after common prefix)
        preview_parts = []
        start_p = min(common_plies + 1, len(path) - 1)
        end_p = min(start_p + 5, len(path))
        for ply_i in range(start_p, end_p):
            san = nodes[path[ply_i]]["m"]
            m_num = (ply_i + 1) // 2
            if ply_i % 2 == 1:
                preview_parts.append(f"{m_num}.{san}")
            else:
                if not preview_parts:
                    preview_parts.append(f"{m_num}...{san}")
                else:
                    preview_parts.append(san)
        preview = " ".join(preview_parts)

        lines_meta.append({
            "id": line_id,
            "ch": ch_num,
            "chLabel": ch_move_label,
            "leaf": leaf_idx,
            "len": length,
            "preview": preview,
            "endEval": last_ev,
            "maxSwing": max_swing,
            "swingPly": swing_ply,
            "pct": pct_hint,
        })

    # Assign Top 15 Core lines
    target_core = extract_summary_target_count(folder_path)
    core_set = build_core_indices(lines_meta, nodes, children_map, target_core)
    for i, lm in enumerate(lines_meta):
        lm["core"] = i in core_set

    # Compute overall max depth
    max_plies = max((lm["len"] for lm in lines_meta), default=0)

    # Opening data payload
    data = {
        "slug": slug,
        "name": display_name,
        "color": color,
        "eco": eco,
        "folder": folder_path.name,
        "commonPlies": common_plies,
        "coreCount": len(core_set),
        "totalLines": len(lines_meta),
        "maxPlies": max_plies,
        "overview": overview_holder["text"],
        "nodes": nodes,
        "lines": lines_meta,
    }

    out_file = OUT_DIR / f"{slug}.json"
    with open(out_file, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, separators=(",", ":"))

    size_kb = round(out_file.stat().st_size / 1024, 1)
    manifest_entry = {
        "slug": slug,
        "name": display_name,
        "color": color,
        "eco": eco,
        "file": f"data/{slug}.json",
        "commonPlies": common_plies,
        "coreCount": len(core_set),
        "totalLines": len(lines_meta),
        "maxPlies": max_plies,
        "sizeKb": size_kb,
    }
    return manifest_entry


def main():
    if not OPENINGS_DIR.exists():
        print(f"ERROR: Openings directory not found: {OPENINGS_DIR}")
        sys.exit(1)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    folders = sorted(d for d in OPENINGS_DIR.iterdir() if d.is_dir())
    manifest = []

    print(f"Scanning {len(folders)} folder(s) in {OPENINGS_DIR}...")
    for folder in folders:
        entry = process_opening(folder)
        if entry:
            manifest.append(entry)
            print(
                f"  [OK] {entry['color'].upper():5s} | {entry['eco'] or '---':3s} | "
                f"{entry['name']:<26s} | {entry['totalLines']:3d} lines "
                f"({entry['coreCount']} core) | common={entry['commonPlies']} plies | "
                f"{entry['sizeKb']} KB"
            )
        else:
            print(f"  [SKIP] {folder.name} (no PGN found)")

    # Sort White first, then Black, alphabetically within each
    manifest.sort(key=lambda x: (0 if x["color"] == "white" else 1, x["name"].lower()))

    manifest_path = OUT_DIR / "manifest.json"
    with open(manifest_path, "w", encoding="utf-8") as fh:
        json.dump({"openings": manifest}, fh, ensure_ascii=False, indent=2)

    print(f"\nGenerated {manifest_path} with {len(manifest)} opening(s).")


if __name__ == "__main__":
    main()
