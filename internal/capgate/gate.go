package capgate

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"sync"
	"time"

	"github.com/go-redis/redis/v8"
)

var (
	ErrInvalid     = errors.New("invalid or expired Cap verification")
	errUnavailable = errors.New("Cap ticket store unavailable")
)

const (
	challengeTTL    = 3 * time.Minute
	grantTTL        = 2 * time.Minute
	maxLocalTickets = 8192
)

type Solution struct {
	Nonce string `json:"nonce"`
}
type Answer struct {
	Token     string     `json:"token"`
	Solutions []Solution `json:"solutions"`
}
type hashSpec struct {
	Challenge  string `json:"c"`
	Difficulty int    `json:"d"`
	Nonces     int    `json:"n"`
}
type part struct {
	Protocol string   `json:"protocol"`
	Payload  hashSpec `json:"payload"`
}
type Challenge struct {
	Token      string      `json:"token"`
	Format     int         `json:"format"`
	Challenges [parts]part `json:"challenges"`
	Expires    int64       `json:"expires"`
}
type Grant struct {
	Success bool   `json:"success"`
	Token   string `json:"token"`
	Expires int64  `json:"expires"`
}

type localTickets struct {
	sync.Mutex
	expiry map[string]time.Time
}

type Gate struct {
	client *redis.Client
	local  *localTickets
}

// Single-process installations only. A configured Redis outage must never
// silently downgrade to a process-local store.
func Local() Gate {
	return Gate{local: &localTickets{expiry: make(map[string]time.Time)}}
}

func Shared(client *redis.Client) Gate { return Gate{client: client} }

func validPurpose(purpose string) bool {
	return purpose == "password" || purpose == "login" || purpose == "register"
}

func partSeed(token string, i int) [32]byte {
	return sha256.Sum256([]byte("cxy:hashwx:v2:" + token + ":" + string(rune('0'+i))))
}

// We keep only digests of opaque random tickets. Redis DEL claims a ticket
// atomically on any replica, including before an invalid answer is evaluated.
func ticketKey(stage, purpose, token string) string {
	digest := sha256.Sum256([]byte(token))
	return "cxy:cap:v2:" + stage + ":" + purpose + ":" + hex.EncodeToString(digest[:])
}

func (g Gate) issue(ctx context.Context, stage, purpose string, ttl time.Duration) (string, int64, error) {
	if !validPurpose(purpose) {
		return "", 0, ErrInvalid
	}
	var raw [32]byte
	rand.Read(raw[:])
	token := base64.RawURLEncoding.EncodeToString(raw[:])
	key := ticketKey(stage, purpose, token)
	now := time.Now()
	until := now.Add(ttl)
	switch {
	case g.client != nil:
		ok, err := g.client.SetNX(ctx, key, 1, ttl).Result()
		if err != nil || !ok {
			return "", 0, errUnavailable
		}
	case g.local != nil:
		g.local.Lock()
		defer g.local.Unlock()
		if len(g.local.expiry) >= maxLocalTickets {
			for k, v := range g.local.expiry {
				if !now.Before(v) {
					delete(g.local.expiry, k)
				}
			}
			if len(g.local.expiry) >= maxLocalTickets {
				return "", 0, errUnavailable
			}
		}
		g.local.expiry[key] = until
	default:
		return "", 0, errUnavailable
	}
	return token, until.UnixMilli(), nil
}

func (g Gate) claim(ctx context.Context, stage, purpose, token string) error {
	if !validPurpose(purpose) || len(token) != 43 {
		return ErrInvalid
	}
	key := ticketKey(stage, purpose, token)
	switch {
	case g.client != nil:
		n, err := g.client.Del(ctx, key).Result()
		if err != nil {
			return errUnavailable
		}
		if n != 1 {
			return ErrInvalid
		}
	case g.local != nil:
		g.local.Lock()
		defer g.local.Unlock()
		until := g.local.expiry[key]
		delete(g.local.expiry, key)
		if !time.Now().Before(until) {
			return ErrInvalid
		}
	default:
		return errUnavailable
	}
	return nil
}

func (g Gate) Challenge(ctx context.Context, purpose string) (Challenge, error) {
	token, until, err := g.issue(ctx, "challenge", purpose, challengeTTL)
	if err != nil {
		return Challenge{}, err
	}
	c := Challenge{Token: token, Format: 2, Expires: until}
	for i := range c.Challenges {
		seed := partSeed(token, i)
		c.Challenges[i] = part{Protocol: "hashwx", Payload: hashSpec{Challenge: hex.EncodeToString(seed[:]), Difficulty: perPart, Nonces: noncesPerHash}}
	}
	return c, nil
}

func (g Gate) Redeem(ctx context.Context, purpose string, answer Answer) (Grant, error) {
	if err := g.claim(ctx, "challenge", purpose, answer.Token); err != nil {
		return Grant{}, err
	}
	if err := verify(ctx, answer.Token, answer.Solutions); err != nil {
		return Grant{}, err
	}
	token, until, err := g.issue(ctx, "grant", purpose, grantTTL)
	if err != nil {
		return Grant{}, err
	}
	return Grant{Success: true, Token: token, Expires: until}, nil
}

func (g Gate) Consume(ctx context.Context, purpose, token string) error {
	return g.claim(ctx, "grant", purpose, token)
}
