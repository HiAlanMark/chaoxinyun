package controller

import (
	"context"
	"errors"
	"net/http"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/model"
	pluginruntime "github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/relay"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/service/arkmedia"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func setupTempMediaCleanupSQLiteDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = sqlDB.Close() })

	prevDB, prevLogDB := model.DB, model.LOG_DB
	prevRedis := common.RedisEnabled
	model.DB = db
	model.LOG_DB = db
	common.RedisEnabled = false
	common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	t.Cleanup(func() {
		model.DB = prevDB
		model.LOG_DB = prevLogDB
		common.RedisEnabled = prevRedis
	})

	require.NoError(t, db.AutoMigrate(
		&model.User{},
		&model.Task{},
		&model.Log{},
		&model.MediaAsset{},
		&model.MediaDay{},
		&model.MediaGrant{},
		&model.MediaRead{},
	))
	return db
}

func TestTaskCompletionImmediatelyCleansFreeTemporaryPoolAndFreesQuota(t *testing.T) {
	db := setupTempMediaCleanupSQLiteDB(t)

	u := model.User{Username: "temp-pool-cleanup", Quota: 500000 * 100, Status: common.UserStatusEnabled}
	require.NoError(t, db.Create(&u).Error)

	var mu sync.Mutex
	var deletedAssets []string
	var deletedInline []string
	restoreObj := service.SetMediaObjectDeleterForTest(func(_ context.Context, asset model.MediaAsset) error {
		mu.Lock()
		deletedAssets = append(deletedAssets, asset.ID)
		mu.Unlock()
		return nil
	})
	defer restoreObj()

	restoreInline := arkmedia.SetInlineImageDeleterForTest(func(_ context.Context, ref string) error {
		mu.Lock()
		deletedInline = append(deletedInline, ref)
		mu.Unlock()
		return nil
	})
	defer restoreInline()

	// Occupy the entire 1 GB free temporary storage pool (grant_id = 0).
	created := time.Now().Add(-20 * time.Minute).Truncate(time.Second)
	asset := model.MediaAsset{
		ID:       "vid_1800000001_0123456789abcdef0123456789abcdef.mp4",
		UserID:   u.Id,
		TokenID:  7,
		GrantID:  0,
		Provider: "tos",
		Kind:     "video",
		MIME:     "video/mp4",
		Size:     model.MediaGB,
		Created:  created.Unix(),
	}
	require.NoError(t, model.ReserveMedia(&asset))
	require.NoError(t, model.FinishMedia(&asset, created))

	// Confirm the 1 GB free temporary pool is completely full before the task completes.
	probe := model.MediaAsset{
		ID:       "img_probe_overflow.png",
		UserID:   u.Id,
		TokenID:  7,
		GrantID:  0,
		Provider: "tos",
		Kind:     "image",
		MIME:     "image/png",
		Size:     1,
		Created:  time.Now().Unix(),
	}
	require.ErrorIs(t, model.ReserveMedia(&probe), model.ErrMediaCapacity)

	inlineRef := "tos:chaoxinyun/inline-ref-v1/2026-12-27/0102030405060708_abc.png"
	task := model.Task{
		TaskID:   "task_seedance20_done",
		Platform: "cxy-video",
		UserId:   u.Id,
		Status:   model.TaskStatusSuccess,
		PrivateData: model.TaskPrivateData{
			ResultURL:           "https://cdn.example/generated.mp4",
			TemporaryAssetIDs:   []string{asset.ID},
			StagedInlineObjects: []string{inlineRef},
		},
	}
	require.NoError(t, db.Create(&task).Error)

	service.ReleaseTaskTemporaryMedia(&task)
	service.WaitTaskTemporaryMediaCleanups()

	// Asset must be immediately retired/deleted and invisible to FindMedia.
	_, err := model.FindMedia(u.Id, 7, asset.ID)
	require.Error(t, err)
	require.Equal(t, []string{asset.ID}, deletedAssets)
	require.Equal(t, []string{inlineRef}, deletedInline)

	// The 1 GB free temporary pool quota must be immediately reusable without waiting 24h!
	next := model.MediaAsset{
		ID:       "vid_1800000002_fedcba9876543210fedcba9876543210.mp4",
		UserID:   u.Id,
		TokenID:  7,
		GrantID:  0,
		Provider: "tos",
		Kind:     "video",
		MIME:     "video/mp4",
		Size:     500_000_000,
		Created:  time.Now().Unix(),
	}
	require.NoError(t, model.ReserveMedia(&next))
}

