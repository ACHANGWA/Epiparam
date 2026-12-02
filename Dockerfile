# EpiParam: R 4.3.3 + locked packages + prebuilt Stan models + Chrome
#
# Build:  docker build -t epiparam:latest .
# Test:   docker run --rm -p 3838:3838 epiparam:latest   ->  http://localhost:3838
#
# Layers go from slowest-changing to fastest-changing, so editing a data file
# does not trigger the long package install again.

# rocker/r-ver:4.3.3 is Ubuntu 22.04 (jammy) with R 4.3.3 built in
FROM rocker/r-ver:4.3.3

ENV DEBIAN_FRONTEND=noninteractive \
    APP_DIR=/srv/epiparam \
    EPIPARAM_STAN_CACHE=/srv/epiparam/stan_cache \
    CHROMOTE_CHROME=/usr/local/bin/chrome-headless \
    RSTUDIO_PANDOC=/usr/bin

# ---- 1. system libraries, C++ toolchain, pandoc, Chrome ---------------------
RUN apt-get update && apt-get install -y --no-install-recommends \
        build-essential gfortran wget curl ca-certificates \
        libcurl4-openssl-dev libssl-dev libxml2-dev zlib1g-dev libicu-dev \
        libfontconfig1-dev libfreetype6-dev libharfbuzz-dev libfribidi-dev \
        libpng-dev libjpeg-dev libtiff5-dev \
        libglpk-dev libgmp-dev libgit2-dev libsodium-dev libudunits2-dev \
        fonts-liberation \
 && wget -q -O /tmp/pandoc.deb \
        https://github.com/jgm/pandoc/releases/download/3.1.11.1/pandoc-3.1.11.1-1-amd64.deb \
 && wget -q -O /tmp/chrome.deb \
        https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb \
 && apt-get install -y --no-install-recommends /tmp/pandoc.deb /tmp/chrome.deb \
 && rm -f /tmp/*.deb && rm -rf /var/lib/apt/lists/*

# Chrome refuses to start inside a container without these flags; webshot2
# (through chromote) launches whatever CHROMOTE_CHROME points at.
RUN printf '#!/bin/sh\nexec /usr/bin/google-chrome-stable --no-sandbox --disable-dev-shm-usage --disable-gpu "$@"\n' \
        > /usr/local/bin/chrome-headless && chmod +x /usr/local/bin/chrome-headless

# ---- 2. R packages from renv.lock (the slow layer) --------------------------
WORKDIR ${APP_DIR}
COPY renv.lock deploy/restore.R ./
RUN Rscript restore.R && rm restore.R

# ---- 3. prebuilt Stan models -------------------------------------------------
# The models are defined inside the Rmd, so it is copied before compiling.
# precompile_models.R reports failure but still exits 0, so count the result.
COPY Epiparam_Full_App_16_Oct_2026.Rmd precompile_models.R ./
RUN Rscript precompile_models.R --bundle \
 && n=$(ls stan_models/*.rds | wc -l) && echo "stan models built: $n" \
 && [ "$n" -ge 8 ] || { echo "Stan precompile incomplete"; exit 1; }

# ---- 4. data files and assets, beside the Rmd -------------------------------
COPY *.csv *.rds one_logo.png User_manual.pdf ./
COPY fonts/ ./fonts/

# ---- 5. run as an unprivileged user -----------------------------------------
RUN useradd --create-home --uid 1001 epiparam \
 && mkdir -p ${EPIPARAM_STAN_CACHE} \
 && chown -R epiparam:epiparam ${APP_DIR}
USER epiparam

EXPOSE 3838
CMD ["R", "--no-save", "-e", "rmarkdown::run('/srv/epiparam/Epiparam_Full_App_16_Oct_2026.Rmd', shiny_args = list(host = '0.0.0.0', port = 3838, launch.browser = FALSE))"]
