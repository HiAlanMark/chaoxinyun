package middleware

import (
	"io"
	"mime"
	"slices"
	"strings"

	"github.com/MoeForge/moego/ojson"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	taskdto "github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

// rewriteTaskPluginJSONModel patches the top-level JSON "model" field and
// replaces BodyStorage. Non-JSON bodies are left untouched.
func rewriteTaskPluginJSONModel(c *gin.Context, spelling string) error {
	mediaType, _, err := mime.ParseMediaType(c.GetHeader("Content-Type"))
	if err != nil {
		return nil
	}
	if mediaType != "application/json" && !strings.HasSuffix(mediaType, "+json") {
		return nil
	}
	storage, err := common.GetBodyStorage(c)
	if err != nil {
		return err
	}
	raw, err := storage.Bytes()
	if err != nil {
		return err
	}
	patched, err := ojson.SetBytes(raw, "model", spelling)
	if err != nil {
		return err
	}
	newStorage, err := common.CreateBodyStorage(patched)
	if err != nil {
		return err
	}
	_ = storage.Close()
	c.Set(common.KeyBodyStorage, newStorage)
	c.Set(common.KeyRequestBody, nil)
	c.Request.Body = io.NopCloser(newStorage)
	c.Request.ContentLength = int64(len(patched))
	return nil
}

func requestCandidateGroups(c *gin.Context) []string {
	if c == nil {
		return []string{"default"}
	}
	usingGroup := common.GetContextKeyString(c, constant.ContextKeyUsingGroup)
	userGroup := common.GetContextKeyString(c, constant.ContextKeyUserGroup)
	if usingGroup == "auto" {
		if groups := service.GetRequestAutoGroups(c, userGroup); len(groups) > 0 {
			return groups
		}
	}
	if usingGroup != "" && usingGroup != "auto" {
		return []string{usingGroup}
	}
	if userGroup != "" {
		return []string{userGroup}
	}
	return []string{"default"}
}

func bodyMapHasImageReference(bodyMap map[string]any) bool {
	if len(bodyMap) == 0 {
		return false
	}
	for _, key := range []string{"image", "images", "image_url", "img_url", "first_frame_url", "last_frame_url", "input_reference", "media", "medias"} {
		if v, exists := bodyMap[key]; exists && v != nil && v != "" {
			return true
		}
	}
	if inputMap, ok := bodyMap["input"].(map[string]any); ok {
		for _, key := range []string{"img_url", "first_frame_url", "last_frame_url", "image_url", "media", "medias", "images"} {
			if v, exists := inputMap[key]; exists && v != nil && v != "" {
				return true
			}
		}
	}
	return false
}

func jsonStorageHasImageReference(c *gin.Context) bool {
	if c == nil || !strings.HasPrefix(c.GetHeader("Content-Type"), "application/json") {
		return false
	}
	storage, err := common.GetBodyStorage(c)
	if err != nil {
		return false
	}
	defer func() {
		_, _ = storage.Seek(0, io.SeekStart)
		c.Request.Body = io.NopCloser(storage)
	}()
	results, err := common.ReadBodyJSONFields(
		storage,
		"image", "images", "image_url", "img_url", "first_frame_url", "last_frame_url",
		"input_reference", "media", "medias", "input.img_url", "input.first_frame_url", "input.media",
	)
	if err != nil {
		return false
	}
	for _, r := range results {
		if r.Exists() && r.Type != ojson.Null && strings.TrimSpace(r.Raw) != `""` && strings.TrimSpace(r.Raw) != "[]" {
			return true
		}
	}
	return false
}

func resolveCanonicalRequestModel(c *gin.Context, raw string, bodyMap map[string]any) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return trimmed
	}
	hasImage := bodyMapHasImageReference(bodyMap)
	if !hasImage && bodyMap == nil {
		hasImage = jsonStorageHasImageReference(c)
	}
	return model.ResolveConfiguredModelID(requestCandidateGroups(c), trimmed, hasImage)
}

func inferResolutionFromSize(rawSize string) string {
	switch strings.ToLower(strings.TrimSpace(rawSize)) {
	case "854x480", "480x854", "864x496", "496x864", "640x640", "752x560", "560x752", "992x432", "480p":
		return "480P"
	case "1280x720", "720x1280", "960x960", "1112x834", "834x1112", "1470x630", "720p":
		return "720P"
	case "1344x768", "768x1344", "768x768", "1024x768", "768x1024", "1536x672", "768p":
		return "768P"
	case "1920x1080", "1080x1920", "1440x1440", "1664x1248", "1248x1664", "2206x946", "1080p":
		return "1080P"
	case "3840x2160", "2160x3840", "2880x2880", "3326x2494", "2494x3326", "4398x1886", "4k":
		return "4K"
	case "1024x1024", "1k":
		return "1K"
	case "2048x2048", "2k":
		return "2K"
	default:
		return ""
	}
}

