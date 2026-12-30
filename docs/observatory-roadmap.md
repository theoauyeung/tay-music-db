# The Observatory: roadmap

The Observatory has a page, a design, schemas and four models: Anatomy of an Obsession,
Musical Universe, Listening States and Year-End Forecast, whose earlier forecasts are kept
as first stored. This was the order to build them in, and what each needed first.

## What exists

| Part | Where |
| --- | --- |
| Live page: progress and empty states | `app/observatory/page.tsx` |
| Design preview, invented data only | `app/observatory/preview/` |
| Result schemas, TypeScript and Python | `analytics/site/observatory/schemas.ts`, `analytics/models/observatory/contracts.py` |
| Data minimums, read by both | `analytics/models/observatory/readiness.json` |
| The models | `analytics/models/observatory/`: `forecast/`, `obsession/`, `musical_universe/`, `listening_states/`, each with its scripts and notebooks |

Both pages draw results with the same components, so a finished model needs no new
design. Both languages' schemas are tested against one sample file.

## From collecting to published

1. **Collect.** The page counts what a first attempt needs. The minimums are
   provisional judgements, not derived thresholds; change them in `readiness.json`.
2. **Test.** Once they are met, build the model and run its validation, described in
   the script. Expect some minimums to turn out too low.
3. **Publish.** A result appears only if its envelope says `validation.passed` and is
   not `simulated`. `publishable()` enforces this.

There are no activation dates. Importing the Spotify history counts towards every
minimum and may meet several at once.

## Order of work

**0. Before any model**
- Import the Spotify history and fill in guest artists (already planned).
- Mirror `listening-time.ts` in Python, with shared test cases as for attribution.
  The forecast and the network need minutes.
- Add sessions (a 30-minute silence ends one) and weekly features to `lib/`. Three of
  the four models use them.
- Results are one file per model in the private `observatory` storage bucket, written by
  `data/jobs/observatory.ts` and read by `loadResults()` through `publishable()`.
  Forecasts are also kept for good, in `forecast/` (`forecast_snapshots.json` is the older,
  shorter list).
- The weekly job is "Observatory" in `analytics.yml`. Each model calls `check_envelope()`
  before saving; add new ones there and to `LIVE` in `analytics/site/observatory/store.ts`.

**1. Anatomy of an Obsession.** First, because single songs give evidence soonest and
the existing packages are enough.
Start: rolling z-score bursts and a log-linear decay. Then: Kleinberg bursts, negative
binomial decay, survival curves with ongoing episodes censored.
Passes when: it predicts the last weeks of unseen episodes better than a flat average.

**2. Musical Universe.** The collaboration network needs only credits, so it can come
before the other two. Built: all three networks, chance worked out with a bipartite
configuration model, Leiden. Still open: embeddings from the order of plays, names for groups.
Passes when: communities reappear after resampling sessions (adjusted Rand index of at
least 0.6). Artist links must come from stored credits, never from album credits.

**3. Listening States.** Needs about 300 sessions. Built first as a hidden Markov model of
weeks, then replaced by archetypal analysis of sessions: the experiments are in
`analytics/models/observatory/listening_states/listening_states_exploration.ipynb`.
Passes when: separate halves of the weeks give the same archetypes, and a hidden
measurement is told in unseen weeks. Still open: how it does on listening after 2026.

**4. Wrapped Forecast.** Last, because it needs a whole year and past months to replay.
Start: the year's daily average carried forward, as the baseline to beat. Then:
structural time series, drifting artist shares, simulation.
Passes when: on replayed months, 80% ranges hold about 80% of the time and it beats the
baseline. Save a snapshot each month and never rewrite one.

## Risks

- **Tracking began on 14 December 2026.** Until older history is imported, every
  favourite looks newly discovered. This affects obsessions and states most.
- **Two sources, two precisions.** Imported plays have measured durations; others are
  estimated. Check that no state or trend starts on the day the source changes.
- **Attribution weights are provisional.** Store the weights used in the model version,
  and refit when they change.
- **One listener.** Samples will always be small. Prefer simple models, show ranges, and
  publish nothing when a model fails its test.

## Costs

None. All methods use free Python packages and run in GitHub Actions. Candidates, to be
added only with the model that needs them: `networkx`, `python-igraph`, `leidenalg`,
`hmmlearn`, `scikit-learn`, `numpyro`.