func TestTaskCompletionDefersSharedFreePoolAssetUntilLastActiveTaskFinishes(t *testing.T) {
	db := setupTempMediaCleanupSQLiteDB(t)

	u := model.User{Username: "concurrent-temp-pool", Quota: 500000 * 50, Status: common.UserStatusEnabled}
	require.NoError(t, db.Create(&u).Error)

	var deletedAssets []string
	restoreObj := service.SetMediaObjectDeleterForTest(func(_ context.Context, asset model.MediaAsset) error {
		deletedAssets = append(deletedAssets, asset.ID)
		return nil
	})
	defer restoreObj()

	now := time.Now().Truncate(time.Second)
	shared := model.MediaAsset{
		ID:       "img_oss_1800000010_0123456789abcdef0123456789abcdef.png",
		UserID:   u.Id,
		TokenID:  3,
		GrantID:  0,
		Provider: "oss",
		Kind:     "image",
		MIME:     "image/png",
		Size:     10_000_000,
		Created:  now.Unix(),
	}
	require.NoError(t, model.ReserveMedia(&shared))
	require.NoError(t, model.FinishMedia(&shared, now))

	task1 := model.Task{
		TaskID:   "task_parallel_1",
		Platform: "yike",
		UserId:   u.Id,
		Status:   model.TaskStatusSuccess,
		PrivateData: model.TaskPrivateData{
			ResultURL:         "https://cdn.example/out1.mp4",
			TemporaryAssetIDs: []string{shared.ID},
		},
	}
	task2 := model.Task{
		TaskID:   "task_parallel_2",
		Platform: "yike",
		UserId:   u.Id,
		Status:   model.TaskStatusInProgress,
		PrivateData: model.TaskPrivateData{
			TemporaryAssetIDs: []string{shared.ID},
		},
	}
	require.NoError(t, db.Create(&task1).Error)
	require.NoError(t, db.Create(&task2).Error)

	// Task 1 finishes while Task 2 is still IN_PROGRESS -> shared asset must stay ready.
	service.ReleaseTaskTemporaryMediaSync(context.Background(), &task1)
	found, err := model.FindMedia(u.Id, 3, shared.ID)
	require.NoError(t, err)
	require.Equal(t, "ready", found.State)
	require.Empty(t, deletedAssets)

	// Task 2 finishes and receives its upstream result -> shared asset is now cleaned immediately.
	task2.Status = model.TaskStatusSuccess
	task2.PrivateData.ResultURL = "https://cdn.example/out2.mp4"
	won, err := task2.UpdateWithStatus(model.TaskStatusInProgress)
	require.NoError(t, err)
	require.True(t, won)

	service.ReleaseTaskTemporaryMediaSync(context.Background(), &task2)
	_, err = model.FindMedia(u.Id, 3, shared.ID)
	require.Error(t, err)
	require.Equal(t, []string{shared.ID}, deletedAssets)
}

