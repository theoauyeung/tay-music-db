/**
 * The research notes on /methodology. They describe what the code does: when a
 * method or a setting changes there, change it here (and in docs/METHODOLOGY.md).
 * `source` is the code a note describes. Anything without code is 'proposed'.
 */
export type NoteId = 'data' | 'eras' | 'obsession' | 'universe' | 'forecast' | 'states'
/** Notes that describe a method only, with no results section. */
export const WITHOUT_RESULTS: NoteId[] = ['data', 'eras']
export type Status = 'live' | 'unpublished' | 'proposed'

export const STATUS: Record<Status, { name: string; meaning: string }> = {
  live: { name: 'In use', meaning: 'This method produces figures shown on the site.' },
  unpublished: { name: 'In development', meaning: 'A first version of this model is written and tested, but the Observatory does not show it yet.' },
  proposed: { name: 'Proposed', meaning: 'This is a design. The model has not been built, trained or evaluated, and the method may change.' },
}

export interface Equation {
  tex: string
  meaning: string
  /** Symbol (TeX) and what it stands for. */
  where: Array<[string, string]>
}

export interface Note {
  id: NoteId
  title: string
  question: string
  status: Status
  source: string[]
  feature: { href: string; name: string }
  type: string
  method: string[]
  steps?: string[]
  equations: Equation[]
  validation: string
  limitations: string
}

