#!/usr/bin/env bash
# v2relay-mihomo installer / uninstaller.
#
# Usage:
#   CLASH_CONFIG_URL=https://example.com/sub.yaml ./install.sh
#   ./install.sh uninstall
#
# Env:
#   CLASH_BINARY_URL  binary download URL (has default, arch auto-detected)
#   CLASH_CONFIG_URL  subscription URL (required on install; prompted if unset)
set -euo pipefail

# ---- constants -------------------------------------------------------------
BINARY_PATH="/usr/local/bin/v2relay-mihomo"
HOME_DIR="/etc/v2relay-mihomo"
SERVICE_NAME="v2relay-mihomo"
SERVICE_PATH="/etc/systemd/system/${SERVICE_NAME}.service"
ENV_FILE="${HOME_DIR}/env"

# ---- self-sudo -------------------------------------------------------------
if [ "$(id -u)" -ne 0 ]; then
  echo "==> not root, re-exec with sudo"
  exec sudo -E bash "$0" "$@"
fi

# ---- arch detection --------------------------------------------------------
detect_arch() {
  case "$(uname -m)" in
    x86_64 | amd64) echo "amd64" ;;
    aarch64 | arm64) echo "arm64" ;;
    *) echo "unsupported arch: $(uname -m)" >&2; exit 1 ;;
  esac
}

# ---- uninstall -------------------------------------------------------------
uninstall() {
  echo "==> stop + disable service"
  systemctl stop "${SERVICE_NAME}" 2>/dev/null || true
  systemctl disable "${SERVICE_NAME}" 2>/dev/null || true

  echo "==> remove service unit"
  rm -f "${SERVICE_PATH}"
  systemctl daemon-reload

  echo "==> remove binary"
  rm -f "${BINARY_PATH}"

  echo "==> home dir ${HOME_DIR} kept (config/cache). remove manually if wanted:"
  echo "    rm -rf ${HOME_DIR}"

  echo "==> uninstall done"
  exit 0
}

if [ "${1:-}" = "uninstall" ]; then
  uninstall
fi

# ---- install ---------------------------------------------------------------
ARCH="$(detect_arch)"
: "${CLASH_BINARY_URL:=https://github.com/geektr-cloud/v2relay/releases/latest/download/v2relay-mihomo-linux-${ARCH}}"

# config URL required; prompt if missing.
if [ -z "${CLASH_CONFIG_URL:-}" ]; then
  read -rp "CLASH_CONFIG_URL (subscription URL): " CLASH_CONFIG_URL
fi
if [ -z "${CLASH_CONFIG_URL}" ]; then
  echo "CLASH_CONFIG_URL empty, abort" >&2
  exit 1
fi

echo "==> create home dir ${HOME_DIR}"
install -d -m 0755 "${HOME_DIR}"

echo "==> download binary (${ARCH})"
echo "    ${CLASH_BINARY_URL}"
tmp="$(mktemp)"
trap 'rm -f "${tmp}"' EXIT
case "${CLASH_BINARY_URL}" in
  http://* | https://*)
    wget -qO "${tmp}" "${CLASH_BINARY_URL}"
    ;;
  *)
    # not http -> local file
    if [ ! -f "${CLASH_BINARY_URL}" ]; then
      echo "local binary not found: ${CLASH_BINARY_URL}" >&2
      exit 1
    fi
    cp "${CLASH_BINARY_URL}" "${tmp}"
    ;;
esac

echo "==> install binary -> ${BINARY_PATH}"
install -m 0755 "${tmp}" "${BINARY_PATH}"

echo "==> write env file ${ENV_FILE}"
cat > "${ENV_FILE}" <<EOF
CLASH_HOME_DIR=${HOME_DIR}
CLASH_CONFIG_URL=${CLASH_CONFIG_URL}
EOF
chmod 0600 "${ENV_FILE}"

echo "==> write systemd unit ${SERVICE_PATH}"
cat > "${SERVICE_PATH}" <<EOF
[Unit]
Description=v2relay mihomo proxy
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
EnvironmentFile=${ENV_FILE}
ExecStart=${BINARY_PATH}
Restart=on-failure
RestartSec=5
LimitNOFILE=1048576
# tun + iptables need net admin caps
AmbientCapabilities=CAP_NET_ADMIN CAP_NET_BIND_SERVICE CAP_NET_RAW
CapabilityBoundingSet=CAP_NET_ADMIN CAP_NET_BIND_SERVICE CAP_NET_RAW

[Install]
WantedBy=multi-user.target
EOF

echo "==> reload systemd + enable + start"
systemctl daemon-reload
systemctl enable "${SERVICE_NAME}"
systemctl restart "${SERVICE_NAME}"

echo "==> done. status:"
systemctl --no-pager --full status "${SERVICE_NAME}" || true
echo
echo "logs:  journalctl -u ${SERVICE_NAME} -f"
echo "stop:  systemctl stop ${SERVICE_NAME}"
echo "purge: $0 uninstall"
