package model

import "strings"

var canonicalPublicModelAliases = map[string]string{
	// ByteDance Doubao Seedance 2.5
	"doubao-seedance-2.5":                        "doubao-seedance-2.5",
	"doubao-seedance-2-5":                        "doubao-seedance-2.5",
	"doubao-seedance-2-5-260628":                 "doubao-seedance-2.5",
	"doubao-seedance-2-5-betydance":              "doubao-seedance-2.5",
	"seedance-2-5":                               "doubao-seedance-2.5",
	"seedance-2.5":                               "doubao-seedance-2.5",
	"tcs-seedance-2.5":                           "doubao-seedance-2.5",
	"tcs-seedance-2-5-bety":                      "doubao-seedance-2.5",
	"doubao-seedance-2.5-flash":                  "doubao-seedance-2.5-flash",
	"doubao-seedance-2-5-flash":                  "doubao-seedance-2.5-flash",
	"doubao-seedance-2-5-flash-261115":           "doubao-seedance-2.5-flash",
	"doubao-seedance-2-5-flash-261115-betydance": "doubao-seedance-2.5-flash",

	// ByteDance Doubao Seedance 2.0
	"doubao-seedance-2.0":                       "doubao-seedance-2.0",
	"doubao-seedance-2-0":                       "doubao-seedance-2.0",
	"doubao-seedance-2-0-260128":                "doubao-seedance-2.0",
	"doubao-seedance-2-0-260128-betydance":      "doubao-seedance-2.0",
	"seedance-2-0":                              "doubao-seedance-2.0",
	"seedance-2.0":                              "doubao-seedance-2.0",
	"tcs-seedance-2.0":                          "doubao-seedance-2.0",
	"doubao-seedance-2.0-fast":                  "doubao-seedance-2.0-fast",
	"doubao-seedance-2-0-fast":                  "doubao-seedance-2.0-fast",
	"doubao-seedance-2-0-fast-260128":           "doubao-seedance-2.0-fast",
	"doubao-seedance-2-0-fast-260129-betydance": "doubao-seedance-2.0-fast",
	"doubao-seedance-2.0-mini":                  "doubao-seedance-2.0-mini",
	"doubao-seedance-2-0-mini":                  "doubao-seedance-2.0-mini",
	"doubao-seedance-2-0-mini-260615":           "doubao-seedance-2.0-mini",
	"doubao-seedance-2-0-mini-260616-betydance": "doubao-seedance-2.0-mini",
	"doubao-seedance-2.0-lite":                  "doubao-seedance-2.0-lite",
	"doubao-seedance-2-0-lite":                  "doubao-seedance-2.0-lite",
	"seedance-2.0-lite":                         "doubao-seedance-2.0-lite",
	"seedance-2-0-lite":                         "doubao-seedance-2.0-lite",

	// Alibaba Cloud Bailian Video & Image
	"wan3.0":             "wan3.0-video",
	"wan3.0-video":       "wan3.0-video",
	"wan3.0-video-prime": "wan3.0-video-prime",
	"wan2.7-t2v":         "wan2.7-t2v",
	"wan2.7-i2v":         "wan2.7-i2v",
	"happywan":           "happywan",
	"happywan-prime":     "happywan-prime",
	"happyhorse-1.1":     "happyhorse-1.1",
	"happyhorse-1.0":     "happyhorse-1.0",
	"qwen-image-3.0":     "qwen-image-3.0",
	"qwen-image-2.0-pro": "qwen-image-2.0-pro",
	"qwen-image-2.0":     "qwen-image-2.0",
	"wan2.7-image":       "wan2.7-image",

	// MiniMax Hailuo Video
	"minimax-h3":      "MiniMax-H3",
	"minimax-h3-fast": "MiniMax-H3-Fast",
}

// CanonicalPublicModelID maps vendor snapshot names, legacy channel-suffixed
// names, and case variants to the platform's standardized public model ID.
func CanonicalPublicModelID(raw string, hasImageMedia bool) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	lower := strings.ToLower(trimmed)
	if lower == "wan2.7" {
		if hasImageMedia {
			return "wan2.7-i2v"
		}
		return "wan2.7-t2v"
	}
	if canonical, ok := canonicalPublicModelAliases[lower]; ok {
		return canonical
	}
	return trimmed
}

// ResolveConfiguredModelID preserves exact model names when an enabled passage
// in groups directly serves raw, and otherwise falls back to the standardized
// canonical model ID when that canonical ID is served in groups.
func ResolveConfiguredModelID(groups []string, raw string, hasImageMedia bool) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || len(groups) == 0 || DB == nil {
		return trimmed
	}
	if configured, err := IsModelConfiguredForGroups(groups, trimmed); err == nil && configured {
		return trimmed
	}
	canonical := CanonicalPublicModelID(trimmed, hasImageMedia)
	if canonical == "" || canonical == trimmed {
		return trimmed
	}
	if configured, err := IsModelConfiguredForGroups(groups, canonical); err == nil && configured {
		return canonical
	}
	return trimmed
}
