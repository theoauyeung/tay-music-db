# How musical eras are found

An era is a stretch of weeks in which you play a similar mix of artists. The
detector (`analytics/models/eras.py`) looks for the weeks where that mix changed.

## The steps

1. **Weeks.** Plays are counted per artist and week, Monday to Sunday in the
   archive timezone. Collaborations are shared out as in the artist rankings. The
   300 most played artists count separately, the rest together. History starts
   where listening becomes regular, so a stray play years earlier starts no era.
2. **Softening.** Each count is replaced by its square root, so one album on repeat
   for a week does not look like a new taste.
3. **Difference.** For any stretch of weeks, the Jensen-Shannon divergence says how
   far its weeks are from their common mix: 0 when every week is the same. Busy
   weeks weigh more than quiet ones.
4. **Splitting.** Splitting a stretch always lowers the total difference a little.
   The detector tries every way to split the weeks and picks the one with the lowest
   total, where each boundary has a price. No era is shorter than 4 weeks.
5. **The price.** The same weeks are put in random order 60 times. Those histories
   have no eras, so whatever the best split gains there is luck. A boundary costs
   more than 95% of those gains.

## Does it work?

`validate_eras.py` runs five checks, with pass marks set before the first run, on a
Spotify export of about three years (22 December 2026):

| Check | Pass mark | Result |
| --- | --- | --- |
| Boundaries on shuffled weeks | 1 or fewer | 0.1 |
| Planted changes found | 80%, 1 extra at most | 100%, 0 extra |
| Number of eras | 4 to 15 | 8 |
| Boundaries kept without 20% of plays / the last 8 weeks | 80% | 93% / 86% |
| Neighbours sharing at most 3 of their top 5 artists | 80% | 100% |

The first detector (PELT with a fixed, very low price) failed four of these: it found 76
eras, and as many in shuffled weeks.

## Limits

- Planted changes are clear-cut. A gradual shift has no exact week, so its boundary
  can move as more plays arrive.
- The newest era is always provisional.
- Eras are not named or explained. A title and description are for the listener to write.
