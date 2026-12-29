package controller

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

func isImageOnlyTaskAction(action string) bool {
	switch strings.ToLower(strings.TrimSpace(action)) {
	case "text_to_image", "image_to_image", "generate_image", "edit_image":
		return true
	default:
		return false
	}
}

func taskProgressPercent(raw string, status model.TaskStatus) int {
	if status == model.TaskStatusSuccess {
		return 100
	}
	trimmed := strings.TrimSuffix(strings.TrimSpace(raw), "%")
	if n, err := strconv.Atoi(trimmed); err == nil && n >= 0 && n <= 100 {
		return n
	}
	return 0
}

// ListOpenAIVideos serves `GET /v1/videos` for official OpenAI Python/Node SDK
// `client.videos.list(limit=..., order=..., after=...)` compatibility.
func ListOpenAIVideos(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	common.SetAdminUpstreamSkipBody(c, true)
	isAdminToken := common.IsAdminTokenRequest(c)
	userID := c.GetInt("id")
	if userID <= 0 {
		videoProxyError(c, http.StatusUnauthorized, "authentication_error", "Invalid API key")
		return
	}

	limit := 20
	if rawLimit := strings.TrimSpace(c.Query("limit")); rawLimit != "" {
		parsed, err := strconv.Atoi(rawLimit)
		if err != nil || parsed < 1 || parsed > 100 {
			videoProxyError(c, http.StatusBadRequest, "invalid_request_error", "limit must be an integer between 1 and 100")
			return
		}
		limit = parsed
	}
	order := strings.ToLower(strings.TrimSpace(c.DefaultQuery("order", "desc")))
	if order != "asc" && order != "desc" {
		videoProxyError(c, http.StatusBadRequest, "invalid_request_error", "order must be asc or desc")
		return
	}
	afterTaskID := strings.TrimSpace(c.Query("after"))

	query := model.DB.Model(&model.Task{}).Where("user_id = ?", userID)
	if afterTaskID != "" {
		var cursor model.Task
		if err := model.DB.Select("id").Where("user_id = ? AND task_id = ?", userID, afterTaskID).First(&cursor).Error; err != nil {
			videoProxyError(c, http.StatusBadRequest, "invalid_request_error", "cursor task not found")
			return
		}
		if order == "asc" {
			query = query.Where("id > ?", cursor.ID)
		} else {
			query = query.Where("id < ?", cursor.ID)
		}
	}

	orderClause := "id DESC"
	if order == "asc" {
		orderClause = "id ASC"
	}

	var rows []model.Task
	if err := query.Order(orderClause).Limit(limit*3 + 1).Find(&rows).Error; err != nil {
		videoProxyError(c, http.StatusInternalServerError, "server_error", "Failed to list video tasks")
		return
	}

	items := make([]gin.H, 0, limit)
	hasMore := false
	for i := range rows {
		t := &rows[i]
		if !t.ResultRetrievable() || isImageOnlyTaskAction(t.Action) {
			continue
		}
		if len(items) >= limit {
			hasMore = true
			break
		}
		createdAt := t.CreatedAt
		if createdAt == 0 {
			createdAt = t.SubmitTime
		}
		modelName := strings.TrimSpace(t.Properties.OriginModelName)
		if modelName == "" {
			modelName = strings.TrimSpace(t.Properties.UpstreamModelName)
		}
		entry := gin.H{
			"id":         t.TaskID,
			"object":     "video",
			"model":      modelName,
			"status":     t.Status.ToVideoStatus(),
			"created_at": createdAt,
			"progress":   taskProgressPercent(t.Progress, t.Status),
		}
		if t.Status == model.TaskStatusSuccess {
			completedAt := t.FinishTime
			if completedAt == 0 {
				completedAt = t.UpdatedAt
			}
			if completedAt > 0 {
				entry["completed_at"] = completedAt
			}
			videoURL, err := service.BuildTaskArtifactContentURL(t.TaskID, "video")
			if err != nil || videoURL == "" {
				videoURL = "/v1/videos/" + t.TaskID + "/content"
			}
			entry["video_url"] = videoURL
			entry["url"] = videoURL
			entry["outputs"] = []gin.H{{"url": videoURL}}
		} else if t.Status == model.TaskStatusFailure {
			code, reason := classifyPublicVideoTaskFailure(t.PublicFailReason(), "task_failed")
			entry["error"] = gin.H{"code": code, "message": reason}
		}
		if isAdminToken {
			if upstreamInfo := service.BuildAdminTaskUpstreamInfo(t); upstreamInfo != nil {
				entry["cxy_upstream"] = upstreamInfo
			}
		}
		items = append(items, entry)
	}

	resp := gin.H{
		"object":   "list",
		"data":     items,
		"has_more": hasMore,
	}
	if len(items) > 0 {
		resp["first_id"] = items[0]["id"]
		resp["last_id"] = items[len(items)-1]["id"]
	}
	c.JSON(http.StatusOK, resp)
}

