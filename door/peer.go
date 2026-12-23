// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later

package main

import (
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/pion/webrtc/v4"
)

const (
	chunk    = 16 << 10 // every browser takes a message this size
	highMark = 1 << 20  // stop reading the brain while this much is waiting for the phone
	lowMark  = 256 << 10
)

// The headers that are the connection's own, or that only the hub's own doors may set.
var dropped = map[string]bool{
	"connection": true, "keep-alive": true, "transfer-encoding": true, "upgrade": true, "te": true, "trailer": true,
	"proxy-connection": true, "host": true, "content-length": true,
	"x-hub-via": true, "x-forwarded-for": true, "x-forwarded-proto": true, "x-forwarded-host": true, "x-real-ip": true,
	// The brain checks a websocket's Origin against other sites a browser on the Wi-Fi has open. Nothing but a
	// page holding one of the house's passes gets a channel, so the phone's page has nothing to say here.
	"origin":            true,
	"sec-websocket-key": true, "sec-websocket-version": true, "sec-websocket-extensions": true, "sec-websocket-protocol": true,
}

type peer struct {
	door    *door
	pc      *webrtc.PeerConnection
	born    time.Time
	mu      sync.Mutex
	open    int
	last    time.Time
	closed  bool
	settled bool
	away    bool
	address string
}

func newPeer(d *door, conf webrtc.Configuration) (*peer, error) {
	pc, err := webrtc.NewPeerConnection(conf)
	if err != nil {
		return nil, err
	}
	p := &peer{door: d, pc: pc, born: time.Now(), last: time.Now()}
	pc.OnConnectionStateChange(func(s webrtc.PeerConnectionState) {
		if s == webrtc.PeerConnectionStateFailed || s == webrtc.PeerConnectionStateClosed {
			go p.close()
		}
	})
	pc.OnDataChannel(func(dc *webrtc.DataChannel) {
		switch dc.Label() {
		case "http":
			p.carry(dc)
		case "ws":
			p.socket(dc)
		default:
			dc.Close()
		}
	})
	return p, nil
}

func (p *peer) answer(offer string) (string, error) {
	if err := p.pc.SetRemoteDescription(webrtc.SessionDescription{Type: webrtc.SDPTypeOffer, SDP: offer}); err != nil {
		return "", err
	}
	answer, err := p.pc.CreateAnswer(nil)
	if err != nil {
		return "", err
	}
	gathered := webrtc.GatheringCompletePromise(p.pc)
	if err := p.pc.SetLocalDescription(answer); err != nil {
		return "", err
	}
	select {
	case <-gathered:
	case <-time.After(gatherWait):
	}
	return p.pc.LocalDescription().SDP, nil
}

func (p *peer) idle() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.pc.ConnectionState() != webrtc.PeerConnectionStateConnected {
		return time.Since(p.born) > 30*time.Second
	}
	return p.open == 0 && time.Since(p.last) > idleAfter
}

func (p *peer) close() {
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return
	}
	p.closed = true
	p.mu.Unlock()
	p.door.forget(p)
	p.pc.Close()
}

// where says whether this phone reached the hub from the house's own network, and from what address, once: the
// pair ICE settled on is the path every channel on this connection takes.
func (p *peer) where() (bool, string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.settled {
		return p.away, p.address
	}
	p.away, p.address = true, ""
	if sctp := p.pc.SCTP(); sctp != nil {
		if pair, err := sctp.Transport().ICETransport().GetSelectedCandidatePair(); err == nil && pair != nil {
			p.away, p.address = awayFrom(pair.Remote)
			p.settled = true
		}
	}
	return p.away, p.address
}

// awayFrom: a phone is at home when the candidate it reached the hub by is an address on a private network, or an
// mDNS name a browser hands out only to its own network. Anything relayed or public is away, which is the safe way
// to be wrong: the brain asks more of a phone away, never less.
func awayFrom(c *webrtc.ICECandidate) (bool, string) {
	if c == nil {
		return true, ""
	}
	if c.Typ == webrtc.ICECandidateTypeRelay {
		return true, c.RelatedAddress
	}
	if strings.HasSuffix(c.Address, ".local") {
		return false, ""
	}
	ip := net.ParseIP(c.Address)
	if ip != nil && (ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLoopback()) {
		return false, c.Address
	}
	return true, c.Address
}

type head struct {
	Method    string            `json:"method"`
	Path      string            `json:"path"`
	Headers   map[string]string `json:"headers"`
	Protocols []string          `json:"protocols"`
}

// stamp is what every request the phone makes carries to the brain: its own headers, less the ones that are the
// connection's or the hub's doors', and where it came from.
func (p *peer) stamp(into http.Header, from map[string]string) {
	for k, v := range from {
		if !dropped[strings.ToLower(k)] {
			into.Set(k, v)
		}
	}
	away, address := p.where()
	into.Set("X-Forwarded-Proto", "https")
	if address == "" {
		address = "0.0.0.0"
	}
	into.Set("X-Forwarded-For", address)
	if away {
		into.Set("X-Hub-Via", "relay")
	}
}

