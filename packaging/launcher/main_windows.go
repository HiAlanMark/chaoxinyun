//go:build windows

// Windows launcher for the 超信云 distribution. No system service is installed.
package main

import (
	"bufio"
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/cookiejar"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	webPort   = "3000"
	modelPort = "39071"
	site      = "http://127.0.0.1:" + webPort
	localAPI  = "http://127.0.0.1:" + modelPort
)

const (
	modelID = "qwen3-0.6b-local"
	profile = "instance.dpapi"
	initial = "admin.dpapi"
)

var root, exe string
var client = &http.Client{
	Timeout:       12 * time.Second,
	Transport:     &http.Transport{Proxy: nil},
	CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse },
}

func main() {
	var err error
	exe, err = os.Executable()
	if err == nil {
		root = filepath.Dir(filepath.Dir(exe))
		data := filepath.Join(root, "data")
		if err = os.MkdirAll(data, 0700); err == nil {
			err = os.Chdir(data)
		}
	}
	if err == nil {
		err = run()
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "超信云 ·", err)
		os.Exit(1)
	}
}
func exists(path string) bool { _, err := os.Stat(path); return err == nil }
func localMutex() *uint16 {
	m := fmt.Sprintf("Local\\Chaoxinyun-%x", sha256.Sum256([]byte(strings.ToLower(root))))
	p, _ := windows.UTF16PtrFromString(m)
	return p
}
func running() bool {
	h, err := windows.OpenMutex(windows.SYNCHRONIZE, false, localMutex())
	if err != nil {
		return false
	}
	windows.CloseHandle(h)
	return true
}
func run() error {
	action := "start"
	if len(os.Args) > 1 {
		action = os.Args[1]
	}
	switch action {
	case "sms":
		return configureSMS()
	case "sms-status":
		env, err := smsEnvironment()
		if err != nil {
			return err
		}
		if len(env) == 0 {
			fmt.Println("短信未配置。双击“配置阿里云短信.cmd”即可配置。")
		} else {
			fmt.Println("已配置短信密钥。此检查不会调用阿里云。")
		}
		return nil
	case "prepare-postgres":
		if exists("provisioned") || exists("pgdata") || exists("chaoxinyun.db") || running() {
			return errors.New("只能在独立的空目录准备数据库。")
		}
		pg, err := startDatabase()
		if err != nil {
			return err
		}
		return pg.stop()
	case "bind-phone":
		if !exists("provisioned") || !exists(profile) || !exists(dbName) {
			return errors.New("请先在此电脑初始化站点。")
		}
		s, err := loadSecrets()
		if err != nil {
			return err
		}
		phone, err := askAdminPhone()
		if err != nil {
			return err
		}
		var pg *localPostgres
		if running() {
			pg, err = loadDatabase(false)
		} else {
			pg, err = startDatabase()
			if err == nil {
				defer pg.stop()
			}
		}
		if err != nil {
			return err
		}
		if err := bindAdminPhone(s, phone, pg.dsn()); err != nil {
			return err
		}
		fmt.Println("管理员手机号已绑定，请使用原密码登录。")
		return nil
	case "credentials":
		b, err := readProtected(initial)
		if err != nil {
			return errors.New("无法读取初始凭据，请先启动站点，并使用首次启动时的 Windows 账户。")
		}
		fmt.Printf("\n  超信云管理后台   %s/sign-in → 密码登录\n  登录手机号       首次绑定的管理员手机号\n  初始密码         %s\n\n首次登录后请在“安全与访问”中更改密码。此处只显示初始密码。\n", site, b)
		return nil
	case "stop":
		if !running() {
			fmt.Println("超信云未在运行。")
			return nil
		}
		if err := os.WriteFile("desktop-stop", nil, 0600); err != nil {
			return err
		}
		fmt.Println("正在等待请求完成并保存数据…")
		for range 320 {
			if !running() {
				fmt.Println("超信云已停止。")
				return nil
			}
			time.Sleep(250 * time.Millisecond)
		}
		return errors.New("仍在停止，请稍后检查 data/service.log。")
	case "serve":
		return serve()
	case "start":
		if running() && exists("ready") {
			fmt.Println("超信云已在运行", site)
			return nil
		}
		fmt.Println("正在启动超信云和本机模型，请稍候…")
		if !running() {
			os.Remove("ready")
			os.Remove("startup-error")
			cmd := exec.Command(exe, "serve")
			if !exists("provisioned") {
				phone, err := askAdminPhone()
				if err != nil {
					return err
				}
				cmd.Stdin = strings.NewReader(phone + "\n")
			}
			cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW | windows.CREATE_NEW_PROCESS_GROUP}
			if err := cmd.Start(); err != nil {
				return err
			}
			_ = cmd.Process.Release()
		}
		for range 1200 {
			if running() && exists("ready") {
				fmt.Println("超信云已就绪", site)
				return nil
			}
			if data, err := os.ReadFile("startup-error"); err == nil {
				return errors.New(string(data))
			}
			time.Sleep(250 * time.Millisecond)
		}
		return errors.New("启动超时，请检查 data/service.log 或端口占用。")
	default:
		return errors.New("可用命令为 start、stop、bind-phone、credentials、sms、sms-status。")
	}
}
func randomValue() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

