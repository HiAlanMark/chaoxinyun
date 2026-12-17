package router

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"strings"
	"sync"

	"github.com/QuantumNous/new-api/common"
	"github.com/gin-gonic/gin"
	"golang.org/x/sync/singleflight"
)

// Only anonymous pages that have already passed publicSite.page are eligible.
// A request host, cookie, query string or user identifier is never a cache key.
// Page copy and templates come from the executable, not from the requesting user.
const maxPublicDocuments = 128
const maxDocumentBytes = 128 << 10

type cachedDocument struct {
	fingerprint [sha256.Size]byte
	body        []byte
	tag         string
}
type publicDocumentCache struct {
	entries map[string]cachedDocument
	mu      sync.RWMutex
	render  singleflight.Group
}

var anonymousPages publicDocumentCache

func (cache *publicDocumentCache) lookup(path string, fingerprint [sha256.Size]byte) (cachedDocument, bool) {
	cache.mu.RLock()
	doc, ok := cache.entries[path]
	cache.mu.RUnlock()
	return doc, ok && doc.fingerprint == fingerprint
}

func (cache *publicDocumentCache) document(path string, page publicPage, index []byte) (cachedDocument, bool) {
	// Limit metadata work to what is displayed. A model detail may live beyond
	// the first 120 entries, so its own catalog entry is included explicitly.
	if !page.Enabled || page.Kind == "" || page.Kind == "private" {
		return cachedDocument{}, false
	}
	descriptor, err := common.Marshal(struct {
		Path  string
		Index [sha256.Size]byte
		Site  publicSite
	}{path, sha256.Sum256(index), page.publicSite})
	if err != nil {
		return cachedDocument{}, false
	}
	key := sha256.Sum256(descriptor)
	if doc, ok := cache.lookup(path, key); ok {
		return doc, true
	}
	value, _, _ := cache.render.Do(string(key[:]), func() (any, error) {
		if doc, ok := cache.lookup(path, key); ok {
			return doc, nil
		}
		body, ok := page.render(index)
		if !ok {
			return cachedDocument{}, nil
		}
		hash := sha256.Sum256(body)
		doc := cachedDocument{key, body, `W/"` + hex.EncodeToString(hash[:]) + `"`}
		if len(body) <= maxDocumentBytes {
			cache.mu.Lock()
			if cache.entries == nil {
				cache.entries = make(map[string]cachedDocument)
			}
			if _, present := cache.entries[path]; !present && len(cache.entries) >= maxPublicDocuments {
				for previous := range cache.entries {
					delete(cache.entries, previous)
					break
				}
			}
			cache.entries[path] = doc
			cache.mu.Unlock()
		}
		return doc, nil
	})
	doc := value.(cachedDocument)
	return doc, doc.body != nil
}

func (doc cachedDocument) serve(c *gin.Context) {
	c.Header("ETag", doc.tag)
	c.Header("Content-Language", "zh-CN")
	c.Header("Cache-Control", "no-cache")
	for token := range strings.SplitSeq(c.GetHeader("If-None-Match"), ",") {
		tag := strings.TrimSpace(token)
		if tag == "*" || strings.TrimPrefix(tag, "W/") == strings.TrimPrefix(doc.tag, "W/") {
			c.Status(http.StatusNotModified)
			return
		}
	}
	if c.Request.Method == http.MethodHead {
		c.Header("Content-Type", "text/html; charset=utf-8")
		c.Status(http.StatusOK)
		return
	}
	c.Data(http.StatusOK, "text/html; charset=utf-8", doc.body)
}
