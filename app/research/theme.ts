/**
 * The look of every research figure. One file for the web and for Python
 * (analytics/plots/theme.py reads the same JSON). The rules are in docs/DESIGN.md.
 */
import theme from './theme.json'

export const THEME = theme
export const { background: BACKGROUND, ink: INK, muted: MUTED, rule: RULE, roles: ROLE, categorical: CATEGORICAL, sequential: SEQUENTIAL } = theme
/** The four ways of listening of Listening States, everywhere they appear. Always with their names. */
export const ARCHETYPE = theme.archetypes
/** Who may finish first, on the Forecast pages: terracotta, slate, ochre, olive. An artist keeps their colour all year; everyone else is faint. */
export const CONTENDERS = theme.contenders
