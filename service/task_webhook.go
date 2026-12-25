package service

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/bytedance/gopkg/util/gopool"
)

const (
	maxTaskCallbackURLLen = 1024
	webhookAttemptTimeout = 10 * time.Second
)

// TaskWebhookRenderer renders a finished or failed task into the vendor's
// official status JSON payload for asynchronous callback_url delivery.
type TaskWebhookRenderer interface {
	RenderNativeWebhookPayload(task *model.Task, renderer string) ([]byte, error)
}

var (
	taskWebhookClientOnce sync.Once
	taskWebhookClient     *http.Client

	taskWebhookTestMu         sync.RWMutex
	taskWebhookTestHTTPClient *http.Client
	taskWebhookTestValidator  func(string) error
	taskWebhookDeliveryWait   sync.WaitGroup
)

// SetTaskWebhookHTTPClientForTest overrides the outbound webhook HTTP client
// and optional URL validator in unit tests, returning a restore function that
// waits for in-flight deliveries before restoring.
func SetTaskWebhookHTTPClientForTest(client *http.Client, validator func(string) error) func() {
	taskWebhookTestMu.Lock()
	prevClient := taskWebhookTestHTTPClient
	prevValidator := taskWebhookTestValidator
	taskWebhookTestHTTPClient = client
	taskWebhookTestValidator = validator
	taskWebhookTestMu.Unlock()
	return func() {
		taskWebhookDeliveryWait.Wait()
		taskWebhookTestMu.Lock()
		taskWebhookTestHTTPClient = prevClient
		taskWebhookTestValidator = prevValidator
		taskWebhookTestMu.Unlock()
	}
}

// WaitTaskWebhookDeliveriesForTest blocks until all spawned webhook deliveries
// in tests have finished.
func WaitTaskWebhookDeliveriesForTest() {
	taskWebhookDeliveryWait.Wait()
}

func buildStrictWebhookSSRFProtection() (*common.SSRFProtection, error) {
	var domainFilterMode, ipFilterMode bool
	var domainList, ipList, allowedPorts []string
	if fs := system_setting.GetFetchSetting(); fs != nil {
		domainFilterMode = fs.DomainFilterMode
		ipFilterMode = fs.IpFilterMode
		domainList = fs.DomainList
		ipList = fs.IpList
		allowedPorts = fs.AllowedPorts
	}
	return common.NewSSRFProtectionFromFetchSetting(false, domainFilterMode, ipFilterMode, domainList, ipList, allowedPorts, true)
}

func getStrictWebhookHTTPClient() *http.Client {
	taskWebhookTestMu.RLock()
	testClient := taskWebhookTestHTTPClient
	taskWebhookTestMu.RUnlock()
	if testClient != nil {
		return testClient
	}
	taskWebhookClientOnce.Do(func() {
		base := newProtectedFetchHTTPClientWithDialer(nil, nil, func() (*common.SSRFProtection, bool, error) {
			p, err := buildStrictWebhookSSRFProtection()
			return p, true, err
		})
		cloned := *base
		cloned.Timeout = webhookAttemptTimeout
		cloned.CheckRedirect = func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		}
		taskWebhookClient = &cloned
	})
	return taskWebhookClient
}

// ValidateTaskCallbackURL enforces HTTPS, clean syntax (no credentials,
// fragments, or whitespace), and unconditional SSRF protection (blocking
// private, loopback, link-local, and cloud metadata IPs/DNS targets).
func ValidateTaskCallbackURL(rawURL string) (string, error) {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return "", errors.New("callback_url must not be empty")
	}
	if len(trimmed) > maxTaskCallbackURLLen || strings.ContainsAny(trimmed, " \t\r\n\\") {
		return "", errors.New("invalid callback_url")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" || !strings.EqualFold(parsed.Scheme, "https") {
		return "", errors.New("callback_url must be a valid https:// URL")
	}
	if parsed.User != nil || parsed.Fragment != "" {
		return "", errors.New("callback_url must not contain credentials or URL fragments")
	}

	taskWebhookTestMu.RLock()
	testValidator := taskWebhookTestValidator
	taskWebhookTestMu.RUnlock()
	if testValidator != nil {
		if err := testValidator(trimmed); err != nil {
			return "", err
		}
		return trimmed, nil
	}

	protection, err := buildStrictWebhookSSRFProtection()
	if err != nil {
		return "", fmt.Errorf("invalid callback_url security configuration: %w", err)
	}
	if err := protection.ValidateURL(trimmed); err != nil {
		return "", fmt.Errorf("callback_url rejected by security policy: %w", err)
	}
	return trimmed, nil
}

