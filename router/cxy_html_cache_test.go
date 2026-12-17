package router

import (
	"bytes"
	"github.com/gin-gonic/gin"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
)

func TestPublicCacheTracksConfigCatalogAndBuild(t *testing.T) {
	index, err := os.ReadFile("../web/index.html")
	if err != nil {
		t.Fatal(err)
	}
	cache := new(publicDocumentCache)
	site := publicSite{Name: "超信云", Enabled: true, Pricing: true, Signup: true, Origin: "https://example.com", Models: []string{"one"}, Catalog: map[string]modelListing{"one": {Summary: "first summary"}}}
	render := func() cachedDocument {
		page, ok := site.page("/market")
		if !ok {
			t.Fatal("page rejected")
		}
		result, ok := cache.document("/market", page, index)
		if !ok || result.tag == "" || len(result.body) == 0 {
			t.Fatal("render failed")
		}
		return result
	}
	first := render()
	second := render()
	if &first.body[0] != &second.body[0] || first.tag != second.tag {
		t.Fatal("did not reuse stable document")
	}
	site.Catalog["one"] = modelListing{Summary: "updated summary"}
	next := render()
	if next.tag == first.tag || !bytes.Contains(next.body, []byte("updated summary")) {
		t.Fatal("stale text")
	}
	site.Models = nil
	site.Catalog = nil
	site.Pricing = false
	site.Origin = "https://other.example"
	hidden := render()
	if bytes.Contains(hidden.body, []byte("updated summary")) || !bytes.Contains(hidden.body, []byte("https://other.example/market")) {
		t.Fatal("stale pricing or host")
	}
	index = append(index, []byte("<!--next build-->")...)
	if !bytes.Contains(render().body, []byte("next build")) {
		t.Fatal("stale build")
	}
	site.Enabled = false
	if _, ok := site.page("/market"); ok {
		t.Fatal("private route used a stale document")
	}
}

func TestPublicCacheConcurrentHitsAndValidator(t *testing.T) {
	index, err := os.ReadFile("../web/index.html")
	if err != nil {
		t.Fatal(err)
	}
	page, _ := (publicSite{Name: "超信云", Enabled: true}).page("/servers")
	cache := new(publicDocumentCache)
	var wg sync.WaitGroup
	for range 32 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			doc, ok := cache.document("/servers", page, index)
			if !ok || !bytes.Contains(doc.body, []byte("浙公网安备33040202001131号")) {
				t.Error("inconsistent response")
			}
		}()
	}
	wg.Wait()
	doc, _ := cache.document("/servers", page, index)
	for _, tc := range []struct {
		method, tag string
		status      int
	}{
		{"GET", "", 200}, {"HEAD", "", 200}, {"GET", "W/\"old\"", 200}, {"GET", doc.tag, 304}, {"GET", "\"other\", " + strings.TrimPrefix(doc.tag, "W/"), 304},
	} {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest(tc.method, "/servers", nil)
		c.Request.Header.Set("If-None-Match", tc.tag)
		doc.serve(c)
		c.Writer.WriteHeaderNow()
		if w.Code != tc.status || w.Header().Get("ETag") != doc.tag {
			t.Errorf("unexpected validation status %d", w.Code)
		}
		if (tc.status == 304 || tc.method == "HEAD") && w.Body.Len() != 0 {
			t.Error("sent unnecessary response body")
		}
	}
}
func BenchmarkCXYDocument(b *testing.B) {
	index, err := os.ReadFile("../web/index.html")
	if err != nil {
		b.Fatal(err)
	}
	page, _ := (publicSite{Name: "超信云", Enabled: true, Origin: "https://example.com"}).page("/servers")
	b.Run("render", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			if _, ok := page.render(index); !ok {
				b.Fatal()
			}
		}
	})
	b.Run("cache", func(b *testing.B) {
		cache := new(publicDocumentCache)
		b.ReportAllocs()
		for b.Loop() {
			if _, ok := cache.document("/servers", page, index); !ok {
				b.Fatal()
			}
		}
	})
}
