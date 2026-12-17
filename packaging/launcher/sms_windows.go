// Supervised local SMS credential entry. Secrets never enter a command line,
// the public web directory, or the local inference service environment.
package main

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"

	"golang.org/x/sys/windows"
)

const smsFile = "sms.dpapi"
const smsID = "CXY_SMS_ACCESS_KEY_ID"
const smsSecret = "CXY_SMS_ACCESS_KEY_SECRET"

func validSMSValue(s string) bool {
	if len(s) < 8 || len(s) > 256 {
		return false
	}
	for _, r := range s {
		if r < 33 || r > 126 {
			return false
		}
	}
	return true
}

func configureSMS() error {
	handle := windows.Handle(os.Stdin.Fd())
	var mode uint32
	if windows.GetConsoleMode(handle, &mode) != nil || windows.SetConsoleMode(handle, mode&^windows.ENABLE_ECHO_INPUT) != nil {
		return errors.New("请在本机双击“配置阿里云短信.cmd”，在控制台中安全输入。")
	}
	defer windows.SetConsoleMode(handle, mode)
	fmt.Println("超信云 · 阿里云短信     超信云计算 / SMS_334270878")
	fmt.Println("请使用只允许 dysms:SendSms 的专用 RAM 用户。保存后会自动重启本机站点。")
	fmt.Println("粘贴后按回车，两项输入均不显示。留空回车可取消，不会改动原配置。")
	if os.Getenv(smsID) != "" || os.Getenv(smsSecret) != "" {
		return errors.New("已检测到优先使用的 CXY_SMS 环境变量，请在对应环境中配置。")
	}
	reader := bufio.NewReader(os.Stdin)
	values := [2]string{}
	for i, label := range []string{"AccessKey ID", "AccessKey Secret"} {
		fmt.Printf("\n  %s  > ", label)
		s, err := reader.ReadString('\n')
		fmt.Println()
		if err != nil || strings.TrimSpace(s) == "" {
			return errors.New("已取消，原配置保持不变。")
		}
		values[i] = strings.TrimSpace(s)
		if !validSMSValue(values[i]) {
			return errors.New("格式无效，请检查密钥中是否包含空格或不完整的内容。")
		}
	}
	data := []byte(values[0] + "\n" + values[1])
	defer clear(data)
	if err := writeProtected(smsFile, data); err != nil {
		return errors.New("短信配置保存失败，请检查 data 目录权限。")
	}
	fmt.Println("已使用本机 Windows 账户加密保存。未向外发送短信，实际可用性请通过授权手机号验证。")
	return nil
}

// An explicit environment pair overrides the protected local file. Never
// combine a partial pair or an unrelated STS token with the stored keys.
func smsEnvironment() ([]string, error) {
	var env []string
	id, secret, token := strings.TrimSpace(os.Getenv(smsID)), strings.TrimSpace(os.Getenv(smsSecret)), strings.TrimSpace(os.Getenv("CXY_SMS_SECURITY_TOKEN"))
	if id == "" && secret == "" && token == "" {
		if !exists(smsFile) {
			return nil, nil
		}
		data, err := readProtected(smsFile)
		if err != nil {
			return nil, errors.New("无法解密短信配置，请使用原 Windows 账户或重新配置。")
		}
		defer clear(data)
		a, b, ok := bytes.Cut(data, []byte{'\n'})
		if !ok {
			return nil, errors.New("短信配置损坏，请重新配置。")
		}
		id, secret = string(a), string(b)
	}
	if !validSMSValue(id) || !validSMSValue(secret) {
		return nil, errors.New("短信密钥不完整，请重新配置。")
	}
	env = append(env, smsID+"="+id, smsSecret+"="+secret)
	if token != "" {
		env = append(env, "CXY_SMS_SECURITY_TOKEN="+token)
	}
	if limit := os.Getenv("CXY_SMS_DAILY_LIMIT"); limit != "" {
		n, err := strconv.Atoi(limit)
		if err != nil || n < 0 {
			return nil, errors.New("CXY_SMS_DAILY_LIMIT 必须为非负整数。")
		}
		env = append(env, "CXY_SMS_DAILY_LIMIT="+strconv.Itoa(n))
	}
	return env, nil
}