func classifyPublicVideoTaskFailure(rawReason, defaultCode string) (string, string) {
	reason := strings.TrimSpace(rawReason)
	if reason == "" || reason == "Video generation failed or was cancelled" {
		return defaultCode, "Video generation failed"
	}
	if after, ok := strings.CutPrefix(reason, "DataInspectionFailed:"); ok {
		code := "content_policy_violation"
		if defaultCode == "InternalServiceError" {
			code = "ContentModerationFailed"
		}
		msg := sanitizePublicSubmissionMessage(after)
		if msg == "" {
			msg = "Input content failed safety moderation."
		}
		return code, msg
	}
	if after, ok := strings.CutPrefix(reason, "InvalidParameter:"); ok {
		code := "invalid_parameter"
		if defaultCode == "InternalServiceError" {
			code = "InvalidParameter"
		}
		msg := sanitizePublicSubmissionMessage(after)
		if msg == "" {
			msg = "Invalid media or parameter in video request."
		}
		return code, msg
	}
	if pubCode, pubMsg, ok := extractPublicProtocolSubmissionFailure(reason); ok {
		if defaultCode == "InternalServiceError" {
			if pubCode == "content_policy_violation" {
				return "ContentModerationFailed", pubMsg
			}
			return "InvalidParameter", pubMsg
		}
		return pubCode, pubMsg
	}
	return defaultCode, reason
}

var (
	publicErrBearerPattern    = regexp.MustCompile(`(?i)Bearer\s+[A-Za-z0-9._~+/-]+=*`)
	publicErrSkPattern        = regexp.MustCompile(`\bsk-[A-Za-z0-9_-]{8,}\b`)
	publicErrURLPattern       = regexp.MustCompile(`(?i)https?:(?://|\\\/\\\/)(?:\\\/|[^\s"'<>\\)])+`)
	publicErrReqIDParenPat    = regexp.MustCompile(`(?i)\s*\(request id:\s*[^)]+\)`)
	publicErrReqIDBracketPat  = regexp.MustCompile(`(?i)\s*\[request_id:\s*[^\]]+\]`)
	publicErrModerationCodeRe = regexp.MustCompile(`(?i)^(?:DataInspectionFailed|InputDataInspectionFailed|OutputDataInspectionFailed|ContentModeration[A-Za-z0-9_.]*|Safety[A-Za-z0-9_.]*|SensitiveContent[A-Za-z0-9_.]*|ContentPolicy[A-Za-z0-9_.]*|Moderation[A-Za-z0-9_.]*|content_policy_violation|moderation_blocked|content_filter|safety_violation|1005|1027)$`)
	publicErrModerationMsgRe  = regexp.MustCompile(`(?i)(?:DataInspectionFailed|审核未通过|审核不通过|审核失败|内容审核|安全审核|图片审核|图像审核|音频审核|视频审核|文本审核|涉及敏感|敏感内容|违规内容|内容违规|涉嫌违规|涉黄|涉政|涉暴|违禁|不良信息|风控拦截|安全策略|inappropriate content|content moderation|moderation failed|image moderation|safety (?:check|system|filter|policy)|content policy|policy violation|nsfw|prohibited content)`)
	publicErrParamCodeRe      = regexp.MustCompile(`(?i)^(?:InvalidParameter(?:\.[A-Za-z0-9_]+)?|InvalidFile(?:\.[A-Za-z0-9_]+)?|InvalidInput(?:\.[A-Za-z0-9_]+)?|InvalidMedia(?:\.[A-Za-z0-9_]+)?|InvalidAudio(?:\.[A-Za-z0-9_]+)?|InvalidImage(?:\.[A-Za-z0-9_]+)?|InvalidVideo(?:\.[A-Za-z0-9_]+)?|BadRequest(?:\.[A-Za-z0-9_]+)?|invalid_parameter|invalid_value|unsupported_parameter|media_invalid|2013)$`)
	publicErrParamMsgRe       = regexp.MustCompile(`(?i)(?:reference_audio|reference_video|reference_image|first_frame|last_frame|input_reference|image_url|video_url|audio_url|参考音频|参考视频|参考图|首帧|尾帧|音频时长|视频时长|时长超过|时长不能|超过\s*\d+\s*(?:秒|s|sec)|大于\s*\d+\s*(?:秒|s|sec)|小于\s*\d+\s*(?:秒|s|sec)|不能超过\s*\d+|图片尺寸|图片格式|图片大小|图片分辨率|音频格式|音频大小|视频格式|分辨率不支持|宽高比|画幅比例|(?:audio|video|image|media|frame|clip|file)\s+(?:duration|length|size|format|resolution|dimension|aspect|ratio|url|codec|frame|fps|too\s+long|too\s+short|too\s+large|too\s+small|exceeds?|invalid|unsupported|corrupt|download)|exceeds?\s+(?:the\s+)?(?:max(?:imum)?\s+)?(?:\d+\s*(?:s|sec|seconds|mb|mib)|duration|limit)|must\s+be\s+between\s+\d+)`)
	publicErrInternalSecretRe = regexp.MustCompile(`(?i)\b(?:api[_ -]?key|invalid token|insufficient[ _-]?quota|account balance|upstream channel|redis|postgres|sqlite|syntax error|panic|stack trace)\b`)
)

