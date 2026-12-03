# Starts EpiParam inside the container. Used as the image's CMD.
#
# Two things here cut the wait a visitor sees after the page opens from about
# 75 s to a few seconds. Measured on the VPS, 2026-12-03:
#
# 1. The packages are attached before the app starts listening, in the same
#    order as the setup chunk, so that chunk finds them loaded (it took 17 s)
#    and the search path, and therefore masking such as MASS::select over
#    dplyr::select, is unchanged. With ShinyProxy's pre-started containers this
#    happens before anyone is waiting.
#
# 2. rmarkdown renders each session in a temporary folder and, to copy the
#    files the document refers to, first converts the whole .Rmd with pandoc.
#    Pandoc does not recognise the {r ...} chunk headers, so it parses 4,900
#    lines of R as prose, which took about 55 s. Rendering next to the .Rmd
#    makes rmarkdown skip that copy. The folder belongs to the app user, and R
#    renders one session at a time, so sessions do not overwrite each other.

app_dir <- Sys.getenv("APP_DIR", "/srv/epiparam")
rmd <- file.path(app_dir, "Epiparam_Full_App_16_Oct_2026.Rmd")

t0 <- Sys.time()
suppressPackageStartupMessages(for (p in c(
  "shinyjs", "htmltools", "knitr", "flexdashboard", "lubridate", "bslib",
  "shiny", "tidyverse", "janitor", "plotly", "MASS", "R0", "DT", "EpiEstim",
  "incidence2", "visNetwork", "webshot", "webshot2", "officer", "networkD3",
  "highcharter", "fitdistrplus", "stringr", "rstan", "loo"
)) library(p, character.only = TRUE))
message("packages attached in ", round(as.numeric(Sys.time() - t0, units = "secs"), 1), " s")

rmarkdown::run(
  rmd,
  shiny_args = list(host = "0.0.0.0", port = 3838, launch.browser = FALSE),
  render_args = list(intermediates_dir = app_dir)
)
