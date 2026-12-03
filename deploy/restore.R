# Restore EpiParam's locked packages inside the Docker image (Ubuntu 22.04).
#
# renv.lock mixes early-2024 and 2026 package versions, so a single dated
# snapshot cannot satisfy it. renv searches several Posit Package Manager
# snapshots and takes each exact version from whichever has it, as a
# prebuilt Linux binary where one exists.

ppm <- function(date) sprintf("https://packagemanager.posit.co/cran/__linux__/jammy/%s", date)
repos <- c(CRAN    = ppm("2024-03-01"),
           P3M2409 = ppm("2024-09-01"),
           P3M2503 = ppm("2025-03-01"),
           P3M2509 = ppm("2025-09-01"),
           P3M2603 = ppm("2026-03-01"),
           P3MLAT  = ppm("latest"))

options(repos = repos,
        renv.config.repos.override = repos,
        renv.config.pak.enabled = FALSE,
        renv.config.cache.enabled = FALSE,
        Ncpus = parallel::detectCores(),
        timeout = 3600)

lib <- .libPaths()[1]
install.packages("renv")

# renv.lock records BH as "1.84.0", but CRAN published that release as
# "1.84.0-0", so no repository has a file by the recorded name. Correct the
# record (same release) so renv fetches it directly.
renv::record("BH@1.84.0-0", lockfile = "renv.lock")

renv::restore(lockfile = "renv.lock", library = lib, prompt = FALSE, clean = FALSE)

# The app calls library(webshot), but webshot is missing from renv.lock.
if (!requireNamespace("webshot", quietly = TRUE))
  install.packages("webshot", repos = repos[["CRAN"]])

# Fail the build now, not at runtime, if anything the app loads is absent.
app_pkgs <- c("DT", "EpiEstim", "MASS", "R0", "bslib", "fitdistrplus",
              "flexdashboard", "highcharter", "htmltools", "incidence2",
              "janitor", "knitr", "loo", "lubridate", "networkD3", "officer",
              "plotly", "rstan", "shiny", "shinyjs", "stringr", "tidyverse",
              "visNetwork", "webshot", "webshot2", "rmarkdown", "callr",
              "chromote", "jsonlite")
bad <- app_pkgs[!vapply(app_pkgs, function(p)
  isTRUE(tryCatch({ suppressPackageStartupMessages(library(p, character.only = TRUE)); TRUE },
                  error = function(e) { message(p, ": ", conditionMessage(e)); FALSE })),
  logical(1))]
if (length(bad)) stop("These packages failed to load: ", paste(bad, collapse = ", "))
cat("All", length(app_pkgs), "app packages load.\n")
