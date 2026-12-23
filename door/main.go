// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later

// door is the house's end of the direct connection (docs/away-direct.md), in place of frpc.
//
// It keeps one WebSocket open to the house's door on Cloudflare (cloud/api/src/door.ts). A phone's knock and its
// WebRTC offer arrive there; door asks the brain whether the knock is one of the house's phones, answers the offer
// with a peer of its own, and from then on carries what the phone sends on its data channels to the brain on
// loopback, one HTTP request a channel. Cloudflare sees the knock and the offer and nothing after: the channel is
// DTLS end to end, under a certificate whose fingerprint the phone learned from the house itself (brain/hub/door.py).
//
// Everything the brain decides about away stays in the brain. door only says which it was: a phone whose connection
// arrived from the house's own network is at home, anything else is stamped X-Hub-Via: relay, the same stamp the
// relay's door set.
package main

import (
	"context"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
)

type config struct {
	api    string // https://api.elyir.app
	house  string
	secret string
	brain  string // http://127.0.0.1:8300
	data   string
}

func fromEnv() config {
	get := func(k, d string) string {
		if v := os.Getenv(k); v != "" {
			return v
		}
		return d
	}
	return config{
		api:    get("HUB_DOOR_API", "https://api.elyir.app"),
		house:  os.Getenv("HUB_AWAY_HOUSE"),
		secret: os.Getenv("HUB_RELAY_SECRET"),
		brain:  get("HUB_BRAIN", "http://127.0.0.1:8300"),
		data:   get("HUB_DOOR_DATA", "/data"),
	}
}

func main() {
	cfg := fromEnv()
	if cfg.house == "" || cfg.secret == "" {
		log.Fatal("door: HUB_AWAY_HOUSE and HUB_RELAY_SECRET are needed; the house has no name yet")
	}
	cert, err := loadCertificate(filepath.Join(cfg.data, "door.pem"))
	if err != nil {
		log.Fatalf("door: certificate: %v", err)
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	d := newDoor(cfg, cert)
	log.Printf("door: %s, certificate %s", cfg.house, d.fingerprint)
	d.run(ctx)
}
