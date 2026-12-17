package capgate

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"math"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"
	"github.com/go-redis/redis/v8"
)

// Known-answer vectors from capjs-core 0.1.25 (hashwxSeed + hashwxHash).
func TestHashWXCompatibility(t *testing.T) {
	const digest = "b1a0dbb3ef444d3c7069e0a5e0a0273ffa4cf8fef62cbbe43761c02f7cd6aff5"
	if fmt.Sprintf("%x", sha256.Sum256(hashwxWasm)) != digest {
		t.Fatal("unexpected HashWX module")
	}
	v, err := loadVerifier()
	if err != nil {
		t.Fatal(err)
	}
	var seed [32]byte
	for i := range seed {
		seed[i] = 17
	}
	for nonce, want := range map[uint64]uint64{0: 0x3c2508775b8cdba3, 15125: 0xabe01543547a9b61, 65537: 0x4de9b7cef743d538, math.MaxUint64: 0x5069f8f578dd98cf} {
		got, err := v.hash(t.Context(), seed, nonce)
		if err != nil || got != want {
			t.Fatalf("nonce %d: unexpected result %x, error %v", nonce, got, err)
		}
	}
}

func TestChallengePurposeAndInvalidProof(t *testing.T) {
	gate := Local()
	ctx := t.Context()
	if _, err := gate.Challenge(ctx, "bind"); !errors.Is(err, ErrInvalid) {
		t.Fatal("accepted unrelated purpose")
	}
	for _, purpose := range []string{"register", "password", "login"} {
		challenge, err := gate.Challenge(ctx, purpose)
		if err != nil || challenge.Format != 2 || len(challenge.Token) != 43 || challenge.Expires <= time.Now().UnixMilli() {
			t.Fatal("invalid challenge", err)
		}
		for i, p := range challenge.Challenges {
			if p.Protocol != "hashwx" || p.Payload.Nonces != 65536 || p.Payload.Difficulty != 250000 || len(p.Payload.Challenge) != 64 || p.Payload.Challenge == challenge.Challenges[(i+1)%parts].Payload.Challenge {
				t.Fatal("bad challenge parameters")
			}
		}
		if gate.Consume(ctx, purpose, challenge.Token) == nil {
			t.Fatal("puzzle accepted as grant")
		}
		wrong := Answer{Token: challenge.Token, Solutions: []Solution{{"0"}, {"0"}, {"0"}, {"0"}}}
		if grant, err := gate.Redeem(ctx, purpose, wrong); !errors.Is(err, ErrInvalid) || grant.Success || grant.Token != "" {
			t.Fatal("issued grant for invalid proof")
		}
		if len(gate.local.expiry) != 0 {
			t.Fatal("invalid attempt retained a redeemable challenge")
		}
	}
	for _, n := range []string{"", "-1", "1.0", "1e3", "18446744073709551616", strings.Repeat("0", 21)} {
		if err := verify(ctx, "sample", []Solution{{n}, {"0"}, {"0"}, {"0"}}); !errors.Is(err, ErrInvalid) {
			t.Fatal("invalid nonce accepted")
		}
	}
}

func assertSingleUse(t *testing.T, a, b Gate) {
	t.Helper()
	ctx := t.Context()
	token, _, err := a.issue(ctx, "grant", "login", grantTTL)
	if err != nil {
		t.Fatal(err)
	}
	for _, other := range []string{"register", "password", "bind"} {
		if b.Consume(ctx, other, token) == nil {
			t.Fatal("accepted a different operation")
		}
	}
	if _, err := b.Redeem(ctx, "login", Answer{Token: token}); !errors.Is(err, ErrInvalid) {
		t.Fatal("grant was usable as a puzzle")
	}
	var wins atomic.Int32
	var wg sync.WaitGroup
	for i := range 24 {
		wg.Go(func() {
			g := []Gate{a, b}[i%2]
			if g.Consume(ctx, "login", token) == nil {
				wins.Add(1)
			}
		})
	}
	wg.Wait()
	if wins.Load() != 1 || a.Consume(ctx, "login", token) == nil {
		t.Fatalf("single-use violation: %d", wins.Load())
	}
}

func TestLocalCapExpiryAndConcurrency(t *testing.T) {
	g := Local()
	assertSingleUse(t, g, g)
	expired, _, _ := g.issue(t.Context(), "grant", "password", -time.Second)
	if !errors.Is(g.Consume(t.Context(), "password", expired), ErrInvalid) {
		t.Fatal("expired token accepted")
	}
	if Shared(nil).Consume(t.Context(), "login", strings.Repeat("x", 43)) == nil {
		t.Fatal("nil shared store accepted a token")
	}
}

func TestSharedCapExpiryAndConcurrency(t *testing.T) {
	server := miniredis.RunT(t)
	instance := func() Gate {
		client := redis.NewClient(&redis.Options{Addr: server.Addr(), MaxRetries: -1})
		t.Cleanup(func() { _ = client.Close() })
		return Shared(client)
	}
	a, b := instance(), instance()
	assertSingleUse(t, a, b)
	ctx := t.Context()
	grant, _, err := a.issue(ctx, "grant", "login", grantTTL)
	if err != nil {
		t.Fatal(err)
	}
	ch, err := a.Challenge(ctx, "login")
	if err != nil {
		t.Fatal(err)
	}
	for _, k := range server.Keys() {
		if strings.Contains(k, grant) || strings.Contains(k, ch.Token) {
			t.Fatal("plaintext ticket key")
		}
	}
	server.FastForward(grantTTL)
	if !errors.Is(b.Consume(ctx, "login", grant), ErrInvalid) {
		t.Fatal("expired grant accepted")
	}
	if len(server.Keys()) != 1 {
		t.Fatal("unexpected TTL")
	}
	server.FastForward(challengeTTL - grantTTL)
	if len(server.Keys()) != 0 {
		t.Fatal("expired challenge retained")
	}
	server.Close()
	if _, err := a.Challenge(ctx, "register"); !errors.Is(err, errUnavailable) {
		t.Fatal("did not fail closed")
	}
	if err := b.Consume(context.Background(), "login", grant); !errors.Is(err, errUnavailable) {
		t.Fatal("store outage allowed authentication")
	}
}
