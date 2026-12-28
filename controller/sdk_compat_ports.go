package controller

import (
	"net/http"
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
			reason := strings.TrimSpace(t.PublicFailReason())
			if reason == "" {
				reason = "Video generation failed"
			}
			entry["error"] = gin.H{"code": "task_failed", "message": reason}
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
				reason := strings.TrimSpace(t.PublicFailReason())
				if reason == "" {
					reason = "Video generation failed"
				}
				entry["error"] = gin.H{"code": "InternalServiceError", "message": reason}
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
