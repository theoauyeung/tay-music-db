"""The Observatory scaffolding: schemas match the site's, and nothing pretends to work."""
import copy
import importlib
import json
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "models"))

import pytest

from observatory.contracts import RESULTS, check_envelope, minimums

FEATURES = list(RESULTS)
with open(os.path.join(os.path.dirname(__file__), "fixtures", "observatory-sample.json"), encoding="utf-8") as fh:
    SAMPLE = json.load(fh)


@pytest.mark.parametrize("feature", FEATURES)
def test_the_sites_sample_fits_the_python_schema(feature):
    assert check_envelope(SAMPLE[feature]) == []


def test_mistakes_are_found():
    e = copy.deepcopy(SAMPLE["obsession_analysis"])
    episode = e["result"]["episodes"][0]
    del episode["peak_plays"]
    episode["entity_type"] = "album"
    episode["weekly"][0]["plays"] = "3"
    episode["extra"] = 1
    found = "\n".join(check_envelope(e))
    for expected in ("peak_plays: missing", "'album' is not one of", "weekly[0].plays: expected int", "extra: not in the schema"):
        assert expected in found


@pytest.mark.parametrize("feature", [f for f in FEATURES if f not in ("obsession_analysis", "wrapped_forecast", "musical_universe")])
def test_placeholders_refuse_to_run(feature):
    module = importlib.import_module(f"observatory.{feature}")
    assert module.FEATURE == feature and minimums(feature)
    for heading in ("OBJECTIVE", "INPUT", "CANDIDATE FEATURES", "CANDIDATE METHODS", "OUTPUT", "VALIDATION", "DATA MATURITY"):
        assert heading in module.__doc__
    with pytest.raises(NotImplementedError):
        module.run()
