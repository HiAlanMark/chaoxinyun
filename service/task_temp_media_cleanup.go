package service

import (
	"context"
	"errors"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/arkmedia"
	"github.com/bytedance/gopkg/util/gopool"
	"gorm.io/gorm"
)

const presignedUploadWindowGraceSeconds int64 = 660

var (
	taskTempMediaCleanupWait sync.WaitGroup

	mediaObjectDeleteHookMu sync.RWMutex
	mediaObjectDeleteHook   func(ctx context.Context, asset model.MediaAsset) error
)

// SetMediaObjectDeleterForTest overrides arkmedia.DeleteObject during unit tests
// and returns a restore function.
func SetMediaObjectDeleterForTest(fn func(ctx context.Context, asset model.MediaAsset) error) func() {
	mediaObjectDeleteHookMu.Lock()
	prev := mediaObjectDeleteHook
	mediaObjectDeleteHook = fn
	mediaObjectDeleteHookMu.Unlock()
	return func() {
		mediaObjectDeleteHookMu.Lock()
		mediaObjectDeleteHook = prev
		mediaObjectDeleteHookMu.Unlock()
	}
}

// WaitTaskTemporaryMediaCleanups waits for all background temporary-media
// cleanup goroutines to finish (used by deterministic unit tests).
func WaitTaskTemporaryMediaCleanups() {
	taskTempMediaCleanupWait.Wait()
}

func deleteMediaAssetObject(ctx context.Context, asset model.MediaAsset) error {
	mediaObjectDeleteHookMu.RLock()
	hook := mediaObjectDeleteHook
	mediaObjectDeleteHookMu.RUnlock()
	if hook != nil {
		return hook(ctx, asset)
	}
	return arkmedia.DeleteObject(ctx, asset)
}

// ReleaseStagedInlineObjectsAsync deletes ephemeral inline-ref-v1 objects when
// a submission fails before a durable model.Task row is created.
func ReleaseStagedInlineObjectsAsync(refs []string) {
	if len(refs) == 0 {
		return
	}
	copied := slices.Clone(refs)
	taskTempMediaCleanupWait.Add(1)
	gopool.Go(func() {
		defer taskTempMediaCleanupWait.Done()
		ctx := context.Background()
		for _, ref := range copied {
			if strings.TrimSpace(ref) == "" {
				continue
			}
			if err := arkmedia.DeleteStagedInlineObject(ctx, ref); err != nil && !errors.Is(err, arkmedia.ErrUnavailable) {
				logger.LogDebug(ctx, "staged inline media cleanup skipped for %s: %v", ref, err)
			}
		}
	})
}

// ReleaseTaskTemporaryMedia asynchronously cleans up temporary media consumed
// by a task once the task reaches a terminal state:
//   - Staged inline Base64/multipart objects (StagedInlineObjects) are deleted
//     from OSS/TOS on any terminal state (SUCCESS or FAILURE).
//   - Free temporary pool assets (grant_id == 0 in TemporaryAssetIDs) are
//     immediately retired (freeing 1 GB pool quota and revoking access) and
//     deleted from OSS/TOS as soon as upstream returns a generation result
//     (TaskStatusSuccess), unless another active in-flight task of the same
//     user is still referencing the same asset ID. Paid long-term storage
//     assets (grant_id > 0) are never touched.
func ReleaseTaskTemporaryMedia(task *model.Task) {
	if task == nil {
		return
	}
	if task.Status != model.TaskStatusSuccess && task.Status != model.TaskStatusFailure {
		return
	}
	hasInline := len(task.PrivateData.StagedInlineObjects) > 0
	hasTempAssets := task.Status == model.TaskStatusSuccess && len(task.PrivateData.TemporaryAssetIDs) > 0
	if !hasInline && !hasTempAssets {
		return
	}

	snapshot := *task
	snapshot.PrivateData.TemporaryAssetIDs = slices.Clone(task.PrivateData.TemporaryAssetIDs)
	snapshot.PrivateData.StagedInlineObjects = slices.Clone(task.PrivateData.StagedInlineObjects)

	taskTempMediaCleanupWait.Add(1)
	gopool.Go(func() {
		defer taskTempMediaCleanupWait.Done()
		ReleaseTaskTemporaryMediaSync(context.Background(), &snapshot)
	})
}

