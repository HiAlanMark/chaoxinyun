package service

import (
	"crypto/sha256"
	"encoding/hex"
)

// ChannelCredentialContext binds the proof to one channel and the exact
// replacements. Verification endpoints never receive the key or upstream URL.
type ChannelCredentialContext struct {
	ChannelID int    `json:"channel_id"`
	KeyDigest string `json:"key_digest"`
	URLDigest string `json:"url_digest"`
}

func (c ChannelCredentialContext) Valid() bool {
	if c.ChannelID <= 0 || (c.KeyDigest == "" && c.URLDigest == "") {
		return false
	}
	for _, s := range []string{c.KeyDigest, c.URLDigest} {
		if s == "" {
			continue
		}
		b, err := hex.DecodeString(s)
		if err != nil || len(b) != sha256.Size || hex.EncodeToString(b) != s {
			return false
		}
	}
	return true
}

func NewChannelCredentialContext(channelID int, key, baseURL string) ChannelCredentialContext {
	digest := func(s string) string {
		if s == "" {
			return ""
		}
		sum := sha256.Sum256([]byte(s))
		return hex.EncodeToString(sum[:])
	}
	return ChannelCredentialContext{ChannelID: channelID, KeyDigest: digest(key), URLDigest: digest(baseURL)}
}
