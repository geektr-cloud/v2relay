# syntax=docker/dockerfile:1

# Builder: cross-compile on the native build platform, target $TARGETARCH.
# CGO is off so this stays a fast pure-Go cross-compile (no QEMU emulation).
FROM --platform=$BUILDPLATFORM golang:1.25-alpine AS builder

WORKDIR /src

# Cache module downloads separately from the source.
COPY go.mod go.sum ./
RUN go mod download

COPY . .

ARG TARGETOS
ARG TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
    go build -trimpath -ldflags="-s -w" -o /out/v2relay-mihomo .

FROM alpine:3

RUN apk add --no-cache \
    ca-certificates \
    tzdata \
    iptables \
    wget

COPY --from=builder /out/v2relay-mihomo /usr/local/bin/v2relay-mihomo

ENV CLASH_HOME_DIR=/data
VOLUME ["/data"]

ENTRYPOINT ["/usr/local/bin/v2relay-mihomo"]
