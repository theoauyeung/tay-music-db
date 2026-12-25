# Tables for the paper, in the usual academic form: three horizontal rules, no vertical
# ones, a caption above and notes below. Each is shown in the notebook and written as
# LaTeX, to be used in Overleaf with \input{variables.tex}. The preamble needs:
#
#   \usepackage[T1]{fontenc}
#   \usepackage{booktabs, tabularx, threeparttable}
#
#   source(here::here("report", "tables.R"))
#   academic_table(rows, "data", "variables", caption = "...", note = "...", align = "lXr")
#     → report/data/tables/variables.tex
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
to_html <- function(text) escape(text, list(c("&", "&amp;"), c("<", "&lt;"), c(">", "&gt;")))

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
  writeLines(c(
    "\\begin{table}[htbp]", "\\centering", paste0("\\", size), "\\begin{threeparttable}",
    paste0("\\caption{", to_tex(caption), "}"), paste0("\\label{tab:", name, "}"),
    paste0("\\begin{tabularx}{\\textwidth}{@{}", columns, "@{}}"),
    "\\toprule", line(to_tex(names(rows))), "\\midrule", body, "\\bottomrule", "\\end{tabularx}",
    "\\begin{tablenotes}[flushleft]", "\\footnotesize", paste0("\\item \\textit{Notes.} ", to_tex(note)), "\\end{tablenotes}",
    "\\end{threeparttable}", "\\end{table}"
  ), file.path(folder, paste0(name, ".tex")), useBytes = TRUE)

  # ── The notebook ──
  ink <- THEME$ink
  html <- apply(cells, 2, to_html)
  dim(html) <- dim(cells)
  side <- ifelse(align == "r", "right", "left")
  cell <- function(tag, x, extra = "") paste0("<", tag, " style='text-align:", side, ";vertical-align:top;padding:3px 14px 3px 0;border:0;background:none;color:", ink, ";", extra, "'>", x, "</", tag, ">", collapse = "")
  for (j in code) html[, j] <- paste0("<code style='background:none;color:inherit;font-size:.92em'>", html[, j], "</code>")
  rows_html <- sapply(seq_len(nrow(cells)), function(i) {
    heading <- names(groups)[match(i, groups)]
    paste0(if (!is.na(heading %||% NA)) paste0("<tr style='background:none'><td colspan='", ncol(cells), "' style='text-align:left;font-style:italic;padding:", if (i > 1) 10 else 3, "px 0 3px;border:0;color:", ink, "'>", to_html(heading), "</td></tr>"),
           "<tr style='background:none'>", cell("td", html[i, ]), "</tr>")
  })
  IRdisplay::display_html(paste0(
    "<div style='background:", THEME$background, ";color:", ink, ";padding:20px 24px;max-width:", THEME$width$full, "px;font-family:\"Latin Modern Roman\",\"CMU Serif\",\"Times New Roman\",serif;font-size:15px;line-height:1.35'>",
    "<div style='text-align:center;margin-bottom:8px'>Table ", number, ": ", to_html(caption), "</div>",
    "<table style='border-collapse:collapse;width:100%;margin:0;font-size:inherit;border-top:2px solid ", ink, ";border-bottom:2px solid ", ink, "'>",
    "<thead style='border-bottom:1px solid ", ink, "'><tr style='background:none'>", cell("th", to_html(names(rows)), "font-weight:400;"), "</tr></thead><tbody>", paste(rows_html, collapse = ""), "</tbody></table>",
    "<div style='font-size:13px;margin-top:8px'><i>Notes.</i> ", to_html(note), "</div></div>"))
}