// carry is one request on its own channel: its head as text, its body as binary messages and the text "end"; the
// answer the same way back. Closing the channel stops it, which is how a phone lets go of an event stream.
func (p *peer) carry(dc *webrtc.DataChannel) {
	p.mu.Lock()
	p.open++
	p.last = time.Now()
	p.mu.Unlock()
	ctx, cancel := context.WithCancel(context.Background())
	bodyR, bodyW := io.Pipe()
	var once sync.Once
	started := make(chan head, 1)
	low := make(chan struct{}, 1)
	dc.SetBufferedAmountLowThreshold(lowMark)
	dc.OnBufferedAmountLow(func() {
		select {
		case low <- struct{}{}:
		default:
		}
	})
	dc.OnClose(func() {
		cancel()
		bodyW.CloseWithError(io.ErrUnexpectedEOF)
		p.mu.Lock()
		p.open--
		p.last = time.Now()
		p.mu.Unlock()
	})
	dc.OnMessage(func(m webrtc.DataChannelMessage) {
		if !m.IsString {
			_, _ = bodyW.Write(m.Data)
			return
		}
		if string(m.Data) == "end" {
			bodyW.Close()
			return
		}
		var h head
		if json.Unmarshal(m.Data, &h) == nil && h.Method != "" && strings.HasPrefix(h.Path, "/") {
			once.Do(func() { started <- h })
		}
	})
	go func() {
		defer cancel()
		var h head
		select {
		case h = <-started:
		case <-ctx.Done():
			return
		case <-time.After(30 * time.Second):
			dc.Close()
			return
		}
		var body io.Reader = bodyR
		if h.Method == "GET" || h.Method == "HEAD" {
			body = http.NoBody
			go io.Copy(io.Discard, bodyR)
		}
		req, err := http.NewRequestWithContext(ctx, h.Method, p.door.cfg.brain+h.Path, body)
		if err != nil {
			reply(dc, 400, nil)
			return
		}
		p.stamp(req.Header, h.Headers)
		r, err := p.door.client.Do(req)
		if err != nil {
			reply(dc, 502, nil)
			return
		}
		defer r.Body.Close()
		out := map[string][]string{}
		for k, v := range r.Header {
			if !dropped[strings.ToLower(k)] {
				out[strings.ToLower(k)] = v
			}
		}
		raw, _ := json.Marshal(map[string]any{"status": r.StatusCode, "headers": out})
		if dc.SendText(string(raw)) != nil {
			return
		}
		buf := make([]byte, chunk)
		for {
			n, err := r.Body.Read(buf)
			if n > 0 {
				for dc.BufferedAmount() > highMark {
					select {
					case <-low:
					case <-ctx.Done():
						return
					case <-time.After(time.Second):
					}
				}
				if dc.Send(append([]byte(nil), buf[:n]...)) != nil {
					return
				}
				p.mu.Lock()
				p.last = time.Now()
				p.mu.Unlock()
			}
			if err != nil {
				break
			}
		}
		_ = dc.SendText("end")
	}()
}

// socket is one of the brain's websockets on its own channel: the head as text, then the brain's answer as text,
// {"open": true, "protocol"} or {"open": false, "status"}; after that every message is the socket's own, text as
// text and binary as binary, and either end closing closes the other.
func (p *peer) socket(dc *webrtc.DataChannel) {
	p.mu.Lock()
	p.open++
	p.last = time.Now()
	p.mu.Unlock()
	ctx, cancel := context.WithCancel(context.Background())
	var ws *websocket.Conn
	var wsMu sync.Mutex
	queued := make(chan webrtc.DataChannelMessage, 256)
	started := make(chan head, 1)
	var once sync.Once
	dc.OnClose(func() {
		cancel()
		p.mu.Lock()
		p.open--
		p.last = time.Now()
		p.mu.Unlock()
	})
	dc.OnMessage(func(m webrtc.DataChannelMessage) {
		wsMu.Lock()
		open := ws != nil
		wsMu.Unlock()
		if !open {
			var h head
			if m.IsString && json.Unmarshal(m.Data, &h) == nil && strings.HasPrefix(h.Path, "/") {
				first := false
				once.Do(func() { first = true; started <- h })
				if first {
					return
				}
			}
		}
		select {
		case queued <- m:
		default:
			dc.Close() // a phone that won't wait for the brain to read
		}
	})
	go func() {
		defer cancel()
		defer dc.Close()
		var h head
		select {
		case h = <-started:
		case <-ctx.Done():
			return
		case <-time.After(30 * time.Second):
			return
		}
		header := http.Header{}
		p.stamp(header, h.Headers)
		url := strings.Replace(p.door.cfg.brain, "http", "ws", 1) + h.Path
		conn, resp, err := websocket.Dial(ctx, url, &websocket.DialOptions{HTTPHeader: header, Subprotocols: h.Protocols})
		if err != nil {
			status := 502
			if resp != nil {
				status = resp.StatusCode
			}
			raw, _ := json.Marshal(map[string]any{"open": false, "status": status})
			_ = dc.SendText(string(raw))
			return
		}
		defer conn.CloseNow()
		conn.SetReadLimit(16 << 20)
		raw, _ := json.Marshal(map[string]any{"open": true, "protocol": conn.Subprotocol()})
		if dc.SendText(string(raw)) != nil {
			return
		}
		wsMu.Lock()
		ws = conn
		wsMu.Unlock()
		go func() {
			defer cancel()
			for {
				select {
				case <-ctx.Done():
					return
				case m := <-queued:
					kind := websocket.MessageBinary
					if m.IsString {
						kind = websocket.MessageText
					}
					if conn.Write(ctx, kind, m.Data) != nil {
						return
					}
				}
			}
		}()
		for {
			kind, data, err := conn.Read(ctx)
			if err != nil {
				return
			}
			if kind == websocket.MessageText {
				err = dc.SendText(string(data))
			} else {
				err = dc.Send(data)
			}
			if err != nil {
				return
			}
			p.mu.Lock()
			p.last = time.Now()
			p.mu.Unlock()
		}
	}()
}

func reply(dc *webrtc.DataChannel, status int, headers map[string][]string) {
	raw, _ := json.Marshal(map[string]any{"status": status, "headers": headers})
	_ = dc.SendText(string(raw))
	_ = dc.SendText("end")
}
