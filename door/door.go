// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math/rand/v2"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/pion/webrtc/v4"
)

const (
	maxPeers   = 16
	gatherWait = 5 * time.Second
	idleAfter  = 2 * time.Minute // a peer with no channel open this long is let go
	pingEvery  = 30 * time.Second
)

type door struct {
	cfg         config
	cert        webrtc.Certificate
	fingerprint string
	client      *http.Client // to the brain
	outside     *http.Client // to the API, over IPv4 so /nearby sees the address a phone at home does

	mu    sync.Mutex
	peers map[*peer]struct{}
	ice   []webrtc.ICEServer
	until time.Time
}

func newDoor(cfg config, cert webrtc.Certificate) *door {
	dialer := &net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}
	v4 := &http.Transport{
		DialContext: func(ctx context.Context, _, addr string) (net.Conn, error) {
			return dialer.DialContext(ctx, "tcp4", addr)
		},
		ForceAttemptHTTP2: true,
	}
	return &door{
		cfg: cfg, cert: cert, fingerprint: fingerprintOf(cert),
		client:  &http.Client{Timeout: 0},
		outside: &http.Client{Transport: v4, Timeout: 30 * time.Second},
		peers:   map[*peer]struct{}{},
	}
}

// run keeps the line to the house's door open for as long as the hub runs.
func (d *door) run(ctx context.Context) {
	go d.tidy(ctx)
	wait := time.Second
	for ctx.Err() == nil {
		d.hello(ctx)
		started := time.Now()
		err := d.serve(ctx)
		if ctx.Err() != nil {
			return
		}
		if time.Since(started) > time.Minute {
			wait = time.Second
		}
		var refused refusal
		if errors.As(err, &refused) {
			// Not carried, or the key isn't the house's: asking again soon changes nothing.
			wait = 10 * time.Minute
		}
		log.Printf("door: line closed (%v); again in %s", err, wait)
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait + time.Duration(rand.Int64N(int64(wait)/4+1))):
		}
		wait = min(wait*2, time.Minute)
	}
}

type refusal struct{ status int }

func (r refusal) Error() string { return fmt.Sprintf("refused with %d", r.status) }

