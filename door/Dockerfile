# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
# door, the house's end of the direct connection (door/main.go): one static binary and nothing else.
FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /door .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /door /door
USER 0
ENTRYPOINT ["/door"]
