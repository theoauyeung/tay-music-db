# Estimating Spotify's artist weights

**Status:** first comparison with a real Wrapped made on 24 December 2026; a full fit
(`analytics/models/fit_attribution.py`) still waits for longer rankings.
The dashboard uses provisional weights: 90% main artists, 10% guests (80/20 before that date).

## First result: one top five

One listener's history for the Wrapped window of 2026 was scored under each guest
share and compared with the five artists Wrapped listed. Credits were known for 93%
of the streams; the others counted for the album artist alone.

| Rule | Guest shares or credits that give the same five, in order |
| --- | --- |
| `grouped` (ours) | 0 to 0.165 |
| `lead_split` | 0 to 0.16 |
| `lead_fixed` | 0 to 0.495 |

- 0.2, the earlier setting, puts two of the five in the wrong order. 0.1 was chosen
  because it lies inside the range. It is a calibration, not an estimate.
- With 1% to 10% of the streams removed at random (40 draws at each of four levels),
  0.2 fitted in 5 of 160 draws under `grouped`.
- If every unmatched track of the deciding artist had a guest, the limit falls to 0.15.
- The limit rests on one pair of artists. The top five cannot tell a shared credit
  (`grouped`) from a bonus for guests (`lead_fixed`).
- This does not meet the conditions under "When to adopt a result", which are for
  calling a weight estimated.

## Question

Spotify ranks Wrapped's top artists by weighted streams. It says:

- a song by one artist "counts entirely for them";
- with several artists, "the primary artist is given more weight than the secondary one(s)";
- the numbers are not published.

Can they be recovered from one listener's history and the rankings Spotify showed them?

Sources: [How Wrapped is calculated](https://support.spotify.com/us/article/spotify-wrapped-calculation/),
[Wrapped methodology explained (2025)](https://newsroom.spotify.com/2025-12-05/wrapped-methodology-explained/).

## Answer so far

**Yes with Listening Receipts, no with a plain top 5.** Simulated listeners
(12,000 plays, 18% collaborations, 20 listeners per row), recovering the share
that goes to guests:

| Rankings observed | Plays that do not match Spotify's | Typical error | Width of 90% interval | Right family picked |
| --- | ---: | ---: | ---: | ---: |
| Overall top 5 | 3% | 0.21 | 0.74 | 8 / 20 |
| Overall top 20 | 3% | 0.04 | 0.13 | 19 / 20 |
| Top 20 + monthly top 5 | 3% | 0.03 | 0.06 | 20 / 20 |
| Top 20 + monthly top 20 | 3% | 0.02 | 0.03 | 20 / 20 |
| Overall top 5 | 10% | 0.23 | 0.73 | 6 / 20 |
| Overall top 20 | 10% | 0.08 | 0.16 | 15 / 20 |
| Top 20 + monthly top 20 | 10% | 0.03 | 0.05 | 20 / 20 |

Reproduce with `python fit_attribution.py simulate [--mismatch 0.1]`.

Read these as a best case. The simulated listener's true rule is always one of
the four we test, and their collaborations are spread across many artists. Where
the interval is narrow it is also somewhat overconfident: "90%" intervals held
the truth 70–95% of the time.

## Why it can work

Only collaborations carry information, and only when changing the weight would
swap two neighbours in a ranking. Each such pair bounds the weight from one side.
One yearly list has few of them; each month adds a new set with the same weights.
The report counts these *informative pairs*, so a confident answer built on two
of them is visible as such.

## Weighting families compared

| Family | Rule for a play | Free weights |
| --- | --- | ---: |
| `grouped` (ours) | Main artists share 1 − f equally, guests share f | 1 |
| `lead_split` | First artist keeps 1 − o, everyone else shares o | 1 |
| `lead_fixed` | First artist earns 1, every other artist a fixed credit | 1 |
| `by_role` | First artist earns 1, co-primary and guest each have their own credit | 2 |

The first two are *normalised* (one play is one credit); the last two are
*independent* weights (a collaboration adds up to more than one). A solo track is
1 in all four: Spotify states that.

Spotify's wording ("the primary artist", singular) fits the lead-first families
better than our equal split between co-primaries. That is the assumption most
likely to change.

## Method

Bayesian inference on a grid, flat prior over 0–1:

1. Score every artist in every month under a candidate weight.
2. Likelihood: for each neighbouring pair in an observed ranking, and for last
   place against the best unlisted artist, a logistic function of the score gap
   (scale: 1 stream) with a 2% allowance for pairs ordered by something unseen.
3. Posterior over the grid. With one or two weights this is exact, so there is no
   sampler to tune.
4. Compare families by marginal likelihood, which already penalises the extra
   weight in `by_role`.
5. Check by leaving a month out: fit the others, predict its order.

The grid search covers the constrained-ranking alternative too: the
highest-likelihood point is the weight that violates the fewest orderings. Plain
optimisation was not chosen because it gives a number without saying whether the
data determine it.

Not modelled yet: neighbouring pairs are treated as independent, and the overall
list repeats what the months say. Both make intervals too narrow.

## Data needed

| | What | Why |
| --- | --- | --- |
| 1 | Spotify **Extended streaming history** covering 1 Jan – 15 Nov 2026 | Wrapped's window. The archive started on 14 Dec, so it has no overlap at all |
| 2 | **Wrapped top artists**, all that Receipts lists (reported as up to 20) | The overall ranking |
| 3 | **Receipts month by month** for top artists | Most of the information |
| 4 | **Artist list of every track** in the history | The export names only the *album* artist, so guests are invisible without a lookup |

Save 2 and 3 now, as screenshots or typed into `wrapped.json` (format in the
script): Wrapped is seasonal. If Receipts shows a figure per artist as well as a
rank, record it. Figures would settle this far faster than orderings.

Item 4 is filled in one of two ways. After an import, the daily pipeline looks each
track up in MusicBrainz, most-played first (about 2,500 tracks a day). Without an
import, `data/jobs/history-credits.ts` does the same into a local file for `--credits`. Spotify's own API
would be more exact, but its terms do not allow keeping the data. The script
refuses to fit until credits are known for 95% of streams. MusicBrainz sometimes
names session players that Spotify does not; the title's "(feat. …)" list removes
them when there is one, and the rest adds to the mismatch.

**All of this stays outside the repository, which is public.**

## Counting rules applied

More than 30 seconds; private sessions excluded; duplicates removed; window in
the listener's time zone (assumed, not documented). Tracks excluded from the taste
profile cannot be seen in the export and end up as mismatch.

## When to adopt a result

All of:

- 90% interval no wider than 0.15 for each weight;
- at least 20 informative pairs;
- the winning family leads by 3 or more in log evidence;
- held-out months are ordered at least as well as under 90/10.

Otherwise keep the provisional split and say so. `grouped` is set through the
`attribution.weights` key in `analytics_config`:

```json
{"scheme": "normalized", "featuredShare": 0.1,
 "independent": {"primary": 1, "coPrimary": 1, "featured": 0.25}}
```

Without that row the same values apply from code. If a lead-first family wins,
`creditWeights` needs that rule added, in TypeScript and Python.

One listener's data gives the weights that best explain that listener's Wrapped.
It cannot show that Spotify uses the same rule everywhere, or next year.
