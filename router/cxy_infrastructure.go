package router

import (
	_ "embed"
	"fmt"
	"strings"

	"github.com/QuantumNous/new-api/common"
)

// Informational CNY prices are embedded from the same reference used by
// the web pages. They are not chargeable plans or wallet balances.
//
//go:embed cxy_infrastructure.json
var infrastructureJSON []byte

type trafficTier struct {
	Min   int
	Price float64
}
type bandwidthTier struct {
	Range string
	Price float64
}
type annualLocation struct {
	City, Line, Room               string
	Bandwidth, IPs, PerMbps, PerIP int
	Prices                         []*int
}

type infrastructureReference struct {
	Hardware []struct {
		CPU          string
		Memory, Disk int
	}
	Rental, Colocation []annualLocation
	Defense            []struct {
		City, Line, Hardware string
		Plans                []struct {
			Protection, Bandwidth int
			Price                 *int
		}
	}
	Traffic   struct{ Static, Full []trafficTier }
	Bandwidth struct{ Static, Full []bandwidthTier }
	Requests  struct{ Static, Dynamic float64 }
}

var serviceRates = func() infrastructureReference {
	var result infrastructureReference
	if err := common.Unmarshal(infrastructureJSON, &result); err != nil {
		panic(err)
	}
	return result
}()

func (p publicPage) Rates() *infrastructureReference { return &serviceRates }
func (p publicPage) APIOrigin() string {
	if strings.HasPrefix(p.Origin, "https://") {
		return p.Origin
	}
	return ""
}

func (t trafficTier) Capacity() string {
	switch {
	case t.Min >= 1024*1024:
		return fmt.Sprintf("%d PB", t.Min/(1024*1024))
	case t.Min >= 1024:
		return fmt.Sprintf("%d TB", t.Min/1024)
	default:
		return fmt.Sprintf("%d GB", t.Min)
	}
}

func (r *infrastructureReference) RentalLabel(index int) string {
	if index < 0 || index >= len(r.Hardware) {
		return ""
	}
	h := r.Hardware[index]
	name := h.CPU
	if name == "8" {
		name = "8 核"
	}
	return fmt.Sprintf("%s · %d GB 内存 · %d GB 硬盘", name, h.Memory, h.Disk)
}

func (r *infrastructureReference) RackLabel(index int) string {
	sizes := []string{"1U", "2U", "4U", "4U 以上"}
	if index < 0 || index >= len(sizes) {
		return ""
	}
	return sizes[index]
}

type pageMast struct {
	Title, Text, Link, Action, Secondary, Learn, Art string
}

func (p publicPage) Mast() *pageMast {
	switch p.Kind {
	case "servers":
		return &pageMast{"服务器租赁与托管", "比较多地机房的租赁、托管与高防配置，按实际需求估算费用。", "#rates", "对比配置", "#options", "选型指南", "servers"}
	case "storage":
		return &pageMast{"超信云素材库", "统一管理图片、视频和音频。每个账号含 1 GB 临时空间，常用素材可按月或按年保存。", "/media-library", "进入素材库", "/guide/assets", "查看接入文档", "storage"}
	case "cdn":
		return &pageMast{"CDN 加速", "比较静态与全站加速，按流量、带宽和请求量估算费用。", "#rates", "查看参考价格", "#estimate", "估算流量费用", "delivery"}
	case "market":
		return &pageMast{"模型库", "按厂商和类别筛选已接入模型，查看模型能力与价格。", "#catalog", "浏览模型", "/guide/models", "模型文档", ""}
	case "pricing":
		return &pageMast{"模型定价", "按模型和分组查看调用单价，根据预计用量估算费用。", "#estimate", "费用估算", "/guide/billing", "计费说明", ""}
	}
	return nil
}