// DPAPI protects the session and encryption secrets at rest for the current
// Windows profile. The initial password can be discarded independently.
func protect(src []byte, encrypt bool) ([]byte, error) {
	if len(src) == 0 {
		return nil, errors.New("凭据文件已损坏")
	}
	var out windows.DataBlob
	in := windows.DataBlob{Size: uint32(len(src)), Data: &src[0]}
	var err error
	if encrypt {
		err = windows.CryptProtectData(&in, nil, nil, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &out)
	} else {
		err = windows.CryptUnprotectData(&in, nil, nil, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &out)
	}
	if err != nil {
		return nil, err
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(out.Data)))
	return bytes.Clone(unsafe.Slice(out.Data, out.Size)), nil
}
func readProtected(path string) ([]byte, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	return protect(b, false)
}
func writeProtected(path string, data []byte) error {
	b, err := protect(data, true)
	if err != nil {
		return err
	}
	if err = os.WriteFile(path+".new", b, 0600); err != nil {
		return err
	}
	return os.Rename(path+".new", path)
}

type secrets struct{ Session, Crypto, Local string }

func loadSecrets() (secrets, error) {
	var s secrets
	if exists(profile) {
		raw, err := readProtected(profile)
		if err != nil {
			return s, err
		}
		if json.Unmarshal(raw, &s) != nil || s.Session == "" || s.Crypto == "" || s.Local == "" {
			return s, errors.New("站点密钥读取失败，请恢复 data 目录备份。")
		}
		return s, nil
	}
	if exists(dbName) || exists("chaoxinyun.db") || exists("provisioned") {
		return s, errors.New("找不到站点密钥，已保留原数据库。请恢复 data/instance.dpapi。")
	}
	s = secrets{randomValue(), randomValue(), randomValue()}
	raw, err := json.Marshal(s)
	if err != nil {
		return s, err
	}
	return s, writeProtected(profile, raw)
}
func request(method, path string, body any, token string, out any) error {
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return err
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, site+path, reader)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", site)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	var reply struct {
		Success bool
		Data    json.RawMessage
	}
	if resp.StatusCode != 200 || json.NewDecoder(io.LimitReader(resp.Body, 16<<20)).Decode(&reply) != nil || !reply.Success {
		return fmt.Errorf("初始化请求未通过 %s %s (%d)，请检查服务日志。", method, path, resp.StatusCode)
	}
	if out != nil {
		return json.Unmarshal(reply.Data, out)
	}
	return nil
}

func askAdminPhone() (string, error) {
	fmt.Println("首次绑定管理员账号。请输入您本人控制的 11 位中国大陆手机号。")
	handle := windows.Handle(os.Stdin.Fd())
	var mode uint32
	if windows.GetConsoleMode(handle, &mode) == nil {
		if windows.SetConsoleMode(handle, mode&^windows.ENABLE_ECHO_INPUT) != nil {
			return "", errors.New("无法安全读取手机号。")
		}
		defer windows.SetConsoleMode(handle, mode)
		fmt.Println("输入内容不会显示。请核对号码后按回车。")
	}
	scanner := bufio.NewScanner(os.Stdin)
	scanner.Buffer(make([]byte, 64), 64)
	if !scanner.Scan() {
		return "", errors.New("未输入手机号，未更改账号。")
	}
	phone := strings.TrimSpace(scanner.Text())
	if !regexp.MustCompile("^1[3-9][0-9]{9}$").MatchString(phone) {
		return "", errors.New("手机号格式不正确。")
	}
	return phone, nil
}

func bindAdminPhone(s secrets, phone, dsn string) error {
	cmd := exec.Command(filepath.Join(root, "engine", "new-api.exe"), "bind-admin-phone")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
	cmd.Env = append(desktopEnv(), "SQL_DSN="+dsn, "CRYPTO_SECRET="+s.Crypto, "SESSION_SECRET="+s.Session, "REDIS_CONN_STRING=", "CXY_CLUSTER=0")
	cmd.Stdin = strings.NewReader(phone + "\n")
	if err := cmd.Run(); err != nil {
		return errors.New("无法首次绑定，请检查现有绑定及数据库。已绑定的手机号只能在账号管理中更换。")
	}
	return nil
}

