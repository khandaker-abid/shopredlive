"""Draw the small icons the `diagrams` library doesn't ship.

We don't pull logos off the internet; these are simple badges drawn with
Graphviz itself so the only dependency is `dot`. Output goes to icons/*.png
and is committed, so you only need to re-run this after changing a badge.

    python make_icons.py
"""

import os
import subprocess

from _style import ICON_DIR

# name: (label, fill gradient start, fill gradient end, border, shape)
ICONS = {
    "signalhouse": ("SH", "#7B1FA2", "#CE93D8", "#4A148C", "circle"),
    # security-check badges (amber = check, red = blocks/holds)
    "ratelimit": ("429", "#E65100", "#FFB74D", "#BF360C", "circle"),
    "captcha": ("PoW", "#E65100", "#FFB74D", "#BF360C", "circle"),
    "lockout": ("5x", "#B71C1C", "#F07178", "#7F0000", "circle"),
    "moderation": ("BAN", "#B71C1C", "#F07178", "#7F0000", "circle"),
    "mfa": ("MFA", "#1565C0", "#64B5F6", "#0D47A1", "circle"),
    "velocity": ("VEL", "#E65100", "#FFB74D", "#BF360C", "circle"),
    "triangulation": ("GEO", "#E65100", "#FFB74D", "#BF360C", "circle"),
    "payouthold": ("HOLD", "#B71C1C", "#F07178", "#7F0000", "circle"),
    "signature": ("SIG", "#6A1B9A", "#CE93D8", "#4A148C", "circle"),
}


def draw(name, label, c1, c2, border, shape):
    dot = f"""
digraph G {{
  bgcolor="transparent"; pad="0.05";
  node [shape={shape}, style="filled", fillcolor="{c1}:{c2}", gradientangle=90,
        color="{border}", penwidth=5, fontname="Helvetica-Bold", fontcolor="white",
        fontsize={30 if len(label) <= 3 else 24}, width=1.4, height=1.4, fixedsize=true, label="{label}"];
  n;
}}
"""
    path = os.path.join(ICON_DIR, name + ".png")
    subprocess.run(["dot", "-Tpng", "-Gdpi=110", "-o", path], input=dot.encode(), check=True)
    return path


if __name__ == "__main__":
    os.makedirs(ICON_DIR, exist_ok=True)
    for name, spec in ICONS.items():
        print(draw(name, *spec))
