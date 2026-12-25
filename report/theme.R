# Research figures in R, in the look of the site. Every colour, font, size and line
# weight comes from app/research/theme.json, as on the web (app/research/Plot.tsx)
# and in Python (analytics/plots/theme.py). Rules: CLAUDE.md and docs/DESIGN.md.
#
#   source(here::here("report", "theme.R"))
#   p <- ggplot(...) + ... + theme_tay()
#   fig <- figure(p, title = "...", y_label = "...", legend = list(key("Model", ROLE$model)))
#   save_figure(fig, "era", "shifts", alt = "...")      # report/plots/era_shifts.png
#
# Every plot of every notebook ends up in report/plots/: a ggplot that is only shown is
# saved too (see the end of this file).

# An editor opened from the Dock can start R without UTF-8, and then R stumbles over
# quotes and dashes: "'pattern' UTF-8 not valid"
if (!l10n_info()$`UTF-8`) for (l in c("en_US.UTF-8", "C.UTF-8")) if (nzchar(suppressWarnings(Sys.setlocale("LC_CTYPE", l)))) break

suppressPackageStartupMessages({
  library(ggplot2)
  library(grid)
})

THEME       <- jsonlite::fromJSON(here::here("app", "research", "theme.json"))
ROLE        <- THEME$roles          # observed, model, baseline, reference
CATEGORICAL <- THEME$categorical    # groups, in order, four at most

# The first font of the theme's list that this computer has
installed <- function(fonts) {
  found <- fonts[fonts %in% systemfonts::system_fonts()$family]
  if (length(found)) found[1] else stop("None of these fonts is installed: ", toString(fonts))
}
SERIF <- installed(THEME$serif)
SANS  <- installed(THEME$sans)

# ─── Pixels, as in theme.json, to the units of R ─────────────────────────────

px       <- function(v) unit(v * 0.75, "pt")   # lengths: 96 pixels are 72 points
font_px  <- function(v) v * 0.75               # element_text(size = )
text_px  <- function(v) v * 0.75 / .pt         # geom_text(size = )
line_px  <- function(v) v / .pt                # linewidth =

# A dot of a given width, with a ring in the background colour
dots <- function(data, mapping, colour, size = THEME$marker, ring = 1) {
  geom_point(data = data, mapping = mapping, shape = 21, fill = colour, colour = THEME$background,
             size = (size - ring) / .pt, stroke = ring * 2 / .stroke)
}

# Dashes, in multiples of the line's own width
DASH <- c(line = "solid", dashed = "32", dotted = "13")

pct <- function(v) paste0(floor(v * 100 + 0.5), "%")

# ─── The frame ───────────────────────────────────────────────────────────────

# `bare`: no baseline and no axes, for tables and maps
theme_tay <- function(bare = FALSE) {
  t <- theme_void(base_family = SANS, base_size = font_px(THEME$size$label)) +
    theme(plot.background = element_rect(fill = THEME$background, colour = NA),
          plot.margin = margin(0, 9, 0, 0), legend.position = "none")
  if (bare) return(t)
  tick <- function(...) element_text(size = font_px(THEME$size$tick), colour = THEME$muted, ...)
  t + theme(
    panel.grid.major.y = element_line(colour = THEME$rule, linewidth = line_px(THEME$line$grid)),
    axis.line.x = element_line(colour = THEME$ink, linewidth = line_px(THEME$line$axis)),
    axis.text.x = tick(margin = margin(t = 6)), axis.text.y = tick(hjust = 1, margin = margin(r = 6))
  )
}

# One entry of a legend. `mark`: line, dashed, dotted, band or dot
key <- function(name, colour, mark = "line") list(name = name, colour = colour, mark = mark)

width_px <- function(text) systemfonts::string_width(text, family = SANS, size = font_px(THEME$size$legend), res = 96)

legend_grobs <- function(items, y) {
  x <- 0
  grobs <- list()
  for (item in items) {
    mark <- switch(item$mark,
      band = rectGrob(px(x), y, px(20), px(10), just = "left", gp = gpar(fill = item$colour, col = NA, alpha = THEME$bandOpacity)),
      dot  = circleGrob(px(x + 10), y, px(THEME$marker / 2), gp = gpar(fill = item$colour, col = NA)),
      segmentsGrob(px(x), y, px(x + 20), y, gp = gpar(col = item$colour, lwd = THEME$line$data, lty = DASH[[item$mark]], lineend = "butt")))
    name <- textGrob(item$name, px(x + 28), y, just = "left", gp = gpar(fontfamily = SANS, fontsize = font_px(THEME$size$legend), col = THEME$ink))
    grobs <- c(grobs, list(mark, name))
    x <- x + 28 + width_px(item$name) + 20
  }
  grobs
}

