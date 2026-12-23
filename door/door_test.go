// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later

package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/pion/webrtc/v4"
)

// cloudflare stands in for cloud/api's door: the hub's socket, and a phone's call handed to it and answered.
type cloudflare struct {
	wmu     sync.Mutex
	mu      sync.Mutex
	ws      *websocket.Conn
	waiting map[string]chan json.RawMessage
	n       int
}

func (c *cloudflare) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/houses/maple/door":
		if r.Header.Get("Authorization") != "Bearer house-secret" {
			http.Error(w, "no", 404)
			return
		}
		ws, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		c.mu.Lock()
		c.ws = ws
		c.mu.Unlock()
		for {
			_, raw, err := ws.Read(context.Background())
			if err != nil {
				return
			}
			if string(raw) == "ping" {
				continue
			}
			var m struct {
				Answer string          `json:"answer"`
				Body   json.RawMessage `json:"body"`
			}
			json.Unmarshal(raw, &m)
			c.mu.Lock()
			if ch := c.waiting[m.Answer]; ch != nil {
				ch <- m.Body
			}
			c.mu.Unlock()
		}
	case "/houses/maple/call":
		body, _ := io.ReadAll(r.Body)
		c.mu.Lock()
		c.n++
		id := fmt.Sprint(c.n)
		ch := make(chan json.RawMessage, 1)
		c.waiting[id] = ch
		ws := c.ws
		c.mu.Unlock()
		if ws == nil {
			http.Error(w, "nobody home", 503)
			return
		}
		raw, _ := json.Marshal(map[string]any{"call": id, "from": "192.0.2.5", "body": json.RawMessage(body)})
		c.wmu.Lock()
		ws.Write(r.Context(), websocket.MessageText, raw)
		c.wmu.Unlock()
		select {
		case b := <-ch:
			json.NewEncoder(w).Encode(map[string]json.RawMessage{"answer": b})
		case <-time.After(10 * time.Second):
			http.Error(w, "late", 504)
		}
	default:
		http.Error(w, "no", 404)
	}
}

// brain stands in for the hub's brain: it knows one phone, keeps the fingerprint, and answers a few requests.
type brain struct {
	mu          sync.Mutex
	fingerprint string
	seen        []http.Header
}

