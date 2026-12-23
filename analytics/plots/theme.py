"""
Research figures in the look of the site. Colours, type and line weights come from
app/research/theme.json, the same file the web charts use. Rules: docs/DESIGN.md.

    from plots.theme import COLORS, figure, save      # with analytics/ on the path
    fig, ax = figure("Forecast against what happened", y_label="Minutes")
    ax.plot(x, y, color=COLORS["model"], label="Forecast")
    save(fig, "forecast.svg")

Needs matplotlib, which the daily jobs do not use: pip install matplotlib
"""
from __future__ import annotations

import json
from pathlib import Path

THEME = json.loads((Path(__file__).resolve().parents[2] / "app" / "research" / "theme.json").read_text())
COLORS = THEME["roles"]             # observed, model, baseline, reference
CATEGORICAL = THEME["categorical"]  # groups; never more than four
PX = 72 / 96                        # the site measures in pixels, matplotlib in points


def rc() -> dict:
    """Matplotlib settings for the theme."""
    size, line = THEME["size"], THEME["line"]
    return {
        "figure.facecolor": THEME["background"], "axes.facecolor": THEME["background"], "savefig.facecolor": THEME["background"],
        "text.color": THEME["ink"], "axes.labelcolor": THEME["muted"], "xtick.labelcolor": THEME["muted"], "ytick.labelcolor": THEME["muted"],
        "font.family": "sans-serif", "font.sans-serif": [*THEME["sans"], "DejaVu Sans"], "font.serif": [*THEME["serif"], "DejaVu Serif"],
        "font.size": size["label"] * PX, "axes.labelsize": size["label"] * PX,
        "xtick.labelsize": size["tick"] * PX, "ytick.labelsize": size["tick"] * PX,
        "axes.spines.top": False, "axes.spines.right": False, "axes.spines.left": False,
        "axes.edgecolor": THEME["ink"], "axes.linewidth": line["axis"] * PX,
        "axes.grid": True, "axes.grid.axis": "y", "axes.axisbelow": True, "grid.color": THEME["rule"], "grid.linewidth": line["grid"] * PX,
        "xtick.major.size": 0, "ytick.major.size": 0, "xtick.major.pad": 6, "ytick.major.pad": 6,
        "lines.linewidth": line["data"] * PX, "lines.markersize": THEME["marker"] * PX, "lines.solid_capstyle": "butt",
        "legend.frameon": False, "legend.fontsize": size["legend"] * PX,
        "svg.fonttype": "none",  # text stays text, so an SVG placed in the page uses the page's fonts
    }


def figure(title: str, y_label: str = "", x_label: str = "", width: str = "full", height: int | None = None):
    """An empty chart: serif title and the y label above it, on the left. `width`: 'full' or 'half'."""
    import matplotlib.pyplot as plt
    from cycler import cycler

    plt.rcParams.update({**rc(), "axes.prop_cycle": cycler(color=CATEGORICAL)})
    fig, ax = plt.subplots(figsize=(THEME["width"][width] / 96, (height or THEME["height"] + 90) / 96), layout="constrained")
    fig.suptitle(title, x=0.008, ha="left", family="serif", fontsize=THEME["size"]["title"] * PX)
    ax.set_title(y_label, loc="left", fontsize=THEME["size"]["label"] * PX, color=THEME["muted"], pad=10)
    ax.set_xlabel(x_label, loc="right")
    return fig, ax


def save(fig, path: str) -> None:
    """Add the legend above the chart if there is more than one series, and write the file."""
    handles, labels = fig.axes[0].get_legend_handles_labels()
    if len(handles) > 1:
        fig.axes[0].legend(handles, labels, loc="lower left", bbox_to_anchor=(0, 1.09), ncols=len(handles),
                           handlelength=1.7, columnspacing=1.8, borderpad=0, borderaxespad=0)
    fig.savefig(path, dpi=192)