func bootstrap(s secrets, dsn string) error {
	var setup struct{ Status bool }
	if err := request("GET", "/api/setup", nil, "", &setup); err != nil {
		return err
	}
	if exists("provisioned") {
		if !setup.Status {
			return errors.New("数据库尚未初始化，请检查 data 目录是否完整。")
		}
		return nil
	}
	phone, err := askAdminPhone()
	if err != nil {
		return err
	}
	if !exists(initial) {
		if setup.Status {
			return errors.New("发现已有站点，已停止初始化，避免改动现有数据。")
		}
		if err := writeProtected(initial, []byte("Cx9!"+randomValue()[:24])); err != nil {
			return err
		}
	}
	cred, err := readProtected(initial)
	if err != nil {
		return err
	}
	if !setup.Status {
		setupBody := map[string]any{"username": "admin", "password": string(cred), "confirmPassword": string(cred), "SelfUseModeEnabled": false, "DemoSiteEnabled": false}
		if err = request("POST", "/api/setup", setupBody, "", nil); err != nil {
			return err
		}
	}
	if err = bindAdminPhone(s, phone, dsn); err != nil {
		return err
	}
	var user struct {
		AccessToken string `json:"access_token"`
	}
	client.Jar, _ = cookiejar.New(nil)
	if err = request("POST", "/api/user/phone/password", map[string]string{"phone": phone, "password": string(cred)}, "", &user); err != nil {
		return err
	}
	if user.AccessToken == "" {
		return errors.New("未取得本机初始化会话")
	}
	defer func() {
		_ = request("POST", "/api/user/auth/logout", map[string]string{}, user.AccessToken, nil)
		client.Jar = nil
	}()
	var options []struct {
		Key   string
		Value string
	}
	if err = request("GET", "/api/option/", nil, user.AccessToken, &options); err != nil {
		return err
	}
	var ratios map[string]float64
	for _, v := range options {
		if v.Key == "ModelRatio" {
			if err = json.Unmarshal([]byte(v.Value), &ratios); err != nil {
				return err
			}
			break
		}
	}
	if len(ratios) == 0 {
		return errors.New("未找到原始模型倍率，已停止以保留设置")
	}
	ratios[modelID] = 0
	price, err := json.Marshal(ratios)
	if err != nil {
		return err
	}
	for _, setting := range [][2]string{{"ServerAddress", site}, {"SystemName", "超信云"}, {"Logo", "/cxy/mark.svg"}, {"general_setting.docs_link", "/guide"}, {"general_setting.quota_display_type", "CNY"}, {"ModelRatio", string(price)}, {"quota_setting.enable_free_model_pre_consume", "false"}} {
		if err = request("PUT", "/api/option/", map[string]string{"key": setting[0], "value": setting[1]}, user.AccessToken, nil); err != nil {
			return err
		}
	}
	var channels struct{ Total int }
	if err = request("GET", "/api/channel/", nil, user.AccessToken, &channels); err != nil {
		return err
	}
	if channels.Total == 0 {
		localChannel := map[string]any{"mode": "single", "channel": map[string]any{"type": 1, "name": "本地千问 · Qwen3", "key": s.Local, "base_url": localAPI, "models": modelID, "group": "default", "auto_ban": 0, "status": 1, "weight": 1, "priority": 0}}
		if err = request("POST", "/api/channel/", localChannel, user.AccessToken, nil); err != nil {
			return err
		}
	}
	return os.WriteFile("provisioned", []byte("v1.0.0-rc.53"), 0600)
}

type child struct {
	cmd  *exec.Cmd
	done chan struct{}
}

