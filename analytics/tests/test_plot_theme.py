import os
import re
import sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from plots.theme import COLORS, THEME, rc


def test_figures_use_the_sites_colours_and_fonts():
    css = open(os.path.join(os.path.dirname(__file__), "..", "..", "app", "globals.css")).read()
    site = dict(re.findall(r"--(\w+):\s*(#\w{6});", css))
    settings = rc()
    assert settings["figure.facecolor"] == settings["axes.facecolor"] == site["ivory"]
    assert settings["text.color"] == COLORS["observed"] == site["ink"]
    assert settings["grid.color"] == site["rule"]
    assert settings["font.serif"][0] == "Playfair Display"
    assert len(THEME["categorical"]) <= 4
