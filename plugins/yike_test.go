package plugins_test

import (
	"crypto/hmac"
	"crypto/sha256"
	"fmt"
	"maps"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/pluginkit"
	builtinplugins "github.com/QuantumNous/new-api/plugins"
	"github.com/QuantumNous/new-api/relay"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	yikeBase = "https://yike.cn-shanghai.aliyuncs.com"
	yikeKey  = "exampleID|exampleSecret"
)

// Check the RPC descriptor and sign hook together, using
// independent Go implementations of the ACS3 encoding and MAC.
func yikeRPC(t *testing.T, plugin *jsplugin.LoadedPlugin, hook string, ctx map[string]any, action string) url.Values {
	t.Helper()
	req, err := plugin.CallRequestDescriptor(t.Context(), hook, ctx)
	require.NoError(t, err)
	target, err := url.Parse(req.URL)
	require.NoError(t, err)
	assert.Equal(t, yikeBase+"/", target.Scheme+"://"+target.Host+target.Path)
	assert.Equal(t, http.MethodPost, req.Method)
	assert.Empty(t, req.Body)
	assert.NotContains(t, req.URL, "exampleSecret")
	query := target.Query()
	canonicalQuery := strings.ReplaceAll(query.Encode(), "+", "%20")
	payloadHash := fmt.Sprintf("%x", sha256.Sum256(nil))
	signed, err := plugin.CallSignRequest(t.Context(), jsplugin.CredentialContext{BaseURL: yikeBase, APIKey: yikeKey}, req.Method, req.URL, req.Headers, payloadHash)
	require.NoError(t, err)
	require.Empty(t, signed.Query)
	headers := make(http.Header)
	for _, fields := range []map[string]string{req.Headers, signed.Headers} {
		for key, value := range fields {
			headers.Set(key, value)
		}
	}
	headers.Set("Host", target.Host)
	assert.Equal(t, action, headers.Get("X-Acs-Action"))
	assert.Equal(t, "2026-07-07", headers.Get("X-Acs-Version"))
	assert.Equal(t, payloadHash, headers.Get("X-Acs-Content-Sha256"))
	assert.NotEmpty(t, headers.Get("X-Acs-Signature-Nonce"))
	assert.NotEmpty(t, headers.Get("X-Acs-Date"))
	names := []string{"host"}
	for key := range headers {
		if strings.HasPrefix(key, "X-Acs-") || key == "Content-Type" || key == "Content-Md5" {
			names = append(names, strings.ToLower(key))
		}
	}
	slices.Sort(names)
	var block strings.Builder
	for _, name := range names {
		fmt.Fprintf(&block, "%s:%s\n", name, strings.TrimSpace(headers.Get(name)))
	}
	signedNames := strings.Join(names, ";")
	canonical := strings.Join([]string{req.Method, "/", canonicalQuery, block.String(), signedNames, payloadHash}, "\n")
	mac := hmac.New(sha256.New, []byte("exampleSecret"))
	fmt.Fprintf(mac, "ACS3-HMAC-SHA256\n%x", sha256.Sum256([]byte(canonical)))
	assert.Equal(t, fmt.Sprintf("ACS3-HMAC-SHA256 Credential=exampleID,SignedHeaders=%s,Signature=%x", signedNames, mac.Sum(nil)), headers.Get("Authorization"))
	return query
}