func extractRequestMediaSpec(c *gin.Context) (resolution, outputFormat, aspectRatio string) {
	if c == nil {
		return "", "", ""
	}
	if taskReq, exists := c.Get("task_request"); exists {
		if reqMap, ok := taskReq.(map[string]any); ok {
			res, _ := reqMap["resolution"].(string)
			dyn, _ := reqMap["dynamic_range"].(string)
			sizeVal, _ := reqMap["size"].(string)
			outFmt, _ := reqMap["output_format"].(string)
			ratioVal, _ := reqMap["ratio"].(string)
			if ratioVal == "" {
				ratioVal, _ = reqMap["aspect_ratio"].(string)
			}
			if params, ok := reqMap["parameters"].(map[string]any); ok {
				if res == "" {
					res, _ = params["resolution"].(string)
				}
				if dyn == "" {
					dyn, _ = params["dynamic_range"].(string)
				}
				if sizeVal == "" {
					sizeVal, _ = params["size"].(string)
				}
				if outFmt == "" {
					outFmt, _ = params["output_format"].(string)
				}
				if ratioVal == "" {
					ratioVal, _ = params["ratio"].(string)
				}
			}
			resolution = strings.ToUpper(strings.TrimSpace(res))
			if resolution == "" && sizeVal != "" {
				resolution = inferResolutionFromSize(sizeVal)
			}
			if resolution == "4K" && strings.EqualFold(strings.TrimSpace(dyn), "hdr") {
				resolution = "4K HDR"
			}
			outputFormat = strings.ToUpper(strings.TrimSpace(outFmt))
			aspectRatio = strings.TrimSpace(ratioVal)
			if resolution != "" || outputFormat != "" || aspectRatio != "" {
				return resolution, outputFormat, aspectRatio
			}
		}
	}
	if c.Request == nil || !strings.HasPrefix(c.GetHeader("Content-Type"), "application/json") {
		return "", "", ""
	}
	storage, err := common.GetBodyStorage(c)
	if err != nil {
		return "", "", ""
	}
	defer func() {
		_, _ = storage.Seek(0, io.SeekStart)
		c.Request.Body = io.NopCloser(storage)
	}()
	results, err := common.ReadBodyJSONFields(
		storage,
		"resolution", "parameters.resolution",
		"dynamic_range", "parameters.dynamic_range",
		"size", "parameters.size",
		"output_format", "parameters.output_format",
		"ratio", "aspect_ratio", "parameters.ratio", "parameters.aspect_ratio",
	)
	if err != nil || len(results) < 12 {
		return "", "", ""
	}
	pick := func(indices ...int) string {
		for _, idx := range indices {
			if results[idx].Exists() && results[idx].Type == ojson.String {
				if s := strings.TrimSpace(results[idx].String()); s != "" {
					return s
				}
			}
		}
		return ""
	}
	res := strings.ToUpper(pick(0, 1))
	dyn := pick(2, 3)
	sizeVal := pick(4, 5)
	if res == "" && sizeVal != "" {
		res = inferResolutionFromSize(sizeVal)
	}
	if res == "4K" && strings.EqualFold(dyn, "hdr") {
		res = "4K HDR"
	}
	return res, strings.ToUpper(pick(6, 7)), pick(8, 9, 10, 11)
}

// applyRequestPassageConstraints attaches user-group passage visibility,
// per-passage capability specification filters, and API-key passage pinning
// before channel selection runs.
func applyRequestPassageConstraints(c *gin.Context, shouldSelectChannel bool) {
	if c == nil {
		return
	}
	constraints := service.GetChannelConstraints(c)
	userGroup := common.GetContextKeyString(c, constant.ContextKeyUserGroup)
	if !slices.ContainsFunc(constraints.Filters, func(f taskdto.ChannelFilter) bool {
		return f.Kind == taskdto.FilterPassageAccess
	}) {
		constraints.AddFilter(taskdto.ChannelFilter{
			Kind:      taskdto.FilterPassageAccess,
			UserGroup: userGroup,
		})
	}
	if shouldSelectChannel {
		res, outFmt, ratioVal := extractRequestMediaSpec(c)
		if (res != "" || outFmt != "" || ratioVal != "") && !slices.ContainsFunc(constraints.Filters, func(f taskdto.ChannelFilter) bool {
			return f.Kind == taskdto.FilterPassageCapability
		}) {
			constraints.AddFilter(taskdto.ChannelFilter{
				Kind:         taskdto.FilterPassageCapability,
				Resolution:   res,
				OutputFormat: outFmt,
				AspectRatio:  ratioVal,
			})
		}
		if tokenChannelID := c.GetInt("token_channel_id"); tokenChannelID > 0 {
			c.Set("customer_channel_confirmed", true)
			if !slices.ContainsFunc(constraints.Pins, func(p taskdto.ChannelPin) bool {
				return p.Source == taskdto.PinSourceToken && p.ChannelId == tokenChannelID
			}) {
				constraints.AddPin(taskdto.ChannelPin{
					ChannelId: tokenChannelID,
					Source:    taskdto.PinSourceToken,
					Rank:      taskdto.PinRankToken,
					RetryMode: taskdto.PinRetrySingleAttempt,
				})
			}
		}
	}
}