// ReleaseTaskTemporaryMediaSync performs synchronous temporary-media cleanup for
// a terminal task.
func ReleaseTaskTemporaryMediaSync(ctx context.Context, task *model.Task) {
	if task == nil {
		return
	}
	if task.Status != model.TaskStatusSuccess && task.Status != model.TaskStatusFailure {
		return
	}
	if ctx == nil {
		ctx = context.Background()
	}

	for _, ref := range task.PrivateData.StagedInlineObjects {
		if strings.TrimSpace(ref) == "" {
			continue
		}
		if err := arkmedia.DeleteStagedInlineObject(ctx, ref); err != nil && !errors.Is(err, arkmedia.ErrUnavailable) {
			logger.LogDebug(ctx, "task %s staged inline object cleanup deferred for %s: %v", task.TaskID, ref, err)
		}
	}

	if task.Status != model.TaskStatusSuccess || len(task.PrivateData.TemporaryAssetIDs) == 0 || task.UserId <= 0 || model.DB == nil {
		return
	}

	activeStatuses := []model.TaskStatus{
		model.TaskStatusNotStart,
		model.TaskStatusSubmitted,
		model.TaskStatusQueued,
		model.TaskStatusInProgress,
	}
	var activeTasks []model.Task
	query := model.DB.WithContext(ctx).
		Select("id, task_id, private_data").
		Where("user_id = ? AND status IN ?", task.UserId, activeStatuses)
	if task.ID > 0 {
		query = query.Where("id <> ?", task.ID)
	} else if task.TaskID != "" {
		query = query.Where("task_id <> ?", task.TaskID)
	}
	if err := query.Find(&activeTasks).Error; err != nil {
		logger.LogWarn(ctx, common.LogText("skipping temporary asset cleanup for task %s due to active-task query error: %s", task.TaskID, err.Error()))
		return
	}

	inUse := make(map[string]struct{})
	for i := range activeTasks {
		for _, id := range activeTasks[i].PrivateData.TemporaryAssetIDs {
			if id != "" {
				inUse[id] = struct{}{}
			}
		}
	}

	nowUnix := time.Now().Unix()
	seen := make(map[string]struct{}, len(task.PrivateData.TemporaryAssetIDs))
	for _, rawID := range task.PrivateData.TemporaryAssetIDs {
		assetID := strings.TrimSpace(rawID)
		if assetID == "" {
			continue
		}
		if _, dup := seen[assetID]; dup {
			continue
		}
		seen[assetID] = struct{}{}
		if _, busy := inUse[assetID]; busy {
			continue
		}

		var asset model.MediaAsset
		err := model.DB.WithContext(ctx).
			Where("id = ? AND user_id = ? AND grant_id = 0 AND state <> ?", assetID, task.UserId, "deleting").
			First(&asset).Error
		if err != nil {
			if !errors.Is(err, gorm.ErrRecordNotFound) {
				logger.LogWarn(ctx, common.LogText("temporary asset lookup failed for task %s asset %s: %s", task.TaskID, assetID, err.Error()))
			}
			continue
		}

		if err := model.RetireMedia(asset, nowUnix, true); err != nil {
			if !errors.Is(err, model.ErrMediaConflict) {
				logger.LogWarn(ctx, common.LogText("retire temporary asset %s on task %s completion failed: %s", assetID, task.TaskID, err.Error()))
			}
			continue
		}

		cleanCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
		delErr := deleteMediaAssetObject(cleanCtx, asset)
		cancel()
		if delErr != nil {
			// state is already "deleting", so media maintenance will retry object deletion.
			if !errors.Is(delErr, arkmedia.ErrUnavailable) {
				logger.LogDebug(ctx, "temporary asset %s cloud object deletion deferred to maintenance: %v", assetID, delErr)
			}
			continue
		}
		// Remove the "deleting" tombstone row immediately once the 10-minute
		// presigned PUT upload window has elapsed and there is no duplicate copy.
		if !asset.Duplicate && nowUnix >= asset.Created+presignedUploadWindowGraceSeconds {
			_ = model.DB.WithContext(ctx).
				Where("id = ? AND user_id = ? AND grant_id = 0 AND state = ?", asset.ID, asset.UserID, "deleting").
				Delete(&model.MediaAsset{}).Error
		}
	}
}
