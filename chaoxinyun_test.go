package main

import (
	"net"
	"testing"
)

func TestDesktopLoopback(t *testing.T) {
	for _, cfg := range []struct{ enabled, host string }{
		{"0", "127.0.0.1"},
		{"1", "0.0.0.0"},
		{"1", "::"},
		{"1", "192.0.2.3"},
	} {
		t.Setenv("CXY_DESKTOP", cfg.enabled)
		listener, err := desktopIPv6(cfg.host, "0")
		if listener != nil {
			listener.Close()
			t.Fatal("unexpected listener outside desktop loopback mode")
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("CXY_DESKTOP", "1")
	listener, err := desktopIPv6("127.0.0.1", "0")
	if err != nil {
		t.Skipf("IPv6 not available on this host: %v", err)
	}
	defer listener.Close()
	addr := listener.Addr().(*net.TCPAddr)
	if !addr.IP.Equal(net.IPv6loopback) || addr.Port == 0 {
		t.Fatalf("unexpected local address %v", addr)
	}
}