func TestTaskCompletionPreservesPaidLongTermStorageAndRetryableFailedTaskAssets(t *testing.T) {
	db := setupTempMediaCleanupSQLiteDB(t)

	u := model.User{Username: "paid-pool-preserved", Quota: 500000 * 100, Status: common.UserStatusEnabled}
	require.NoError(t, db.Create(&u).Error)

	var deletedAssets []string
	var deletedInline []string
	restoreObj := service.SetMediaObjectDeleterForTest(func(_ context.Context, asset model.MediaAsset) error {
		deletedAssets = append(deletedAssets, asset.ID)
		return nil
	})
	defer restoreObj()
	restoreInline := arkmedia.SetInlineImageDeleterForTest(func(_ context.Context, ref string) error {
		deletedInline = append(deletedInline, ref)
		return nil
	})
	defer restoreInline()

	now := time.Now().Truncate(time.Second)
	grant := model.MediaGrant{UserID: u.Id, Blocks: 1, Expires: now.Add(30 * 24 * time.Hour).Unix()}
	require.NoError(t, db.Create(&grant).Error)

	paidAsset := model.MediaAsset{
		ID:       "vid_oss_1800000020_0123456789abcdef0123456789abcdef.mp4",
		UserID:   u.Id,
		TokenID:  5,
		GrantID:  grant.ID,
		Provider: "oss",
		Kind:     "video",
		MIME:     "video/mp4",
		Size:     25_000_000,
		Created:  now.Unix(),
	}
	require.NoError(t, model.ReserveMedia(&paidAsset))
	require.NoError(t, model.FinishMedia(&paidAsset, now))

	tempAssetOnFailedTask := model.MediaAsset{
		ID:       "vid_oss_1800000021_0123456789abcdef0123456789abcdef.mp4",
		UserID:   u.Id,
		TokenID:  5,
		GrantID:  0,
		Provider: "oss",
		Kind:     "video",
		MIME:     "video/mp4",
		Size:     15_000_000,
		Created:  now.Unix(),
	}
	require.NoError(t, model.ReserveMedia(&tempAssetOnFailedTask))
	require.NoError(t, model.FinishMedia(&tempAssetOnFailedTask, now))

	// Paid long-term asset on a SUCCEEDED task must remain ready & untouched.
	paidTask := model.Task{
		TaskID:   "task_paid_asset_ok",
		Platform: "yike",
		UserId:   u.Id,
		Status:   model.TaskStatusSuccess,
		PrivateData: model.TaskPrivateData{
			TemporaryAssetIDs: []string{paidAsset.ID},
		},
	}
	require.NoError(t, db.Create(&paidTask).Error)
	service.ReleaseTaskTemporaryMediaSync(context.Background(), &paidTask)

	keptPaid, err := model.FindMedia(u.Id, 5, paidAsset.ID)
	require.NoError(t, err)
	require.Equal(t, "ready", keptPaid.State)
	require.Equal(t, grant.ID, keptPaid.GrantID)
	require.Empty(t, deletedAssets)

	// Failed task cleans up ephemeral staged inline image immediately, while leaving
	// uploaded temporary asset available for retry until a task succeeds (or 24h fallback).
	failedInline := "oss:chaoxinyun/inline-ref-v1/2026-12-27/deadbeef_failed.png"
	failedTask := model.Task{
		TaskID:   "task_upstream_failed",
		Platform: "yike",
		UserId:   u.Id,
		Status:   model.TaskStatusFailure,
		PrivateData: model.TaskPrivateData{
			TemporaryAssetIDs:   []string{tempAssetOnFailedTask.ID},
			StagedInlineObjects: []string{failedInline},
		},
	}
	require.NoError(t, db.Create(&failedTask).Error)
	service.ReleaseTaskTemporaryMediaSync(context.Background(), &failedTask)

	keptRetry, err := model.FindMedia(u.Id, 5, tempAssetOnFailedTask.ID)
	require.NoError(t, err)
	require.Equal(t, "ready", keptRetry.State)
	require.Empty(t, deletedAssets)
	require.Equal(t, []string{failedInline}, deletedInline)
}