// hello tells the brain the certificate's fingerprint, for its phones to pin.
func (d *door) hello(ctx context.Context) {
	body, _ := json.Marshal(map[string]string{"fingerprint": d.fingerprint})
	req, _ := http.NewRequestWithContext(ctx, "POST", d.cfg.brain+"/door/hello", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if r, err := d.client.Do(req); err == nil {
		r.Body.Close()
	}
}

type call struct {
	Call string          `json:"call"`
	From string          `json:"from"`
	Body json.RawMessage `json:"body"`
}

type said struct {
	Kind  string `json:"kind"`
	Ts    int64  `json:"ts"`
	Proof string `json:"proof"`
	SDP   string `json:"sdp"`
}

type knocked struct {
	OK   bool `json:"ok"`
	Turn bool `json:"turn"`
}

func (d *door) serve(ctx context.Context) error {
	url := strings.Replace(d.cfg.api, "http", "ws", 1) + "/houses/" + d.cfg.house + "/door"
	ws, resp, err := websocket.Dial(ctx, url, &websocket.DialOptions{
		HTTPClient: d.outside,
		HTTPHeader: http.Header{"Authorization": {"Bearer " + d.cfg.secret}},
	})
	if err != nil {
		if resp != nil && (resp.StatusCode == 403 || resp.StatusCode == 404) {
			return refusal{resp.StatusCode}
		}
		return err
	}
	defer ws.CloseNow()
	ws.SetReadLimit(64 << 10)
	log.Printf("door: line open to %s", d.cfg.api)
	var wmu sync.Mutex
	send := func(v any) {
		raw, _ := json.Marshal(v)
		wmu.Lock()
		defer wmu.Unlock()
		wctx, cancel := context.WithTimeout(ctx, 10*time.Second)
		defer cancel()
		_ = ws.Write(wctx, websocket.MessageText, raw)
	}
	pctx, stopPing := context.WithCancel(ctx)
	defer stopPing()
	go func() {
		t := time.NewTicker(pingEvery)
		defer t.Stop()
		for {
			select {
			case <-pctx.Done():
				return
			case <-t.C:
				wmu.Lock()
				wctx, cancel := context.WithTimeout(pctx, 10*time.Second)
				err := ws.Write(wctx, websocket.MessageText, []byte("ping"))
				cancel()
				wmu.Unlock()
				if err != nil {
					ws.CloseNow()
					return
				}
			}
		}
	}()
	for {
		_, raw, err := ws.Read(ctx)
		if err != nil {
			return err
		}
		if string(raw) == "pong" {
			continue
		}
		var c call
		if json.Unmarshal(raw, &c) != nil || c.Call == "" {
			continue
		}
		go func() {
			body, turn := d.answer(ctx, c)
			send(map[string]any{"answer": c.Call, "body": body, "turn": turn})
		}()
	}
}

// answer is what the hub says to one call: a knock is answered yes or no (and whether the phone may use the video
// relay), an offer with the hub's own answer, and anything else not at all.
func (d *door) answer(ctx context.Context, c call) (map[string]any, bool) {
	var s said
	if json.Unmarshal(c.Body, &s) != nil {
		return map[string]any{"ok": false}, false
	}
	k := d.knock(ctx, s)
	if !k.OK {
		return map[string]any{"ok": false}, false
	}
	switch s.Kind {
	case "knock":
		return map[string]any{"ok": true, "door": d.fingerprint}, k.Turn
	case "offer":
		sdp, err := d.accept(ctx, s.SDP, k.Turn)
		if err != nil {
			log.Printf("door: offer: %v", err)
			return map[string]any{"ok": false}, false
		}
		return map[string]any{"ok": true, "sdp": sdp}, false
	}
	return map[string]any{"ok": false}, false
}

func (d *door) knock(ctx context.Context, s said) knocked {
	body, _ := json.Marshal(map[string]any{"ts": s.Ts, "proof": s.Proof})
	req, _ := http.NewRequestWithContext(ctx, "POST", d.cfg.brain+"/door/knock", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	r, err := d.client.Do(req)
	if err != nil {
		return knocked{}
	}
	defer r.Body.Close()
	var k knocked
	if r.StatusCode != 200 || json.NewDecoder(r.Body).Decode(&k) != nil {
		return knocked{}
	}
	return k
}

// turnServers are the hub's own logins for Cloudflare's TURN, asked with the house's key and kept until an hour
// before they run out.
func (d *door) turnServers(ctx context.Context) []webrtc.ICEServer {
	d.mu.Lock()
	if time.Now().Before(d.until) {
		defer d.mu.Unlock()
		return d.ice
	}
	d.mu.Unlock()
	req, _ := http.NewRequestWithContext(ctx, "POST", d.cfg.api+"/houses/"+d.cfg.house+"/turn", nil)
	req.Header.Set("Authorization", "Bearer "+d.cfg.secret)
	r, err := d.outside.Do(req)
	if err != nil {
		return nil
	}
	defer r.Body.Close()
	var got struct {
		IceServers []struct {
			URLs       any    `json:"urls"`
			Username   string `json:"username"`
			Credential string `json:"credential"`
		} `json:"iceServers"`
		Until float64 `json:"until"`
	}
	if r.StatusCode != 200 || json.NewDecoder(r.Body).Decode(&got) != nil {
		return nil
	}
	var out []webrtc.ICEServer
	for _, s := range got.IceServers {
		var urls []string
		switch u := s.URLs.(type) {
		case string:
			urls = []string{u}
		case []any:
			for _, x := range u {
				if v, ok := x.(string); ok {
					urls = append(urls, v)
				}
			}
		}
		out = append(out, webrtc.ICEServer{URLs: urls, Username: s.Username, Credential: s.Credential})
	}
	d.mu.Lock()
	d.ice, d.until = out, time.Unix(int64(got.Until), 0).Add(-time.Hour)
	d.mu.Unlock()
	return out
}

func (d *door) accept(ctx context.Context, offer string, turn bool) (string, error) {
	d.mu.Lock()
	full := len(d.peers) >= maxPeers
	d.mu.Unlock()
	if full {
		return "", errors.New("too many phones at once")
	}
	conf := webrtc.Configuration{Certificates: []webrtc.Certificate{d.cert}}
	if turn {
		conf.ICEServers = d.turnServers(ctx)
	}
	p, err := newPeer(d, conf)
	if err != nil {
		return "", err
	}
	answer, err := p.answer(offer)
	if err != nil {
		p.close()
		return "", err
	}
	d.mu.Lock()
	d.peers[p] = struct{}{}
	d.mu.Unlock()
	return answer, nil
}

func (d *door) forget(p *peer) {
	d.mu.Lock()
	delete(d.peers, p)
	d.mu.Unlock()
}

// tidy lets go of peers that never connected or that nobody has used for a while.
func (d *door) tidy(ctx context.Context) {
	t := time.NewTicker(15 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			d.mu.Lock()
			for p := range d.peers {
				go p.close()
			}
			d.mu.Unlock()
			return
		case <-t.C:
			d.mu.Lock()
			var gone []*peer
			for p := range d.peers {
				if p.idle() {
					gone = append(gone, p)
				}
			}
			d.mu.Unlock()
			for _, p := range gone {
				p.close()
			}
		}
	}
}
