# Tables for the paper, in the usual academic form: three horizontal rules, no vertical
# ones, and notes below. LaTeX sets each one, and a picture of it is saved
# with the plots and shown in the notebook. This needs a LaTeX installation (MacTeX).
# The LaTeX itself is kept too, for Overleaf: \input{variables.tex}. The preamble needs:
#
#   \usepackage[T1]{fontenc}
#   \usepackage{booktabs, tabularx, threeparttable}
#
#   source(here::here("report", "tables.R"))
#   academic_table(rows, "data", "variables", caption = "...", note = "...", align = "lXr")
#     → report/plots/data_variables.png and report/data/tables/variables.tex
#
# The tables folders are ignored by git: a table can hold listening data.

escape <- function(text, signs) {
  for (s in signs) text <- gsub(s[1], s[2], text, fixed = TRUE)
  text
}
to_tex <- function(text) {
  text <- escape(text, list(c("\\", "\u0001"), c("{", "\\{"), c("}", "\\}"), c("&", "\\&"), c("%", "\\%"), c("$", "\\$"), c("#", "\\#"),
                            c("_", "\\_"), c("~", "\\textasciitilde{}"), c("^", "\\textasciicircum{}"), c("\u0001", "\\textbackslash{}")))
  escape(text, list(c("–", "--"), c("“", "``"), c("”", "''"), c("’", "'"), c("†", "\\textsuperscript{\\textdagger}"), c("≥", "$\\geq$"), c("<", "\\textless{}"), c(">", "\\textgreater{}")))
}

# A program of the LaTeX installation. An editor may not know the folders of the terminal
program <- function(name) {
  found <- c(Sys.which(name), file.path(c("/Library/TeX/texbin", "/opt/homebrew/bin", "/usr/local/bin"), name))
  found <- found[nzchar(found) & file.exists(found)]
  if (length(found)) found[[1]] else stop(name, " is not installed: it is needed to draw the tables")
}

# Sets a LaTeX file as on a page of a paper, and saves it as a picture without the margins.
# The picture has no title: the paper gives it one with \caption
picture_of <- function(tex, file) {
  table <- grep("^\\\\(caption|label)\\{", readLines(tex, encoding = "UTF-8"), value = TRUE, invert = TRUE)
  folder <- tempfile("table")
  dir.create(folder)
  on.exit(unlink(folder, recursive = TRUE))
  writeLines(c(
    "\\documentclass[11pt]{article}", "\\usepackage[paperwidth=8.5in, paperheight=22in, margin=1in]{geometry}", "\\usepackage[T1]{fontenc}",
    "\\usepackage{lmodern, booktabs, tabularx, threeparttable}", "\\pagestyle{empty}", "\\begin{document}",
    table, "\\end{document}"
  ), file.path(folder, "page.tex"), useBytes = TRUE)
  log <- suppressWarnings(system2(program("pdflatex"), c("-interaction=nonstopmode", "-halt-on-error", "-output-directory", shQuote(folder), shQuote(file.path(folder, "page.tex"))), stdout = TRUE, stderr = TRUE))
  if (!file.exists(file.path(folder, "page.pdf"))) stop("LaTeX could not set the table:\n", paste(tail(log, 15), collapse = "\n"))
  system2(program("gs"), c("-q", "-dNOPAUSE", "-dBATCH", "-sDEVICE=png16m", "-r300", "-dTextAlphaBits=4", "-dGraphicsAlphaBits=4",
                           paste0("-sOutputFile=", shQuote(file.path(folder, "page.png"))), shQuote(file.path(folder, "page.pdf"))))
  picture <- magick::image_border(magick::image_trim(magick::image_read(file.path(folder, "page.png"))), "white", "60x60")
  magick::image_write(picture, file, density = "300x300")
  magick::image_info(picture)$width
}

# `rows`: a data frame of text, whose names are the headings. `align`, one letter a column:
# l left, r right, X left and as wide as the page allows. `groups`: headings inside the
# table, as c("Heading" = first row). `code`: columns set in a typewriter font.
academic_table <- function(rows, model, name, caption, note, align, groups = NULL, code = NULL, number = 1, size = "small") {
  align <- strsplit(align, "")[[1]]
  stopifnot(length(align) == ncol(rows))
  cells <- as.matrix(rows)
  cells[is.na(cells)] <- "–"

  # ── LaTeX ──
  tex <- apply(cells, 2, to_tex)
  dim(tex) <- dim(cells)
  for (j in code) tex[, j] <- paste0("\\texttt{", tex[, j], "}")
  line <- function(x) paste0(paste(x, collapse = " & "), " \\\\")
  body <- unlist(lapply(seq_len(nrow(cells)), function(i) {
    heading <- names(groups)[match(i, groups)]
    c(if (!is.na(heading %||% NA)) c(if (i > 1) "\\addlinespace", paste0("\\multicolumn{", ncol(cells), "}{@{}l}{\\textit{", to_tex(heading), "}} \\\\")), line(tex[i, ]))
  }))
  columns <- paste(ifelse(align == "X", ">{\\raggedright\\arraybackslash}X", align), collapse = " ")
  folder <- here::here("report", model, "tables")
  dir.create(folder, showWarnings = FALSE, recursive = TRUE)
  tex_file <- file.path(folder, paste0(name, ".tex"))
  writeLines(c(
    "\\begin{table}[htbp]", "\\centering", paste0("\\", size), "\\begin{threeparttable}",
    paste0("\\caption{", to_tex(caption), "}"), paste0("\\label{tab:", name, "}"),
    paste0("\\begin{tabularx}{\\textwidth}{@{}", columns, "@{}}"),
    "\\toprule", line(to_tex(names(rows))), "\\midrule", body, "\\bottomrule", "\\end{tabularx}",
    "\\begin{tablenotes}[flushleft]", "\\footnotesize", paste0("\\item \\textit{Notes.} ", to_tex(note)), "\\end{tablenotes}",
    "\\end{threeparttable}", "\\end{table}"
  ), tex_file, useBytes = TRUE)

  # ── The picture ──
  file <- plot_file(model, name)
  width <- picture_of(tex_file, file)
  show_png(file, width * 0.45, alt = paste0("Table ", number, ": ", caption, ". ", note))
}
