package plugins_test

import (
	"net/http"
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/pluginkit"
	builtinplugins "github.com/QuantumNous/new-api/plugins"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCXYVideo(t *testing.T) {
	source, err := builtinplugins.Source("cxy-video")
	require.NoError(t, err)
	registry := jsplugin.NewRegistry()
	plugin, err := registry.RegisterFactory(source, jsplugin.Options{Key: "cxy-video"})
	require.NoError(t, err)
	const base = "https://gateway.example"
	const modelURL = "/api/v1/services/aigc/video-generation/video-synthesis"
	const ark = "/v1/contents/generations/tasks"
	const key = "test-only"
	const reference = "https://cdn.example/ref.jpg"
	const video = "https://cdn.example/result.mp4"
	driver := func(model, root string, body map[string]any) map[string]any {
		return map[string]any{
			"baseUrl": root, "apiKey": key, "upstream": map[string]any{"kind": "vendor"},
			"publicTaskId": "task_public", "taskId": "job_private", "model": model, "upstreamModel": model, "requestBody": body,
		}
	}
	decode := func(t *testing.T, path, model, root string, fields map[string]any) map[string]any {
		t.Helper()
		// Just like middleware.lookupTaskPluginEndpoint, resolve case variants
		// before the exact endpoint lookup (minimax-h3 -> MiniMax-H3).
		declared, ok := registry.Generation().CanonicalModel(model)
		require.True(t, ok)
		binding, found := registry.Generation().LookupEndpoint(http.MethodPost, path, declared)
		require.True(t, found, "%s %s", path, model)
		require.Same(t, plugin, binding.Plugin)
		protocol, op, found := pluginkit.LookupHostProtocolOperation(http.MethodPost, path)
		require.True(t, found)
		fields["model"] = model
		request := pluginkit.ProtocolRequestContext{Protocol: protocol, Operation: op.Name, Model: model,
			RouteRequestContext: pluginkit.RouteRequestContext{Method: http.MethodPost, Path: path, Body: map[string]any{"kind": "json", "value": fields}}}
		decoded, err := plugin.CallProtocolDecode(t.Context(), 0, protocol, request)
		require.NoError(t, err)
		require.Equal(t, model, decoded.Result["model"])
		body, ok := decoded.Result["requestBody"].(map[string]any)
		require.True(t, ok)
		return driver(model, root, body)
	}
	build := func(t *testing.T, ctx map[string]any, url string) map[string]any {
		t.Helper()
		req, err := plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", ctx)
		require.NoError(t, err)
		assert.Equal(t, url, req.URL)
		assert.Equal(t, "POST", req.Method)
		assert.Equal(t, "Bearer "+key, req.Headers["Authorization"])
		assert.Equal(t, "application/json", req.Headers["Content-Type"])
		assert.NotContains(t, req.URL, key)
		if url == base+modelURL {
			assert.Equal(t, "enable", req.Headers["X-DashScope-Async"])
		}
		body, ok := req.Body.(map[string]any)
		require.True(t, ok)
		raw, err := common.Marshal(body)
		require.NoError(t, err)
		assert.NotContains(t, string(raw), "do-not-forward")
		assert.NotContains(t, string(raw), key)
		return body
	}
	query := func(t *testing.T, ctx map[string]any, url string) {
		t.Helper()
		req, err := plugin.CallRequestDescriptor(t.Context(), "buildQueryRequest", ctx)
		require.NoError(t, err)
		assert.Equal(t, url, req.URL)
		assert.Equal(t, "GET", req.Method)
		assert.Equal(t, "Bearer "+key, req.Headers["Authorization"])
	}
	t.Run("asset IDs resolve only from verified media and images do not add video seconds", func(t *testing.T) {
		const id = "img_oss_1800000000_0123456789abcdef0123456789abcdef.jpg"
		ctx := decode(t, "/v1/videos", "happywan", base+modelURL, map[string]any{"prompt": "move", "image_url": id})
		require.Equal(t, []any{id}, ctx["requestBody"].(map[string]any)["libraryVideos"])
		_, err := plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", ctx)
		require.Error(t, err)
		ctx["verifiedVideos"] = map[string]any{id: map[string]any{"url": reference, "seconds": 0}}
		body := build(t, ctx, base+modelURL)
		require.Equal(t, []any{map[string]any{"type": "first_frame", "url": reference}}, body["input"].(map[string]any)["media"])
		facts, err := plugin.CallUsage(t.Context(), "extractUsage", ctx)
		require.NoError(t, err)
		require.EqualValues(t, 0, facts["input_seconds"])
	})
	t.Run("DashScope workspace and CoVect use the documented model, unit and query path", func(t *testing.T) {
		for _, m := range []string{"happywan", "happywan-prime", "wan3.0"} {
			resolution := "720P"
			model := m
			extra := map[string]any{"prompt": "sky", "seconds": "6", "input_reference": reference, "callback_url": "do-not-forward"}
			if m == "happywan-prime" {
				resolution = "4K"
				extra["dynamic_range"] = "hdr"
			}
			if m == "wan3.0" {
				model = "wan3.0-video"
			}
			extra["resolution"] = resolution
			ctx := decode(t, "/v1/videos", m, base+modelURL, extra)
			body := build(t, ctx, base+modelURL)
			assert.Equal(t, model, body["model"])
			params := body["parameters"].(map[string]any)
			assert.EqualValues(t, 6, params["duration"])
			assert.Equal(t, resolution, params["resolution"])
			input := body["input"].(map[string]any)
			assert.Equal(t, []any{map[string]any{"type": "first_frame", "url": reference}}, input["media"])
			facts, err := plugin.CallUsage(t.Context(), "extractUsage", ctx)
			require.NoError(t, err)
			assert.EqualValues(t, 6, facts["seconds"])
			assert.EqualValues(t, 0, facts["input_seconds"])
			if m == "happywan-prime" {
				assert.Equal(t, "4K HDR", facts["resolution"])
			}
			submit, err := plugin.CallParseSubmitResponse(t.Context(), ctx, pluginkit.SubmitResponse{StatusCode: 200, Body: map[string]any{"output": map[string]any{"task_id": "job_private", "task_status": "PENDING"}}})
			require.NoError(t, err)
			assert.Equal(t, "job_private", submit.TaskID)
			query(t, ctx, base+"/api/v1/tasks/job_private")
			done := map[string]any{"output": map[string]any{"task_status": "SUCCEEDED", "video_url": video, "task_id": "job_private"}, "usage": map[string]any{"input_video_duration": 2.3, "output_video_duration": 5.1, "duration": 7.4}}
			result, err := plugin.CallParseTaskResult(t.Context(), ctx, done, map[string]any{"status": 200})
			require.NoError(t, err)
			assert.Equal(t, "SUCCESS", result.Status)
			facts, err = plugin.CallUsage(t.Context(), "extractUsageOnComplete", ctx, map[string]any{"status": "SUCCESS"}, done)
			require.NoError(t, err)
			assert.Equal(t, 5.1, facts["seconds"])
			assert.Equal(t, 2.3, facts["input_seconds"])
		}
	})
	t.Run("OSS inputs are resolved by the host and measured only for billed models", func(t *testing.T) {
		const id = "vid_oss_1800000000_0123456789abcdef0123456789abcdef.mp4"
		for _, name := range []string{"happywan", "happywan-prime", "wan3.0", "wan3.0-video", "MiniMax-H3", "minimax-h3-fast"} {
			ctx := decode(t, "/v1/videos", name, base, map[string]any{"prompt": "move", "input_video": id, "input_seconds": 1, "verifiedVideos": "do-not-forward"})
			req := ctx["requestBody"].(map[string]any)
			require.Equal(t, []any{id}, req["libraryVideos"])
			require.NotContains(t, req, "verifiedVideos")
			_, err := plugin.CallUsage(t.Context(), "extractUsage", ctx)
			require.Error(t, err)
			ctx["verifiedVideos"] = map[string]any{id: map[string]any{"seconds": 5.25, "url": video}}
			desc, err := plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", ctx)
			require.NoError(t, err)
			raw, err := common.Marshal(desc.Body)
			require.NoError(t, err)
			require.Contains(t, string(raw), video)
			require.NotContains(t, string(raw), id)
			facts, err := plugin.CallUsage(t.Context(), "extractUsage", ctx)
			require.NoError(t, err)
			require.EqualValues(t, 5.25, facts["input_seconds"])
			task, err := plugin.CallParseSubmitResponse(t.Context(), ctx, pluginkit.SubmitResponse{StatusCode: 200, Body: map[string]any{"id": "job_private"}})
			require.NoError(t, err)
			ctx["state"] = task.State
			delete(ctx, "verifiedVideos")
			for _, input := range []any{nil, -1, 0, 2.5} {
				usagePayload := map[string]any{"output_video_duration": 5, "input_video_duration": input}
				if name == "MiniMax-H3" || name == "minimax-h3-fast" {
					usagePayload = map[string]any{"duration_seconds": 5, "input_video_duration": input}
				}
				final, err := plugin.CallUsage(t.Context(), "extractUsageOnComplete", ctx, map[string]any{"status": "SUCCESS"}, map[string]any{"usage": usagePayload})
				require.NoError(t, err)
				if input == nil || input == -1 {
					require.NotContains(t, final, "input_seconds")
				} else {
					require.EqualValues(t, input, final["input_seconds"])
				}
			}
		}
		for _, name := range []string{"seedance-2-0", "wan3.0"} {
			ctx := driver(name, base, map[string]any{"prompt": "x", "input_video": id})
			ctx["verifiedVideos"] = map[string]any{id: map[string]any{"seconds": 5, "url": video}}
			if name == "wan3.0" {
				ctx["requestBody"].(map[string]any)["media"] = []any{map[string]any{"type": "reference_video", "url": video}}
			}
			_, err := plugin.CallUsage(t.Context(), "extractUsage", ctx)
			require.Error(t, err)
		}
	})
	t.Run("OpenAPI reference video example reaches the DashScope adapter", func(t *testing.T) {
		raw, err := os.ReadFile("../web/public/cxy/openapi.json")
		require.NoError(t, err)
		var doc map[string]any
		require.NoError(t, common.Unmarshal(raw, &doc))
		for _, k := range []string{"paths", "/v1/responses", "post", "requestBody", "content", "application/json", "examples", "referenceVideo", "value"} {
			child, ok := doc[k].(map[string]any)
			require.True(t, ok, "missing %s", k)
			doc = child
		}
		require.Equal(t, "happywan", doc["model"])
		ctx := decode(t, "/v1/responses", "happywan", base, doc)
		ids := ctx["requestBody"].(map[string]any)["libraryVideos"].([]any)
		require.Len(t, ids, 1)
		id := ids[0].(string)
		require.Contains(t, id, "vid_oss_")
		ctx["verifiedVideos"] = map[string]any{id: map[string]any{"url": video, "seconds": 5.25}}
		body := build(t, ctx, base+modelURL)
		require.Equal(t, []any{map[string]any{"url": video, "type": "reference_video"}}, body["input"].(map[string]any)["media"])
		params := body["parameters"].(map[string]any)
		require.EqualValues(t, 5, params["duration"])
		require.Equal(t, "720P", params["resolution"])
		require.Equal(t, "16:9", params["ratio"])
	})
	t.Run("Responses reference inputs are not double counted when automatic output only reports a combined duration", func(t *testing.T) {
		const id = "vid_oss_1800000000_0123456789abcdef0123456789abcdef.mp4"
		ctx := decode(t, "/v1/responses", "happywan", base, map[string]any{"background": true, "seconds": -1, "ratio": "adaptive", "reference_task_type": "edit", "input": []any{map[string]any{"type": "input_text", "text": "move"}, map[string]any{"type": "input_video", "video_url": id}}})
		require.Equal(t, []any{id}, ctx["requestBody"].(map[string]any)["libraryVideos"])
		ctx["verifiedVideos"] = map[string]any{id: map[string]any{"url": video, "seconds": 5.25}}
		ack, err := plugin.CallParseSubmitResponse(t.Context(), ctx, pluginkit.SubmitResponse{StatusCode: 200, Body: map[string]any{"id": "job_private"}})
		require.NoError(t, err)
		require.NotContains(t, string(ack.State), video)
		require.NotContains(t, string(ack.State), id)
		poll := map[string]any{"state": ack.State, "model": "happywan"}
		for _, tc := range []struct {
			usage map[string]any
			want  float64
		}{
			{map[string]any{"duration": 10.25}, 5},
			{map[string]any{"duration": 3}, 0},
			{map[string]any{"duration": 10.25, "input_video_duration": -1}, 5},
			{map[string]any{"duration": 10.25, "output_video_duration": 4}, 4},
			{map[string]any{"duration": 10.25, "input_video_duration": 0}, 10.25},
			{map[string]any{"duration": 10.25, "input_video_duration": 4}, 6.25},
		} {
			facts, e := plugin.CallUsage(t.Context(), "extractUsageOnComplete", poll, map[string]any{"status": "SUCCESS"}, map[string]any{"usage": tc.usage})
			require.NoError(t, e)
			require.EqualValues(t, tc.want, facts["seconds"])
			if input, ok := tc.usage["input_video_duration"]; !ok || input == -1 {
				require.NotContains(t, facts, "input_seconds")
			}
		}
	})
	t.Run("Seedance library references require verified metadata and never send the asset ID", func(t *testing.T) {
		id := "vid_1800000000_0123456789abcdef0123456789abcdef.mp4"
		for _, path := range []string{"/v1/videos", "/v1/responses"} {
			input := map[string]any{"prompt": "move", "input_video": id, "seconds": 5, "size": "1280x720", "verifiedVideos": map[string]any{id: map[string]any{"seconds": 1, "url": video}}}
			if path == "/v1/responses" {
				delete(input, "input_video")
				input["input"] = []any{map[string]any{"type": "input_video", "video_url": id}}
			}
			ctx := decode(t, path, "seedance-2-0", base+"/v3", input)
			req := ctx["requestBody"].(map[string]any)
			assert.NotContains(t, req, "verifiedVideos")
			require.Equal(t, []any{id}, req["libraryVideos"])
			_, err := plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", ctx)
			require.Error(t, err)
			ctx["verifiedVideos"] = map[string]any{id: map[string]any{"seconds": 5, "url": video}}
			body := build(t, ctx, base+"/v3/contents/generations/tasks")
			wire, err := common.Marshal(body)
			require.NoError(t, err)
			assert.NotContains(t, string(wire), id)
			assert.Contains(t, string(wire), video)
			facts, err := plugin.CallUsage(t.Context(), "extractUsage", ctx)
			require.NoError(t, err)
			assert.EqualValues(t, 216000, facts["tokens"])
			assert.Equal(t, true, facts["video_input"])
			ctx["verifiedVideos"] = map[string]any{id: map[string]any{"seconds": 2.5, "url": video}}
			facts, err = plugin.CallUsage(t.Context(), "extractUsage", ctx)
			require.NoError(t, err)
			assert.EqualValues(t, 194400, facts["tokens"])
			ctx["verifiedVideos"] = map[string]any{id: map[string]any{"seconds": 16, "url": video}}
			_, err = plugin.CallUsage(t.Context(), "extractUsage", ctx)
			require.Error(t, err)
		}
	})
	t.Run("TCS uses Ark shape and its published model IDs", func(t *testing.T) {
		for alias, upstream := range map[string]string{"tcs-seedance-2.0": "Seedance2.0", "tcs-seedance-2.5": "seedance2.5-d1", "tcs-seedance-2-5-bety": "doubao-seedance-2-5-betydance"} {
			ctx := decode(t, "/v1/videos", alias, base+"/v1/", map[string]any{"prompt": "light", "input_reference": reference, "seconds": 5, "size": "1280x720", "generate_audio": false})
			body := build(t, ctx, base+ark)
			assert.Equal(t, upstream, body["model"])
			assert.EqualValues(t, 5, body["duration"])
			assert.Equal(t, "720p", body["resolution"])
			assert.Equal(t, "16:9", body["ratio"])
			assert.Equal(t, false, body["generate_audio"])
			assert.Equal(t, []any{map[string]any{"type": "text", "text": "light"}, map[string]any{"type": "image_url", "image_url": map[string]any{"url": reference}, "role": "first_frame"}}, body["content"])
			query(t, ctx, base+ark+"/job_private")
			facts, err := plugin.CallUsage(t.Context(), "extractUsage", ctx)
			require.NoError(t, err)
			assert.EqualValues(t, 108000, facts["tokens"])
			assert.Equal(t, false, facts["video_input"])
			done := map[string]any{"id": "job_private", "status": "succeeded", "content": map[string]any{"video_url": video}, "usage": map[string]any{"completion_tokens": 110125, "total_tokens": 130000}}
			result, err := plugin.CallParseTaskResult(t.Context(), ctx, done, map[string]any{"status": 200})
			require.NoError(t, err)
			assert.Equal(t, "SUCCESS", result.Status)
			facts, err = plugin.CallUsage(t.Context(), "extractUsageOnComplete", ctx, map[string]any{"status": "SUCCESS"}, done)
			require.NoError(t, err)
			assert.EqualValues(t, 110125, facts["tokens"])
		}
	})
	t.Run("Ark v3 preserves a prefixed gateway path and the exact Seedance model IDs", func(t *testing.T) {
		const root = base + "/jhApi/api/v3"
		const tasks = root + "/contents/generations/tasks"
		for suffix, max := range map[string]int{
			"0-260128": 15, "0-260128-betydance": 15,
			"0-fast-260128": 15, "0-fast-260129-betydance": 15,
			"0-mini-260615": 15, "0-mini-260616-betydance": 15,
			"5-260628": 30, "5-betydance": 30,
			"5-flash-261115": 30, "5-flash-261115-betydance": 30,
		} {
			m := "doubao-seedance-2-" + suffix
			params := map[string]any{"prompt": "morning", "seconds": 4, "ratio": "1:1", "resolution": "480P"}
			ctx := decode(t, "/v1/videos", m, root+"/", params)
			body := build(t, ctx, tasks)
			assert.Equal(t, m, body["model"])
			assert.Equal(t, "480p", body["resolution"])
			assert.EqualValues(t, 4, body["duration"])
			assert.Equal(t, "1:1", body["ratio"])
			assert.Contains(t, body, "content")
			assert.NotContains(t, body, "size")
			query(t, ctx, tasks+"/job_private")
			_, err := plugin.CallUsage(t.Context(), "extractUsage", driver(m, root, map[string]any{"prompt": "morning", "seconds": max + 1}))
			require.Error(t, err)
		}
	})
	t.Run("Ark 2.5 can request MOV and does not silently downgrade unsupported formats", func(t *testing.T) {
		for _, model := range []string{"doubao-seedance-2-5-260628", "doubao-seedance-2-5-flash-261115-betydance"} {
			ctx := decode(t, "/v1/videos", model, base+"/v3", map[string]any{"prompt": "sunrise", "seconds": 4, "resolution": "720P", "output_format": "mov"})
			body := build(t, ctx, base+"/v3/contents/generations/tasks")
			assert.Equal(t, "mov", body["output_format"])
		}
		for _, model := range []string{"doubao-seedance-2-0-260128", "MiniMax-H3", "tcs-seedance-2.5"} {
			ctx := driver(model, base+"/v3", map[string]any{"prompt": "sunrise", "output_format": "mov"})
			_, err := plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", ctx)
			require.Error(t, err)
		}
	})
	t.Run("lower resolution models must reject unsupported tiers before billing", func(t *testing.T) {
		for _, m := range []string{"doubao-seedance-2-0-fast-260128", "doubao-seedance-2-0-mini-260616-betydance", "doubao-seedance-2-5-flash-261115"} {
			for _, size := range []string{"480P", "720P", "1080P", "4K", "1920x1080", "3840x2160"} {
				ctx := driver(m, base+"/v3", map[string]any{"prompt": "test", "size": size})
				_, err := plugin.CallUsage(t.Context(), "extractUsage", ctx)
				if size == "480P" || size == "720P" {
					require.NoError(t, err)
				} else {
					require.Error(t, err)
				}
			}
		}
	})
	t.Run("GoodPut uses five seconds minimum and may return a padded video ID", func(t *testing.T) {
		for _, m := range []string{"MiniMax-H3", "minimax-h3-fast"} {
			ctx := driver(m, base, map[string]any{"prompt": "morning", "seconds": 5})
			for _, id := range []string{"video_abcDEF_0123=", "video_abcDEF_01=="} {
				got, err := plugin.CallParseSubmitResponse(t.Context(), ctx, pluginkit.SubmitResponse{StatusCode: 200, Body: map[string]any{"id": id, "status": "queued"}})
				require.NoError(t, err)
				assert.Equal(t, id, got.TaskID)
				ctx["taskId"] = id
				query(t, ctx, base+"/v1/videos/"+id)
			}
			for _, bad := range []string{"../test", "video/a", "video=part", "video===clip", "video?secret", "video#id"} {
				ctx["taskId"] = bad
				_, err := plugin.CallRequestDescriptor(t.Context(), "buildQueryRequest", ctx)
				require.Error(t, err)
			}
			_, err := plugin.CallUsage(t.Context(), "extractUsage", driver(m, base, map[string]any{"prompt": "hi", "seconds": 4}))
			require.Error(t, err)
		}
	})
	t.Run("TCS authenticates only the exact download endpoint for the submitted job", func(t *testing.T) {
		m := "tcs-seedance-2.5"
		_, err := plugin.CallUsage(t.Context(), "extractUsage", driver(m, base, map[string]any{"prompt": "sunrise", "seconds": 4}))
		require.Error(t, err)
		ctx := driver(m, base+"/v1", map[string]any{"prompt": "sunrise", "seconds": 5, "resolution": "480P"})
		ack, err := plugin.CallParseSubmitResponse(t.Context(), ctx, pluginkit.SubmitResponse{StatusCode: 200, Body: map[string]any{"id": "job_private", "status": "queued"}})
		require.NoError(t, err)
		var state map[string]any
		require.NoError(t, common.Unmarshal(ack.State, &state))
		const download = base + ark + "/job_private/content"
		ctx["artifactKey"] = "video"
		ctx["upstreamTaskId"] = "job_private"
		ctx["state"] = state
		delete(ctx, "model")
		delete(ctx, "upstreamModel")
		for _, method := range []string{"GET", "HEAD"} {
			ctx["clientRequest"] = map[string]any{"method": method}
			for _, target := range []string{download, download + "?x=1", video, base + ark + "/other/content", "https://gateway.example.invalid" + ark + "/job_private/content"} {
				ctx["data"] = map[string]any{"id": "job_private", "status": "succeeded", "content": map[string]any{"video_url": target}}
				req, err := plugin.CallRequestDescriptor(t.Context(), "buildContentRequest", ctx)
				require.NoError(t, err)
				assert.Equal(t, target, req.URL)
				assert.Equal(t, method, req.Method)
				if target == download {
					assert.False(t, req.Credentialless)
					assert.Equal(t, "Bearer "+key, req.Headers["Authorization"])
				} else {
					assert.True(t, req.Credentialless)
					assert.Empty(t, req.Headers)
				}
			}
		}
	})
	t.Run("H3 Fast caps a 15s request using GoodPut billing seconds", func(t *testing.T) {
		ctx := driver("minimax-h3-fast", base, map[string]any{"prompt": "horizon", "seconds": 15})
		usage, err := plugin.CallUsage(t.Context(), "extractUsage", ctx)
		require.NoError(t, err)
		assert.EqualValues(t, 14, usage["seconds"])
		usage, err = plugin.CallUsage(t.Context(), "extractUsageOnComplete", ctx, map[string]any{"status": "SUCCESS"}, map[string]any{"seconds": 15, "usage": map[string]any{"duration_seconds": 14}})
		require.NoError(t, err)
		assert.EqualValues(t, 14, usage["seconds"])
	})

	t.Run("GoodPut, Millu and Weilan use the Videos API without duplicating v1", func(t *testing.T) {
		for _, m := range []string{"minimax-h3", "minimax-h3-fast", "seedance-2-0", "seedance-2-5", "doubao-seedance-2-0-260128", "doubao-seedance-2-5-260628", "wan3.0-video", "wan3.0-video-prime"} {
			ctx := decode(t, "/v1/videos", m, base+"/v1", map[string]any{"prompt": "test", "input_reference": reference, "seconds": "5", "api_key": "do-not-forward", "usage": map[string]any{"tokens": 1}})
			body := build(t, ctx, base+"/v1/videos")
			assert.Equal(t, "5", body["seconds"])
			assert.NotContains(t, body, "usage")
			want := map[string]string{"minimax-h3": "minimax/h3", "minimax-h3-fast": "minimax/h3-fast"}[m]
			if want != "" {
				assert.Equal(t, want, body["model"])
				assert.Equal(t, "1344x768", body["size"])
				assert.Equal(t, reference, body["input_reference"])
			} else {
				assert.Equal(t, m, body["model"])
				assert.Equal(t, "1280x720", body["size"])
			}
			resp, err := plugin.CallParseSubmitResponse(t.Context(), ctx, pluginkit.SubmitResponse{StatusCode: 200, Body: map[string]any{"id": "job_private", "status": "queued"}})
			require.NoError(t, err)
			assert.Equal(t, "job_private", resp.TaskID)
			query(t, ctx, base+"/v1/videos/job_private")
		}
	})
	t.Run("receipt ids survive polling, public renderers never expose the upstream key or job id", func(t *testing.T) {
		ctx := decode(t, "/v1/responses", "seedance-2-5", base, map[string]any{"input": []any{map[string]any{"type": "input_text", "text": "new day"}, map[string]any{"type": "input_video", "video_url": video}}})
		body := build(t, ctx, base+"/v1/videos")
		assert.Equal(t, "new day", body["prompt"])
		assert.Equal(t, []any{map[string]any{"type": "video_url", "video_url": map[string]any{"url": video}, "role": "reference_video"}}, body["content"])
		facts, err := plugin.CallUsage(t.Context(), "extractUsage", ctx)
		require.NoError(t, err)
		assert.Equal(t, true, facts["video_input"])
		submit, err := plugin.CallParseSubmitResponse(t.Context(), ctx, pluginkit.SubmitResponse{StatusCode: 202, Body: map[string]any{"receipt_id": "receipt_123"}})
		require.NoError(t, err)
		assert.Equal(t, "receipt_123", submit.TaskID)
		done := map[string]any{"id": "job_private", "status": "completed", "url": video}
		task := map[string]any{"task_id": "task_public", "status": "SUCCESS", "data": done, "properties": map[string]any{"origin_model_name": "my_alias"}}
		entries, err := plugin.CallListArtifacts(t.Context(), task)
		require.NoError(t, err)
		require.Len(t, entries, 1)
		ctx["artifacts"] = map[string]any{"video": map[string]any{"url": "https://gateway.example/task_public"}}
		for _, path := range [][]string{{"openai_video", "render"}, {"openai_responses", "renderFinal"}, {"openai_responses", "renderEvents"}} {
			v, err := plugin.Engine.CallPath(t.Context(), "protocols", path, ctx, task)
			require.NoError(t, err)
			raw, err := common.Marshal(decodePluginValue(t, v))
			require.NoError(t, err)
			assert.Contains(t, string(raw), "task_public")
			assert.NotContains(t, string(raw), "job_private")
			assert.NotContains(t, string(raw), video)
			assert.NotContains(t, string(raw), key)
		}
		ctx["data"] = done
		ctx["artifactKey"] = "video"
		ctx["upstreamTaskId"] = "job_private"
		ctx["clientRequest"] = map[string]any{"method": "GET"}
		req, err := plugin.CallRequestDescriptor(t.Context(), "buildContentRequest", ctx)
		require.NoError(t, err)
		assert.True(t, req.Credentialless)
		assert.Empty(t, req.Headers)
		assert.Equal(t, video, req.URL)
		delete(done, "url")
		// The artifact hook only receives persisted state, not the task's model.
		h3 := driver("minimax-h3", base, map[string]any{"prompt": "sunset"})
		ack, err := plugin.CallParseSubmitResponse(t.Context(), h3, pluginkit.SubmitResponse{StatusCode: 200, Body: map[string]any{"id": "job_private"}})
		require.NoError(t, err)
		var state map[string]any
		require.NoError(t, common.Unmarshal(ack.State, &state))
		ctx["state"] = state
		delete(ctx, "upstreamModel")
		delete(ctx, "model")
		req, err = plugin.CallRequestDescriptor(t.Context(), "buildContentRequest", ctx)
		require.NoError(t, err)
		assert.Equal(t, base+"/v1/videos/job_private/content", req.URL)
		assert.Equal(t, "Bearer "+key, req.Headers["Authorization"])
	})
	t.Run("wrapped acknowledgements keep explicit failures out of polling", func(t *testing.T) {
		ctx := driver("tcs-seedance-2.0", base, map[string]any{"prompt": "sunset"})
		for _, code := range []any{0, "0", 200, "200"} {
			ack, err := plugin.CallParseSubmitResponse(t.Context(), ctx, pluginkit.SubmitResponse{StatusCode: 200, Body: map[string]any{"code": code, "data": map[string]any{"id": "job_private"}}})
			require.NoError(t, err)
			assert.Equal(t, "job_private", ack.TaskID)
		}
		for _, body := range []map[string]any{
			{"code": 403, "data": map[string]any{"id": "job_private"}},
			{"error": "quota", "data": map[string]any{"id": "job_private"}},
			{"data": map[string]any{"id": "job_private", "success": false}},
		} {
			_, err := plugin.CallParseSubmitResponse(t.Context(), ctx, pluginkit.SubmitResponse{StatusCode: 200, Body: body})
			require.Error(t, err)
		}
	})
	t.Run("failure, unknown tasks and inconsistent usage never become billable successes", func(t *testing.T) {
		ctx := driver("tcs-seedance-2.0", base, nil)
		for upstream, want := range map[string]string{"cancelled": "FAILURE", "failed": "FAILURE", "expired": "FAILURE", "pending": "QUEUED", "running": "IN_PROGRESS", "unknown": "UNKNOWN"} {
			result, err := plugin.CallParseTaskResult(t.Context(), ctx, map[string]any{"status": upstream, "error": map[string]any{"message": "sensitive upstream detail"}}, map[string]any{"status": 200})
			require.NoError(t, err)
			assert.Equal(t, want, result.Status)
			assert.NotContains(t, result.Reason, "sensitive")
		}
		for _, body := range []map[string]any{
			{"id": "another", "status": "completed", "url": video},
			{"status": "succeeded", "content": map[string]any{"video_url": "file:///etc/passwd"}},
			{"status": "succeeded", "content": map[string]any{"video_url": "http://example.test/file"}},
			{"status": "succeeded"},
		} {
			result, err := plugin.CallParseTaskResult(t.Context(), ctx, body, map[string]any{"status": 200})
			require.NoError(t, err)
			assert.NotEqual(t, "SUCCESS", result.Status)
		}
		for _, value := range []any{-42, 0, 1.7, 1e30, true, "not-a-number"} {
			usage, err := plugin.CallUsage(t.Context(), "extractUsageOnComplete", ctx, map[string]any{"status": "SUCCESS"}, map[string]any{"usage": map[string]any{"completion_tokens": value}})
			require.NoError(t, err)
			assert.NotContains(t, usage, "tokens")
		}
		ctx["taskId"] = "../private"
		_, err := plugin.CallRequestDescriptor(t.Context(), "buildQueryRequest", ctx)
		require.Error(t, err)
	})
	t.Run("reject conflicting sizes, unsupported requests and arbitrary remote targets", func(t *testing.T) {
		for _, bad := range []map[string]any{
			driver("happywan", base, map[string]any{"prompt": "test", "resolution": "4K"}),
			driver("happywan-prime", base, map[string]any{"prompt": "test", "dynamic_range": "hdr", "resolution": "720P"}),
			driver("happywan", base, map[string]any{"prompt": "test", "seconds": 46}),
			driver("minimax-h3-fast", base, map[string]any{"prompt": "test", "seconds": 4}),
			driver("minimax-h3-fast", base, map[string]any{"prompt": "test", "size": "1280x720"}),
			driver("wan3.0", base, map[string]any{"prompt": "test", "seconds": 31}),
			driver("seedance-2-5", base, map[string]any{"prompt": "test", "duration": 12, "seconds": 1}),
			driver("seedance-2-0", base, map[string]any{"prompt": "test", "size": "1280x720", "resolution": "1080p"}),
			driver("seedance-2-0", base, map[string]any{"prompt": "test", "media": slices.Repeat([]any{map[string]any{"type": "reference_video", "url": video}}, 15)}),
			driver("seedance-2-0", base, map[string]any{"prompt": "test", "input_reference": "file:///etc/passwd"}),
			driver("seedance-2-0", "http://gateway.example", map[string]any{"prompt": "test"}),
			driver("other", base, map[string]any{"prompt": "test"}),
		} {
			_, err := plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", bad)
			assert.Error(t, err, "%v", bad["requestBody"])
		}
	})

	t.Run("official DashScope, Volcengine Ark v3 and MiniMax v2/v1 native endpoints and channel capability guards", func(t *testing.T) {
		nativeDecode := func(path, hook string, payload map[string]any) map[string]any {
			req := pluginkit.RouteRequestContext{
				Method: http.MethodPost, Path: path,
				Body: map[string]any{"kind": "json", "value": payload},
			}
			decoded, err := plugin.CallRouteDecode(t.Context(), 0, hook, req)
			require.NoError(t, err)
			body, ok := decoded.Result["requestBody"].(map[string]any)
			require.True(t, ok)
			return body
		}

		// 1. DashScope official video route (happywan on #2 and wan3.0-video on #8)
		dsBody := nativeDecode("/api/v1/services/aigc/video-generation/video-synthesis", "createDashScopeVideo", map[string]any{
			"model":      "happywan",
			"input":      map[string]any{"prompt": "dawn lake", "img_url": reference},
			"parameters": map[string]any{"size": "1280*720", "duration": 6, "audio": true},
		})
		wire := build(t, driver("happywan", base+modelURL, dsBody), base+modelURL)
		assert.Equal(t, "happywan", wire["model"])
		assert.Equal(t, "720P", wire["parameters"].(map[string]any)["resolution"])
		assert.Equal(t, "16:9", wire["parameters"].(map[string]any)["ratio"])

		// wan3.0-video on #8 weilan supports 21:9 via DashScope route
		dsWan := nativeDecode("/api/v1/services/aigc/video-generation/video-synthesis", "createDashScopeVideo", map[string]any{
			"model":      "wan3.0-video",
			"input":      map[string]any{"prompt": "cinematic desert"},
			"parameters": map[string]any{"resolution": "1080P", "ratio": "21:9", "duration": 5},
		})
		wanWire := build(t, driver("wan3.0-video", base+"/v1", dsWan), base+"/v1/videos")
		assert.Equal(t, "2206x946", wanWire["size"])

		created, err := plugin.Engine.CallPath(t.Context(), "native", []string{"dashScopeCreated"}, map[string]any{}, map[string]any{"task_id": "task_ds_1", "data": map[string]any{"id": "job_private"}})
		require.NoError(t, err)
		createdMap := decodePluginValue(t, created)
		assert.Equal(t, "task_ds_1", createdMap["output"].(map[string]any)["task_id"])
		assert.Equal(t, "PENDING", createdMap["output"].(map[string]any)["task_status"])

		statusVal, err := plugin.Engine.CallPath(t.Context(), "native", []string{"dashScopeStatus"},
			map[string]any{"artifacts": map[string]any{"video": map[string]any{"url": "https://chaoxinyun.com/signed/ds.mp4"}}},
			map[string]any{"task_id": "task_ds_1", "status": "SUCCESS", "data": map[string]any{"usage": map[string]any{"duration": 6}}},
		)
		require.NoError(t, err)
		statusMap := decodePluginValue(t, statusVal)
		assert.Equal(t, "SUCCEEDED", statusMap["output"].(map[string]any)["task_status"])
		assert.Equal(t, "https://chaoxinyun.com/signed/ds.mp4", statusMap["output"].(map[string]any)["video_url"])

		// 2. Volcengine Ark v3 official route (#11 allows adaptive + mov; #9 rejects adaptive + mov)
		arkBody := nativeDecode("/api/v3/contents/generations/tasks", "createArkVideo", map[string]any{
			"model": "doubao-seedance-2-5-260628",
			"content": []any{
				map[string]any{"type": "text", "text": "forest stream --rs 1080p --dur 6 --rt adaptive --wm false"},
				map[string]any{"type": "image_url", "image_url": map[string]any{"url": reference}},
			},
			"output_format": "mov",
		})
		arkWire := build(t, driver("doubao-seedance-2-5-260628", base+"/jhApi/api/v3", arkBody), base+"/jhApi/api/v3/contents/generations/tasks")
		assert.Equal(t, "1080p", arkWire["resolution"])
		assert.Equal(t, "adaptive", arkWire["ratio"])
		assert.EqualValues(t, 6, arkWire["duration"])
		assert.Equal(t, "mov", arkWire["output_format"])
		assert.Equal(t, false, arkWire["watermark"])
		// Canonical standardized model ID doubao-seedance-2.5 maps cleanly to upstream dated snapshot ID
		canonicalArkWire := build(t, driver("doubao-seedance-2.5", base+"/jhApi/api/v3", arkBody), base+"/jhApi/api/v3/contents/generations/tasks")
		assert.Equal(t, "doubao-seedance-2-5-260628", canonicalArkWire["model"])
		assert.Equal(t, "1080p", canonicalArkWire["resolution"])
		// When routed to #9 (/v1), adaptive and mov are cleanly rejected before billing
		_, err = plugin.CallUsage(t.Context(), "extractUsage", driver("doubao-seedance-2.5", base+"/v1", arkBody))
		require.ErrorContains(t, err, "passage #11")

		arkDone, err := plugin.Engine.CallPath(t.Context(), "native", []string{"arkStatus"},
			map[string]any{"artifacts": map[string]any{"video": map[string]any{"url": "https://chaoxinyun.com/signed/ark.mp4"}}},
			map[string]any{"task_id": "task_ark_1", "status": "SUCCESS", "created_at": 100, "updated_at": 120, "properties": map[string]any{"origin_model_name": "doubao-seedance-2-5-260628"}, "data": map[string]any{"usage": map[string]any{"completion_tokens": 108000}}},
		)
		require.NoError(t, err)
		arkDoneMap := decodePluginValue(t, arkDone)
		assert.Equal(t, "succeeded", arkDoneMap["status"])
		assert.Equal(t, "https://chaoxinyun.com/signed/ark.mp4", arkDoneMap["content"].(map[string]any)["video_url"])

		// 3. MiniMax official v2 & v1 routes on #5 GoodPut AI (including signed artifact URL when upstream omits CDN link)
		mmV2 := nativeDecode("/v2/video_generation", "createMiniMaxV2", map[string]any{
			"model": "MiniMax-H3",
			"content": []any{
				map[string]any{"type": "text", "text": "ocean waves"},
				map[string]any{"type": "image_url", "image_url": map[string]any{"url": reference}},
			},
			"duration":   6,
			"resolution": "768P",
			"ratio":      "16:9",
		})
		mmWire := build(t, driver("MiniMax-H3", base+"/v1", mmV2), base+"/v1/videos")
		assert.Equal(t, "minimax/h3", mmWire["model"])
		assert.Equal(t, reference, mmWire["input_reference"])

		mmFastWire := build(t, driver("MiniMax-H3-Fast", base+"/v1", nativeDecode("/v2/video_generation", "createMiniMaxV2", map[string]any{
			"model":      "MiniMax-H3-Fast",
			"content":    []any{map[string]any{"type": "text", "text": "fast clip"}},
			"duration":   15,
			"resolution": "768P",
			"ratio":      "16:9",
			"seed":       42,
		})), base+"/v1/videos")
		assert.Equal(t, "minimax/h3-fast", mmFastWire["model"])

		// Reject unsupported 2K resolution and 4s duration on #5 before billing (after channel selection)
		for _, badPayload := range []map[string]any{
			{"model": "MiniMax-H3", "content": []any{map[string]any{"type": "text", "text": "x"}}, "resolution": "2K", "duration": 5},
			{"model": "MiniMax-H3", "content": []any{map[string]any{"type": "text", "text": "x"}}, "resolution": "768P", "duration": 4},
		} {
			decodedBody := nativeDecode("/v2/video_generation", "createMiniMaxV2", badPayload)
			_, err = plugin.CallUsage(t.Context(), "extractUsage", driver("MiniMax-H3", base+"/v1", decodedBody))
			require.ErrorContains(t, err, "passage #5")
		}

		mmV2Status, err := plugin.Engine.CallPath(t.Context(), "native", []string{"miniMaxV2Status"},
			map[string]any{"artifacts": map[string]any{"video": map[string]any{"url": "https://chaoxinyun.com/signed/h3.mp4"}}},
			map[string]any{"task_id": "task_h3_1", "status": "SUCCESS", "created_at": 10, "updated_at": 20, "data": map[string]any{"id": "job_private", "status": "completed"}},
		)
		require.NoError(t, err)
		assert.Equal(t, "https://chaoxinyun.com/signed/h3.mp4", decodePluginValue(t, mmV2Status)["task"].(map[string]any)["content"].(map[string]any)["url"])

		mmV1File, err := plugin.Engine.CallPath(t.Context(), "native", []string{"miniMaxFileRetrieve"},
			map[string]any{"artifacts": map[string]any{"video": map[string]any{"url": "https://chaoxinyun.com/signed/h3.mp4"}}},
			map[string]any{"task_id": "task_h3_1", "status": "SUCCESS", "finished_at": 25},
		)
		require.NoError(t, err)
		assert.Equal(t, "https://chaoxinyun.com/signed/h3.mp4", decodePluginValue(t, mmV1File)["file"].(map[string]any)["download_url"])

		// Extended official parameters: inline Base64 acceptance, callback_url capture,
		// DashScope negative_prompt/shot_type/head_frame, Ark --cf/--fps/return_last_frame, and MiniMax v2 flags.
		const tinyB64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
		dsExt := nativeDecode("/api/v1/services/aigc/video-generation/video-synthesis", "createDashScopeVideo", map[string]any{
			"model": "wan3.0",
			"input": map[string]any{
				"prompt":          "cinematic street",
				"negative_prompt": "blurry, low quality",
				"head_frame":      tinyB64,
			},
			"parameters": map[string]any{
				"resolution":   "720P",
				"duration":     5,
				"shot_type":    "multi",
				"callback_url": "https://hooks.example.com/dashscope",
			},
		})
		assert.Equal(t, "https://hooks.example.com/dashscope", dsExt["gatewayCallbackUrl"])
		assert.NotContains(t, dsExt, "libraryVideos")
		// Simulate post-billing OSS staging replacing data:image with presigned HTTPS URL
		dsExt["media"] = []any{map[string]any{"type": "first_frame", "url": "https://aliaigc.oss-cn-beijing.aliyuncs.com/staged.png"}}
		dsExtWire := build(t, driver("wan3.0", base, dsExt), base+"/api/v1/services/aigc/video-generation/video-synthesis")
		assert.Equal(t, "blurry, low quality", dsExtWire["input"].(map[string]any)["negative_prompt"])
		assert.Equal(t, "multi", dsExtWire["parameters"].(map[string]any)["shot_type"])
		assert.NotContains(t, dsExtWire, "callback_url")
		assert.NotContains(t, dsExtWire["parameters"].(map[string]any), "callback_url")

		arkExt := nativeDecode("/api/v3/contents/generations/tasks", "createArkVideo", map[string]any{
			"model": "doubao-seedance-2-5-260628",
			"content": []any{
				map[string]any{"type": "text", "text": "sunrise mountains --cf true --fps 24 --rt adaptive"},
				map[string]any{"type": "image_url", "image_url": tinyB64},
			},
			"return_last_frame": true,
			"service_tier":      "flex",
			"callback_url":      "https://hooks.example.com/ark",
		})
		assert.Equal(t, true, arkExt["requiresArkV3"])
		assert.Equal(t, "https://hooks.example.com/ark", arkExt["gatewayCallbackUrl"])
		arkExt["content"] = []any{map[string]any{"type": "image_url", "image_url": "https://aigc-ark.tos-cn-beijing.volces.com/staged.png", "role": "first_frame"}}
		arkExtWire := build(t, driver("doubao-seedance-2-5-260628", base+"/api/v3", arkExt), base+"/api/v3/contents/generations/tasks")
		assert.Equal(t, true, arkExtWire["camera_fixed"])
		assert.EqualValues(t, 24, arkExtWire["frames_per_second"])
		assert.Equal(t, true, arkExtWire["return_last_frame"])
		assert.Equal(t, "flex", arkExtWire["service_tier"])
		assert.NotContains(t, arkExtWire, "callback_url")

		// Verify last_frame artifact projection & arkStatus content.last_frame_url
		taskWithLastFrame := map[string]any{
			"taskId": "task_ark_lf",
			"status": "SUCCESS",
			"data":   map[string]any{"id": "cgt_1", "status": "succeeded", "content": map[string]any{"video_url": "https://ark.example/out.mp4", "last_frame_url": "https://ark.example/last.png"}},
		}
		lfArtifacts, err := plugin.CallListArtifacts(t.Context(), taskWithLastFrame)
		require.NoError(t, err)
		require.Len(t, lfArtifacts, 2)
		assert.Equal(t, "last_frame", lfArtifacts[1].Key)

		arkLFStatus, err := plugin.Engine.CallPath(t.Context(), "native", []string{"arkStatus"},
			map[string]any{"artifacts": map[string]any{
				"video":      map[string]any{"url": "https://chaoxinyun.com/signed/out.mp4"},
				"last_frame": map[string]any{"url": "https://chaoxinyun.com/signed/last.png"},
			}},
			map[string]any{"task_id": "task_ark_lf", "status": "SUCCESS", "created_at": 1, "updated_at": 2, "data": taskWithLastFrame["data"]},
		)
		require.NoError(t, err)
		arkLFContent := decodePluginValue(t, arkLFStatus)["content"].(map[string]any)
		assert.Equal(t, "https://chaoxinyun.com/signed/last.png", arkLFContent["last_frame_url"])

		// Latest SDK parity: volcengine-ark-runtime 5.0.65 (draft, duration=-1 max reservation,
		// frames-only without duration, priority, safety_identifier, tools, omni_reference_task_type),
		// dashscope 2.1.7 (first_clip/driving_audio media types, input.extend_prompt, audio_setting),
		// and MiniMax /v1/video_generation multimodal content array.
		arkLatest := nativeDecode("/api/v3/contents/generations/tasks", "createArkVideo", map[string]any{
			"model": "doubao-seedance-2-0-260128",
			"content": []any{
				map[string]any{"type": "text", "text": "cyberpunk rain --draft true"},
			},
			"duration":                 -1,
			"priority":                 10,
			"safety_identifier":        "user_audit_01",
			"omni_reference_task_type": "subject_consistency",
			"tools":                    []any{map[string]any{"type": "web_search"}},
		})
		assert.Equal(t, true, arkLatest["requiresArkV3"])
		arkLatestUsage, err := plugin.CallUsage(t.Context(), "extractUsage", driver("doubao-seedance-2-0-260128", base+"/api/v3", arkLatest))
		require.NoError(t, err)
		// Seedance 2.0 max duration is 15s; duration=-1 reserves full 15s at 720P 16:9 (1280*720*24*15/1024 = 324000 tokens).
		assert.EqualValues(t, 324000, arkLatestUsage["tokens"])
		arkLatestWire := build(t, driver("doubao-seedance-2-0-260128", base+"/api/v3", arkLatest), base+"/api/v3/contents/generations/tasks")
		assert.Equal(t, true, arkLatestWire["draft"])
		assert.EqualValues(t, -1, arkLatestWire["duration"])
		assert.EqualValues(t, 10, arkLatestWire["priority"])
		assert.Equal(t, "user_audit_01", arkLatestWire["safety_identifier"])
		assert.Equal(t, "subject_consistency", arkLatestWire["omni_reference_task_type"])
		assert.Equal(t, []any{map[string]any{"type": "web_search"}}, arkLatestWire["tools"])

		arkFramesOnly := nativeDecode("/api/v3/contents/generations/tasks", "createArkVideo", map[string]any{
			"model":   "doubao-seedance-2-5-260628",
			"content": []any{map[string]any{"type": "text", "text": "precise 121-frame shot"}},
			"frames":  121,
		})
		arkFramesWire := build(t, driver("doubao-seedance-2-5-260628", base+"/api/v3", arkFramesOnly), base+"/api/v3/contents/generations/tasks")
		assert.EqualValues(t, 121, arkFramesWire["frames"])
		assert.NotContains(t, arkFramesWire, "duration")

		ds217 := nativeDecode("/api/v1/services/aigc/video-generation/video-synthesis", "createDashScopeVideo", map[string]any{
			"model": "happywan",
			"input": map[string]any{
				"prompt":        "continuation clip",
				"extend_prompt": true,
				"media": []any{
					map[string]any{"type": "first_clip", "url": "https://cdn.example/clip.mp4"},
					map[string]any{"type": "driving_audio", "url": "https://cdn.example/voice.mp3"},
				},
			},
			"parameters": map[string]any{
				"audio_setting":   "origin",
				"enable_thinking": true,
			},
		})
		ds217Wire := build(t, driver("happywan", base, ds217), base+"/api/v1/services/aigc/video-generation/video-synthesis")
		assert.Equal(t, "origin", ds217Wire["parameters"].(map[string]any)["audio_setting"])
		assert.Equal(t, true, ds217Wire["parameters"].(map[string]any)["enable_thinking"])
		assert.Equal(t, []any{
			map[string]any{"type": "reference_video", "url": "https://cdn.example/clip.mp4"},
			map[string]any{"type": "reference_audio", "url": "https://cdn.example/voice.mp3"},
		}, ds217Wire["input"].(map[string]any)["media"])

		mmV1Content := nativeDecode("/v1/video_generation", "createMiniMaxV1", map[string]any{
			"model": "MiniMax-H3",
			"content": []any{
				map[string]any{"type": "text", "text": "ocean waves at dusk"},
				map[string]any{"type": "image_url", "image_url": map[string]any{"url": "https://cdn.example/frame.png"}},
			},
		})
		mmV1Wire := build(t, driver("MiniMax-H3", base, mmV1Content), base+"/v1/videos")
		assert.Equal(t, "ocean waves at dusk", mmV1Wire["prompt"])
		assert.Equal(t, "https://cdn.example/frame.png", mmV1Wire["input_reference"])

		// Multimodal input billing: MiniMax-H3 free 5 images + excess images + external video URL reservation across families
		h3FiveImgs := driver("MiniMax-H3", base+"/v1", map[string]any{
			"prompt":  "character turnaround",
			"seconds": 5,
			"media":   slices.Repeat([]any{map[string]any{"type": "reference_image", "url": reference}}, 5),
		})
		fiveFacts, err := plugin.CallUsage(t.Context(), "extractUsage", h3FiveImgs)
		require.NoError(t, err)
		assert.EqualValues(t, 5, fiveFacts["seconds"])
		assert.EqualValues(t, 0, fiveFacts["input_seconds"])
		assert.EqualValues(t, 0, fiveFacts["input_images"])

		h3NineImgsAndExtVid := driver("MiniMax-H3", base+"/v1", map[string]any{
			"prompt":  "motion transfer",
			"seconds": 6,
			"media": append(
				slices.Repeat([]any{map[string]any{"type": "reference_image", "url": reference}}, 9),
				map[string]any{"type": "reference_video", "url": video},
			),
		})
		nineFacts, err := plugin.CallUsage(t.Context(), "extractUsage", h3NineImgsAndExtVid)
		require.NoError(t, err)
		assert.EqualValues(t, 6, nineFacts["seconds"])
		assert.EqualValues(t, 15, nineFacts["input_seconds"])
		assert.EqualValues(t, 4, nineFacts["input_images"])

		settledH3, err := plugin.CallUsage(t.Context(), "extractUsageOnComplete", h3NineImgsAndExtVid, map[string]any{"status": "SUCCESS"}, map[string]any{
			"usage": map[string]any{"duration_seconds": 6, "input_seconds": 4.5, "input_image_count": 7},
		})
		require.NoError(t, err)
		assert.EqualValues(t, 6, settledH3["seconds"])
		assert.EqualValues(t, 4.5, settledH3["input_seconds"])
		assert.EqualValues(t, 2, settledH3["input_images"])

		// External reference video URLs on non-DashScope Wan 3 and Seedance reserve the model input ceiling
		wanExtCtx := driver("wan3.0-video", base+"/v1", map[string]any{"prompt": "follow motion", "seconds": 5, "input_video": video})
		wanExtFacts, err := plugin.CallUsage(t.Context(), "extractUsage", wanExtCtx)
		require.NoError(t, err)
		assert.EqualValues(t, 15, wanExtFacts["input_seconds"])
		wanExtAck, err := plugin.CallParseSubmitResponse(t.Context(), wanExtCtx, pluginkit.SubmitResponse{StatusCode: 200, Body: map[string]any{"id": "job_ext"}})
		require.NoError(t, err)
		wanExtCtx["state"] = wanExtAck.State
		wanExtOmitted, err := plugin.CallUsage(t.Context(), "extractUsageOnComplete", wanExtCtx, map[string]any{"status": "SUCCESS"}, map[string]any{"usage": map[string]any{"output_video_duration": 5}})
		require.NoError(t, err)
		assert.NotContains(t, wanExtOmitted, "input_seconds")
		wanExtReported, err := plugin.CallUsage(t.Context(), "extractUsageOnComplete", wanExtCtx, map[string]any{"status": "SUCCESS"}, map[string]any{"usage": map[string]any{"output_video_duration": 5, "input_video_duration": 3.5}})
		require.NoError(t, err)
		assert.EqualValues(t, 3.5, wanExtReported["input_seconds"])

		seedExtCtx := driver("seedance-2-0", base+"/v1", map[string]any{"prompt": "dance", "seconds": 5, "size": "1280x720", "input_video": video})
		seedExtFacts, err := plugin.CallUsage(t.Context(), "extractUsage", seedExtCtx)
		require.NoError(t, err)
		// 5s output + 15s max external video input = 20s at 1280x720@24fps/1024 = 432000 tokens
		assert.EqualValues(t, 432000, seedExtFacts["tokens"])
		assert.Equal(t, true, seedExtFacts["video_input"])

		// MiniMax v2 & v1 query presenters reflect dynamic model, resolution and portrait dimensions from taskData
		h3PortraitCtx := driver("MiniMax-H3-Fast", base+"/v1", map[string]any{"prompt": "vertical clip", "seconds": 6, "ratio": "9:16"})
		h3PortraitAck, err := plugin.CallParseSubmitResponse(t.Context(), h3PortraitCtx, pluginkit.SubmitResponse{StatusCode: 200, Body: map[string]any{"id": "job_h3_portrait"}})
		require.NoError(t, err)

		v2StatusVal, err := plugin.Engine.CallPath(t.Context(), "native", []string{"miniMaxV2Status"},
			map[string]any{"artifacts": map[string]any{"video": map[string]any{"url": "https://chaoxinyun.com/signed/h3.mp4"}}},
			map[string]any{"task_id": "task_h3_v", "status": "SUCCESS", "created_at": 10, "updated_at": 20, "data": h3PortraitAck.TaskData},
		)
		require.NoError(t, err)
		v2Task := decodePluginValue(t, v2StatusVal)["task"].(map[string]any)
		assert.Equal(t, "MiniMax-H3-Fast", v2Task["model"])
		assert.Equal(t, "768P", v2Task["resolution"])

		v1StatusVal, err := plugin.Engine.CallPath(t.Context(), "native", []string{"miniMaxV1Status"},
			map[string]any{},
			map[string]any{"task_id": "task_h3_v", "status": "SUCCESS", "created_at": 10, "updated_at": 20, "data": h3PortraitAck.TaskData},
		)
		require.NoError(t, err)
		v1Out := decodePluginValue(t, v1StatusVal)
		assert.EqualValues(t, 768, v1Out["video_width"])
		assert.EqualValues(t, 1344, v1Out["video_height"])
	})

	t.Run("Kehui reference_audio over 15s and image moderation failures are validated, sanitized and surfaced across protocols", func(t *testing.T) {
		// 1. Local pre-billing guard for library reference_audio on wan3.0-video (15s cap)
		longAudID := "aud_oss_1700000000_0123456789abcdef0123456789abcdef.mp3"
		okAudID := "aud_oss_1700000001_0123456789abcdef0123456789abcdef.mp3"
		tooLongAudioCtx := driver("wan3.0-video", base+"/v1", map[string]any{
			"prompt": "talk to camera",
			"media":  []any{map[string]any{"type": "reference_audio", "url": longAudID}},
		})
		tooLongAudioCtx["verifiedVideos"] = map[string]any{
			longAudID: map[string]any{"url": "https://cdn.chaoxinyun.com/signed/aud_long19s.mp3", "seconds": 19.4},
		}
		_, err := plugin.CallUsage(t.Context(), "extractUsage", tooLongAudioCtx)
		require.ErrorContains(t, err, "reference_audio duration exceeds maximum 15 seconds")

		validAudioCtx := driver("wan3.0-video", base+"/v1", map[string]any{
			"prompt": "talk to camera",
			"media":  []any{map[string]any{"type": "reference_audio", "url": okAudID}},
		})
		validAudioCtx["verifiedVideos"] = map[string]any{
			okAudID: map[string]any{"url": "https://cdn.chaoxinyun.com/signed/aud_ok12s.mp3", "seconds": 12.0},
		}
		_, err = plugin.CallUsage(t.Context(), "extractUsage", validAudioCtx)
		require.NoError(t, err)

		// 2. Upstream Kehui polling failure: reference_audio > 15s (external URL or upstream check)
		kehuiCtx := driver("wan3.0-video", base+"/v1", nil)
		audioFailRes, err := plugin.CallParseTaskResult(t.Context(), kehuiCtx, map[string]any{
			"id":     "job_private",
			"status": "failed",
			"error": map[string]any{
				"code":    "InvalidParameter",
				"message": "reference_audio duration 18.6s exceeds maximum 15s: https://oss-cn.example.com/signed/audio.mp3?token=secret (request id: 202612291420abc)",
			},
		}, map[string]any{"status": 200})
		require.NoError(t, err)
		assert.Equal(t, "FAILURE", audioFailRes.Status)
		assert.Contains(t, audioFailRes.Reason, "InvalidParameter:")
		assert.Contains(t, audioFailRes.Reason, "reference_audio duration 18.6s exceeds maximum 15s")
		assert.NotContains(t, audioFailRes.Reason, "oss-cn.example.com")
		assert.NotContains(t, audioFailRes.Reason, "202612291420abc")

		// 3. Upstream Kehui polling failure: submitted image failed content moderation (both Chinese & DashScope forms)
		modFailRes, err := plugin.CallParseTaskResult(t.Context(), kehuiCtx, map[string]any{
			"id":          "job_private",
			"status":      "failed",
			"fail_reason": `{"error":{"code":"DataInspectionFailed","message":"提交图片审核未通过 https://oss-cn.example.com/img.png (request id: req_999)"}}`,
		}, map[string]any{"status": 200})
		require.NoError(t, err)
		assert.Equal(t, "FAILURE", modFailRes.Status)
		assert.Equal(t, "DataInspectionFailed: 提交图片审核未通过 [media_url]", modFailRes.Reason)

		// HTTP 200 wrapped submit rejection also classifies DataInspectionFailed cleanly
		_, err = plugin.CallParseSubmitResponse(t.Context(), kehuiCtx, pluginkit.SubmitResponse{
			StatusCode: 200,
			Body:       map[string]any{"code": "DataInspectionFailed", "message": "Input data may contain inappropriate content."},
		})
		require.ErrorContains(t, err, "DataInspectionFailed: Input data may contain inappropriate content.")

		// 4. Verify customer query presenters across OpenAI /v1/videos, DashScope, Ark v3, and MiniMax v1
		failedModTask := map[string]any{
			"task_id":     "task_mod_1",
			"status":      "FAILURE",
			"fail_reason": modFailRes.Reason,
			"created_at":  100,
			"updated_at":  110,
			"properties":  map[string]any{"origin_model_name": "wan3.0-video"},
		}
		openAIModVal, err := plugin.Engine.CallPath(t.Context(), "protocols", []string{"openai_video", "render"}, map[string]any{}, failedModTask)
		require.NoError(t, err)
		openAIMod := decodePluginValue(t, openAIModVal)
		assert.Equal(t, "failed", openAIMod["status"])
		assert.Equal(t, "content_policy_violation", openAIMod["error"].(map[string]any)["code"])
		assert.Contains(t, openAIMod["error"].(map[string]any)["message"], "提交图片审核未通过")

		dsModVal, err := plugin.Engine.CallPath(t.Context(), "native", []string{"dashScopeStatus"}, map[string]any{}, failedModTask)
		require.NoError(t, err)
		dsMod := decodePluginValue(t, dsModVal)["output"].(map[string]any)
		assert.Equal(t, "FAILED", dsMod["task_status"])
		assert.Equal(t, "DataInspectionFailed", dsMod["code"])
		assert.Contains(t, dsMod["message"], "提交图片审核未通过")

		arkModVal, err := plugin.Engine.CallPath(t.Context(), "native", []string{"arkStatus"}, map[string]any{}, failedModTask)
		require.NoError(t, err)
		arkMod := decodePluginValue(t, arkModVal)["error"].(map[string]any)
		assert.Equal(t, "ContentModerationFailed", arkMod["code"])

		mmModVal, err := plugin.Engine.CallPath(t.Context(), "native", []string{"miniMaxV1Status"}, map[string]any{}, failedModTask)
		require.NoError(t, err)
		mmMod := decodePluginValue(t, mmModVal)["base_resp"].(map[string]any)
		assert.EqualValues(t, 1027, mmMod["status_code"])

		// 5. Synchronous native.error unwraps moderation JSON while masking upstream token secrets
		nativeModErrVal, err := plugin.Engine.CallPath(t.Context(), "native", []string{"error"},
			map[string]any{"path": "/api/v1/services/aigc/video-generation/video-synthesis"},
			map[string]any{"httpStatus": 400, "requestId": "req_pub_1", "message": `{"error":{"code":"DataInspectionFailed","message":"提交图片审核未通过 (request id: up_1)"}}`},
		)
		require.NoError(t, err)
		nativeModErr := decodePluginValue(t, nativeModErrVal)
		assert.Equal(t, "DataInspectionFailed", nativeModErr["code"])
		assert.Equal(t, "提交图片审核未通过", nativeModErr["message"])

		nativeSecretErrVal, err := plugin.Engine.CallPath(t.Context(), "native", []string{"error"},
			map[string]any{"path": "/api/v1/services/aigc/video-generation/video-synthesis"},
			map[string]any{"httpStatus": 400, "requestId": "req_pub_2", "message": `{"error":{"code":"","message":"Invalid token sk-abcdef1234567890"}}`},
		)
		require.NoError(t, err)
		nativeSecretErr := decodePluginValue(t, nativeSecretErrVal)
		assert.Equal(t, "Invalid request", nativeSecretErr["message"])
		assert.NotContains(t, nativeSecretErr["message"], "Invalid token")
	})
}
