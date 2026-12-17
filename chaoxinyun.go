// Custom deployment defaults for 超信云, 2026-12-16.
// The original New API defaults and notices are retained upstream.
// Values persisted by the site administrator take precedence during DB load.
package main

import (
	"net"
	"os"
	"time"
	_ "time/tzdata" // Linux minimal images do not include /usr/share/zoneinfo.

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
)

func init() {
	common.SystemName = "超信云"
	common.Logo = "/cxy/mark.svg"
	operation_setting.GetGeneralSetting().DocsLink = "/guide"
}

// Browsers resolve localhost to ::1 before trying IPv4. Keep both listeners
// loopback-only, even when running on a machine with an external IPv6 address.
// The primary IPv4 listener is still available if the OS disables IPv6.
func desktopIPv6(host, port string) (net.Listener, error) {
	if os.Getenv("CXY_DESKTOP") != "1" || host != "127.0.0.1" {
		return nil, nil
	}
	return net.Listen("tcp6", net.JoinHostPort("::1", port))
}

// The optional Windows desktop launcher requests the same graceful shutdown
// as SIGINT. No HTTP shutdown endpoint is exposed.
func watchDesktopStop(quit chan<- os.Signal) {
	if os.Getenv("CXY_DESKTOP") != "1" {
		return
	}
	if err := os.WriteFile("desktop-started", []byte("ready"), 0600); err != nil {
		return
	}
	go func() {
		ticker := time.NewTicker(350 * time.Millisecond)
		defer ticker.Stop()
		for range ticker.C {
			if _, err := os.Stat("desktop-stop"); err == nil {
				quit <- os.Interrupt
				return
			}
		}
	}()
}