export const NOTES: Note[] = [
  {
    id: 'data', title: 'Data & Measurement', status: 'live',
    source: ['data/listenbrainz/canonicalize.ts', 'analytics/site/listening-time.ts', 'analytics/site/attribution.ts', 'analytics/site/identity.ts', 'analytics/site/eras/taxonomy.ts'],
    feature: { href: '/monthly', name: 'the monthly edition' },
    question: 'How do scattered reports of plays become one record of what was heard, for how long, and by whom?',
    type: 'Rule-based record matching and duration estimation',
    method: [
      'New plays reach the archive through ListenBrainz by two routes, Spotify’s direct connection and Last.fm. Spotify’s own history export fills in the earlier years. Reports of the same playback are joined into one, and different spellings of a song are grouped by lead artist and title. Live versions and remasters stay separate.',
      'The live routes do not say how long a song really played, so its length is cut short by the plays around it; the export does say, and its times are used as they are. Anything under 30 seconds is a skip. Each play is then divided among its artists. In Musical Eras, an artist’s time is also divided among genres, using MusicBrainz tags or, failing those, the genre of the artist’s most-played album on Deezer.',
    ],
    steps: ['Collect reports', 'Join duplicates', 'Estimate time', 'Divide credit', 'Assign genres'],
    equations: [
      {
        tex: String.raw`\hat{d}_i = \max\bigl(0,\ \min(L_i,\ e_i - e_{i-1})\bigr)`,
        meaning: 'A play lasts as long as its track, unless less time than that has passed since the previous play ended. Last.fm reports when a play starts instead, so there the limit is the start of the next play.',
        where: [[String.raw`\hat{d}_i`, 'estimated playing time of play i'], ['L_i', 'track length, or the archive’s average when unknown'], ['e_i', 'the moment play i ended']],
      },
      {
        tex: String.raw`w_{ia} = \begin{cases} (1-\varphi)/P_i & a \text{ is a main artist} \\ \varphi/G_i & a \text{ is a guest} \end{cases}`,
        meaning: 'Main artists share most of a play equally and guests share the rest, so the parts always add up to one play. An artist’s minutes are these parts multiplied by playing time.',
        where: [['w_{ia}', 'artist a’s part of play i'], [String.raw`\varphi`, 'the guests’ share: 0.1, or 0 when there are none'], ['P_i,\\ G_i', 'number of main artists and of guests']],
      },
      {
        tex: String.raw`g_{af} = \frac{\sum_{t \in f} b_t v_t}{\sum_{t} b_t v_t}`,
        meaning: 'An artist’s genres are weighted by how many people chose each tag. Up to eight tags count. An artist without a usable tag or genre stays unclassified.',
        where: [['g_{af}', 'part of artist a’s time that goes to genre family f'], ['v_t', 'votes for tag t'], ['b_t', '½ for a broad tag such as “rock” beside a narrower one, otherwise 1']],
      },
    ],
    validation: 'Estimated playing times are compared with the times in Spotify’s own export, play by play. The baseline is to count every track at full length, and the estimate is useful if its total and its individual plays come closer to Spotify’s. The split between main artists and guests was compared with the top five artists in this listener’s Spotify Wrapped of 2026: guest shares from 0% to about 15% give the same five in the same order, and 20% does not.',
    limitations: 'Nothing reports a pause directly. A song paused and finished later is recognised only when its start and its end were both logged, at most three hours apart. A real replay is missed if each of its two plays left only one of those reports. The first play after a long break counts in full because nothing before it can shorten it. The 90/10 split is provisional: Spotify does not publish its own, and five artists from one listener only narrow it to a range. If Spotify gives guests extra credit without taking any from the main artist, larger guest credits fit as well. Genres describe artists, not individual recordings.',
  },
  {
    id: 'eras', title: 'Musical Eras', status: 'live',
    source: ['analytics/site/eras/build.ts', 'analytics/site/eras/stats.ts', 'analytics/site/eras/story.ts'],
    feature: { href: '/eras', name: 'Musical Eras' },
    question: 'How does the mix of artists and genres change from one quarter to the next?',
    type: 'Descriptive comparison of distributions, using Jensen–Shannon divergence',
    method: [
      'The archive is divided into calendar quarters. Each one is reduced to two sets of shares: how its listening time was divided among artists, and among eight families of genre.',
      'Each quarter is then compared with the one before. The result is a shift score from 0 to 100, given only when both quarters hold at least five hours of listening. The genre version also needs a known genre for 60% of the time in each. Chapter titles follow fixed rules that look for what stands out from the rest of the archive. An artist can be left out of the names and lists by choice, and the listening still counts in every total and score.',
    ],
    steps: ['Group by quarter', 'Compute shares', 'Compare neighbours', 'Score the shift'],
    equations: [
      {
        tex: String.raw`p_a = \frac{m_a}{\sum_{b} m_b}`,
        meaning: 'A share is an artist’s listening time divided by everyone’s in that quarter. Genre shares are worked out in the same way, from classified time only.',
        where: [['m_a', 'minutes credited to artist a in the quarter']],
      },
      {
        tex: String.raw`\text{shift} = 100 \cdot \tfrac{1}{2} \sum_{a} \left( p_a \log_2 \frac{p_a}{r_a} + q_a \log_2 \frac{q_a}{r_a} \right), \qquad r_a = \frac{p_a + q_a}{2}`,
        meaning: 'The Jensen–Shannon divergence measures how far two quarters are from their common average. It is 0 when every artist keeps the same share, and 100 when the two have no artist in common.',
        where: [['p_a,\\ q_a', 'artist a’s share in this quarter and in the one before'], ['r_a', 'the average of the two']],
      },
      {
        tex: String.raw`N = \exp\Bigl(-\sum_{a} p_a \ln p_a\Bigr)`,
        meaning: 'Variety, as the number of equally played artists that would be just as varied. It tells whether listening spread out or narrowed.',
        where: [['N', 'effective number of artists']],
      },
    ],
    validation: 'The first of every month is used as a dividing line, and the days before it are compared with the days after. Windows of 60, 90 and 120 days should find the same shifts, which shows that they do not depend on using quarters. A shift should also be larger than when the same 26 weeks are dealt out to the two sides at random. That is a low bar, because taste naturally carries over from one week to the next.',
    limitations: 'Quarters have fixed edges, so a change in the middle of one is blurred across it. The score says how much changed, not why, and quiet quarters give noisier scores. A separate detector looks for change points in the weekly mix, but it does not feed this page.',
  },
  {
    id: 'obsession', title: 'Anatomy of an Obsession', status: 'live',
    source: ['analytics/models/observatory/obsession/obsession_analysis.py'],
    feature: { href: '/observatory/obsession', name: 'Anatomy of an Obsession' },
    question: 'How does a song or an artist take over, and how quickly does it fade?',
    type: 'Threshold-based episode detection, with a power-law decay curve fitted by Poisson likelihood',
    method: [
      'Plays are counted by week, with at most five of the same song per day so that a track left on overnight is not mistaken for an obsession. An unusually strong week opens an episode, and the strongest one is its peak. The episode reaches out in both directions until four weeks in a row stay at or below 15% of that peak.',
      'A curve is then fitted to the weeks from the peak on, twelve at most. It gives the half-life: how long it takes for weekly plays to fall by half. If plays drop below a quarter of the peak and later climb back to half of it, that is marked as a return.',
    ],
    steps: ['Count weekly plays', 'Find the peak', 'Mark start and end', 'Fit the fade'],
    equations: [
      {
        tex: String.raw`n_{\text{peak}} \ \ge\ \max\bigl(n_{\min},\ 4\,\bar{n}\bigr)`,
        meaning: 'A week can open an episode only if it is strong both in itself and by that song’s own standards.',
        where: [[String.raw`n_{\min}`, '8 plays for a song, 25 for an artist'], [String.raw`\bar{n}`, 'its average plays per week since it was first heard']],
      },
      {
        tex: String.raw`n_k \sim \text{Poisson}(\lambda_k), \qquad \lambda_k = A\,(1+k)^{-\beta}`,
        meaning: 'Plays fall quickly at first and then ever more slowly. The curve is the one that makes the observed weeks most likely.',
        where: [['k', 'weeks since the peak'], ['A', 'expected plays in the peak week'], [String.raw`\beta`, 'speed of the fade: higher is faster']],
      },
      {
        tex: String.raw`t_{1/2} = 7\,\bigl(2^{1/\beta} - 1\bigr)\ \text{days}`,
        meaning: 'The time for the curve to fall to half its height. It comes with an 80% range, which is wider when plays jump around. It is left out when the decline is too short or too unclear.',
        where: [['t_{1/2}', 'half-life, counted from the peak']],
      },
    ],
    validation: 'The model sees three weeks of each obsession and predicts the next four. Its error must be at least 10% below two simple guesses, the average so far and a repeat of last week, and also below a stronger one, half of last week. It must recover known half-lives from simulated plays too. Results reach the site only if every check passes.',
    limitations: 'The thresholds are choices, and other values would find somewhat different episodes. A smooth fade is also an assumption: a concert or a new release can interrupt it.',
  },
  {
    id: 'universe', title: 'Musical Universe', status: 'live',
    source: ['analytics/models/observatory/musical_universe/musical_universe.py'],
    feature: { href: '/observatory/universe', name: 'Musical Universe' },
    question: 'Which artists belong together in the way they are actually heard?',
    type: 'Weighted network analysis with a statistical null model and community detection',
    method: [
      'Artists are linked in three separate networks: who is heard close together, who has recorded together, and who shares genres. Close together means in the same sitting, which ends after 30 minutes of silence, and within the same stretch of 20 plays. Favourites turn up everywhere, so a pair is linked only when it meets clearly more often than chance explains.',
      'How clearly is learned from the data. Random listening is simulated with the same stretches and the same favourites, and the cut-off is set so that at most 15% of the links would appear there too. The Leiden algorithm then looks for groups that are more tightly connected inside than outside. The four most played are coloured. Recording links come from the credits on each song, and genre links join every artist to the three most alike by MusicBrainz tags.',
    ],
    steps: ['Split into stretches', 'Work out chance', 'Keep strong links', 'Find communities'],
    equations: [
      {
        tex: String.raw`p_{as} = \frac{x_a y_s}{1 + x_a y_s}, \qquad E_{ab} = \sum_{s} p_{as}\, p_{bs}`,
        meaning: 'What chance alone would do. Every artist gets a chance of being in every stretch, chosen so that artists keep their popularity and stretches keep their variety. Two artists are then expected to meet as often as these chances coincide.',
        where: [['p_{as}', 'chance that artist a is in stretch s'], ['x_a,\\ y_s', 'fitted to each artist’s count and each stretch’s size, separately for every half-year'], ['E_{ab}', 'expected number of meetings']],
      },
      {
        tex: String.raw`w_{ab} = \log_2 \frac{O_{ab} + 1}{E_{ab} + 1} \quad \text{if } \Pr\bigl(\text{Poisson}(E_{ab}) \ge O_{ab}\bigr) < \alpha`,
        meaning: 'The strength of a link: 1 means that two artists meet about twice as often as chance predicts. Without enough evidence there is no link at all, and never with fewer than five meetings.',
        where: [['O_{ab}', 'stretches in which both were heard'], [String.raw`\alpha`, 'the cut-off learned from random listening']],
      },
      {
        tex: String.raw`Q = \frac{1}{2m} \sum_{a,b} \left( w_{ab} - \frac{k_a k_b}{2m} \right) \delta(c_a, c_b)`,
        meaning: 'Modularity: how much more weight falls inside the groups than in a random network whose artists are equally well connected. Leiden searches for the grouping that makes it largest.',
        where: [['k_a', 'total weight of artist a’s links'], ['m', 'total weight in the network'], [String.raw`\delta(c_a, c_b)`, '1 if both artists are in the same group, otherwise 0']],
      },
    ],
    validation: 'The network of artists heard together is tested in five ways. Its groups must reappear when a fifth of the weeks is left out, with an adjusted Rand index of at least 0.6. At least 85% of its links must be beyond chance. Its groups must be tighter than in random networks with the same number of links per artist. Links found in older listening must predict who meets later. Linked artists must also share more genre tags than random pairs, although tags play no part in it. The other two networks record facts and tags, and are not tested.',
    limitations: 'Artists can meet because of a playlist or an album of duets rather than taste. Artists heard in fewer than 30 sittings are not placed, and a favourite who is played with everyone may have no link. The stretch and half-year were chosen by comparing several values on this same archive, so the test on later listening is somewhat flattering. Guest credits are still incomplete for older listening, so some recording links are missing.',
  },
  {
    id: 'forecast', title: 'Year-End Forecast', status: 'live',
    source: ['analytics/models/observatory/forecast/wrapped_forecast.py', 'analytics/models/observatory/forecast/forecast_archive.py'],
    feature: { href: '/observatory/forecast', name: 'Year-End Forecast' },
    question: 'Where will this year’s listening end, and how sure can a forecast be?',
    type: 'Monte Carlo simulation: resampled weeks and drifting shares',
    method: [
      'The rest of the year is imagined 2,000 times. Each version borrows real weeks from the past, mostly recent ones, and lets the overall level wander. Within it, the shares of artists and albums drift around their usual levels, with room left for music not heard yet. Songs work the same way but are counted in plays, because they are ranked by plays everywhere on the site. Every range and probability is a count over these versions.',
      'The settings are learned rather than chosen by hand. Many combinations forecast past stretches of 13 weeks, and all those that did about as well as the best are kept, which guards against overfitting.',
    ],
    steps: ['Score settings', 'Resample weeks', 'Let shares drift', 'Count outcomes'],
    equations: [
      {
        tex: String.raw`T = y + \sum_{h=1}^{H} W_h \, \exp\Bigl(\sum_{j=1}^{h} \varepsilon_j\Bigr), \qquad \varepsilon_j \sim \mathcal{N}(0, \sigma^2)`,
        meaning: 'The year’s total is what has been heard so far plus the weeks still to come. Each of those copies a real past week, then makes it a little bigger or smaller, because habits change. The changes add up from week to week, which makes the level a random walk and the forecast less certain further ahead.',
        where: [['y', 'minutes so far this year'], ['W_h', String.raw`a past week drawn at random; a week’s chance halves with every few weeks of age`], [String.raw`\varepsilon_j`, 'a random change in how much is played in week j: +0.07 is about 7% more, −0.05 about 5% less'], [String.raw`\sigma`, 'the typical size of that change, from 0.05 to 0.15'], ['H', 'weeks left in the year']],
      },
      {
        tex: String.raw`s_{a,h} = \frac{u_a e^{z_{a,h}}}{o + \sum_b u_b e^{z_{b,h}}}, \qquad z_{a,h} = \rho\, z_{a,h-1} + \eta_{a,h}`,
        meaning: 'Each artist’s share moves around its usual level. The gap from usual shrinks a little every week, so an obsession fades, and also changes at random, because a new album or a new favourite cannot be foreseen. Dividing by the sum makes the shares add up to 100%. Albums work the same way, and so do songs, with plays instead of minutes.',
        where: [['s_{a,h}', 'artist a’s share of week h'], ['u_a', 'their usual share'], ['z_{a,h}', 'the gap between their share now and the usual one, as a logarithm: 0 is as usual, above 0 is more'], [String.raw`\rho`, 'how much of that gap is left a week later: at 0.9, a tenth of it goes every week'], [String.raw`\eta_{a,h}`, 'the week’s surprise: a random change to the gap, drawn from a normal distribution'], ['o', 'the share of everyone not simulated one by one']],
      },
      {
        tex: String.raw`\text{CRPS} = \mathbb{E}\,|X - x| \;-\; \tfrac{1}{2}\,\mathbb{E}\,|X - X'|`,
        meaning: 'The score used to compare settings, where lower is better. A forecast is penalised for being wrong and for being needlessly vague.',
        where: [["X,\\ X'", 'two independent simulated outcomes'], ['x', 'what really happened']],
      },
    ],
    validation: 'The forecast is replayed from the first of every past month using only what was known on that day, settings included. It has to beat two simple guesses: the year’s daily average carried forward, and the pace of the last eight weeks. The figure adds a third, the same weeks of last year, and so covers only years that have a full one before them. The 80% ranges for the total, the top ten artists and the top ten songs should hold the truth about 80% of the time.',
    limitations: 'A few years of history are too little to learn seasons, and new releases cannot be foreseen, so ranges are wide early in the year. How far a single newcomer gets was tested and is not reliable, so newcomers only have a chance as a group. It forecasts this archive’s year, not Spotify’s own Wrapped, which counts differently.',
  },
  {
    id: 'states', title: 'Listening States', status: 'live',
    source: ['analytics/models/observatory/listening_states/listening_states.py'],
    feature: { href: '/observatory/states', name: 'Listening States' },
    question: 'Along which dimensions does the way I engage with music vary, and how does it change over the years?',
    type: 'Archetypal analysis',
    method: [
      'A session is music without a silence of more than half an hour; those with fewer than five plays are left out. Seven measurements describe how it was heard, never who was playing: new songs, new artists, how familiar its songs and artists were from the last 90 days, how much they were in rotation in the last 7 days, the variety of artists, and albums played in order. What is new or familiar is judged only by plays from before the session. All seven can be made alike from Spotify’s history export and from ListenBrainz. The first 90 days only teach the model what is already known.',
      'Archetypal analysis finds four extremes, each itself a mixture of real sessions, such that every session is as close as possible to a mixture of the four. They are reference points along a continuous spectrum: no session is assigned to one. A year is the average over its sessions, each counting once. Four was the number that came back most reliably when parts of the data were left out. The archetypes, the scale and the limit for unusual sessions are learned from a fixed reference period and then frozen, so finished years stay comparable; a new version is made only on purpose and recalculates every year.',
    ],
    steps: ['Cut into sessions', 'Measure', 'Find the archetypes', 'Weigh each session', 'Average by year'],
    equations: [
      {
        tex: String.raw`\min_{A,\,B}\ \sum_{i=1}^{n} \Bigl\lVert \mathbf{z}_i - \sum_{k=1}^{4} a_{ik}\, \mathbf{c}_k \Bigr\rVert^2, \qquad \mathbf{c}_k = \sum_{j=1}^{n} b_{kj}\, \mathbf{z}_j`,
        meaning: 'Find four archetypes, each a mixture of sessions, so that mixtures of the archetypes come as close as possible to all sessions. All weights are zero or more and add up to 1. The best of eight starting points is kept.',
        where: [[String.raw`\mathbf{z}_i`, 'the seven measurements of session i, in standard deviations from the average'], [String.raw`\mathbf{c}_k`, 'archetype k'], ['a_{ik}', 'weight of archetype k in session i'], ['b_{kj}', 'part of session j in archetype k']],
      },
      {
        tex: String.raw`\bar{a}_{yk} = \frac{1}{n_y} \sum_{i \in y} a_{ik}`,
        meaning: 'The composition of a year is the average weight over its sessions. It is neither a share of listening time nor a share of sessions. Its range comes from drawing whole weeks again and again.',
        where: [['n_y', 'eligible sessions in year y']],
      },
    ],
    validation: 'Five checks have to pass. Archetypes learned from separate halves of the weeks must give the same weights (correlation of at least 0.8 for the one that agrees least), also when the most unusual sessions are left out. A hidden measurement must be told from the others in unseen weeks, at least 20% better than by the average. Three factors, found by a different method, must explain at least 60% of every archetype. Known archetypes must be recovered from invented sessions. After the reference period, a quarter in which clearly more than 5% of sessions do not fit sets off an alarm.',
    limitations: 'The archetypes describe; they do not prove that kinds of listening exist. A smooth cloud of sessions without any types is described almost as well. The measurements and their equal weights decide which archetypes can be found, and the number four was chosen on the same archive. Selection lies closest to the average session, so it describes ordinary listening more than an extreme. Nothing is known about why a song started, because only one of the two sources records it. Those sources overlap for only a few days; plays missing from the live record make songs look less familiar than they are and lower Rotation a little. New behavior in fewer than about one session in ten can go unnoticed.',
  },
]
