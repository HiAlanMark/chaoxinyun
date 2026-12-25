package plugins_test

import (
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	builtins "github.com/QuantumNous/new-api/plugins"
	"github.com/stretchr/testify/require"
)

// The web catalogue and the pre-charge check must accept the same levels.
// Run the real plugin rather than reimplementing its rules in a UI test.
func TestPublicMediaContracts(t *testing.T) {
	data, err := os.ReadFile("../router/cxy_formats.json")
	require.NoError(t, err)
	var items []struct {
		Models     []string `json:"models"`
		Levels     []string `json:"levels"`
		Default    string   `json:"defaultResolution"`
		Ratios     []string `json:"ratios"`
		Seconds    []int    `json:"seconds"`
		MaxOutputs int      `json:"maxOutputs"`
	}
	require.NoError(t, common.Unmarshal(data, &items))
	seen := map[string]bool{}
	byName := map[string]*jsplugin.LoadedPlugin{}
	for _, key := range []string{"cxy-video", "yike"} {
		src, err := builtins.Source(key)
		require.NoError(t, err)
		byName[key], err = jsplugin.NewRegistry().RegisterFactory(src, jsplugin.Options{Key: key})
		require.NoError(t, err)
	}
	for _, spec := range items {
		require.Contains(t, spec.Levels, spec.Default)
		for _, model := range spec.Models {
			require.False(t, seen[strings.ToLower(model)])
			seen[strings.ToLower(model)] = true
			t.Run(model, func(t *testing.T) {
				key := "cxy-video"
				if spec.MaxOutputs == 4 {
					key = "yike"
				}
				plugin := byName[key]
				fields := map[string]any{"prompt": "A cup of tea"}
				if model == "wan2.7-i2v" {
					fields["image_url"] = "https://cdn.example/frame.png"
				}
				driver := map[string]any{"model": model, "requestBody": fields}
				usage, err := plugin.CallUsage(t.Context(), "extractUsage", driver)
				require.NoError(t, err)
				if level, ok := usage["resolution"]; ok {
					require.Equal(t, spec.Default, level)
				}
				for _, level := range []string{"480P", "720P", "768P", "1080P", "1K", "2K", "4K", "8K"} {
					fields["resolution"] = level
					_, err := plugin.CallUsage(t.Context(), "extractUsage", driver)
					require.Equal(t, slices.Contains(spec.Levels, level), err == nil, level)
				}
				delete(fields, "resolution")
				for _, ratio := range spec.Ratios {
					fields["ratio"] = ratio
					_, err := plugin.CallUsage(t.Context(), "extractUsage", driver)
					require.NoError(t, err, ratio)
				}
				delete(fields, "ratio")
				if len(spec.Seconds) == 2 {
					for _, sec := range []int{spec.Seconds[0], spec.Seconds[1], spec.Seconds[0] - 1, spec.Seconds[1] + 1} {
						fields["seconds"] = sec
						_, err := plugin.CallUsage(t.Context(), "extractUsage", driver)
						require.Equal(t, sec >= spec.Seconds[0] && sec <= spec.Seconds[1], err == nil, "seconds=%d", sec)
					}
				}
			})
		}
	}
	require.Len(t, seen, 22)
}
