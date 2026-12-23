// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later

package main

import (
	"bufio"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// RigPass is the one pass the rig's brain knows, so the app's own test (app/tests/channel.door.test.ts) can knock
// with a real proof.
const RigPass = "rig-pass"

// rigBrain knows RigPass, and otherwise answers the way the stand-in brain does.
type rigBrain struct{ brain }

func (b *rigBrain) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/door/knock" {
		b.brain.ServeHTTP(w, r)
		return
	}
	var m struct {
		Ts    int64  `json:"ts"`
		Proof string `json:"proof"`
	}
	json.NewDecoder(r.Body).Decode(&m)
	sum := sha256.Sum256([]byte(RigPass))
	mac := hmac.New(sha256.New, []byte(hex.EncodeToString(sum[:])))
	fmt.Fprintf(mac, "knock:%d", m.Ts)
	ok := hmac.Equal([]byte(hex.EncodeToString(mac.Sum(nil))), []byte(m.Proof)) && time.Since(time.Unix(m.Ts, 0)).Abs() < 2*time.Minute
	fmt.Fprintf(w, `{"ok":%v,"turn":false}`, ok)
}

// TestServeRigForTheApp runs only when DOOR_RIG is set: the stand-in for Cloudflare's door, the rig's brain and the
// real door, until stdin closes. It prints "RIG <url> <fingerprint>" once the door has dialed in.
func TestServeRigForTheApp(t *testing.T) {
	if os.Getenv("DOOR_RIG") == "" {
		t.Skip("only for the app's test")
	}
	cf := httptest.NewServer(&cloudflare{waiting: map[string]chan json.RawMessage{}})
	defer cf.Close()
	bs := httptest.NewServer(&rigBrain{})
	defer bs.Close()
	cert, err := loadCertificate(filepath.Join(t.TempDir(), "door.pem"))
	if err != nil {
		t.Fatal(err)
	}
	d := newDoor(config{api: cf.URL, house: "maple", secret: "house-secret", brain: bs.URL}, cert)
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	go d.run(ctx)
	for i := 0; ; i++ {
		resp, _ := http.Post(cf.URL+"/houses/maple/call", "application/json", strings.NewReader("{}"))
		if resp != nil {
			resp.Body.Close()
			if resp.StatusCode == 200 {
				break
			}
		}
		if i > 200 {
			t.Fatal("the door never dialed in")
		}
		time.Sleep(50 * time.Millisecond)
	}
	fmt.Printf("RIG %s %s\n", cf.URL, d.fingerprint)
	bufio.NewReader(os.Stdin).ReadString('\n')
}
