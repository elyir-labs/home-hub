// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later

package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"math/big"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/pion/webrtc/v4"
)

// loadCertificate keeps one certificate for good: its fingerprint is what every phone pinned at pairing, so a new
// one would lock every phone out until it pairs again. Pion's own lasts a month, so this one is made by hand to
// last a century; nothing in WebRTC checks the dates of a certificate it knows by fingerprint.
func loadCertificate(path string) (webrtc.Certificate, error) {
	if raw, err := os.ReadFile(path); err == nil {
		c, err := webrtc.CertificateFromPEM(string(raw))
		if err != nil {
			return webrtc.Certificate{}, err
		}
		return *c, nil
	}
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return webrtc.Certificate{}, err
	}
	serial, _ := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 62))
	c, err := webrtc.NewCertificate(key, x509.Certificate{
		SerialNumber: serial,
		Subject:      pkix.Name{CommonName: "door"},
		NotBefore:    time.Now().Add(-24 * time.Hour),
		NotAfter:     time.Now().AddDate(100, 0, 0),
	})
	if err != nil {
		return webrtc.Certificate{}, err
	}
	pem, err := c.PEM()
	if err != nil {
		return webrtc.Certificate{}, err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return webrtc.Certificate{}, err
	}
	if err := os.WriteFile(path, []byte(pem), 0o600); err != nil {
		return webrtc.Certificate{}, err
	}
	return *c, nil
}

// fingerprintOf says the certificate the way an SDP does: "sha-256 AB:CD:...".
func fingerprintOf(c webrtc.Certificate) string {
	fps, err := c.GetFingerprints()
	if err != nil {
		return ""
	}
	for _, f := range fps {
		if f.Algorithm == "sha-256" {
			return "sha-256 " + strings.ToUpper(f.Value)
		}
	}
	return ""
}
