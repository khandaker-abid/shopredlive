"""Shared colors and helpers for the ShopRedLive architecture diagrams.

Every diagram script in this folder imports from here so the PNGs share one
palette: brand red for our own services, blue for the browser/edge, green for
data, purple for third-party APIs, amber for security checks.
"""

import os

HERE = os.path.dirname(os.path.abspath(__file__))
IMG_DIR = os.path.normpath(os.path.join(HERE, "..", "img"))
ICON_DIR = os.path.join(HERE, "icons")

# Brand
RED = "#B71C1C"
RED_LIGHT = "#F07178"
RED_BG = "#FDECEC"

# Supporting colors
BLUE = "#1565C0"
BLUE_BG = "#E3F2FD"
GREEN = "#2E7D32"
GREEN_BG = "#E8F5E9"
PURPLE = "#6A1B9A"
PURPLE_BG = "#F3E5F5"
AMBER = "#E65100"
AMBER_BG = "#FFF3E0"
GREY = "#455A64"
GREY_BG = "#F5F7F8"
TEAL = "#00695C"
TEAL_BG = "#E0F2F1"

FONT = "Helvetica"


def out(name):
    """Output path (without extension) for a diagram PNG in docs/architecture/img."""
    os.makedirs(IMG_DIR, exist_ok=True)
    return os.path.join(IMG_DIR, name)


def icon(name):
    """Path to one of our hand-drawn icons (see make_icons.py)."""
    return os.path.join(ICON_DIR, name + ".png")


def graph_attr(**extra):
    attrs = {
        "fontname": FONT + " Bold",
        "fontsize": "22",
        "fontcolor": RED,
        "bgcolor": "white",
        "pad": "0.5",
        "nodesep": "0.7",
        "ranksep": "1.0",
        "splines": "spline",
        "labelloc": "t",
    }
    attrs.update(extra)
    return attrs


NODE_ATTR = {"fontname": FONT, "fontsize": "12"}
EDGE_ATTR = {"fontname": FONT, "fontsize": "11"}


def cluster(color, bg, style="rounded,filled", width="2.0", **extra):
    """graph_attr for a colored Cluster."""
    attrs = {
        "bgcolor": bg,
        "pencolor": color,
        "penwidth": width,
        "style": style,
        "fontcolor": color,
        "fontname": FONT + " Bold",
        "fontsize": "14",
        "margin": "18",
    }
    attrs.update(extra)
    return attrs
