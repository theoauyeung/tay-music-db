# Tay Music DB: project instructions

- Visual identity: `docs/DESIGN.md`. How figures are made: `docs/METHODOLOGY.md`.
- This repository is public. Never commit listening data, exports or model output (`bash .github/privacy-check.sh`).

## Research figures (mandatory)

Every methodology, validation or model figure must look designed for Tay Music DB, whether it is drawn on the web, in Python or in R.

- **One theme.** Colours, fonts, sizes and line weights come from `app/research/theme.json`. Never copy its values or add new ones in a chart.
  - Web: draw inside `<Plot>` (`app/research/Plot.tsx`) and take colours from `app/research/theme.ts`.
  - Python: `figure()` and `save()` from `analytics/plots/theme.py`. Export SVG.
  - R or anything else: read the same JSON and follow the rules below.
- **Never** ship the default look of Matplotlib, Seaborn, Plotly, ggplot2 or another library.
- **Colour by role.** Ink: observed. Rust: the model. Stone: a simple baseline. Faint grey: reference lines. For groups use `categorical`, in order, four at most. For amounts use `sequential`. Names always go with colours. Genres keep `app/eras/colors.ts`; the archetypes of Listening States keep `archetypes`; the four favourites of the Forecast keep `contenders`, everyone else is faint grey.
- **Observed is solid; predicted is dashed or a band**, and labelled as such.
- **Quiet frame.** Ivory background, thin horizontal gridlines only, one ink baseline, no box, no gradients, no shadows, square corners.
- **Type.** Title in the serif, sentence case, top left. Everything else in the sans at 12 px, in stone. Legend under the title, left; none for a single series.
- **Responsive.** Redraw at the width available instead of shrinking the text. Check at 390 px and 1280 px.
- One y axis per chart, and a text summary for anyone who cannot see it.

## The methodology page (`/methodology`)

- Notes are in `app/methodology/notes.ts` and describe what the code does. When a method or a setting changes, change its note.
- `status`: `live` (figures on the site), `unpublished` (built, not shown), `proposed` (a design only). Never write about a proposed model as if it had been fitted or tested.
- Results are measured by `analytics/models/evaluate.py`, stored privately, and turned into text and figures by `app/methodology/results.tsx` and `figures.tsx`. The Forecast also has a visual page, `/observatory/forecast/method`: change its chapters together with the note. Listening States uses the checks stored with its own result (`statesResults`). Data & Measurement and Musical Eras have none. Only real figures from a real evaluation, with its data, period, model version and date. No sample or simulated findings.