# A finished figure: kind, title, legend and y label above the chart, x label below it.
# `height` is the height of the chart alone, in pixels.
figure <- function(plot, title, kicker = NULL, y_label = "", x_label = "", legend = list(),
                   width = "full", height = THEME$height) {
  down <- 0
  parts <- list()
  # Text whose first line starts `down` pixels from the top
  write <- function(text, size, colour, family = SANS) {
    textGrob(text, 0, unit(1, "npc") - px(down), just = c("left", "top"),
             gp = gpar(fontfamily = family, fontsize = font_px(size), col = colour))
  }
  if (!is.null(kicker)) {
    parts <- c(parts, list(write(toupper(kicker), THEME$size$label, THEME$muted)))
    down <- down + 20
  }
  parts <- c(parts, list(write(title, THEME$size$title, THEME$ink, SERIF)))
  down <- down + 38
  if (length(legend) > 1) {
    parts <- c(parts, legend_grobs(legend, unit(1, "npc") - px(down + 6)))
    down <- down + 28
  }
  parts <- c(parts, list(write(y_label, THEME$size$label, THEME$muted)))
  down <- down + 24
  foot <- textGrob(x_label, 1, 0.5, just = "right", gp = gpar(fontfamily = SANS, fontsize = font_px(THEME$size$label), col = THEME$muted))

  inches <- c(THEME$width[[width]] + 24, height + down + 20 + 24) / 96
  # Text is measured on the device it will be drawn on: R's default one lacks these fonts
  svglite::svgstring(width = inches[1], height = inches[2])
  chart <- tryCatch(ggplotGrob(plot), finally = grDevices::dev.off())
  # Three rows inside a margin of 12 pixels: the texts, the chart, the x label
  rows <- viewport(layout = grid.layout(3, 1, heights = unit.c(px(down), unit(1, "null"), px(20))),
                   width = unit(1, "npc") - px(24), height = unit(1, "npc") - px(24))
  at <- function(grob, row) gTree(children = gList(grob), vp = viewport(layout.pos.row = row))
  whole <- gTree(vp = rows, children = gList(at(do.call(grobTree, parts), 1), at(chart, 2), at(foot, 3)))
  attr(whole, "inches") <- inches
  whole
}

# All plots, of all notebooks, in one folder: <notebook>_<name>.png, sharp enough to print
plot_file <- function(model, name) {
  folder <- here::here("report", "plots")
  dir.create(folder, showWarnings = FALSE)
  file.path(folder, paste0(model, "_", name, ".png"))
}
save_png <- function(file, plot, width, height) ggsave(file, plot, device = ragg::agg_png, width = width, height = height, dpi = 300, bg = THEME$background)

# A saved image in the notebook, `width` in pixels
show_png <- function(file, width, alt) {
  for (sign in list(c("&", "&amp;"), c("<", "&lt;"), c("'", "&apos;"))) alt <- gsub(sign[1], sign[2], alt, fixed = TRUE)
  IRdisplay::display_html(paste0("<img src='data:image/png;base64,", base64enc::base64encode(file), "' width='", round(width), "' alt='", alt, "'>"))
}

# Saved as PNG and shown in the notebook. The plots folder
# is ignored by git. `alt` says what the figure shows, for anyone who cannot see it.
save_figure <- function(figure, model, name, alt) {
  size <- attr(figure, "inches")
  file <- plot_file(model, name)
  save_png(file, figure, size[1], size[2])
  show_png(file, size[1] * 96, alt)
}

# A ggplot shown without save_figure() is saved as well, named after the notebook's folder
# and its title, or else numbered in the order shown. Plots made with base R are not.
local({
  shown <- 0
  last <- NULL
  saving <- FALSE    # ggsave() prints the plot itself
  show_plot <- getOption("tay.show_plot", getS3method("print", "ggplot2::ggplot"))    # the original, also when this file is sourced again
  options(tay.show_plot = show_plot)
  registerS3method("print", "ggplot2::ggplot", function(x, ...) {
    if (!saving && !identical(x, last)) {    # the notebook prints one plot several times
      saving <<- TRUE
      on.exit(saving <<- FALSE)
      last <<- x
      title <- x$labels$title
      if (!is.character(title)) {
        shown <<- shown + 1
        title <- paste("plot", shown)
      }
      name <- gsub("^-|-$", "", gsub("[^a-z0-9]+", "-", tolower(title[1])))
      save_png(plot_file(basename(getwd()), name), x, THEME$width$full / 96, 4.5)
      saving <<- FALSE
    }
    show_plot(x, ...)
  }, envir = asNamespace("base"))
})

# ─── The data ────────────────────────────────────────────────────────────────

# A file that report/data/data.ipynb has saved
read_input <- function(name) {
  file <- here::here("report", "data", name)
  if (!file.exists(file)) stop("Run report/data/data.ipynb first: ", name, " is missing")
  jsonlite::fromJSON(file)
}
