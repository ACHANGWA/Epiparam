# Switching between the two ways of serving EpiParam

Both use the same image (`epiparam:latest`, started by `deploy/run_app.R`) and
the same HTTPS front door (Nginx). Switching takes about a minute.

| | Single shared process (live since 2026-12-03) | ShinyProxy (git tag `shinyproxy-v1`) |
|---|---|---|
| R processes | one, shared by every visitor, always warm | one per visitor, 2 pre-started |
| Reload from Cameroon (measured) | ~8 s | ~12 s |
| One visitor's Bayesian fit | pauses everyone else until it ends | affects no one else |
| A crash | takes the app down for everyone until it restarts | affects one visitor |
| Nginx config | `deploy/nginx/epiparam-single.conf` | `deploy/nginx/epiparam.conf` |

Run these on the VPS (`ssh epiparam`).

## Back to ShinyProxy

```bash
docker rm -f epiparam-single
cd /opt/epiparam/Epiparam/deploy
SP_CONFIG=./shinyproxy/application.prod.yml DOCKER_GID=$(stat -c %g /var/run/docker.sock) docker compose up -d
sudo cp /etc/nginx/sites-available/epiparam.shinyproxy-v1 /etc/nginx/sites-available/epiparam
sudo nginx -t && sudo systemctl reload nginx
```

The two pre-started containers need ~40 s to warm up before the first visit.

## To the single shared process

```bash
cd /opt/epiparam/Epiparam/deploy
SP_CONFIG=./shinyproxy/application.prod.yml docker compose down
docker run -d --name epiparam-single --restart unless-stopped -p 127.0.0.1:3838:3838 epiparam:latest
sudo cp nginx/epiparam-single.conf /etc/nginx/sites-available/epiparam
sudo nginx -t && sudo systemctl reload nginx
```

`--restart unless-stopped` brings the app back after a crash or a reboot.