func sanitizePublicSubmissionMessage(raw string) string {
	msg := strings.TrimSpace(raw)
	if msg == "" {
		return ""
	}
	msg = publicErrBearerPattern.ReplaceAllString(msg, "Bearer [redacted]")
	msg = publicErrSkPattern.ReplaceAllString(msg, "[redacted]")
	msg = publicErrURLPattern.ReplaceAllString(msg, "[media_url]")
	msg = publicErrReqIDParenPat.ReplaceAllString(msg, "")
	msg = publicErrReqIDBracketPat.ReplaceAllString(msg, "")
	msg = strings.Join(strings.Fields(msg), " ")
	if len(msg) > 300 {
		msg = strings.TrimSpace(msg[:300])
	}
	return msg
}

func collectPublicFailureCandidates(node any, depth int, codes *[]string, messages *[]string) {
	if node == nil || depth > 4 {
		return
	}
	switch v := node.(type) {
	case string:
		s := strings.TrimSpace(v)
		if s == "" {
			return
		}
		if (strings.HasPrefix(s, "{") && strings.HasSuffix(s, "}")) || (strings.HasPrefix(s, `"{`) && strings.HasSuffix(s, `}"`)) {
			var decoded any
			if json.Unmarshal([]byte(s), &decoded) == nil {
				collectPublicFailureCandidates(decoded, depth+1, codes, messages)
				return
			}
		}
		if after, ok := strings.CutPrefix(s, "DataInspectionFailed:"); ok {
			*codes = append(*codes, "DataInspectionFailed")
			*messages = append(*messages, strings.TrimSpace(after))
			return
		}
		if after, ok := strings.CutPrefix(s, "InvalidParameter:"); ok {
			*codes = append(*codes, "InvalidParameter")
			*messages = append(*messages, strings.TrimSpace(after))
			return
		}
		*messages = append(*messages, s)
	case map[string]any:
		for _, ck := range []string{"code", "error_code", "err_code", "status_code"} {
			if rawVal, exists := v[ck]; exists && rawVal != nil {
				str := strings.TrimSpace(fmt.Sprint(rawVal))
				if str != "" && str != "0" {
					*codes = append(*codes, str)
				}
			}
		}
		for _, mk := range []string{"message", "fail_reason", "err_msg", "error_msg", "status_msg", "reason", "detail"} {
			if rawMsg, ok := v[mk].(string); ok && strings.TrimSpace(rawMsg) != "" {
				collectPublicFailureCandidates(rawMsg, depth+1, codes, messages)
			}
		}
		for _, nested := range []string{"error", "output", "data", "base_resp"} {
			if child, exists := v[nested]; exists && child != nil {
				collectPublicFailureCandidates(child, depth+1, codes, messages)
			}
		}
	}
}