// DeliverTaskWebhookCallback asynchronously pushes the official vendor status
// JSON payload to task.PrivateData.CallbackURL once a task reaches a terminal
// state and billing settlement has completed.
func DeliverTaskWebhookCallback(task *model.Task, adaptor TaskPollingAdaptor) {
	if task == nil || task.PrivateData.CallbackURL == "" || task.PrivateData.CallbackRenderer == "" {
		return
	}
	if task.Status != model.TaskStatusSuccess && task.Status != model.TaskStatusFailure {
		return
	}
	snapshot := *task
	if len(task.Data) > 0 {
		snapshot.Data = bytes.Clone(task.Data)
	}
	if len(task.PrivateData.PluginState) > 0 {
		snapshot.PrivateData.PluginState = bytes.Clone(task.PrivateData.PluginState)
	}

	taskWebhookDeliveryWait.Add(1)
	gopool.Go(func() {
		defer taskWebhookDeliveryWait.Done()
		deliverTaskWebhookCallbackSync(&snapshot, adaptor)
	})
}

func deliverTaskWebhookCallbackSync(task *model.Task, adaptor TaskPollingAdaptor) {
	ctx := context.Background()
	callbackURL, err := ValidateTaskCallbackURL(task.PrivateData.CallbackURL)
	if err != nil {
		logger.LogWarn(ctx, common.LogText("skipping task %s webhook callback due to policy check: %s", task.TaskID, err.Error()))
		return
	}
	if adaptor == nil && GetTaskAdaptorFunc != nil {
		adaptor = GetTaskAdaptorFunc(task.Platform)
	}
	renderer, ok := adaptor.(TaskWebhookRenderer)
	if !ok || renderer == nil {
		logger.LogWarn(ctx, common.LogText("skipping task %s webhook callback: platform %s does not support native webhook rendering", task.TaskID, string(task.Platform)))
		return
	}

	payload, err := renderer.RenderNativeWebhookPayload(task, task.PrivateData.CallbackRenderer)
	if err != nil || len(payload) == 0 {
		logger.LogWarn(ctx, common.LogText("failed to render task %s webhook payload (%s): %v", task.TaskID, task.PrivateData.CallbackRenderer, err))
		return
	}

	client := getStrictWebhookHTTPClient()
	backoffs := []time.Duration{0, time.Second, 3 * time.Second}
	for attempt, delay := range backoffs {
		if delay > 0 {
			time.Sleep(delay)
		}
		reqCtx, cancel := context.WithTimeout(ctx, webhookAttemptTimeout)
		req, reqErr := http.NewRequestWithContext(reqCtx, http.MethodPost, callbackURL, bytes.NewReader(payload))
		if reqErr != nil {
			cancel()
			return
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("User-Agent", "Chaoxinyun-Webhook/1.0")
		req.Header.Set("X-CXY-Task-ID", task.TaskID)

		resp, doErr := client.Do(req)
		if resp != nil && resp.Body != nil {
			_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
			resp.Body.Close()
		}
		cancel()

		if doErr == nil && resp != nil {
			if resp.StatusCode >= 200 && resp.StatusCode < 300 {
				return
			}
			if resp.StatusCode != http.StatusTooManyRequests && resp.StatusCode < 500 {
				logger.LogWarn(ctx, common.LogText("task %s webhook callback rejected by receiver with HTTP %d", task.TaskID, resp.StatusCode))
				return
			}
		}
		if attempt == len(backoffs)-1 {
			logger.LogWarn(ctx, common.LogText("task %s webhook callback delivery exhausted %d attempts", task.TaskID, len(backoffs)))
		}
	}
}