func TestExecuteTaskSubmissionCleansImmediateSyncResultAndFailedPostStageSubmit(t *testing.T) {
	events := []string{}
	db := setupTempMediaCleanupSQLiteDB(t)

	u := model.User{Username: "immediate-sync-cleanup", Quota: 500000 * 50, Status: common.UserStatusEnabled}
	require.NoError(t, db.Create(&u).Error)

	var mu sync.Mutex
	var deletedAssets []string
	var deletedInline []string
	restoreObj := service.SetMediaObjectDeleterForTest(func(_ context.Context, asset model.MediaAsset) error {
		mu.Lock()
		deletedAssets = append(deletedAssets, asset.ID)
		mu.Unlock()
		return nil
	})
	defer restoreObj()
	restoreInline := arkmedia.SetInlineImageDeleterForTest(func(_ context.Context, ref string) error {
		mu.Lock()
		deletedInline = append(deletedInline, ref)
		mu.Unlock()
		return nil
	})
	defer restoreInline()

	now := time.Now().Truncate(time.Second)
	syncAsset := model.MediaAsset{
		ID:       "img_oss_1800000030_0123456789abcdef0123456789abcdef.png",
		UserID:   u.Id,
		TokenID:  2,
		GrantID:  0,
		Provider: "oss",
		Kind:     "image",
		MIME:     "image/png",
		Size:     1_000_000,
		Created:  now.Unix(),
	}
	require.NoError(t, model.ReserveMedia(&syncAsset))
	require.NoError(t, model.FinishMedia(&syncAsset, now))

	// Case A: Failed submission after staging an inline image -> orphaned inline object cleaned immediately.
	cFail := taskSubmissionTestContext()
	billingFail := &taskSubmissionTestBilling{events: &events}
	infoFail := taskSubmissionRelayInfo(billingFail)
	infoFail.UserId = u.Id
	orphanInline := "oss:chaoxinyun/inline-ref-v1/2026-12-27/11223344_orphan.png"
	common.SetContextKey(cFail, constant.ContextKeyTaskStagedInlineObjects, []string{orphanInline})
	_, taskErr := executeTaskSubmissionWith(cFail, infoFail, func(*gin.Context, *relaycommon.RelayInfo) (*relay.TaskSubmitResult, *dto.TaskError) {
		return nil, service.TaskErrorWrapperLocal(errors.New("bad prompt"), "invalid_request", http.StatusBadRequest)
	})
	require.NotNil(t, taskErr)
	service.WaitTaskTemporaryMediaCleanups()
	require.Equal(t, []string{orphanInline}, deletedInline)

	// Case B: Immediate terminal success on a route with retainResult: false (ResultDiscarded == true)
	// must STILL clean up both TemporaryAssetIDs and StagedInlineObjects immediately!
	cSync := taskSubmissionTestContext()
	retainFalse := false
	cSync.Set(pluginruntime.ContextKeyPinnedRoute, pluginruntime.PinnedRoute{
		Route: pluginruntime.Route{
			Method:       http.MethodPost,
			Path:         "/api/v1/services/aigc/multimodal-generation/generation",
			Type:         pluginruntime.RouteTypeSubmit,
			RetainResult: &retainFalse,
		},
	})
	syncInline := "oss:chaoxinyun/inline-ref-v1/2026-12-27/55667788_sync.png"
	common.SetContextKey(cSync, constant.ContextKeyTaskTemporaryAssetIDs, []string{syncAsset.ID})
	common.SetContextKey(cSync, constant.ContextKeyTaskStagedInlineObjects, []string{syncInline})

	billingSync := &taskSubmissionTestBilling{events: &events}
	infoSync := taskSubmissionRelayInfo(billingSync)
	infoSync.UserId = u.Id
	outcome, syncErr := executeTaskSubmissionWith(cSync, infoSync, func(*gin.Context, *relaycommon.RelayInfo) (*relay.TaskSubmitResult, *dto.TaskError) {
		return &relay.TaskSubmitResult{
			UpstreamTaskID: "up_sync_img",
			Platform:       "yike",
			Quota:          100,
			Immediate: &relaycommon.TaskInfo{
				Status: model.TaskStatusSuccess,
				Url:    "https://cdn.example/sync-result.png",
			},
		}, nil
	})
	require.Nil(t, syncErr)
	require.NotNil(t, outcome)
	require.True(t, outcome.Task.PrivateData.ResultDiscarded)
	require.Equal(t, []string{syncAsset.ID}, outcome.Task.PrivateData.TemporaryAssetIDs)
	require.Equal(t, []string{syncInline}, outcome.Task.PrivateData.StagedInlineObjects)

	service.WaitTaskTemporaryMediaCleanups()
	_, findErr := model.FindMedia(u.Id, 2, syncAsset.ID)
	require.Error(t, findErr)
	require.Equal(t, []string{syncAsset.ID}, deletedAssets)
	require.Equal(t, []string{orphanInline, syncInline}, deletedInline)
}
