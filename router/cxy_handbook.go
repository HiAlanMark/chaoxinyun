package router

import (
	_ "embed"
	"github.com/QuantumNous/new-api/common"
	"strings"
)

// Keep the reader, initial HTML, OpenAPI directory, and sitemap on one set
// of permanent topic URLs. Content is bundled at build time, never fetched
// from a provider or taken from the request.
//
//go:embed cxy_docs.json
var handbookContent []byte

type guideSection struct {
	ID       string     `json:"id"`
	Title    string     `json:"title"`
	Body     string     `json:"body"`
	Kind     string     `json:"kind"`
	Code     string     `json:"code"`
	Language string     `json:"language"`
	Table    [][]string `json:"table"`
	Links    [][]string `json:"links"`
}

type guideArticle struct {
	Group    string         `json:"group"`
	Slug     string         `json:"slug"`
	Title    string         `json:"title"`
	Summary  string         `json:"summary"`
	Path     string         `json:"path"`
	Method   string         `json:"method"`
	Sections []guideSection `json:"sections"`
}

func (a guideArticle) URL() string {
	if a.Slug == "" {
		return "/guide"
	}
	return "/guide/" + a.Slug
}
func (a guideArticle) Tab() string {
	if a.Method != "" || a.Slug == "api" {
		return "API 参考"
	}
	return a.Group
}

var guideArticles = func() []guideArticle {
	var items []guideArticle
	if err := common.Unmarshal(handbookContent, &items); err != nil {
		panic(err)
	}
	return items
}()

func (p publicPage) Chapters() []guideArticle { return guideArticles }
func (p publicPage) Code(sample string) string {
	base := p.APIOrigin()
	return strings.ReplaceAll(sample, "{{origin}}", base)
}
func findChapter(path string) *guideArticle {
	for i := range guideArticles {
		if guideArticles[i].URL() == path {
			return &guideArticles[i]
		}
	}
	return nil
}
