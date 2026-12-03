# Starts EpiParam inside the container. Used as the image's CMD.
#
# Three things here shorten the wait a visitor sees (measured on the VPS,
# 2026-12-03; before any of them the dashboard took ~78 s to appear):
#
# 1. The packages are attached before the app starts listening, in the same
#    order as the setup chunk, so that chunk finds them loaded (it took 17 s)
#    and the search path, and therefore masking such as MASS::select over
#    dplyr::select, is unchanged.
#
# 2. rmarkdown renders each session in a temporary folder and, to copy the
#    files the document refers to, first converts the whole .Rmd with pandoc.
#    Pandoc does not recognise the {r ...} chunk headers, so it parses 4,900
#    lines of R as prose, which took about 55 s. Rendering next to the .Rmd
#    makes rmarkdown skip that copy. The folder belongs to the app user, and R
#    renders one session at a time, so sessions do not overwrite each other.
#
# 3. Warm-up. Under ShinyProxy every visitor gets a fresh container, so every
#    visit used to be that R process's first render, the slowest one (~12 s
#    against ~7 s for later ones). Before opening port 3838, the app is served
#    on a private port to a headless Chrome in a separate process, which loads
#    the dashboard once and leaves. The real server then starts in the same,
#    now warm, R process. ShinyProxy pre-starts containers, so this happens
#    before anyone is waiting. If Chrome fails, the app starts anyway.

app_dir <- Sys.getenv("APP_DIR", "/srv/epiparam")
rmd <- file.path(app_dir, "Epiparam_Full_App_16_Oct_2026.Rmd")
port <- as.integer(Sys.getenv("EPIPARAM_PORT", "3838"))
warm_port <- port + 1L
elapsed <- function(t) round(as.numeric(Sys.time() - t, units = "secs"), 1)

t0 <- Sys.time()
suppressPackageStartupMessages(for (p in c(
  "shinyjs", "htmltools", "knitr", "flexdashboard", "lubridate", "bslib",
  "shiny", "tidyverse", "janitor", "plotly", "MASS", "R0", "DT", "EpiEstim",
  "incidence2", "visNetwork", "webshot", "webshot2", "officer", "networkD3",
  "highcharter", "fitdistrplus", "stringr", "rstan", "loo"
)) library(p, character.only = TRUE))
message("packages attached in ", elapsed(t0), " s")

# the UX layer (loading screen, busy bar, status messages): deploy/ux, served
# at epiparam-ux/ and added to the first page by Nginx
ux_dir <- file.path(app_dir, "ux")
if (dir.exists(ux_dir)) shiny::addResourcePath("epiparam-ux", ux_dir)

run_app <- function(host, port)
  rmarkdown::run(rmd,
                 shiny_args = list(host = host, port = port, launch.browser = FALSE),
                 render_args = list(intermediates_dir = app_dir))

# headless visit, in its own process: load the dashboard once, then leave
warm_visit <- function(url) {
  deadline <- Sys.time() + 150
  # wait for the warm-up server to listen
  repeat {
    ok <- tryCatch({ con <- url(url); on.exit(close(con)); readLines(con, n = 1, warn = FALSE); TRUE },
                   error = function(e) FALSE)
    if (ok || Sys.time() > deadline) break
    Sys.sleep(0.5)
  }
  b <- chromote::ChromoteSession$new()
  on.exit(try(b$close(), silent = TRUE), add = TRUE)
  b$Page$navigate(url, wait_ = FALSE)
  repeat {
    n <- tryCatch(b$Runtime$evaluate(
      "document.querySelectorAll('#__reactivedoc__ *').length")$result$value,
      error = function(e) 0)
    if (isTRUE(n > 50) || Sys.time() > deadline) break
    Sys.sleep(0.5)
  }
  if (!isTRUE(n > 50)) return(character(0))
  # the scripts and styles the dashboard loaded, in order, as paths relative to the app
  files <- b$Runtime$evaluate(
    "JSON.stringify(performance.getEntriesByType('resource').map(e => e.name).filter(u => u.startsWith(location.origin) && /[.](js|css)$/.test(u)).map(u => u.slice(location.origin.length + 1)))"
  )$result$value
  unique(jsonlite::fromJSON(files))
}

# The dashboard's ~75 scripts and styles are fetched one after another once the
# page arrives, each a round trip (~0.3 s from Cameroon to Tokyo, ~20 s in all).
# preload.js asks the browser for all of them at once, in parallel, while R is
# still building the page; the one-by-one requests then find them ready. Nginx
# adds <script src="epiparam-preload/preload.js"> to the first page it serves.
write_preload <- function(files, dir = file.path(tempdir(), "epiparam-preload")) {
  dir.create(dir, showWarnings = FALSE)
  js <- sprintf(paste0(
    "(function(){var f=%s,h=document.head;f.forEach(function(p){",
    "var l=document.createElement('link');l.rel='preload';",
    "l.as=/[.]css$/.test(p)?'style':'script';l.href=p;h.appendChild(l);});})();"),
    jsonlite::toJSON(files))
  writeLines(js, file.path(dir, "preload.js"))
  shiny::addResourcePath("epiparam-preload", dir)
  length(files)
}

if (!identical(Sys.getenv("EPIPARAM_WARMUP"), "false") &&
    requireNamespace("callr", quietly = TRUE) && requireNamespace("chromote", quietly = TRUE)) {
  t1 <- Sys.time()
  visitor <- callr::r_bg(warm_visit, args = list(url = sprintf("http://127.0.0.1:%d/", warm_port)),
                         supervise = TRUE)
  # stop the private server as soon as the visitor has finished (or failed)
  check <- function() if (visitor$is_alive()) later::later(check, 0.5) else shiny::stopApp()
  later::later(check, 0.5)
  try(run_app("127.0.0.1", warm_port))
  files <- tryCatch(visitor$get_result(), error = function(e) character(0))
  message("warm-up ", if (length(files)) "done" else "skipped (headless visit failed)",
          " in ", elapsed(t1), " s")
  if (length(files)) message("preload list: ", write_preload(files), " files")
}

run_app("0.0.0.0", port)
