# v2relay-mihomo

Thin [mihomo](https://github.com/metacubex/mihomo) wrapper. Pulls a single subscription/config URL, watches it for changes, hot-reloads. Built for running one proxy node against a v2relay-served clash profile.

## What it does

- Fetches config from `CLASH_CONFIG_URL` at startup, runs mihomo with it.
- Watches the URL on a schedule, hot-reloads on change (no restart).
  - Change detection: `ETag` header if present, else `SHA-256` of body. HEAD probe first when an ETag is known — full GET only when it differs.
  - Poll cadence: `-i` seconds if set, else the `profile-update-interval` response header (default 1h, floor 1 min).
  - Each changed fetch cached to `<home>/.config.yaml`. On fetch failure before first success, the cached file is served once, then exponential backoff retry (1 min → 1 h cap).
- `SIGHUP` forces a config re-parse from last bytes.

## Config

Two inputs, env var or flag:

| Env | Flag | Meaning | Default |
|-----|------|---------|---------|
| `CLASH_HOME_DIR` | `-d` | config/cache dir | none (mihomo default) |
| `CLASH_CONFIG_URL` | `-u` | subscription/config URL | none (required) |

Other flags:

| Flag | Meaning |
|------|---------|
| `-i <sec>` | poll interval override (seconds) |
| `-t` | test config and exit |
| `-v` | print version |
| `-m` | geodata mode |

Subcommands pass through to mihomo: `convert-ruleset`, `generate`, `age`.

## Install (systemd)

`install.sh` self-`sudo`s, detects arch (amd64/arm64), `wget`s the binary, installs to `/usr/local/bin/v2relay-mihomo`, writes a systemd unit, starts it.

```sh
curl -fsSL https://raw.githubusercontent.com/geektr-cloud/v2relay/main/tools/mihomo/install.sh \
  | CLASH_CONFIG_URL=https://v2relay.example.com/sub/<token> bash
```

Env vars go before `bash` (the pipe inherits them). Or clone + run local:

```sh
CLASH_CONFIG_URL=https://v2relay.example.com/sub/<token> ./install.sh
```

`CLASH_CONFIG_URL` is prompted if not set — but piped stdin has no tty, so pass it explicitly when curl-piping. `CLASH_BINARY_URL` overrides the download (default: latest GitHub release for detected arch). If it doesn't start with `http`, it's treated as a local file and copied instead of downloaded.

Layout after install:

```
/usr/local/bin/v2relay-mihomo          binary
/etc/v2relay-mihomo/                    home dir (CLASH_HOME_DIR)
/etc/v2relay-mihomo/env                 EnvironmentFile (0600)
/etc/v2relay-mihomo/.config.yaml        cached config
/etc/systemd/system/v2relay-mihomo.service
```

Service runs as root with `CAP_NET_ADMIN`/`CAP_NET_RAW`/`CAP_NET_BIND_SERVICE` (tun + iptables need them), `Restart=on-failure`.

```sh
systemctl status v2relay-mihomo
journalctl -u v2relay-mihomo -f
```

### Uninstall

```sh
curl -fsSL https://raw.githubusercontent.com/geektr-cloud/v2relay/main/tools/mihomo/install.sh \
  | bash -s -- uninstall
```

Stops + disables service, removes unit and binary. Keeps `/etc/v2relay-mihomo` (config/cache) — `rm -rf` it manually to purge.

## Docker

```sh
docker run -d --name v2relay-mihomo \
  --network host --cap-add NET_ADMIN \
  -e CLASH_CONFIG_URL=https://v2relay.example.com/sub/<token> \
  -v v2relay-mihomo:/data \
  ghcr.io/geektr-cloud/v2relay/v2relay-mihomo:latest
```

Image sets `CLASH_HOME_DIR=/data` (volume). Alpine-based, ships `ca-certificates tzdata iptables wget`.

## Build

```sh
CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o v2relay-mihomo .
```

CI (`.github/workflows/mihomo.yml`) builds amd64/arm64 binaries + pushes the multi-arch image on changes under `tools/mihomo/**`.