func TestYikePlugin(t *testing.T) {
	source, err := builtinplugins.Source("yike")
	require.NoError(t, err)
	registry := jsplugin.NewRegistry()
	plugin, err := registry.RegisterFactory(source, jsplugin.Options{Key: "yike"})
	require.NoError(t, err)

	t.Run("published models have media and Responses routes", func(t *testing.T) {
		for _, model := range []string{
			"Wonder-Image-2", "Wonder-Image-Pro", "Wonder-Image-2.5-Pro", "Wonder-Image-2.5-Fast",
			"Wonder-Ultra", "Wonder-Ultra-Flash", "Wonder-Pro", "Wonder-Standard",
			"Wonder-Select-Standard", "Wonder-Select-Prime", "WonderVSR-Pro",
			"qwen-image-3.0", "qwen-image-2.0-pro", "qwen-image-2.0", "wan2.7-image",
			"wan3.0-video", "wan3.0-video-prime", "happyhorse-1.1", "happyhorse-1.0", "wan2.7",
		} {
			image := strings.Contains(strings.ToLower(model), "-image")
			for path, want := range map[string]bool{
				"/v1/images/generations": image, "/v1/images/edits": image,
				"/v1/videos": !image, "/v1/responses": true,
			} {
				binding, found := registry.Generation().LookupEndpoint(http.MethodPost, path, model)
				require.Equal(t, want, found, "%s %s", model, path)
				if found {
					assert.Same(t, plugin, binding.Plugin)
				}
			}
		}
	})

	driver := func(model string, body map[string]any) map[string]any {
		return map[string]any{
			"baseUrl": yikeBase, "apiKey": yikeKey, "upstream": map[string]any{"kind": "vendor"},
			"model": model, "upstreamModel": model, "requestBody": body,
			"config": map[string]any{"oss_prefix": "oss://example/inputs/"},
		}
	}
	decode := func(t *testing.T, path, model string, input map[string]any) map[string]any {
		t.Helper()
		protocol, operation, found := pluginkit.LookupHostProtocolOperation(http.MethodPost, path)
		require.True(t, found)
		clientModel, ok := input["model"].(string)
		require.True(t, ok)
		request := pluginkit.ProtocolRequestContext{
			Protocol: protocol, Operation: operation.Name, Model: clientModel,
			RouteRequestContext: pluginkit.RouteRequestContext{
				Method: http.MethodPost, Path: path, Body: map[string]any{"kind": "json", "value": input},
			},
		}
		if model != clientModel {
			request.UpstreamModel = model
		}
		decoded, err := plugin.CallProtocolDecode(t.Context(), 0, protocol, request)
		require.NoError(t, err)
		require.Equal(t, clientModel, decoded.Result["model"])
		body, ok := decoded.Result["requestBody"].(map[string]any)
		require.True(t, ok)
		ctx := driver(model, body)
		ctx["model"] = clientModel
		ctx["action"] = decoded.Result["action"]
		return ctx
	}

	t.Run("Yike resolves image assets without adding reference video seconds", func(t *testing.T) {
		const id = "img_oss_1800000000_0123456789abcdef0123456789abcdef.jpg"
		ctx := decode(t, "/v1/videos", "wan3.0-video", map[string]any{"model": "wan3.0-video", "prompt": "move", "image_url": id})
		require.Equal(t, []any{id}, ctx["requestBody"].(map[string]any)["libraryVideos"])
		ctx["verifiedVideos"] = map[string]any{id: map[string]any{"url": "https://cdn.example/ref.jpg", "seconds": 0}}
		facts, err := plugin.CallUsage(t.Context(), "extractUsage", ctx)
		require.NoError(t, err)
		require.EqualValues(t, 0, facts["input_seconds"])
	})
	t.Run("OSS references are private and only Wan 3 meters input seconds", func(t *testing.T) {
		const id = "vid_oss_1800000000_0123456789abcdef0123456789abcdef.mp4"
		for _, name := range []string{"wan3.0-video", "wan3.0-video-prime", "happyhorse-1.0", "happyhorse-1.1", "wan2.7", "Wonder-Pro"} {
			path := "/v1/videos"
			payload := map[string]any{"model": name, "prompt": "move", "medias": []any{map[string]any{"type": "video", "url": id}}, "verifiedVideos": "ignored"}
			if name == "wan3.0-video" {
				path = "/v1/responses"
				delete(payload, "medias")
				delete(payload, "prompt")
				payload["input"] = []any{map[string]any{"type": "input_text", "text": "move"}, map[string]any{"type": "input_video", "video_url": id}}
			}
			ctx := decode(t, path, name, payload)
			req := ctx["requestBody"].(map[string]any)
			require.Equal(t, []any{id}, req["libraryVideos"])
			require.NotContains(t, req, "verifiedVideos")
			_, err := plugin.CallUsage(t.Context(), "extractUsage", ctx)
			require.Error(t, err)
			ctx["verifiedVideos"] = map[string]any{id: map[string]any{"seconds": 5.25, "url": "https://cdn.example/input.mp4?x=1&y=2"}}
			query := yikeRPC(t, plugin, "buildSubmitRequest", ctx, "SubmitVideoGenerationJob")
			require.Contains(t, query.Get("Input"), "input.mp4?x=1&y=2")
			require.NotContains(t, query.Get("Input"), id)
			facts, err := plugin.CallUsage(t.Context(), "extractUsage", ctx)
			require.NoError(t, err)
			if !strings.HasPrefix(name, "wan3.") {
				require.NotContains(t, facts, "input_seconds")
				continue
			}
			require.EqualValues(t, 5.25, facts["input_seconds"])
			submitted, err := plugin.CallParseSubmitResponse(t.Context(), ctx, pluginkit.SubmitResponse{StatusCode: 200, Body: map[string]any{"JobId": "job"}})
			require.NoError(t, err)
			ctx["state"] = submitted.State
			delete(ctx, "verifiedVideos")
			job := map[string]any{"Duration": "5", "N": 1, "Output": `{"Medias":[{"OutputUrl":"https://cdn.example/a.mp4"}]}`}
			for _, input := range []any{nil, -1, 0, 2.5} {
				job["Usage"] = map[string]any{"InputVideoDuration": input}
				final, err := plugin.CallUsage(t.Context(), "extractUsageOnComplete", ctx, map[string]any{"status": "SUCCESS"}, map[string]any{"VideoGenerationJob": job})
				require.NoError(t, err)
				require.EqualValues(t, 5, final["seconds"])
				if input == nil || input == -1 {
					require.NotContains(t, final, "input_seconds")
				} else {
					require.EqualValues(t, input, final["input_seconds"])
				}
			}
		}
	})
	t.Run("API key uses raw Authorization for eligible RPC calls only", func(t *testing.T) {
		const key = "ALSCYIKEexampleForTestOnly00000000"
		for _, model := range []string{"Wonder-Pro", "Wonder-Image-2", "wan3.0-video", "qwen-image-3.0"} {
			ctx := driver(model, map[string]any{"prompt": "test"})
			ctx["apiKey"] = key
			ctx["taskId"] = "job_abc"
			for _, hook := range []string{"buildSubmitRequest", "buildQueryRequest"} {
				req, err := plugin.CallRequestDescriptor(t.Context(), hook, ctx)
				require.NoError(t, err)
				assert.NotContains(t, req.URL, key)
				parsed, err := url.Parse(req.URL)
				require.NoError(t, err)
				assert.Equal(t, "JSON", parsed.Query().Get("Format"))
				signed, err := plugin.CallSignRequest(t.Context(), jsplugin.CredentialContext{BaseURL: yikeBase, APIKey: key}, req.Method, req.URL, req.Headers, fmt.Sprintf("%x", sha256.Sum256(nil)))
				require.NoError(t, err)
				assert.Equal(t, key, signed.Headers["Authorization"])
				assert.NotEmpty(t, signed.Headers["x-acs-date"])
				assert.Empty(t, signed.Headers["x-acs-signature-nonce"])
				assert.Empty(t, signed.Headers["x-acs-security-token"])
			}
		}
		international := driver("Wonder-Image-Pro", map[string]any{"prompt": "sea", "aspect_ratio": "3:2", "images": slices.Repeat([]string{"https://cdn.example/a"}, 14)})
		international["baseUrl"] = "https://yike.ap-southeast-1.aliyuncs.com"
		international["apiKey"] = key
		_, err := plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", international)
		require.NoError(t, err)
		international["requestBody"].(map[string]any)["images"] = slices.Repeat([]string{"https://cdn.example/a"}, 15)
		_, err = plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", international)
		require.Error(t, err)
		international["baseUrl"] = "https://external.example"
		international["taskId"] = "job_abcd"
		_, err = plugin.CallRequestDescriptor(t.Context(), "buildQueryRequest", international)
		require.Error(t, err)
		for _, bad := range []string{key + "\nheader", "Bearer " + key, "sk-other", "ALSCYIKE"} {
			ctx := driver("Wonder-Pro", map[string]any{"prompt": "test"})
			ctx["apiKey"] = bad
			_, err := plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", ctx)
			require.Error(t, err)
			assert.NotContains(t, err.Error(), key)
		}
		ctx := driver("WonderVSR-Pro", map[string]any{"input_video": "oss://example/inputs/a.mp4", "target_short_edge": 1080})
		ctx["apiKey"] = key
		ctx["taskId"] = "job_abc"
		for _, hook := range []string{"buildSubmitRequest", "buildQueryRequest"} {
			_, err := plugin.CallRequestDescriptor(t.Context(), hook, ctx)
			require.Error(t, err)
		}
	})

	t.Run("Yike direct model identifiers keep provider validation and usage", func(t *testing.T) {
		ctx := decode(t, "/v1/videos", "wan3.0-video-prime", map[string]any{
			"model": "wan3.0-video-prime", "prompt": "sea", "seconds": 30, "aspect_ratio": "adaptive", "resolution": "480P", "prompt_extend": false,
		})
		ctx["apiKey"] = "exampleID:exampleSecret"
		q := yikeRPC(t, plugin, "buildSubmitRequest", ctx, "SubmitVideoGenerationJob")
		assert.Equal(t, "wan3.0-video-prime", q.Get("Model"))
		assert.Equal(t, "30", q.Get("Duration"))
		assert.Equal(t, "adaptive", q.Get("AspectRatio"))
		assert.JSONEq(t, `{"PromptExtend":false}`, q.Get("JobParameters"))
		assert.Empty(t, q.Get("Format"))
		rates, _ := plugin.Meta.UsageForModel("happyhorse-1.0")
		assert.Equal(t, []string{"720P", "1080P"}, rates["resolution"].Enum)
		rates, _ = plugin.Meta.UsageForModel("wan3.0-video")
		assert.Equal(t, "second", rates["input_seconds"].Unit)
		wanFacts, err := plugin.CallUsage(t.Context(), "extractUsage", ctx)
		require.NoError(t, err)
		assert.EqualValues(t, 0, wanFacts["input_seconds"])
		job := map[string]any{"Duration": "5", "N": 1, "Output": `{"Medias":[{"OutputUrl":"https://cdn.example/a.mp4"}]}`, "Usage": map[string]any{"InputVideoDuration": 2.5}}
		settle := func() map[string]any {
			facts, e := plugin.CallUsage(t.Context(), "extractUsageOnComplete", ctx, map[string]any{"status": "SUCCESS"}, map[string]any{"VideoGenerationJob": job})
			require.NoError(t, e)
			return facts
		}
		assert.EqualValues(t, 2.5, settle()["input_seconds"])
		delete(job, "Usage")
		assert.EqualValues(t, 0, settle()["input_seconds"])
		img := driver("qwen-image-3.0", map[string]any{"prompt": "sea", "n": 2, "image": "https://cdn.example/ref.jpg", "aspect_ratio": "4:5"})
		usage, err := plugin.CallUsage(t.Context(), "extractUsage", img)
		require.NoError(t, err)
		assert.EqualValues(t, 1, usage["input_images"])
		assert.EqualValues(t, 2, usage["image_count"])
		for _, invalid := range []map[string]any{
			driver("happyhorse-1.1", map[string]any{"prompt": "rain", "resolution": "480P"}),
			driver("wan2.7", map[string]any{"prompt": "rain", "seconds": 16}),
			driver("wan3.0-video", map[string]any{"prompt": "rain", "seconds": 31}),
			driver("wan3.0-video-prime", map[string]any{"prompt": "rain", "aspect_ratio": "21:9"}),
			driver("qwen-image-2.0", map[string]any{"prompt": "rain", "aspect_ratio": "4:5"}),
			driver("wan3.0-video", map[string]any{"prompt": "rain", "images": slices.Repeat([]string{"https://cdn.example/file"}, 11)}),
		} {
			_, err = plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", invalid)
			require.Error(t, err)
		}
	})

	t.Run("image edit preserves prompt and references and settles only delivered images", func(t *testing.T) {
		const model = "Wonder-Image-2.5-Pro"
		input := map[string]any{"model": model, "prompt": "蓝天 + 海 & 风!", "image": "https://cdn.example/a.png?x=1&y=2", "n": 3, "resolution": "2K"}
		ctx := decode(t, "/v1/images/edits", model, input)
		q := yikeRPC(t, plugin, "buildSubmitRequest", ctx, "SubmitImageGenerationJob")
		assert.Equal(t, "image_to_image", q.Get("JobType"))
		assert.Equal(t, "3", q.Get("N"))
		assert.Equal(t, "2K", q.Get("Resolution"))
		assert.Len(t, q.Get("ClientToken"), 32)
		assert.JSONEq(t, `{"Prompt":"蓝天 + 海 & 风!","Medias":[{"Type":"image","URL":"https://cdn.example/a.png?x=1&y=2"}]}`, q.Get("Input"))
		usage, err := plugin.CallUsage(t.Context(), "extractUsage", ctx)
		require.NoError(t, err)
		assert.EqualValues(t, 3, usage["image_count"])

		job := map[string]any{
			"Status": "Finished", "N": "2", "Output": `{"Medias":[{"OutputUrl":"https://cdn.example/a.jpg"},{"MediaId":"no-url"},{"OutputUrl":"https://cdn.example/b.jpg"}]}`,
		}
		result := map[string]any{"ImageGenerationJob": job}
		query := map[string]any{"model": model, "upstreamModel": model}
		usage, err = plugin.CallUsage(t.Context(), "extractUsageOnComplete", query, map[string]any{"status": "SUCCESS"}, result)
		require.NoError(t, err)
		assert.EqualValues(t, 2, usage["image_count"])
		view := map[string]any{"status": "SUCCESS", "data": result, "created_at": 10}
		rendered, err := plugin.Engine.CallPath(t.Context(), "protocols", []string{"openai_image", "render"}, map[string]any{}, view)
		require.NoError(t, err)
		data := decodePluginValue(t, rendered)["data"]
		assert.Equal(t, []any{map[string]any{"url": "https://cdn.example/a.jpg"}, map[string]any{"url": "https://cdn.example/b.jpg"}}, data)
		invalid := maps.Clone(job)
		invalid["N"] = "99"
		usage, err = plugin.CallUsage(t.Context(), "extractUsageOnComplete", query, map[string]any{"status": "SUCCESS"}, map[string]any{"ImageGenerationJob": invalid})
		require.NoError(t, err)
		assert.NotContains(t, usage, "image_count", "invalid upstream count must leave the reservation intact")
	})

	t.Run("mapped adaptive video reserves per output then polls by private job ID", func(t *testing.T) {
		const model = "Wonder-Select-Prime"
		ctx := decode(t, "/v1/videos", model, map[string]any{
			"model": "video-alias", "prompt": "night", "job_type": "video_edit", "seconds": -1, "n": 2,
			"medias": []any{map[string]any{"type": "video", "url": "https://cdn.example/in.mp4"}},
		})
		q := yikeRPC(t, plugin, "buildSubmitRequest", ctx, "SubmitVideoGenerationJob")
		assert.Equal(t, model, q.Get("Model"))
		assert.Equal(t, "-1", q.Get("Duration"))
		assert.Equal(t, "2", q.Get("N"))
		usage, err := plugin.CallUsage(t.Context(), "extractUsage", ctx)
		require.NoError(t, err)
		assert.EqualValues(t, 90, usage["seconds"])
		submit, err := plugin.CallParseSubmitResponse(t.Context(), ctx, pluginkit.SubmitResponse{StatusCode: 200, Body: map[string]any{"JobId": "ag_private"}})
		require.NoError(t, err)
		query := map[string]any{
			"model": "video-alias", "upstreamModel": model, "taskId": submit.TaskID, "publicTaskId": "task_public",
			"baseUrl": yikeBase, "apiKey": yikeKey, "upstream": ctx["upstream"], "data": submit.TaskData, "state": submit.State,
		}
		q = yikeRPC(t, plugin, "buildQueryRequest", query, "GetVideoGenerationJob")
		assert.Equal(t, "ag_private", q.Get("JobId"))
		for status, want := range map[string]string{"Queuing": "QUEUED", "Executing": "IN_PROGRESS", "Failed": "FAILURE", "Unrecognized": "UNKNOWN", "Finished": "SUCCESS"} {
			body := map[string]any{"VideoGenerationJob": map[string]any{
				"JobId": "ag_private", "Status": status, "Duration": "6", "N": 2,
				"Output": `{"Medias":[{"OutputUrl":"https://cdn.example/a.mp4"},{"OutputUrl":"https://cdn.example/b.mp4"}]}`,
			}}
			result, err := plugin.CallParseTaskResult(t.Context(), query, body, map[string]any{"status": 200})
			require.NoError(t, err)
			assert.Equal(t, want, result.Status, status)
			if status == "Finished" {
				actual, err := plugin.CallUsage(t.Context(), "extractUsageOnComplete", query, map[string]any{"status": result.Status}, body)
				require.NoError(t, err)
				assert.EqualValues(t, 12, actual["seconds"])
			}
		}
	})

	t.Run("Responses maps typed input and does not forward arbitrary RPC parameters", func(t *testing.T) {
		ctx := decode(t, "/v1/responses", "Wonder-Ultra", map[string]any{
			"model": "Wonder-Ultra", "seconds": 30, "enable_audio": false,
			"input": []any{map[string]any{"role": "user", "content": []any{
				map[string]any{"type": "input_text", "text": "animate"},
				map[string]any{"type": "input_image", "image_url": "https://cdn.example/cover.jpg"},
			}}},
			"metadata": map[string]any{"N": 99, "Duration": 99, "UserData": "untrusted"},
			"Output":   "untrusted", "Action": "untrusted",
		})
		ctx["publicTaskId"] = "task_public"
		q := yikeRPC(t, plugin, "buildSubmitRequest", ctx, "SubmitVideoGenerationJob")
		assert.Equal(t, "image_to_video", q.Get("JobType"))
		assert.Equal(t, "30", q.Get("Duration"))
		assert.Equal(t, "1", q.Get("N"))
		assert.JSONEq(t, `{"EnableAudio":false}`, q.Get("JobParameters"))
		assert.NotContains(t, q, "UserData")
		assert.NotContains(t, q, "Output")
		retry := yikeRPC(t, plugin, "buildSubmitRequest", ctx, "SubmitVideoGenerationJob")
		assert.Equal(t, q.Get("ClientToken"), retry.Get("ClientToken"), "retry should be idempotent")
	})

	t.Run("renderers preserve all videos and publish only gateway links", func(t *testing.T) {
		body := map[string]any{"VideoGenerationJob": map[string]any{
			"JobId": "ag_private", "Status": "Finished", "Duration": "10", "N": 2,
			// The GetVideoGenerationJob example retains an extra layer of escaping.
			"Output": `{\"Medias\":[{\"OutputUrl\":\"https://cdn.example/a.mp4\"},{\"OutputUrl\":\"https://cdn.example/b.mp4\"}]}`,
		}}
		task := map[string]any{"task_id": "task_public", "status": "SUCCESS", "data": body, "created_at": 10, "updated_at": 20}
		artifacts, err := plugin.CallListArtifacts(t.Context(), task)
		require.NoError(t, err)
		require.Len(t, artifacts, 2)
		links := map[string]any{}
		for i, artifact := range artifacts {
			links[artifact.Key] = map[string]any{"key": artifact.Key, "type": artifact.Type, "url": fmt.Sprintf("https://gateway.example/%d", i)}
		}
		ctx := map[string]any{"model": "Wonder-Pro", "artifacts": links}
		for _, path := range [][]string{{"openai_video", "render"}, {"openai_responses", "renderFinal"}, {"openai_responses", "renderEvents"}} {
			rendered, err := plugin.Engine.CallPath(t.Context(), "protocols", path, ctx, task)
			require.NoError(t, err)
			switch path[1] {
			case "render":
				renderedMap, ok := rendered.(map[string]any)
				require.True(t, ok)
				assert.Equal(t, "https://gateway.example/0", renderedMap["video_url"])
				assert.Equal(t, "https://gateway.example/0", renderedMap["url"])
			case "renderFinal":
				machine := relay.NewPluginResponsesMachine("task_public", "Wonder-Pro", 10, relay.DefaultPluginProtocolLimits())
				_, err := machine.FinalResponse(rendered, "SUCCESS")
				require.NoError(t, err)
			case "renderEvents":
				stream, err := relay.DecodePluginProtocolEventResult(rendered, relay.DefaultPluginProtocolLimits())
				require.NoError(t, err)
				assert.True(t, stream.Done)
			}
			raw, err := common.Marshal(rendered)
			require.NoError(t, err)
			assert.Contains(t, string(raw), "https://gateway.example/0", path)
			assert.Contains(t, string(raw), "https://gateway.example/1", path)
			assert.NotContains(t, string(raw), "cdn.example", path)
			assert.NotContains(t, string(raw), "ag_private", path)
		}
	})

	t.Run("malformed and unrelated completions never deliver success", func(t *testing.T) {
		query := map[string]any{"model": "Wonder-Pro", "taskId": "ag_expected"}
		for _, job := range []map[string]any{
			{"Status": "Finished", "JobId": "ag_expected", "Output": "invalid"},
			{"Status": "Finished", "JobId": "ag_expected", "Output": `{"Medias":[{"MediaId":"no-url"}]}`},
			{"Status": "Finished", "JobId": "ag_other", "Output": `{"Medias":[{"OutputUrl":"https://cdn.example/a.mp4"}]}`},
		} {
			body := map[string]any{"VideoGenerationJob": job}
			result, err := plugin.CallParseTaskResult(t.Context(), query, body, map[string]any{"status": 200})
			require.NoError(t, err)
			assert.NotEqual(t, "SUCCESS", result.Status)
			assert.Empty(t, result.URL)
		}
		for _, job := range []map[string]any{
			{"Duration": "16", "N": 1},
			{"Duration": "5", "N": 2},
		} {
			job["Output"] = `{"Medias":[{"OutputUrl":"https://cdn.example/a.mp4"}]}`
			actual, err := plugin.CallUsage(t.Context(), "extractUsageOnComplete", query, map[string]any{"status": "SUCCESS"}, map[string]any{"VideoGenerationJob": job})
			require.NoError(t, err)
			assert.NotContains(t, actual, "seconds", "invalid duration or inconsistent N must preserve the reservation")
		}
	})

	t.Run("enhancement only reads the configured OSS prefix", func(t *testing.T) {
		ctx := decode(t, "/v1/videos", "WonderVSR-Pro", map[string]any{
			"model": "WonderVSR-Pro", "input_video": "oss://example/inputs/safe.mp4", "target_short_edge": 1080,
		})
		q := yikeRPC(t, plugin, "buildSubmitRequest", ctx, "SubmitVideoEnhanceJob")
		assert.JSONEq(t, `{"Type":"OSS","Media":"oss://example/inputs/safe.mp4"}`, q.Get("Input"))
		assert.JSONEq(t, `{"Type":"Auto"}`, q.Get("Output"))
		assert.Equal(t, "1080", q.Get("TargetShortEdge"))
		usage, err := plugin.CallUsage(t.Context(), "extractUsage", ctx)
		require.NoError(t, err)
		assert.EqualValues(t, 1, usage["task_count"])
		unconfigured := maps.Clone(ctx)
		delete(unconfigured, "config")
		_, err = plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", unconfigured)
		require.Error(t, err)
	})

	t.Run("enhancement upgrades legacy signed OSS results to HTTPS", func(t *testing.T) {
		query := map[string]any{"model": "WonderVSR-Pro", "taskId": "ag_private"}
		body := map[string]any{"Job": map[string]any{
			"JobId": "ag_private", "Status": "Success",
			"EnhanceResult": map[string]any{"SignedUrl": "http://example.oss-cn-shanghai.aliyuncs.com/a.mp4?Signature=example"},
		}}
		result, err := plugin.CallParseTaskResult(t.Context(), query, body, map[string]any{"status": 200})
		require.NoError(t, err)
		require.Equal(t, "https://example.oss-cn-shanghai.aliyuncs.com/a.mp4?Signature=example", result.URL)
	})

	t.Run("enhanced video download uses the signed URL without channel credentials", func(t *testing.T) {
		const signedURL = "https://cdn.example/video.mp4?Signature=fake"
		body := map[string]any{"Job": map[string]any{
			"JobId": "ag_private", "Status": "Success",
			"EnhanceResult": map[string]any{"OutputUrl": "https://cdn.example/video.mp4", "SignedUrl": signedURL},
		}}
		query := map[string]any{"model": "WonderVSR-Pro", "taskId": "ag_private"}
		result, err := plugin.CallParseTaskResult(t.Context(), query, body, map[string]any{"status": 200})
		require.NoError(t, err)
		require.Equal(t, "SUCCESS", result.Status)
		task := map[string]any{"taskId": "task_public", "status": result.Status, "data": body}
		artifacts, err := plugin.CallListArtifacts(t.Context(), task)
		require.NoError(t, err)
		require.Len(t, artifacts, 1)
		assert.Equal(t, "video", artifacts[0].Type)
		request := maps.Clone(task)
		request["artifactKey"] = artifacts[0].Key
		request["apiKey"] = yikeKey
		request["clientRequest"] = map[string]any{"method": "GET"}
		download, err := plugin.CallRequestDescriptor(t.Context(), "buildContentRequest", request)
		require.NoError(t, err)
		assert.Equal(t, signedURL, download.URL)
		assert.True(t, download.Credentialless)
		assert.Empty(t, download.Headers)
	})

	t.Run("invalid or out of scope requests cannot be sent", func(t *testing.T) {
		for _, ctx := range []map[string]any{
			driver("Wonder-Pro", map[string]any{"prompt": "a", "seconds": 16}),
			driver("Wonder-Image-2", map[string]any{"prompt": "a", "n": 5}),
			driver("Wonder-Standard", map[string]any{"prompt": "a", "n": 1.5}),
			driver("Wonder-Image-2", map[string]any{"prompt": "a", "image": "file:///private/a.png"}),
			driver("WonderVSR-Pro", map[string]any{"input_video": "oss://example/inputs-other/file.mp4"}),
			driver("WonderVSR-Pro", map[string]any{"input_video": "oss://example/inputs/../private/file.mp4"}),
		} {
			_, err := plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", ctx)
			assert.Error(t, err, "%v", ctx["requestBody"])
		}
		ctx := driver("Wonder-Pro", map[string]any{"prompt": "a"})
		ctx["baseUrl"] = yikeBase + ".example"
		_, err := plugin.CallRequestDescriptor(t.Context(), "buildSubmitRequest", ctx)
		require.Error(t, err)
		assert.NotContains(t, err.Error(), "exampleSecret")
	})

	t.Run("official DashScope image/video and Volcengine Ark v3 native routes map cleanly to Yike RPC", func(t *testing.T) {
		// 1. DashScope synchronous multimodal-generation/generation (qwen-image-3.0 with 1664*928)
		imgDecoded, err := plugin.CallRouteDecode(t.Context(), 0, "createDashScopeImage", pluginkit.RouteRequestContext{
			Method: http.MethodPost,
			Path:   "/api/v1/services/aigc/multimodal-generation/generation",
			Body: map[string]any{
				"kind": "json",
				"value": map[string]any{
					"model": "qwen-image-3.0",
					"input": map[string]any{
						"messages": []any{
							map[string]any{
								"role": "user",
								"content": []any{
									map[string]any{"image": "https://cdn.example/ref.png"},
									map[string]any{"text": "warm coffee shop illustration"},
								},
							},
						},
					},
					"parameters": map[string]any{"size": "1664*928", "n": 2},
				},
			},
		})
		require.NoError(t, err)
		imgCtx := driver("qwen-image-3.0", imgDecoded.Result["requestBody"].(map[string]any))
		q := yikeRPC(t, plugin, "buildSubmitRequest", imgCtx, "SubmitImageGenerationJob")
		assert.Equal(t, "qwen-image-3.0", q.Get("Model"))
		assert.Equal(t, "1K", q.Get("Resolution"))
		assert.Equal(t, "16:9", q.Get("AspectRatio"))
		assert.Equal(t, "2", q.Get("N"))
		assert.Equal(t, "image_to_image", q.Get("JobType"))

		syncRender, err := plugin.Engine.CallPath(t.Context(), "native", []string{"dashScopeImageCreated"},
			map[string]any{"artifacts": map[string]any{
				"image-1": map[string]any{"url": "https://chaoxinyun.com/signed/1.png"},
				"image-2": map[string]any{"url": "https://chaoxinyun.com/signed/2.png"},
			}},
			map[string]any{
				"task_id": "task_img_1",
				"status":  "SUCCESS",
				"data":    map[string]any{"ImageGenerationJob": map[string]any{"Status": "Finished", "Output": `{"Medias":[{"OutputUrl":"https://cdn.example/1.png"},{"OutputUrl":"https://cdn.example/2.png"}]}`}},
			},
		)
		require.NoError(t, err)
		syncMap := decodePluginValue(t, syncRender)
		choices := syncMap["output"].(map[string]any)["choices"].([]any)
		content := choices[0].(map[string]any)["message"].(map[string]any)["content"].([]any)
		assert.Equal(t, "https://chaoxinyun.com/signed/1.png", content[0].(map[string]any)["image"])
		assert.EqualValues(t, 2, syncMap["usage"].(map[string]any)["image_count"])

		// 2. DashScope video route on wan3.0-video rejects 21:9 with channel #8 hint
		_, err = plugin.CallRouteDecode(t.Context(), 0, "createDashScopeVideo", pluginkit.RouteRequestContext{
			Method: http.MethodPost,
			Path:   "/api/v1/services/aigc/video-generation/video-synthesis",
			Body: map[string]any{
				"kind": "json",
				"value": map[string]any{
					"model":      "wan3.0-video",
					"input":      map[string]any{"prompt": "wide landscape"},
					"parameters": map[string]any{"ratio": "21:9", "resolution": "720P", "duration": 5},
				},
			},
		})
		require.ErrorContains(t, err, "passage #8")

		// 3. Volcengine Ark v3 route for canonical doubao-seedance-2.0-lite -> Wonder-Standard
		arkCanonical, err := plugin.CallRouteDecode(t.Context(), 0, "createArkVideo", pluginkit.RouteRequestContext{
			Method: http.MethodPost,
			Path:   "/api/v3/contents/generations/tasks",
			Body: map[string]any{
				"kind": "json",
				"value": map[string]any{
					"model":   "doubao-seedance-2.0-lite",
					"content": []any{map[string]any{"type": "text", "text": "misty river --rs 1080p --dur 6"}},
				},
			},
		})
		require.NoError(t, err)
		arkCanonicalCtx := driver("doubao-seedance-2.0-lite", arkCanonical.Result["requestBody"].(map[string]any))
		vqCanonical := yikeRPC(t, plugin, "buildSubmitRequest", arkCanonicalCtx, "SubmitVideoGenerationJob")
		assert.Equal(t, "Wonder-Standard", vqCanonical.Get("Model"))
		assert.Equal(t, "1080P", vqCanonical.Get("Resolution"))
		assert.Equal(t, "6", vqCanonical.Get("Duration"))

		// Legacy alias seedance-2.0-lite -> Wonder-Standard also continues to map cleanly
		arkDecoded, err := plugin.CallRouteDecode(t.Context(), 0, "createArkVideo", pluginkit.RouteRequestContext{
			Method: http.MethodPost,
			Path:   "/api/v3/contents/generations/tasks",
			Body: map[string]any{
				"kind": "json",
				"value": map[string]any{
					"model":   "seedance-2.0-lite",
					"content": []any{map[string]any{"type": "text", "text": "misty river --rs 1080p --dur 6"}},
				},
			},
		})
		require.NoError(t, err)
		arkCtx := driver("Wonder-Standard", arkDecoded.Result["requestBody"].(map[string]any))
		arkCtx["model"] = "seedance-2.0-lite"
		vq := yikeRPC(t, plugin, "buildSubmitRequest", arkCtx, "SubmitVideoGenerationJob")
		assert.Equal(t, "Wonder-Standard", vq.Get("Model"))
		assert.Equal(t, "1080P", vq.Get("Resolution"))
		assert.Equal(t, "6", vq.Get("Duration"))

		// 4. Official Bailian split aliases wan2.7-t2v / wan2.7-i2v, inline Base64, multi-text messages & callback_url
		const tinyB64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
		t2vDecoded, err := plugin.CallRouteDecode(t.Context(), 0, "createDashScopeVideo", pluginkit.RouteRequestContext{
			Method: http.MethodPost,
			Path:   "/api/v1/services/aigc/video-generation/video-synthesis",
			Body: map[string]any{
				"kind": "json",
				"value": map[string]any{
					"model": "wan2.7-t2v",
					"input": map[string]any{
						"prompt":          "bamboo forest in morning mist",
						"negative_prompt": "watermark, text",
					},
					"parameters": map[string]any{
						"resolution":   "1080P",
						"duration":     5,
						"shot_type":    "single",
						"seed":         42,
						"callback_url": "https://hooks.example.com/bailian",
					},
				},
			},
		})
		require.NoError(t, err)
		t2vReq := t2vDecoded.Result["requestBody"].(map[string]any)
		assert.Equal(t, "https://hooks.example.com/bailian", t2vReq["gatewayCallbackUrl"])
		t2vQuery := yikeRPC(t, plugin, "buildSubmitRequest", driver("wan2.7-t2v", t2vReq), "SubmitVideoGenerationJob")
		assert.Equal(t, "wan2.7", t2vQuery.Get("Model"))
		assert.Equal(t, "text_to_video", t2vQuery.Get("JobType"))

		// wan2.7-t2v rejects image inputs post-selection (before billing) so it returns HTTP 400 instead of falling through to alibaba (503)
		badT2V, err := plugin.CallRouteDecode(t.Context(), 0, "createDashScopeVideo", pluginkit.RouteRequestContext{
			Method: http.MethodPost,
			Path:   "/api/v1/services/aigc/image2video/video-synthesis",
			Body: map[string]any{
				"kind":  "json",
				"value": map[string]any{"model": "wan2.7-t2v", "input": map[string]any{"prompt": "x", "img_url": "https://cdn.example/frame.png"}},
			},
		})
		require.NoError(t, err)
		_, err = plugin.CallUsage(t.Context(), "extractUsage", driver("wan2.7-t2v", badT2V.Result["requestBody"].(map[string]any)))
		require.ErrorContains(t, err, "wan2.7-t2v")

		i2vDecoded, err := plugin.CallRouteDecode(t.Context(), 0, "createDashScopeVideo", pluginkit.RouteRequestContext{
			Method: http.MethodPost,
			Path:   "/api/v1/services/aigc/image2video/video-synthesis",
			Body: map[string]any{
				"kind":  "json",
				"value": map[string]any{"model": "wan2.7-i2v", "input": map[string]any{"prompt": "camera zoom in", "head_frame": tinyB64}},
			},
		})
		require.NoError(t, err)
		i2vReq := i2vDecoded.Result["requestBody"].(map[string]any)
		assert.NotContains(t, i2vReq, "libraryVideos")
		i2vReq["medias"] = []any{map[string]any{"type": "image", "url": "https://aliaigc.oss-cn-beijing.aliyuncs.com/staged-head.png"}}
		i2vQuery := yikeRPC(t, plugin, "buildSubmitRequest", driver("wan2.7-i2v", i2vReq), "SubmitVideoGenerationJob")
		assert.Equal(t, "wan2.7", i2vQuery.Get("Model"))
		assert.Equal(t, "image_to_video", i2vQuery.Get("JobType"))

		// Synchronous multimodal-generation/generation accepts inline Base64 & multi-text but rejects callback_url
		b64ImgDecoded, err := plugin.CallRouteDecode(t.Context(), 0, "createDashScopeImage", pluginkit.RouteRequestContext{
			Method: http.MethodPost,
			Path:   "/api/v1/services/aigc/multimodal-generation/generation",
			Body: map[string]any{
				"kind": "json",
				"value": map[string]any{
					"model": "qwen-image-3.0",
					"input": map[string]any{
						"messages": []any{
							map[string]any{
								"role": "user",
								"content": []any{
									map[string]any{"image": tinyB64},
									map[string]any{"text": "replace background"},
									map[string]any{"text": "keep warm lighting"},
								},
							},
						},
					},
				},
			},
		})
		require.NoError(t, err)
		assert.Equal(t, "replace background\nkeep warm lighting", b64ImgDecoded.Result["requestBody"].(map[string]any)["prompt"])

		syncWithCb, err := plugin.CallRouteDecode(t.Context(), 0, "createDashScopeImage", pluginkit.RouteRequestContext{
			Method: http.MethodPost,
			Path:   "/api/v1/services/aigc/multimodal-generation/generation",
			Body: map[string]any{
				"kind": "json",
				"value": map[string]any{
					"model":      "qwen-image-3.0",
					"input":      map[string]any{"prompt": "cat"},
					"parameters": map[string]any{"callback_url": "https://hooks.example.com/sync"},
				},
			},
		})
		require.NoError(t, err)
		assert.Equal(t, "https://hooks.example.com/sync", syncWithCb.Result["requestBody"].(map[string]any)["gatewayCallbackUrl"])

		// External HTTPS reference video on Yike Wan 3 reserves 15s and preserves reservation unless upstream reports InputVideoDuration
		extWanCtx := decode(t, "/v1/videos", "wan3.0-video-prime", map[string]any{
			"model": "wan3.0-video-prime", "prompt": "restyle", "seconds": 5, "input_video": "https://cdn.example/ext.mp4",
		})
		extFacts, err := plugin.CallUsage(t.Context(), "extractUsage", extWanCtx)
		require.NoError(t, err)
		assert.EqualValues(t, 15, extFacts["input_seconds"])
		extSub, err := plugin.CallParseSubmitResponse(t.Context(), extWanCtx, pluginkit.SubmitResponse{StatusCode: 200, Body: map[string]any{"JobId": "job_ext"}})
		require.NoError(t, err)
		extWanCtx["state"] = extSub.State
		extJob := map[string]any{"Duration": "5", "N": 1, "Output": `{"Medias":[{"OutputUrl":"https://cdn.example/out.mp4"}]}`}
		extNoUsage, err := plugin.CallUsage(t.Context(), "extractUsageOnComplete", extWanCtx, map[string]any{"status": "SUCCESS"}, map[string]any{"VideoGenerationJob": extJob})
		require.NoError(t, err)
		assert.NotContains(t, extNoUsage, "input_seconds")
		extJob["Usage"] = map[string]any{"InputVideoDuration": 4.5}
		extWithUsage, err := plugin.CallUsage(t.Context(), "extractUsageOnComplete", extWanCtx, map[string]any{"status": "SUCCESS"}, map[string]any{"VideoGenerationJob": extJob})
		require.NoError(t, err)
		assert.EqualValues(t, 4.5, extWithUsage["input_seconds"])
	})
}