func extractPublicProtocolSubmissionFailure(raw string) (string, string, bool) {
	var codes []string
	var messages []string
	collectPublicFailureCandidates(raw, 0, &codes, &messages)
	var cleanMsg string
	for _, m := range messages {
		if c := sanitizePublicSubmissionMessage(m); c != "" {
			cleanMsg = c
			break
		}
	}
	if cleanMsg != "" && publicErrInternalSecretRe.MatchString(cleanMsg) {
		return "", "", false
	}
	for _, code := range codes {
		if publicErrModerationCodeRe.MatchString(code) {
			if cleanMsg == "" {
				cleanMsg = "Input content failed safety moderation."
			}
			return "content_policy_violation", cleanMsg, true
		}
	}
	if cleanMsg != "" && publicErrModerationMsgRe.MatchString(cleanMsg) {
		return "content_policy_violation", cleanMsg, true
	}
	for _, code := range codes {
		if publicErrParamCodeRe.MatchString(code) {
			if cleanMsg == "" {
				cleanMsg = "Invalid media or parameter in video request."
			}
			return "invalid_parameter", cleanMsg, true
		}
	}
	if cleanMsg != "" && publicErrParamMsgRe.MatchString(cleanMsg) {
		return "invalid_parameter", cleanMsg, true
	}
	return "", "", false
}

func toArkVideoTaskStatus(status model.TaskStatus) string {
	switch status {
	case model.TaskStatusInProgress:
		return "running"
	case model.TaskStatusSuccess:
		return "succeeded"
	case model.TaskStatusFailure:
		return "failed"
	default:
		return "queued"
	}
}

