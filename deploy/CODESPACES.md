# Rehearsing the EpiParam deployment in GitHub Codespaces

Everything here runs on GitHub's machines and network, not your laptop's.
Free personal accounts get 120 core-hours a month: about 30 hours on the
4-core machine this repo asks for. **Stop the codespace when you are not using it.**

## 1. Open the codespace

On https://github.com/rickytabe/Epiparam, switch to the `deploy` branch, then
**Code → Codespaces → ⋯ → New with options** and pick **4-core / 16 GB**.
Wait for the terminal at the bottom to appear.

## 2. Build the image inside tmux (about 20–40 minutes)

```bash
tmux new -s build
docker build -t epiparam:latest . 2>&1 | tee build.log
```

If the browser tab closes, the build keeps going. Reopen the codespace and run
`tmux attach -t build`. Detach on purpose with `Ctrl+b` then `d`.

The build finishes with `naming to docker.io/library/epiparam:latest`.
Lines to look for along the way: `All 29 app packages load.` and
`stan models built: 8`.

## 3. Run the container directly (acceptance check: the app works)

```bash
docker run --rm -p 3838:3838 epiparam:latest
```

Open the **Ports** tab, then the globe icon beside 3838. The first page load
knits the dashboard (30–90 s). Try a Bayesian tab with `incubation_bayesian.csv`:
it should start fitting at once, with no "compiling" wait. Stop with `Ctrl+c`.

## 4. Run behind ShinyProxy (acceptance check: users are isolated)

```bash
cd deploy
DOCKER_GID=$(stat -c %g /var/run/docker.sock) docker compose up -d
docker logs -f shinyproxy        # wait for "Started ShinyProxy", then Ctrl+c
```

Open port **8080** from the Ports tab. Open it again in a second browser or a
private window. Then check:

```bash
docker ps    # one sp-container-... per open session, plus shinyproxy
```

Start a Bayesian fit in one window and click around in the other. The second
should not freeze.

Stop everything with `docker compose down` (from `deploy/`).
