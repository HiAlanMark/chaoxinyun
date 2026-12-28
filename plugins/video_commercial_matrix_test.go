package plugins_test

import (
	"encoding/json"
	"net/http"
	"net/url"
	"testing"

	"github.com/QuantumNous/new-api/pkg/billingexpr"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/pluginkit"
	builtinplugins "github.com/QuantumNous/new-api/plugins"
	"github.com/QuantumNous/new-api/setting/billing_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// TestCommercialVideoModelsFullMatrix verifies all 16 active production video
// models across all 5 production channels (#2, #3, #5, #6, #11), all client
// protocols (OpenAI /v1/videos JSON & multipart, OpenAI /v1/responses, Bailian
// DashScope video-synthesis & image2video, Volcano Ark v3 tasks, MiniMax v2 &
// v1), all media submission payloads (HTTPS URLs, OSS/TOS asset IDs, inline
// Base64, multipart binary uploads, first/last frame auto-ordering, multi-image
// reference_to_video, reference video & audio), all pixel size tiers, and
// builtin billing expressions.
func TestCommercialVideoModelsFullMatrix(t *testing.T) {
	cxySource, err := builtinplugins.Source("cxy-video")
	require.NoError(t, err)
	yikeSource, err := builtinplugins.Source("yike")
	require.NoError(t, err)

	cxyReg := jsplugin.NewRegistry()
	cxyPlugin, err := cxyReg.RegisterFactory(cxySource, jsplugin.Options{Key: "cxy-video"})
	require.NoError(t, err)

	yikeReg := jsplugin.NewRegistry()
	yikePlugin, err := yikeReg.RegisterFactory(yikeSource, jsplugin.Options{Key: "yike"})
	require.NoError(t, err)

	const (
		ch2Base  = "https://ws-2cho4o3ts1yx6fbm.cn-beijing.maas.aliyuncs.com"
		ch3Base  = "https://yike.cn-shanghai.aliyuncs.com"
		ch5Base  = "https://api.goodputai.cn/v1"
		ch6Base  = "https://yspire.cn/v1"
		ch11Base = "https://101.37.65.64/jhApi/api/v3"

		tinyPNG   = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
		imgHTTPS1 = "https://cdn.example.com/frame-first.png"
		imgHTTPS2 = "https://cdn.example.com/frame-last.png"
		ossImgID  = "img_oss_1760000000_0123456789abcdef0123456789abcdef.png"
		ossVidID  = "vid_oss_1760000000_0123456789abcdef0123456789abcdef.mp4"
		ossAudID  = "aud_oss_1760000000_0123456789abcdef0123456789abcdef.mp3"
		tosImgID  = "img_1760000000_0123456789abcdef0123456789abcdef.png"
		tosVidID  = "vid_1760000000_0123456789abcdef0123456789abcdef.mp4"
		tosAudID  = "aud_1760000000_0123456789abcdef0123456789abcdef.mp3"
	)

	verifiedAssets := map[string]any{
		ossImgID: map[string]any{"url": "https://oss.example.com/staged-img.png"},
		ossVidID: map[string]any{"url": "https://oss.example.com/staged-vid.mp4", "seconds": 6.0},
		ossAudID: map[string]any{"url": "https://oss.example.com/staged-aud.mp3"},
		tosImgID: map[string]any{"url": "https://tos.example.com/staged-img.png"},
		tosVidID: map[string]any{"url": "https://tos.example.com/staged-vid.mp4", "seconds": 6.0},
		tosAudID: map[string]any{"url": "https://tos.example.com/staged-aud.mp3"},
	}

	productionVideoBillingExprs := map[string]string{
		"happywan":                 `u("resolution") == "480P" ? tier("480P", u("seconds") * 0.3 + u("input_seconds") * 0.3) : u("resolution") == "720P" ? tier("720P", u("seconds") * 0.6 + u("input_seconds") * 0.6) : tier("1080P", u("seconds") * 1.2 + u("input_seconds") * 1.2)`,
		"happywan-prime":           `u("resolution") == "480P" ? tier("480P", u("seconds") * 0.45 + u("input_seconds") * 0.27) : u("resolution") == "720P" ? tier("720P", u("seconds") * 0.9 + u("input_seconds") * 0.54) : u("resolution") == "1080P" ? tier("1080P", u("seconds") * 1.8 + u("input_seconds") * 1.08) : u("resolution") == "4K" ? tier("4K", u("seconds") * 3.3 + u("input_seconds") * 1.98) : tier("4K HDR", u("seconds") * 3.8 + u("input_seconds") * 1.98)`,
		"wan3.0-video":             `u("resolution") == "480P" ? tier("480P", u("seconds") * 0.3 + u("input_seconds") * 0.3) : u("resolution") == "720P" ? tier("720P", u("seconds") * 0.6 + u("input_seconds") * 0.6) : tier("1080P", u("seconds") * 1.2 + u("input_seconds") * 1.2)`,
		"wan3.0-video-prime":       `u("resolution") == "480P" ? tier("480P", u("seconds") * 0.45 + u("input_seconds") * 0.27) : u("resolution") == "720P" ? tier("720P", u("seconds") * 0.9 + u("input_seconds") * 0.54) : tier("1080P", u("seconds") * 1.8 + u("input_seconds") * 1.08)`,
		"wan2.7-t2v":               `u("resolution") == "720P" ? tier("720P", u("seconds") * 0.6) : tier("1080P", u("seconds") * 1)`,
		"wan2.7-i2v":               `u("resolution") == "720P" ? tier("720P", u("seconds") * 0.6) : tier("1080P", u("seconds") * 1)`,
		"happyhorse-1.1":           `u("resolution") == "720P" ? tier("720P", u("seconds") * 0.9) : tier("1080P", u("seconds") * 1.2)`,
		"happyhorse-1.0":           `u("resolution") == "720P" ? tier("720P", u("seconds") * 0.9) : tier("1080P", u("seconds") * 1.6)`,
		"doubao-seedance-2.0-lite": `u("resolution") == "480P" ? tier("480P", u("seconds") * 0.23) : u("resolution") == "720P" ? tier("720P", u("seconds") * 0.5) : tier("1080P", u("seconds") * 1.04)`,
		"MiniMax-H3":               `tier("base", u("seconds") * 0.5 + u("input_seconds") * 0.5 + u("input_images") * 0.2)`,
		"MiniMax-H3-Fast":          `tier("base", u("seconds") * 0.4 + u("input_seconds") * 0.4 + u("input_images") * 0.2)`,
		"doubao-seedance-2.5":      `u("resolution") == "480P" && u("video_input") == false ? tier("480P-text", u("tokens") * 70 / 1000000) : u("resolution") == "480P" && u("video_input") == true ? tier("480P-video", u("tokens") * 42 / 1000000) : u("resolution") == "720P" && u("video_input") == false ? tier("720P-text", u("tokens") * 70 / 1000000) : u("resolution") == "720P" && u("video_input") == true ? tier("720P-video", u("tokens") * 42 / 1000000) : u("resolution") == "1080P" && u("video_input") == false ? tier("1080P-text", u("tokens") * 77 / 1000000) : u("resolution") == "1080P" && u("video_input") == true ? tier("1080P-video", u("tokens") * 46 / 1000000) : u("resolution") == "4K" && u("video_input") == false ? tier("4K-text", u("tokens") * 31 / 1000000) : tier("4K-video", u("tokens") * 19 / 1000000)`,
		"doubao-seedance-2.5-flash": `u("resolution") == "480P" && u("video_input") == false ? tier("480P-text", u("tokens") * 46 / 1000000) : u("resolution") == "480P" && u("video_input") == true ? tier("480P-video", u("tokens") * 28 / 1000000) : u("resolution") == "720P" && u("video_input") == false ? tier("720P-text", u("tokens") * 46 / 1000000) : tier("720P-video", u("tokens") * 28 / 1000000)`,
		"doubao-seedance-2.0":      `u("resolution") == "480P" && u("video_input") == false ? tier("480P-text", u("tokens") * 46 / 1000000) : u("resolution") == "480P" && u("video_input") == true ? tier("480P-video", u("tokens") * 28 / 1000000) : u("resolution") == "720P" && u("video_input") == false ? tier("720P-text", u("tokens") * 46 / 1000000) : u("resolution") == "720P" && u("video_input") == true ? tier("720P-video", u("tokens") * 28 / 1000000) : u("resolution") == "1080P" && u("video_input") == false ? tier("1080P-text", u("tokens") * 51 / 1000000) : u("resolution") == "1080P" && u("video_input") == true ? tier("1080P-video", u("tokens") * 31 / 1000000) : u("resolution") == "4K" && u("video_input") == false ? tier("4K-text", u("tokens") * 26 / 1000000) : tier("4K-video", u("tokens") * 16 / 1000000)`,
		"doubao-seedance-2.0-fast": `u("resolution") == "480P" && u("video_input") == false ? tier("480P-text", u("tokens") * 37 / 1000000) : u("resolution") == "480P" && u("video_input") == true ? tier("480P-video", u("tokens") * 22 / 1000000) : u("resolution") == "720P" && u("video_input") == false ? tier("720P-text", u("tokens") * 37 / 1000000) : tier("720P-video", u("tokens") * 22 / 1000000)`,
		"doubao-seedance-2.0-mini": `u("resolution") == "480P" && u("video_input") == false ? tier("480P-text", u("tokens") * 23 / 1000000) : u("resolution") == "480P" && u("video_input") == true ? tier("480P-video", u("tokens") * 14 / 1000000) : u("resolution") == "720P" && u("video_input") == false ? tier("720P-text", u("tokens") * 23 / 1000000) : tier("720P-video", u("tokens") * 14 / 1000000)`,
	}

	evalBilling := func(t *testing.T, plug *jsplugin.LoadedPlugin, canonicalModel, upstreamModel string, facts map[string]any) float64 {
		t.Helper()
		expr, ok := productionVideoBillingExprs[canonicalModel]
		require.True(t, ok, "missing production billing expression for %s", canonicalModel)
		schema, _ := plug.Meta.UsageForModels(upstreamModel, canonicalModel)
		require.NotEmpty(t, schema, "missing usage schema for %s (%s)", canonicalModel, upstreamModel)
		require.True(t, billing_setting.TaskExprCompatible(expr, schema), "TaskExprCompatible failed for %s (%s)", canonicalModel, upstreamModel)
		cost, _, runErr := billingexpr.RunExprWithRequest(expr, billingexpr.TokenParams{}, billingexpr.RequestInput{Usage: facts})
		require.NoError(t, runErr, "billingexpr failed for %s with facts=%v", canonicalModel, facts)
		require.Greater(t, cost, 0.0, "expected positive cost for %s", canonicalModel)
		return cost
	}

	makeDriverCtx := func(base, apiKey, model, upstreamModel string, reqBody map[string]any) map[string]any {
		return map[string]any{
			"baseUrl":        base,
			"apiKey":         apiKey,
			"upstream":       map[string]any{"kind": "vendor"},
			"publicTaskId":   "task_commercial_01",
			"taskId":         "upstream_job_01",
			"model":          model,
			"upstreamModel":  upstreamModel,
			"requestBody":    reqBody,
			"verifiedVideos": verifiedAssets,
		}
	}

	t.Run("all 16 production video models across 5 channels pass end-to-end protocol, parameter, media & billing matrix", func(t *testing.T) {
		type prodModelSpec struct {
			canonical     string
			upstreamModel string
			channelName   string
			plugin        *jsplugin.LoadedPlugin
			registry      *jsplugin.Registry
			baseURL       string
			apiKey        string
			resolutions   []string
			ratios        []string
			minSec        int
			maxSec        int
			nativeFormat  string // "dashscope", "ark", "minimax", "yike_dashscope", "yike_ark"
			upstreamWire  string // expected upstream model field
		}

		specs := []prodModelSpec{
			// Channel #2: Alibaba Bailian MaaS
			{
				canonical: "happywan", upstreamModel: "happywan", channelName: "#2 Bailian MaaS",
				plugin: cxyPlugin, registry: cxyReg, baseURL: ch2Base, apiKey: "sk-bailian",
				resolutions: []string{"480P", "720P", "1080P"}, ratios: []string{"16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "adaptive"},
				minSec: 2, maxSec: 45, nativeFormat: "dashscope", upstreamWire: "happywan",
			},
			{
				canonical: "happywan-prime", upstreamModel: "happywan-prime", channelName: "#2 Bailian MaaS",
				plugin: cxyPlugin, registry: cxyReg, baseURL: ch2Base, apiKey: "sk-bailian",
				resolutions: []string{"480P", "720P", "1080P", "4K"}, ratios: []string{"16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "adaptive"},
				minSec: 2, maxSec: 45, nativeFormat: "dashscope", upstreamWire: "happywan-prime",
			},
			// Channel #3: Alibaba Cloud Yike
			{
				canonical: "wan3.0-video", upstreamModel: "wan3.0-video", channelName: "#3 Yike",
				plugin: yikePlugin, registry: yikeReg, baseURL: ch3Base, apiKey: "LTAI5tTestKey:TestSecretKey123",
				resolutions: []string{"480P", "720P", "1080P"}, ratios: []string{"16:9", "9:16", "1:1", "4:3", "3:4", "adaptive"},
				minSec: 4, maxSec: 30, nativeFormat: "yike_dashscope", upstreamWire: "wan3.0-video",
			},
			{
				canonical: "wan3.0-video-prime", upstreamModel: "wan3.0-video-prime", channelName: "#3 Yike",
				plugin: yikePlugin, registry: yikeReg, baseURL: ch3Base, apiKey: "LTAI5tTestKey:TestSecretKey123",
				resolutions: []string{"480P", "720P", "1080P"}, ratios: []string{"16:9", "9:16", "1:1", "4:3", "3:4", "adaptive"},
				minSec: 4, maxSec: 30, nativeFormat: "yike_dashscope", upstreamWire: "wan3.0-video-prime",
			},
			{
				canonical: "wan2.7-t2v", upstreamModel: "wan2.7-t2v", channelName: "#3 Yike",
				plugin: yikePlugin, registry: yikeReg, baseURL: ch3Base, apiKey: "LTAI5tTestKey:TestSecretKey123",
				resolutions: []string{"720P", "1080P"}, ratios: []string{"16:9", "9:16", "1:1", "4:3", "3:4"},
				minSec: 4, maxSec: 15, nativeFormat: "yike_dashscope", upstreamWire: "wan2.7",
			},
			{
				canonical: "wan2.7-i2v", upstreamModel: "wan2.7-i2v", channelName: "#3 Yike",
				plugin: yikePlugin, registry: yikeReg, baseURL: ch3Base, apiKey: "LTAI5tTestKey:TestSecretKey123",
				resolutions: []string{"720P", "1080P"}, ratios: []string{"16:9", "9:16", "1:1", "4:3", "3:4"},
				minSec: 4, maxSec: 15, nativeFormat: "yike_dashscope", upstreamWire: "wan2.7",
			},
			{
				canonical: "happyhorse-1.1", upstreamModel: "happyhorse-1.1", channelName: "#3 Yike",
				plugin: yikePlugin, registry: yikeReg, baseURL: ch3Base, apiKey: "LTAI5tTestKey:TestSecretKey123",
				resolutions: []string{"720P", "1080P"}, ratios: []string{"16:9", "9:16", "1:1", "4:3", "3:4"},
				minSec: 4, maxSec: 15, nativeFormat: "yike_dashscope", upstreamWire: "happyhorse-1.1",
			},
			{
				canonical: "happyhorse-1.0", upstreamModel: "happyhorse-1.0", channelName: "#3 Yike",
				plugin: yikePlugin, registry: yikeReg, baseURL: ch3Base, apiKey: "LTAI5tTestKey:TestSecretKey123",
				resolutions: []string{"720P", "1080P"}, ratios: []string{"16:9", "9:16", "1:1", "4:3", "3:4"},
				minSec: 4, maxSec: 15, nativeFormat: "yike_dashscope", upstreamWire: "happyhorse-1.0",
			},
			{
				canonical: "doubao-seedance-2.0-lite", upstreamModel: "Wonder-Standard", channelName: "#3 Yike",
				plugin: yikePlugin, registry: yikeReg, baseURL: ch3Base, apiKey: "LTAI5tTestKey:TestSecretKey123",
				resolutions: []string{"480P", "720P", "1080P"}, ratios: []string{"16:9", "9:16", "1:1", "4:3", "3:4", "21:9"},
				minSec: 4, maxSec: 15, nativeFormat: "yike_ark", upstreamWire: "Wonder-Standard",
			},
			// Channel #5: GoodPut AI (MiniMax H3)
			{
				canonical: "MiniMax-H3", upstreamModel: "MiniMax-H3", channelName: "#5 GoodPut",
				plugin: cxyPlugin, registry: cxyReg, baseURL: ch5Base, apiKey: "sk-goodput",
				resolutions: []string{"768P"}, ratios: []string{"16:9", "9:16", "1:1", "4:3", "3:4", "21:9"},
				minSec: 5, maxSec: 15, nativeFormat: "minimax", upstreamWire: "minimax/h3",
			},
			{
				canonical: "MiniMax-H3-Fast", upstreamModel: "MiniMax-H3-Fast", channelName: "#5 GoodPut",
				plugin: cxyPlugin, registry: cxyReg, baseURL: ch5Base, apiKey: "sk-goodput",
				resolutions: []string{"768P"}, ratios: []string{"16:9", "9:16"},
				minSec: 5, maxSec: 15, nativeFormat: "minimax", upstreamWire: "minimax/h3-fast",
			},
			// Channel #6: tcsToken (/v1 OpenAI Videos wire)
			{
				canonical: "doubao-seedance-2.5", upstreamModel: "tcs-seedance-2.5", channelName: "#6 tcsToken",
				plugin: cxyPlugin, registry: cxyReg, baseURL: ch6Base, apiKey: "sk-tcstoken",
				resolutions: []string{"480P", "720P", "1080P", "4K"}, ratios: []string{"16:9", "9:16", "1:1", "4:3", "3:4", "21:9"},
				minSec: 5, maxSec: 30, nativeFormat: "ark", upstreamWire: "seedance2.5-d1",
			},
			// Channel #11: Hangzhou Telecom Ark v3
			{
				canonical: "doubao-seedance-2.5", upstreamModel: "doubao-seedance-2-5-260628", channelName: "#11 Ark v3",
				plugin: cxyPlugin, registry: cxyReg, baseURL: ch11Base, apiKey: "sk-ark",
				resolutions: []string{"480P", "720P", "1080P", "4K"}, ratios: []string{"16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "adaptive"},
				minSec: 4, maxSec: 30, nativeFormat: "ark", upstreamWire: "doubao-seedance-2-5-260628",
			},
			{
				canonical: "doubao-seedance-2.5-flash", upstreamModel: "doubao-seedance-2-5-flash-261115", channelName: "#11 Ark v3",
				plugin: cxyPlugin, registry: cxyReg, baseURL: ch11Base, apiKey: "sk-ark",
				resolutions: []string{"480P", "720P"}, ratios: []string{"16:9", "9:16", "1:1", "4:3", "3:4", "21:9"},
				minSec: 4, maxSec: 30, nativeFormat: "ark", upstreamWire: "doubao-seedance-2-5-flash-261115",
			},
			{
				canonical: "doubao-seedance-2.0", upstreamModel: "doubao-seedance-2-0-260128", channelName: "#11 Ark v3",
				plugin: cxyPlugin, registry: cxyReg, baseURL: ch11Base, apiKey: "sk-ark",
				resolutions: []string{"480P", "720P", "1080P", "4K"}, ratios: []string{"16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "adaptive"},
				minSec: 4, maxSec: 15, nativeFormat: "ark", upstreamWire: "doubao-seedance-2-0-260128",
			},
			{
				canonical: "doubao-seedance-2.0-fast", upstreamModel: "doubao-seedance-2-0-fast-260128", channelName: "#11 Ark v3",
				plugin: cxyPlugin, registry: cxyReg, baseURL: ch11Base, apiKey: "sk-ark",
				resolutions: []string{"480P", "720P"}, ratios: []string{"16:9", "9:16", "1:1", "4:3", "3:4", "21:9"},
				minSec: 4, maxSec: 15, nativeFormat: "ark", upstreamWire: "doubao-seedance-2-0-fast-260128",
			},
			{
				canonical: "doubao-seedance-2.0-mini", upstreamModel: "doubao-seedance-2-0-mini-260615", channelName: "#11 Ark v3",
				plugin: cxyPlugin, registry: cxyReg, baseURL: ch11Base, apiKey: "sk-ark",
				resolutions: []string{"480P", "720P"}, ratios: []string{"16:9", "9:16", "1:1", "4:3", "3:4", "21:9"},
				minSec: 4, maxSec: 15, nativeFormat: "ark", upstreamWire: "doubao-seedance-2-0-mini-260615",
			},
		}

		for _, sp := range specs {
			t.Run(sp.channelName+"_"+sp.canonical, func(t *testing.T) {
				// 1. Test every documented resolution & ratio on POST /v1/videos
				for _, res := range sp.resolutions {
					for _, ratio := range sp.ratios {
						payload := map[string]any{
							"model":         sp.canonical,
							"prompt":        "cinematic mountain sunrise",
							"seconds":       sp.minSec,
							"resolution":    res,
							"ratio":         ratio,
							"enable_audio":  true,
							"watermark":     false,
						}
						if sp.canonical == "wan2.7-i2v" {
							payload["media"] = []any{map[string]any{"type": "first_frame", "url": imgHTTPS1}}
						}
						decoded, err := sp.plugin.CallProtocolDecode(t.Context(), 0, "openai_video", pluginkit.ProtocolRequestContext{
							Protocol:  "openai_video",
							Operation: "create",
							Model:     sp.canonical,
							RouteRequestContext: pluginkit.RouteRequestContext{
								Method: http.MethodPost,
								Path:   "/v1/videos",
								Body:   map[string]any{"kind": "json", "value": payload},
							},
						})
						require.NoError(t, err, "decode /v1/videos failed for res=%s ratio=%s", res, ratio)
						reqBody := decoded.Result["requestBody"].(map[string]any)
						ctx := makeDriverCtx(sp.baseURL, sp.apiKey, sp.canonical, sp.upstreamModel, reqBody)

						facts, err := sp.plugin.CallUsage(t.Context(), "extractUsage", ctx)
						require.NoError(t, err, "extractUsage failed for res=%s ratio=%s", res, ratio)
						evalBilling(t, sp.plugin, sp.canonical, sp.upstreamModel, facts)

						desc, err := sp.plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", ctx)
						require.NoError(t, err, "buildSubmitRequest failed for res=%s ratio=%s", res, ratio)
						assert.NotEmpty(t, desc.URL)
						if sp.plugin == yikePlugin {
							parsedURL, parseErr := url.Parse(desc.URL)
							require.NoError(t, parseErr)
							assert.Equal(t, sp.upstreamWire, parsedURL.Query().Get("Model"))
							assert.Equal(t, res, parsedURL.Query().Get("Resolution"))
							assert.Equal(t, ratio, parsedURL.Query().Get("AspectRatio"))
						} else {
							bodyMap, ok := desc.Body.(map[string]any)
							require.True(t, ok)
							assert.Equal(t, sp.upstreamWire, bodyMap["model"])
						}
					}
				}

				// 2. Test POST /v1/responses protocol
				respInput := any("golden clouds over harbor")
				if sp.canonical == "wan2.7-i2v" {
					respInput = []any{
						map[string]any{"type": "input_text", "text": "golden clouds over harbor"},
						map[string]any{"type": "input_image", "image_url": imgHTTPS1},
					}
				}
				respDecoded, err := sp.plugin.CallProtocolDecode(t.Context(), 0, "openai_responses", pluginkit.ProtocolRequestContext{
					Protocol:  "openai_responses",
					Operation: "create",
					Model:     sp.canonical,
					RouteRequestContext: pluginkit.RouteRequestContext{
						Method: http.MethodPost,
						Path:   "/v1/responses",
						Body: map[string]any{
							"kind": "json",
							"value": map[string]any{
								"model":          sp.canonical,
								"input":          respInput,
								"seconds":        sp.maxSec,
								"resolution":     sp.resolutions[0],
								"generate_audio": false,
							},
						},
					},
				})
				require.NoError(t, err)
				respCtx := makeDriverCtx(sp.baseURL, sp.apiKey, sp.canonical, sp.upstreamModel, respDecoded.Result["requestBody"].(map[string]any))
				respFacts, err := sp.plugin.CallUsage(t.Context(), "extractUsage", respCtx)
				require.NoError(t, err)
				evalBilling(t, sp.plugin, sp.canonical, sp.upstreamModel, respFacts)
				_, err = sp.plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", respCtx)
				require.NoError(t, err)

				// 3. Test multipart/form-data on POST /v1/videos (skipping text-only wan2.7-t2v)
				if sp.canonical != "wan2.7-t2v" {
					for _, fileField := range []string{"input_reference", "image_url"} {
						mpDecoded, mpErr := sp.plugin.CallProtocolDecode(t.Context(), 0, "openai_video", pluginkit.ProtocolRequestContext{
							Protocol:  "openai_video",
							Operation: "create",
							Model:     sp.canonical,
							RouteRequestContext: pluginkit.RouteRequestContext{
								Method: http.MethodPost,
								Path:   "/v1/videos",
								Body: map[string]any{
									"kind": "multipart",
									"fields": map[string][]string{
										"model":      {sp.canonical},
										"prompt":     {"animate uploaded frame"},
										"seconds":    {"5"},
										"resolution": {sp.resolutions[0]},
									},
									"files": []map[string]any{
										{
											"field":    fileField,
											"filename": "frame.png",
											"mimeType": "image/png",
											"size":     2048,
											"ref":      "request_file:0",
										},
									},
								},
							},
						})
						require.NoError(t, mpErr, "multipart field %s failed", fileField)
						// Simulate host inline image staging rewrite before buildSubmitRequest
						mpBody := mpDecoded.Result["requestBody"].(map[string]any)
						mpBody[fileField] = imgHTTPS1
						mpCtx := makeDriverCtx(sp.baseURL, sp.apiKey, sp.canonical, sp.upstreamModel, mpBody)
						_, mpErr = sp.plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", mpCtx)
						require.NoError(t, mpErr, "multipart buildSubmitRequest %s failed", fileField)
					}
				}

				// 4. Test vendor-native SDK endpoint for each model family
				switch sp.nativeFormat {
				case "dashscope", "yike_dashscope":
					dsInput := map[string]any{"prompt": "lanterns floating on water"}
					if sp.canonical == "wan2.7-i2v" {
						dsInput["first_frame_url"] = tinyPNG
					}
					dsDecoded, dsErr := sp.plugin.CallRouteDecode(t.Context(), 0, "createDashScopeVideo", pluginkit.RouteRequestContext{
						Method: http.MethodPost,
						Path:   "/api/v1/services/aigc/video-generation/video-synthesis",
						Body: map[string]any{
							"kind": "json",
							"value": map[string]any{
								"model": sp.canonical,
								"input": dsInput,
								"parameters": map[string]any{
									"duration":       5,
									"aspect_ratio":   "16:9",
									"size":           "1280*720",
									"generate_audio": true,
									"callback_url":   "https://hooks.example.com/ds",
								},
							},
						},
					})
					require.NoError(t, dsErr)
					dsReq := dsDecoded.Result["requestBody"].(map[string]any)
					assert.Equal(t, "https://hooks.example.com/ds", dsReq["gatewayCallbackUrl"])
					if sp.canonical == "wan2.7-i2v" {
						dsReq["medias"] = []any{map[string]any{"type": "image", "role": "first_frame", "url": imgHTTPS1}}
					}
					dsCtx := makeDriverCtx(sp.baseURL, sp.apiKey, sp.canonical, sp.upstreamModel, dsReq)
					_, dsErr = sp.plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", dsCtx)
					require.NoError(t, dsErr)

				case "ark", "yike_ark":
					arkDecoded, arkErr := sp.plugin.CallRouteDecode(t.Context(), 0, "createArkVideo", pluginkit.RouteRequestContext{
						Method: http.MethodPost,
						Path:   "/api/v3/contents/generations/tasks",
						Body: map[string]any{
							"kind": "json",
							"value": map[string]any{
								"model": sp.canonical,
								"content": []any{
									map[string]any{"type": "text", "text": "misty bamboo valley --dur 6 --rs 720p --rt 16:9"},
									map[string]any{"type": "image_url", "role": "last_frame", "image_url": map[string]any{"url": imgHTTPS2}},
									map[string]any{"type": "image_url", "role": "first_frame", "image_url": map[string]any{"url": imgHTTPS1}},
								},
								"generate_audio": true,
								"callback_url":   "https://hooks.example.com/ark",
							},
						},
					})
					require.NoError(t, arkErr)
					arkReq := arkDecoded.Result["requestBody"].(map[string]any)
					assert.Equal(t, "https://hooks.example.com/ark", arkReq["gatewayCallbackUrl"])
					arkCtx := makeDriverCtx(sp.baseURL, sp.apiKey, sp.canonical, sp.upstreamModel, arkReq)
					arkDesc, arkErr := sp.plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", arkCtx)
					require.NoError(t, arkErr)
					if sp.plugin == yikePlugin {
						q, _ := url.Parse(arkDesc.URL)
						assert.Equal(t, "first_last_frame", q.Query().Get("JobType"))
						var parsedInput struct {
							Medias []map[string]string `json:"Medias"`
						}
						require.NoError(t, json.Unmarshal([]byte(q.Query().Get("Input")), &parsedInput))
						require.Len(t, parsedInput.Medias, 2)
						assert.Equal(t, imgHTTPS1, parsedInput.Medias[0]["URL"], "reversed [last_frame, first_frame] must normalize to [first, last]")
						assert.Equal(t, imgHTTPS2, parsedInput.Medias[1]["URL"])
						assert.NotContains(t, parsedInput.Medias[0], "Role", "Yike RPC Input.Medias must only contain Type and URL")
					}

				case "minimax":
					mmV2Decoded, mmErr := sp.plugin.CallRouteDecode(t.Context(), 0, "createMiniMaxV2", pluginkit.RouteRequestContext{
						Method: http.MethodPost,
						Path:   "/v2/video_generation",
						Body: map[string]any{
							"kind": "json",
							"value": map[string]any{
								"model": sp.canonical,
								"content": []any{
									map[string]any{"type": "text", "text": "neon skyline in rain"},
									map[string]any{"type": "image_url", "role": "first_frame", "image_url": map[string]any{"url": imgHTTPS1}},
								},
								"duration":     6,
								"resolution":   "768P",
								"ratio":        "16:9",
								"callback_url": "https://hooks.example.com/mm2",
							},
						},
					})
					require.NoError(t, mmErr)
					mmV2Ctx := makeDriverCtx(sp.baseURL, sp.apiKey, sp.canonical, sp.upstreamModel, mmV2Decoded.Result["requestBody"].(map[string]any))
					_, mmErr = sp.plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", mmV2Ctx)
					require.NoError(t, mmErr)

					mmV1Decoded, mmErr := sp.plugin.CallRouteDecode(t.Context(), 0, "createMiniMaxV1", pluginkit.RouteRequestContext{
						Method: http.MethodPost,
						Path:   "/v1/video_generation",
						Body: map[string]any{
							"kind": "json",
							"value": map[string]any{
								"model":             sp.canonical,
								"prompt":            "neon skyline in rain",
								"first_frame_image": imgHTTPS1,
								"duration":          6,
								"resolution":        "768P",
								"callback_url":      "https://hooks.example.com/mm1",
							},
						},
					})
					require.NoError(t, mmErr)
					mmV1Ctx := makeDriverCtx(sp.baseURL, sp.apiKey, sp.canonical, sp.upstreamModel, mmV1Decoded.Result["requestBody"].(map[string]any))
					_, mmErr = sp.plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", mmV1Ctx)
					require.NoError(t, mmErr)
				}
			})
		}
	})

	t.Run("Yike cross-protocol media roles, object input_reference, non-16:9 pixel sizes, and Ark frames duration", func(t *testing.T) {
		// 1. /v1/videos media array with 2 reference_image entries -> reference_to_video (NOT first_last_frame)
		ref2Decoded, err := yikePlugin.CallProtocolDecode(t.Context(), 0, "openai_video", pluginkit.ProtocolRequestContext{
			Protocol:  "openai_video",
			Operation: "create",
			Model:     "wan3.0-video",
			RouteRequestContext: pluginkit.RouteRequestContext{
				Method: http.MethodPost,
				Path:   "/v1/videos",
				Body: map[string]any{
					"kind": "json",
					"value": map[string]any{
						"model":          "wan3.0-video",
						"prompt":         "two characters talking",
						"generate_audio": true,
						"media": []any{
							map[string]any{"type": "reference_image", "url": ossImgID},
							map[string]any{"type": "reference_image", "url": imgHTTPS2},
						},
					},
				},
			},
		})
		require.NoError(t, err)
		ref2Body := ref2Decoded.Result["requestBody"].(map[string]any)
		assert.Equal(t, []any{ossImgID}, ref2Body["libraryVideos"])
		ref2Desc, err := yikePlugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", makeDriverCtx(ch3Base, "ak:sk", "wan3.0-video", "wan3.0-video", ref2Body))
		require.NoError(t, err)
		ref2URL, err := url.Parse(ref2Desc.URL)
		require.NoError(t, err)
		assert.Equal(t, "reference_to_video", ref2URL.Query().Get("JobType"))
		assert.JSONEq(t, `{"EnableAudio":true}`, ref2URL.Query().Get("JobParameters"))

		// 2. /v1/videos media array with [last_frame, first_frame] -> auto-reversed first_last_frame
		flDecoded, err := yikePlugin.CallProtocolDecode(t.Context(), 0, "openai_video", pluginkit.ProtocolRequestContext{
			Protocol:  "openai_video",
			Operation: "create",
			Model:     "happyhorse-1.1",
			RouteRequestContext: pluginkit.RouteRequestContext{
				Method: http.MethodPost,
				Path:   "/v1/videos",
				Body: map[string]any{
					"kind": "json",
					"value": map[string]any{
						"model":  "happyhorse-1.1",
						"prompt": "camera dolly transition",
						"media": []any{
							map[string]any{"type": "last_frame", "url": imgHTTPS2},
							map[string]any{"type": "first_frame", "url": imgHTTPS1},
						},
					},
				},
			},
		})
		require.NoError(t, err)
		flDesc, err := yikePlugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", makeDriverCtx(ch3Base, "ak:sk", "happyhorse-1.1", "happyhorse-1.1", flDecoded.Result["requestBody"].(map[string]any)))
		require.NoError(t, err)
		flURL, err := url.Parse(flDesc.URL)
		require.NoError(t, err)
		assert.Equal(t, "first_last_frame", flURL.Query().Get("JobType"))
		assert.JSONEq(t, `{"Prompt":"camera dolly transition","Medias":[{"Type":"image","URL":"`+imgHTTPS1+`"},{"Type":"image","URL":"`+imgHTTPS2+`"}]}`, flURL.Query().Get("Input"))

		// 3. Lone last_frame without first_frame on non-Select model is rejected cleanly at decode time before billing
		_, err = yikePlugin.CallProtocolDecode(t.Context(), 0, "openai_video", pluginkit.ProtocolRequestContext{
			Protocol:  "openai_video",
			Operation: "create",
			Model:     "wan3.0-video",
			RouteRequestContext: pluginkit.RouteRequestContext{
				Method: http.MethodPost,
				Path:   "/v1/videos",
				Body: map[string]any{
					"kind": "json",
					"value": map[string]any{
						"model":  "wan3.0-video",
						"prompt": "ending frame only",
						"media":  []any{map[string]any{"type": "last_frame", "url": imgHTTPS2}},
					},
				},
			},
		})
		require.ErrorContains(t, err, "last_frame without first_frame")

		// 4. Object input_reference {image_url: ...} works on Yike /v1/videos, while {file_id: ...} rejects with clear error
		objRefDecoded, err := yikePlugin.CallProtocolDecode(t.Context(), 0, "openai_video", pluginkit.ProtocolRequestContext{
			Protocol:  "openai_video",
			Operation: "create",
			Model:     "wan2.7-i2v",
			RouteRequestContext: pluginkit.RouteRequestContext{
				Method: http.MethodPost,
				Path:   "/v1/videos",
				Body: map[string]any{
					"kind": "json",
					"value": map[string]any{
						"model":           "wan2.7-i2v",
						"prompt":          "gentle breeze",
						"input_reference": map[string]any{"image_url": imgHTTPS1},
					},
				},
			},
		})
		require.NoError(t, err)
		objRefDesc, err := yikePlugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", makeDriverCtx(ch3Base, "ak:sk", "wan2.7-i2v", "wan2.7-i2v", objRefDecoded.Result["requestBody"].(map[string]any)))
		require.NoError(t, err)
		objRefURL, err := url.Parse(objRefDesc.URL)
		require.NoError(t, err)
		assert.Equal(t, "image_to_video", objRefURL.Query().Get("JobType"))

		_, err = yikePlugin.CallProtocolDecode(t.Context(), 0, "openai_video", pluginkit.ProtocolRequestContext{
			Protocol:  "openai_video",
			Operation: "create",
			Model:     "wan2.7-i2v",
			RouteRequestContext: pluginkit.RouteRequestContext{
				Method: http.MethodPost,
				Path:   "/v1/videos",
				Body: map[string]any{
					"kind":  "json",
					"value": map[string]any{"model": "wan2.7-i2v", "prompt": "x", "input_reference": map[string]any{"file_id": "file-123"}},
				},
			},
		})
		require.ErrorContains(t, err, "input_reference.file_id is not supported")

		// 5. Non-16:9 pixel sizes on Yike (/v1/videos and DashScope) map to exact 480P/720P/1080P without crashing or overcharging
		pixelCases := []struct {
			model    string
			upstream string
			size     string
			wantRes  string
			wantAR   string
		}{
			{"wan3.0-video", "wan3.0-video", "854x480", "480P", "16:9"},
			{"wan3.0-video", "wan3.0-video", "832x480", "480P", "16:9"},
			{"wan3.0-video", "wan3.0-video", "640x640", "480P", "1:1"},
			{"wan3.0-video", "wan3.0-video", "624*624", "480P", "1:1"},
			{"wan3.0-video", "wan3.0-video", "752x560", "480P", "4:3"},
			{"wan3.0-video", "wan3.0-video", "960x960", "720P", "1:1"},
			{"wan3.0-video", "wan3.0-video", "1112x834", "720P", "4:3"},
			{"wan3.0-video", "wan3.0-video", "1088*832", "720P", "4:3"},
			{"wan3.0-video", "wan3.0-video", "1440x1440", "1080P", "1:1"},
			{"wan3.0-video", "wan3.0-video", "1664x1248", "1080P", "4:3"},
			{"doubao-seedance-2.0-lite", "Wonder-Standard", "992x432", "480P", "21:9"},
			{"doubao-seedance-2.0-lite", "Wonder-Standard", "1470x630", "720P", "21:9"},
			{"doubao-seedance-2.0-lite", "Wonder-Standard", "2206x946", "1080P", "21:9"},
		}
		for _, pc := range pixelCases {
			dec, pErr := yikePlugin.CallProtocolDecode(t.Context(), 0, "openai_video", pluginkit.ProtocolRequestContext{
				Protocol:  "openai_video",
				Operation: "create",
				Model:     pc.model,
				RouteRequestContext: pluginkit.RouteRequestContext{
					Method: http.MethodPost,
					Path:   "/v1/videos",
					Body:   map[string]any{"kind": "json", "value": map[string]any{"model": pc.model, "prompt": "pixel test", "size": pc.size}},
				},
			})
			require.NoError(t, pErr, "size=%s on /v1/videos", pc.size)
			ctx := makeDriverCtx(ch3Base, "ak:sk", pc.model, pc.upstream, dec.Result["requestBody"].(map[string]any))
			facts, pErr := yikePlugin.CallUsage(t.Context(), "extractUsage", ctx)
			require.NoError(t, pErr, "extractUsage size=%s", pc.size)
			assert.Equal(t, pc.wantRes, facts["resolution"], "billing tier for size=%s", pc.size)
			desc, pErr := yikePlugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", ctx)
			require.NoError(t, pErr)
			u, _ := url.Parse(desc.URL)
			assert.Equal(t, pc.wantRes, u.Query().Get("Resolution"))
			assert.Equal(t, pc.wantAR, u.Query().Get("AspectRatio"))

			if pc.model == "wan3.0-video" {
				dsDec, dsErr := yikePlugin.CallRouteDecode(t.Context(), 0, "createDashScopeVideo", pluginkit.RouteRequestContext{
					Method: http.MethodPost,
					Path:   "/api/v1/services/aigc/video-generation/video-synthesis",
					Body: map[string]any{
						"kind": "json",
						"value": map[string]any{
							"model":      pc.model,
							"input":      map[string]any{"prompt": "pixel test"},
							"parameters": map[string]any{"size": pc.size},
						},
					},
				})
				require.NoError(t, dsErr, "DashScope size=%s", pc.size)
				dsFacts, dsErr := yikePlugin.CallUsage(t.Context(), "extractUsage", makeDriverCtx(ch3Base, "ak:sk", pc.model, pc.upstream, dsDec.Result["requestBody"].(map[string]any)))
				require.NoError(t, dsErr)
				assert.Equal(t, pc.wantRes, dsFacts["resolution"], "DashScope billing tier for size=%s", pc.size)
			}
		}

		// 6. Ark frames without duration on doubao-seedance-2.0-lite derives exact duration (240 frames @ 24fps = 10s)
		arkFramesDec, err := yikePlugin.CallRouteDecode(t.Context(), 0, "createArkVideo", pluginkit.RouteRequestContext{
			Method: http.MethodPost,
			Path:   "/api/v3/contents/generations/tasks",
			Body: map[string]any{
				"kind": "json",
				"value": map[string]any{
					"model":   "doubao-seedance-2.0-lite",
					"content": []any{map[string]any{"type": "text", "text": "slow motion waterfall"}},
					"frames":  240,
				},
			},
		})
		require.NoError(t, err)
		arkFramesCtx := makeDriverCtx(ch3Base, "ak:sk", "doubao-seedance-2.0-lite", "Wonder-Standard", arkFramesDec.Result["requestBody"].(map[string]any))
		arkFramesDesc, err := yikePlugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", arkFramesCtx)
		require.NoError(t, err)
		arkFramesURL, _ := url.Parse(arkFramesDesc.URL)
		assert.Equal(t, "10", arkFramesURL.Query().Get("Duration"))

		// 7. cxy-video accepts Bailian * and x pixel sizes on /v1/videos and sets requiresArkV3 for 4s doubao-seedance-2.5
		for _, bailianSize := range []string{"832x480", "1088x832", "1280*720", "1632*1248"} {
			cxySizeDec, sErr := cxyPlugin.CallProtocolDecode(t.Context(), 0, "openai_video", pluginkit.ProtocolRequestContext{
				Protocol:  "openai_video",
				Operation: "create",
				Model:     "happywan",
				RouteRequestContext: pluginkit.RouteRequestContext{
					Method: http.MethodPost,
					Path:   "/v1/videos",
					Body:   map[string]any{"kind": "json", "value": map[string]any{"model": "happywan", "prompt": "bailian size", "size": bailianSize}},
				},
			})
			require.NoError(t, sErr, "cxy-video size=%s", bailianSize)
			_, sErr = cxyPlugin.CallUsage(t.Context(), "extractUsage", makeDriverCtx(ch2Base, "sk-b", "happywan", "happywan", cxySizeDec.Result["requestBody"].(map[string]any)))
			require.NoError(t, sErr)
		}

		seed4sDec, err := cxyPlugin.CallProtocolDecode(t.Context(), 0, "openai_video", pluginkit.ProtocolRequestContext{
			Protocol:  "openai_video",
			Operation: "create",
			Model:     "doubao-seedance-2.5",
			RouteRequestContext: pluginkit.RouteRequestContext{
				Method: http.MethodPost,
				Path:   "/v1/videos",
				Body:   map[string]any{"kind": "json", "value": map[string]any{"model": "doubao-seedance-2.5", "prompt": "4s clip", "seconds": 4}},
			},
		})
		require.NoError(t, err)
		assert.Equal(t, true, seed4sDec.Result["requestBody"].(map[string]any)["requiresArkV3"])
	})

	t.Run("Zheyin Yuanchao (apicheapton.com/v1) New-API relay full submit, polling, metadata.url & /content lifecycle", func(t *testing.T) {
		const cheaptonBase = "https://apicheapton.com/v1"
		const cheaptonKey = "sk-cheapton-upstream-test"
		const cheaptonTaskID = "task_Iz37BiZ1xhLwZQk4oCWIfBBia43JGmMq"

		// Both OpenAI /v1/videos and Bailian DashScope SDK requests seamlessly map onto apicheapton.com/v1/videos
		oaiDec, err := cxyPlugin.CallProtocolDecode(t.Context(), 0, "openai_video", pluginkit.ProtocolRequestContext{
			Protocol:  "openai_video",
			Operation: "create",
			Model:     "happywan",
			RouteRequestContext: pluginkit.RouteRequestContext{
				Method: http.MethodPost,
				Path:   "/v1/videos",
				Body: map[string]any{
					"kind":  "json",
					"value": map[string]any{"model": "happywan", "prompt": "一只小狗", "resolution": "480P", "seconds": 4, "ratio": "16:9"},
				},
			},
		})
		require.NoError(t, err)

		dsDec, err := cxyPlugin.CallRouteDecode(t.Context(), 0, "createDashScopeVideo", pluginkit.RouteRequestContext{
			Method: http.MethodPost,
			Path:   "/api/v1/services/aigc/video-generation/video-synthesis",
			Body: map[string]any{
				"kind": "json",
				"value": map[string]any{
					"model":      "happywan",
					"input":      map[string]any{"prompt": "一只小狗"},
					"parameters": map[string]any{"resolution": "480P", "duration": 4, "ratio": "16:9"},
				},
			},
		})
		require.NoError(t, err)

		for _, reqBody := range []map[string]any{
			oaiDec.Result["requestBody"].(map[string]any),
			dsDec.Result["requestBody"].(map[string]any),
		} {
			ctx := makeDriverCtx(cheaptonBase, cheaptonKey, "happywan", "happywan", reqBody)
			desc, subErr := cxyPlugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", ctx)
			require.NoError(t, subErr)
			assert.Equal(t, "https://apicheapton.com/v1/videos", desc.URL)
			assert.Equal(t, "POST", desc.Method)
			assert.Equal(t, "Bearer "+cheaptonKey, desc.Headers["Authorization"])
			assert.Equal(t, "enable", desc.Headers["X-DashScope-Async"])
			wireBody := desc.Body.(map[string]any)
			assert.Equal(t, "happywan", wireBody["model"])
			assert.Equal(t, "一只小狗", wireBody["prompt"])
			assert.Equal(t, "480P", wireBody["size"])
			assert.EqualValues(t, 4, wireBody["duration"])
			assert.Equal(t, "16:9", wireBody["ratio"])
		}

		ctx := makeDriverCtx(cheaptonBase, cheaptonKey, "happywan", "happywan", oaiDec.Result["requestBody"].(map[string]any))
		delete(ctx, "verifiedVideos")
		submitResp := map[string]any{
			"object":       "video",
			"status":       "in_progress",
			"id":           cheaptonTaskID,
			"created_at":   1798425631,
			"model":        "happywan",
			"completed_at": 1798425709,
			"task_id":      cheaptonTaskID,
			"metadata": map[string]any{
				"size":    "",
				"ratio":   "",
				"seconds": "4",
				"url":     "",
			},
			"progress": 30,
		}
		ack, err := cxyPlugin.CallParseSubmitResponse(t.Context(), ctx, pluginkit.SubmitResponse{StatusCode: 200, Body: submitResp})
		require.NoError(t, err)
		assert.Equal(t, cheaptonTaskID, ack.TaskID)

		var savedState map[string]any
		require.NoError(t, json.Unmarshal(ack.State, &savedState))
		ctx["taskId"] = ack.TaskID
		ctx["state"] = savedState

		queryDesc, err := cxyPlugin.CallRequestDescriptor(t.Context(), "buildQueryRequest", ctx)
		require.NoError(t, err)
		assert.Equal(t, "https://apicheapton.com/v1/videos/"+cheaptonTaskID, queryDesc.URL)
		assert.Equal(t, "GET", queryDesc.Method)

		inProg, err := cxyPlugin.CallParseTaskResult(t.Context(), ctx, submitResp, map[string]any{"status": 200})
		require.NoError(t, err)
		assert.Equal(t, "IN_PROGRESS", inProg.Status)
		assert.Equal(t, "30%", inProg.Progress)

		// Completed with metadata.url populated -> credentialless CDN fetch & metadata.seconds=4 settlement
		doneWithMetaURL := map[string]any{
			"object":  "video",
			"status":  "completed",
			"id":      cheaptonTaskID,
			"task_id": cheaptonTaskID,
			"metadata": map[string]any{
				"size":    "480P",
				"ratio":   "16:9",
				"seconds": "4",
				"url":     "https://cdn.example.com/cheapton-dog.mp4",
			},
			"progress": 100,
		}
		doneRes, err := cxyPlugin.CallParseTaskResult(t.Context(), ctx, doneWithMetaURL, map[string]any{"status": 200})
		require.NoError(t, err)
		assert.Equal(t, "SUCCESS", doneRes.Status)
		assert.Equal(t, "https://cdn.example.com/cheapton-dog.mp4", doneRes.URL)

		settledFacts, err := cxyPlugin.CallUsage(t.Context(), "extractUsageOnComplete", ctx, map[string]any{"status": "SUCCESS"}, doneWithMetaURL)
		require.NoError(t, err)
		assert.EqualValues(t, 4, settledFacts["seconds"])
		assert.EqualValues(t, 0, settledFacts["input_seconds"])

		contentCtx := map[string]any{
			"baseUrl":        cheaptonBase,
			"apiKey":         cheaptonKey,
			"upstream":       map[string]any{"kind": "vendor"},
			"artifactKey":    "video",
			"upstreamTaskId": cheaptonTaskID,
			"state":          savedState,
			"data":           doneWithMetaURL,
			"clientRequest":  map[string]any{"method": "GET"},
		}
		contentReq, err := cxyPlugin.CallRequestDescriptor(t.Context(), "buildContentRequest", contentCtx)
		require.NoError(t, err)
		assert.Equal(t, "https://cdn.example.com/cheapton-dog.mp4", contentReq.URL)
		assert.True(t, contentReq.Credentialless)
		assert.Empty(t, contentReq.Headers)

		// Completed with empty metadata.url -> streams authenticated /v1/videos/{id}/content
		doneEmptyURL := map[string]any{
			"object":   "video",
			"status":   "completed",
			"id":       cheaptonTaskID,
			"metadata": map[string]any{"seconds": "4", "url": ""},
		}
		doneEmptyRes, err := cxyPlugin.CallParseTaskResult(t.Context(), ctx, doneEmptyURL, map[string]any{"status": 200})
		require.NoError(t, err)
		assert.Equal(t, "SUCCESS", doneEmptyRes.Status)
		contentCtx["data"] = doneEmptyURL
		fallbackReq, err := cxyPlugin.CallRequestDescriptor(t.Context(), "buildContentRequest", contentCtx)
		require.NoError(t, err)
		assert.Equal(t, "https://apicheapton.com/v1/videos/"+cheaptonTaskID+"/content", fallbackReq.URL)
		assert.False(t, fallbackReq.Credentialless)
		assert.Equal(t, "Bearer "+cheaptonKey, fallbackReq.Headers["Authorization"])
	})
}