// ListArkContentGenerationTasks serves `GET /api/v3/contents/generations/tasks`
// for official Volcengine Ark SDK `client.content_generation.tasks.list(...)`.
func ListArkContentGenerationTasks(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	common.SetAdminUpstreamSkipBody(c, true)
	isAdminToken := common.IsAdminTokenRequest(c)
	userID := c.GetInt("id")
	if userID <= 0 {
		c.JSON(http.StatusUnauthorized, gin.H{"error": gin.H{"code": "AuthenticationError", "message": "Invalid API key"}})
		return
	}

	pageNum := 1
	if rawPage := strings.TrimSpace(c.Query("page_num")); rawPage != "" {
		parsed, err := strconv.Atoi(rawPage)
		if err != nil || parsed < 1 || parsed > 100000 {
			c.JSON(http.StatusBadRequest, gin.H{"error": gin.H{"code": "InvalidParameter", "message": "invalid page_num"}})
			return
		}
		pageNum = parsed
	}
	pageSize := 20
	if rawSize := strings.TrimSpace(c.Query("page_size")); rawSize != "" {
		parsed, err := strconv.Atoi(rawSize)
		if err != nil || parsed < 1 || parsed > 100 {
			c.JSON(http.StatusBadRequest, gin.H{"error": gin.H{"code": "InvalidParameter", "message": "page_size must be between 1 and 100"}})
			return
		}
		pageSize = parsed
	}

	filterStatus := strings.ToLower(strings.TrimSpace(c.Query("filter.status")))
	if filterStatus == "" {
		filterStatus = strings.ToLower(strings.TrimSpace(c.Query("status")))
	}
	filterModel := strings.TrimSpace(c.Query("filter.model"))
	if filterModel == "" {
		filterModel = strings.TrimSpace(c.Query("model"))
	}
	filterTaskIDs := c.QueryArray("filter.task_ids")
	if len(filterTaskIDs) == 0 {
		if csv := strings.TrimSpace(c.Query("task_ids")); csv != "" {
			for part := range strings.SplitSeq(csv, ",") {
				if trimmed := strings.TrimSpace(part); trimmed != "" {
					filterTaskIDs = append(filterTaskIDs, trimmed)
				}
			}
		}
	}

	query := model.DB.Model(&model.Task{}).Where("user_id = ?", userID)
	switch filterStatus {
	case "":
	case "queued":
		query = query.Where("status IN ?", []model.TaskStatus{model.TaskStatusNotStart, model.TaskStatusSubmitted, model.TaskStatusQueued})
	case "running":
		query = query.Where("status = ?", model.TaskStatusInProgress)
	case "succeeded":
		query = query.Where("status = ?", model.TaskStatusSuccess)
	case "failed", "cancelled":
		query = query.Where("status = ?", model.TaskStatusFailure)
	default:
		c.JSON(http.StatusBadRequest, gin.H{"error": gin.H{"code": "InvalidParameter", "message": "invalid filter.status"}})
		return
	}
	if len(filterTaskIDs) > 0 {
		query = query.Where("task_id IN ?", filterTaskIDs)
	}

	var rows []model.Task
	if err := query.Order("id DESC").Limit(500).Find(&rows).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": gin.H{"code": "InternalServiceError", "message": "Failed to query tasks"}})
		return
	}

	filtered := make([]*model.Task, 0, len(rows))
	for i := range rows {
		t := &rows[i]
		if !t.ResultRetrievable() || isImageOnlyTaskAction(t.Action) {
			continue
		}
		modelName := strings.TrimSpace(t.Properties.OriginModelName)
		if modelName == "" {
			modelName = strings.TrimSpace(t.Properties.UpstreamModelName)
		}
		if filterModel != "" && !strings.EqualFold(modelName, filterModel) {
			continue
		}
		filtered = append(filtered, t)
	}

	total := len(filtered)
	start := (pageNum - 1) * pageSize
	end := min(start+pageSize, total)
	items := make([]gin.H, 0, max(0, end-start))
	if start < total {
		for _, t := range filtered[start:end] {
			createdAt := t.CreatedAt
			if createdAt == 0 {
				createdAt = t.SubmitTime
			}
			updatedAt := t.UpdatedAt
			if updatedAt == 0 {
				updatedAt = max(t.FinishTime, createdAt)
			}
			modelName := strings.TrimSpace(t.Properties.OriginModelName)
			if modelName == "" {
				modelName = strings.TrimSpace(t.Properties.UpstreamModelName)
			}
			entry := gin.H{
				"id":         t.TaskID,
				"model":      modelName,
				"status":     toArkVideoTaskStatus(t.Status),
				"created_at": createdAt,
				"updated_at": updatedAt,
			}
			if t.Status == model.TaskStatusSuccess {
				videoURL, err := service.BuildTaskArtifactContentURL(t.TaskID, "video")
				if err != nil || videoURL == "" {
					videoURL = "/v1/videos/" + t.TaskID + "/content"
				}
				entry["content"] = gin.H{"video_url": videoURL}
			} else if t.Status == model.TaskStatusFailure {
				code, reason := classifyPublicVideoTaskFailure(t.PublicFailReason(), "InternalServiceError")
				entry["error"] = gin.H{"code": code, "message": reason}
			}
			if isAdminToken {
				if upstreamInfo := service.BuildAdminTaskUpstreamInfo(t); upstreamInfo != nil {
					entry["cxy_upstream"] = upstreamInfo
				}
			}
			items = append(items, entry)
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"total": total,
		"items": items,
	})
}

// MiniMaxRetrieveFileContent serves `GET /v1/files/retrieve_content?file_id=...`
// for official MiniMax Files API direct binary stream compatibility.
func MiniMaxRetrieveFileContent(c *gin.Context) {
	fileID := strings.TrimSpace(c.Query("file_id"))
	if fileID == "" {
		c.JSON(http.StatusOK, gin.H{
			"base_resp": gin.H{
				"status_code": 2013,
				"status_msg":  "file_id is required",
			},
		})
		return
	}
	c.Params = append(c.Params, gin.Param{Key: "task_id", Value: fileID})
	VideoProxy(c)
}