func (b *brain) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/door/hello":
		var m map[string]string
		json.NewDecoder(r.Body).Decode(&m)
		b.mu.Lock()
		b.fingerprint = m["fingerprint"]
		b.mu.Unlock()
		w.Write([]byte(`{"ok":true}`))
	case "/door/knock":
		var m map[string]any
		json.NewDecoder(r.Body).Decode(&m)
		fmt.Fprintf(w, `{"ok":%v,"turn":false}`, m["proof"] == "good")
	case "/home":
		b.mu.Lock()
		b.seen = append(b.seen, r.Header.Clone())
		b.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"rooms":3}`))
	case "/upload":
		n, _ := io.Copy(io.Discard, r.Body)
		fmt.Fprintf(w, `{"got":%d}`, n)
	case "/big":
		w.Write([]byte(strings.Repeat("x", 3<<20)))
	case "/stream":
		ws, err := websocket.Accept(w, r, &websocket.AcceptOptions{Subprotocols: []string{"hub"}})
		if err != nil {
			return
		}
		defer ws.CloseNow()
		fmt := map[string]string{"via": r.Header.Get("X-Hub-Via"), "origin": r.Header.Get("Origin"), "proto": r.Header.Get("Sec-WebSocket-Protocol")}
		raw, _ := json.Marshal(fmt)
		ws.Write(r.Context(), websocket.MessageText, raw)
		for {
			kind, data, err := ws.Read(r.Context())
			if err != nil {
				return
			}
			ws.Write(r.Context(), kind, append([]byte("echo:"), data...))
		}
	case "/events":
		w.Header().Set("Content-Type", "text/event-stream")
		for i := 0; ; i++ {
			if _, err := fmt.Fprintf(w, "data: %d\n\n", i); err != nil {
				return
			}
			w.(http.Flusher).Flush()
			select {
			case <-r.Context().Done():
				b.mu.Lock()
				b.seen = append(b.seen, http.Header{"Stopped": {"yes"}})
				b.mu.Unlock()
				return
			case <-time.After(20 * time.Millisecond):
			}
		}
	}
}

type rig struct {
	t     *testing.T
	cf    *httptest.Server
	brain *brain
	door  *door
	stop  context.CancelFunc
}

func start(t *testing.T) *rig {
	cf := httptest.NewServer(&cloudflare{waiting: map[string]chan json.RawMessage{}})
	b := &brain{}
	bs := httptest.NewServer(b)
	cert, err := loadCertificate(filepath.Join(t.TempDir(), "door.pem"))
	if err != nil {
		t.Fatal(err)
	}
	d := newDoor(config{api: cf.URL, house: "maple", secret: "house-secret", brain: bs.URL}, cert)
	ctx, stop := context.WithCancel(context.Background())
	go d.run(ctx)
	t.Cleanup(func() { stop(); cf.Close(); bs.Close() })
	r := &rig{t: t, cf: cf, brain: b, door: d, stop: stop}
	for i := 0; i < 100; i++ {
		if resp, _ := http.Post(cf.URL+"/houses/maple/call", "application/json", strings.NewReader(`{"kind":"knock","proof":"good"}`)); resp != nil && resp.StatusCode == 200 {
			resp.Body.Close()
			return r
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatal("the door never dialed in")
	return nil
}

func (r *rig) call(body any) map[string]any {
	raw, _ := json.Marshal(body)
	resp, err := http.Post(r.cf.URL+"/houses/maple/call", "application/json", strings.NewReader(string(raw)))
	if err != nil {
		r.t.Fatal(err)
	}
	defer resp.Body.Close()
	var out struct {
		Answer map[string]any `json:"answer"`
	}
	json.NewDecoder(resp.Body).Decode(&out)
	return out.Answer
}

// phone is what the Elyir Home app does: an offer with every candidate in it, sent through Cloudflare, and the
// hub's answer checked against the fingerprint it pinned.
func (r *rig) phone(proof string) (*webrtc.PeerConnection, string) {
	pc, err := webrtc.NewPeerConnection(webrtc.Configuration{})
	if err != nil {
		r.t.Fatal(err)
	}
	r.t.Cleanup(func() { pc.Close() })
	keep, _ := pc.CreateDataChannel("keep", nil)
	_ = keep
	offer, _ := pc.CreateOffer(nil)
	gathered := webrtc.GatheringCompletePromise(pc)
	pc.SetLocalDescription(offer)
	<-gathered
	got := r.call(map[string]any{"kind": "offer", "proof": proof, "sdp": pc.LocalDescription().SDP})
	if got["ok"] != true {
		return pc, ""
	}
	sdp := got["sdp"].(string)
	if err := pc.SetRemoteDescription(webrtc.SessionDescription{Type: webrtc.SDPTypeAnswer, SDP: sdp}); err != nil {
		r.t.Fatal(err)
	}
	return pc, sdp
}

type answer struct {
	status  int
	headers map[string][]string
	body    []byte
}

func ask(t *testing.T, pc *webrtc.PeerConnection, method, path string, headers map[string]string, body []byte, stopAfter int) answer {
	dc, err := pc.CreateDataChannel("http", nil)
	if err != nil {
		t.Fatal(err)
	}
	done := make(chan answer, 1)
	var a answer
	var once sync.Once
	dc.OnOpen(func() {
		raw, _ := json.Marshal(map[string]any{"method": method, "path": path, "headers": headers})
		dc.SendText(string(raw))
		for len(body) > 0 {
			n := min(len(body), chunk)
			dc.Send(body[:n])
			body = body[n:]
		}
		dc.SendText("end")
	})
	dc.OnMessage(func(m webrtc.DataChannelMessage) {
		if !m.IsString {
			a.body = append(a.body, m.Data...)
			if stopAfter > 0 && len(a.body) >= stopAfter {
				once.Do(func() { dc.Close(); done <- a })
			}
			return
		}
		if string(m.Data) == "end" {
			once.Do(func() { done <- a })
			return
		}
		var h struct {
			Status  int                 `json:"status"`
			Headers map[string][]string `json:"headers"`
		}
		json.Unmarshal(m.Data, &h)
		a.status, a.headers = h.Status, h.Headers
	})
	select {
	case got := <-done:
		return got
	case <-time.After(15 * time.Second):
		t.Fatalf("%s %s: no answer", method, path)
	}
	return a
}

func TestAKnockIsTheBrainsToAnswer(t *testing.T) {
	r := start(t)
	if got := r.call(map[string]any{"kind": "knock", "proof": "good"}); got["ok"] != true || got["door"] != r.door.fingerprint {
		t.Fatalf("knock: %v", got)
	}
	if got := r.call(map[string]any{"kind": "knock", "proof": "guess"}); got["ok"] != false {
		t.Fatalf("a wrong knock was let in: %v", got)
	}
	if _, sdp := r.phone("guess"); sdp != "" {
		t.Fatal("an offer without a good knock was answered")
	}
	r.brain.mu.Lock()
	defer r.brain.mu.Unlock()
	if !strings.HasPrefix(r.brain.fingerprint, "sha-256 ") || r.brain.fingerprint != r.door.fingerprint {
		t.Fatalf("the brain was told %q", r.brain.fingerprint)
	}
}

func TestAPhoneReachesTheBrainOverTheChannel(t *testing.T) {
	r := start(t)
	pc, sdp := r.phone("good")
	if !strings.Contains(strings.ToUpper(sdp), strings.ToUpper(strings.TrimPrefix(r.door.fingerprint, "sha-256 "))) {
		t.Fatal("the answer isn't signed by the certificate the brain was told about")
	}
	got := ask(t, pc, "GET", "/home", map[string]string{"Authorization": "Bearer pass", "X-Hub-Via": "screen", "X-Forwarded-For": "1.2.3.4"}, nil, 0)
	if got.status != 200 || string(got.body) != `{"rooms":3}` || got.headers["content-type"][0] != "application/json" {
		t.Fatalf("GET /home: %+v %s", got, got.body)
	}
	r.brain.mu.Lock()
	seen := r.brain.seen[0]
	r.brain.mu.Unlock()
	if seen.Get("Authorization") != "Bearer pass" || seen.Get("X-Forwarded-Proto") != "https" {
		t.Fatalf("the brain saw %v", seen)
	}
	if v := seen.Get("X-Hub-Via"); v == "screen" {
		t.Fatal("a phone claimed to be the screen plugged into the hub")
	}
	if seen.Get("X-Forwarded-For") == "1.2.3.4" {
		t.Fatal("a phone named its own address")
	}
	up := ask(t, pc, "POST", "/upload", nil, []byte(strings.Repeat("y", 100_000)), 0)
	if string(up.body) != `{"got":100000}` {
		t.Fatalf("upload: %s", up.body)
	}
	big := ask(t, pc, "GET", "/big", nil, nil, 0)
	if len(big.body) != 3<<20 {
		t.Fatalf("a large answer arrived as %d bytes", len(big.body))
	}
}

func TestAnEventStreamStopsWhenThePhoneLetsGo(t *testing.T) {
	r := start(t)
	pc, _ := r.phone("good")
	got := ask(t, pc, "GET", "/events", nil, nil, 30)
	if !strings.HasPrefix(string(got.body), "data: 0\n\ndata: 1") {
		t.Fatalf("stream: %q", got.body)
	}
	for i := 0; i < 100; i++ {
		r.brain.mu.Lock()
		n := len(r.brain.seen)
		r.brain.mu.Unlock()
		if n > 0 {
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatal("the brain kept streaming after the phone closed the channel")
}

func TestTheBrainsWebsocketsCrossToo(t *testing.T) {
	r := start(t)
	pc, _ := r.phone("good")
	dc, err := pc.CreateDataChannel("ws", nil)
	if err != nil {
		t.Fatal(err)
	}
	got := make(chan webrtc.DataChannelMessage, 8)
	dc.OnOpen(func() {
		raw, _ := json.Marshal(map[string]any{"path": "/stream", "protocols": []string{"hub", "pass"}, "headers": map[string]string{"Origin": "https://elsewhere.example"}})
		dc.SendText(string(raw))
		dc.SendText("hello")
		dc.Send([]byte{1, 2, 3})
	})
	dc.OnMessage(func(m webrtc.DataChannelMessage) { got <- m })
	next := func() webrtc.DataChannelMessage {
		select {
		case m := <-got:
			return m
		case <-time.After(10 * time.Second):
			t.Fatal("the socket said nothing")
		}
		return webrtc.DataChannelMessage{}
	}
	if m := next(); string(m.Data) != `{"open":true,"protocol":"hub"}` {
		t.Fatalf("open: %s", m.Data)
	}
	var first map[string]string
	json.Unmarshal(next().Data, &first)
	if first["origin"] != "" || strings.ReplaceAll(first["proto"], " ", "") != "hub,pass" {
		t.Fatalf("the brain saw %v", first)
	}
	if m := next(); !m.IsString || string(m.Data) != "echo:hello" {
		t.Fatalf("text: %v %q", m.IsString, m.Data)
	}
	if m := next(); m.IsString || string(m.Data) != "echo:\x01\x02\x03" {
		t.Fatalf("binary: %v %q", m.IsString, m.Data)
	}
}

func TestWhereAPhoneIs(t *testing.T) {
	cases := []struct {
		c       webrtc.ICECandidate
		away    bool
		address string
	}{
		{webrtc.ICECandidate{Typ: webrtc.ICECandidateTypeHost, Address: "192.168.1.20"}, false, "192.168.1.20"},
		{webrtc.ICECandidate{Typ: webrtc.ICECandidateTypeHost, Address: "fd00::5"}, false, "fd00::5"},
		{webrtc.ICECandidate{Typ: webrtc.ICECandidateTypeHost, Address: "4d1f3c.local"}, false, ""},
		{webrtc.ICECandidate{Typ: webrtc.ICECandidateTypeSrflx, Address: "203.0.113.9"}, true, "203.0.113.9"},
		{webrtc.ICECandidate{Typ: webrtc.ICECandidateTypeRelay, Address: "10.0.0.1", RelatedAddress: "198.51.100.4"}, true, "198.51.100.4"},
	}
	for _, c := range cases {
		away, address := awayFrom(&c.c)
		if away != c.away || address != c.address {
			t.Errorf("%v: away %v at %q", c.c, away, address)
		}
	}
	if away, _ := awayFrom(nil); !away {
		t.Error("a phone nobody can place counts as away")
	}
}

func TestTheCertificateIsKeptForGood(t *testing.T) {
	path := filepath.Join(t.TempDir(), "door.pem")
	a, err := loadCertificate(path)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := loadCertificate(path)
	if fingerprintOf(a) != fingerprintOf(b) || fingerprintOf(a) == "" {
		t.Fatal("a second start made a new certificate")
	}
	if a.Expires().Before(time.Now().AddDate(50, 0, 0)) {
		t.Fatalf("it runs out %v", a.Expires())
	}
}