func desktopEnv() []string {
	var allowed []string
	// Only pass required OS settings. Local account tokens and arbitrary database
	// configuration from the parent shell must not reach the managed services.
	for _, key := range []string{"SystemRoot", "WINDIR", "TEMP", "TMP", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "PROGRAMDATA", "ProgramFiles", "ProgramFiles(x86)", "USERNAME", "COMPUTERNAME", "Path", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS"} {
		if val, ok := os.LookupEnv(key); ok {
			allowed = append(allowed, key+"="+val)
		}
	}
	return allowed
}
func spawn(path string, args, env []string, log *os.File) (*child, error) {
	cmd := exec.Command(path, args...)
	cmd.Env = append(desktopEnv(), env...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
	cmd.Stdout = log
	cmd.Stderr = log
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	p := &child{cmd, make(chan struct{})}
	go func() { _ = cmd.Wait(); close(p.done) }()
	return p, nil
}
func (p *child) stop(timeout time.Duration) {
	select {
	case <-p.done:
		return
	case <-time.After(timeout):
		_ = p.cmd.Process.Kill()
		<-p.done
	}
}
func healthy(addr string) bool {
	res, err := client.Get(addr)
	if err != nil {
		return false
	}
	defer res.Body.Close()
	return res.StatusCode == 200
}

func serve() (err error) {
	h, err := windows.CreateMutex(nil, false, localMutex())
	if h != 0 {
		defer windows.CloseHandle(h)
	}
	if err != nil {
		return err
	}
	defer func() {
		os.Remove("ready")
		if err != nil {
			_ = os.WriteFile("startup-error", []byte(err.Error()), 0600)
		}
	}()
	for _, name := range []string{"desktop-stop", "desktop-started", "startup-error", "ready"} {
		os.Remove(name)
	}
	for _, port := range []string{webPort, modelPort} {
		l, listenErr := net.Listen("tcp4", "127.0.0.1:"+port)
		if listenErr != nil {
			return fmt.Errorf("端口 %s 正在使用，未改动现有进程。", port)
		}
		_ = l.Close()
	}
	if exists("provisioned") && !exists(dbName) {
		return errors.New("未找到站点数据库，请恢复备份。")
	}
	s, err := loadSecrets()
	if err != nil {
		return err
	}
	log, err := os.OpenFile("service.log", os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer log.Close()
	pg, err := startDatabase()
	if err != nil {
		return err
	}
	defer func() {
		if stopErr := pg.stop(); stopErr != nil && err == nil {
			err = stopErr
		}
	}()
	modelDir := filepath.Join(root, "本地模型")
	modelPath := filepath.Join(modelDir, "Qwen3-0.6B-Q8_0.gguf")
	if stat, statErr := os.Stat(modelPath); statErr != nil || stat.Size() != 639446688 {
		return errors.New("本地模型文件缺失或不完整。")
	}
	llm, err := spawn(filepath.Join(modelDir, "llama-server.exe"), []string{
		"--model", modelPath, "--alias", modelID, "--host", "127.0.0.1", "--port", modelPort,
		"-c", "4096", "-t", "4", "-np", "1", "--no-webui", "--no-mmproj", "--reasoning", "off",
		"--temp", "0.7", "--top-p", "0.8", "--top-k", "20", "--min-p", "0",
		"--repeat-penalty", "1.12", "--repeat-last-n", "128", "--presence-penalty", "1", "--log-disable",
	}, []string{"LLAMA_API_KEY=" + s.Local}, log)
	if err != nil {
		return err
	}
	defer llm.stop(0)
	smsEnv, smsErr := smsEnvironment()
	if smsErr != nil {
		fmt.Fprintln(log, "短信功能未启用。", smsErr)
	}
	coreEnv := []string{"HOST=127.0.0.1", "PORT=" + webPort, "SESSION_SECRET=" + s.Session, "CRYPTO_SECRET=" + s.Crypto, "SQL_DSN=" + pg.dsn(), "SQL_MAX_OPEN_CONNS=18", "SQL_MAX_IDLE_CONNS=5", "CXY_DESKTOP=1", "SHUTDOWN_TIMEOUT_SECONDS=25", "DEFAULT_LANGUAGE=zh-CN", "TZ=Asia/Shanghai", "TRUSTED_PROXIES=none"}
	core, err := spawn(filepath.Join(root, "engine", "new-api.exe"), nil, append(coreEnv, smsEnv...), log)
	if err != nil {
		return err
	}
	defer func() { _ = os.WriteFile("desktop-stop", nil, 0600); core.stop(30 * time.Second) }()
	deadline := time.Now().Add(75 * time.Second)
	for {
		select {
		case <-llm.done:
			return errors.New("本地千问服务已退出，请检查本地模型文件和 data/service.log。")
		case <-core.done:
			if exists("desktop-stop") {
				return nil
			}
			return errors.New("New API 已退出，请检查 data/service.log。")
		case <-time.After(250 * time.Millisecond):
			if exists("desktop-stop") {
				return nil
			}
			if time.Now().After(deadline) {
				return errors.New("服务启动超时，请检查 data/service.log。")
			}
			if exists("desktop-started") && healthy(site+"/api/status") && healthy(localAPI+"/health") {
				goto ready
			}
		}
	}
ready:
	if err = bootstrap(s, pg.dsn()); err != nil {
		return err
	}
	if err = os.WriteFile("ready", []byte(site), 0600); err != nil {
		return err
	}
	select {
	case <-core.done:
		if !exists("desktop-stop") {
			return errors.New("New API 已退出，请检查 data/service.log。")
		}
		return nil
	case <-llm.done:
		return errors.New("本地推理服务已退出，请重新启动。")
	}
}
