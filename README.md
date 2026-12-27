<div align="center">

# 超信云 · Chaoxinyun Cloud AI Gateway

**面向商业化生产部署的多模态 AI 模型网关、统一计费路由引擎与云端素材工作台**

[![License: AGPL v3](https://img.shields.io/badge/License-AGPLv3-brightgreen.svg)](./LICENSE)
[![Go Baseline](https://img.shields.io/badge/Go-1.26-00ADD8.svg)](./go.mod)
[![Frontend](https://img.shields.io/badge/React_19-TypeScript_%2B_Rsbuild-3178C6.svg)](./web/package.json)

[系统架构](#1-系统架构与技术栈) •
[核心计费与选路逻辑](#2-核心业务模型计费与选路逻辑) •
[官方 SDK 协议矩阵](#3-多模态官方-sdk-协议-11-对齐矩阵) •
[双云素材库闭环](#4-双云素材库与结果驱动即时清理闭环) •
[代码定位导航](#5-代码目录与需求快速定位导航) •
[开发与运维维护标准](#6-后续开发质量门禁与生产维护标准)

</div>

---

## 1. 系统架构与技术栈

**超信云（Chaoxinyun Cloud）** 基于 [QuantumNous/new-api](https://github.com/QuantumNous/new-api)（`v1.0.0-rc.53` 基线）深度定制与商业化加固，面向企业与开发者提供统一的**大语言模型、多模态图像生成、异步视频生成及双云媒体素材托管服务**。

### 核心技术栈

| 层级 | 技术选型与职责 |
| --- | --- |
| **主网关服务** | **Go 1.26** + Gin + GORM v2，负责鉴权、通道选路、多协议中继、预扣与异步结算、Webhook 投递、双云素材调度与后台巡检 |
| **独立核心子模块** | [`relaykit/`](./relaykit)（跨协议 DTO 与流式互转）、[`tokenkit/`](./tokenkit)（文本与图像 Token 计量）、[`pluginkit/`](./pluginkit)（任务插件 API v1 契约与 `moejs` 运行时），三个子模块均保持 `GOWORK=off` 零宿主依赖独立编译 |
| **异步任务插件层** | [`plugins/tasks/`](./plugins/tasks)（核心包含 `cxy-video` 与 `yike`），在沙箱内执行入站协议解码、参数硬校验、用量事实提取（`extractUsage`）、上游签名（如阿里云 `ACS3-HMAC-SHA256`）与多协议响应渲染 |
| **前端控制台与官网** | **React 19** + TypeScript + Rsbuild 2 + TanStack Router / Query / Table + Zustand + Tailwind CSS 4（使用 **Bun** 管理依赖与构建，编译产物 `web/dist` 通过 `go:embed` 内嵌并由 NGINX 静态加速） |
| **数据与缓存层** | **PostgreSQL**（主业务与账本持久化，代码层同时兼容 SQLite / MySQL / PostgreSQL）+ **Redis**（分布式限流、会话与缓存同步） |
| **双云对象存储** | **阿里云 OSS** + **火山引擎 TOS**，按模型生态自动匹配短时签名直传、内联 Base64 图像暂存、临时素材结果驱动即时清理与下行流量对账 |

---

## 2. 核心业务模型、计费与选路逻辑

超信云将**标准模型（Model）**、**业务通道（Passage）**、**底层上游渠道（Upstream Channel）**与**用户组（User Group）**彻底解耦，形成闭环商业化定价与路由体系。

```mermaid
flowchart TD
    Client["客户端请求<br/>(OpenAI / 百炼 DashScope / 火山方舟 Ark v3 / MiniMax SDK)"] --> Auth["TokenAuth & 权限校验<br/>解析用户所属 UserGroup 与 API Key 通道绑定"]
    Auth --> Decode["协议解码与规格预检<br/>(PrepareTaskPluginEndpoint / TaskPluginRoute)"]
    Decode --> Route["通道选路与智能过滤 (Distributor)<br/>1. API Key 绑定通道 (tokens.channel_id)<br/>2. X-CXY-Channel-ID 请求头指定<br/>3. 未绑定时按用户组可见通道 + 规格能力 (如 requiresArkV3) 自动匹配"]
    Route --> Passage["命中业务通道 (Passage)<br/>聚合多条底层上游渠道 channel_ids，按优先级/权重负载均衡"]
    Passage --> Price["单层直折计费引擎 (冻结计费快照)<br/>实付单价 = 官方标准原价 (tiered_expr) × 唯一生效用户组折扣"]
    Price --> Upstream["上游模型映射 (model_mapping) 与请求派发<br/>无论底层命中上游 A/B/C，统一按所属通道价格预扣"]
    Upstream --> Settle["异步轮询 / 安全 Webhook 回调结算<br/>成功：按实际产出结算 + 立即清理免费临时池素材<br/>失败：100% 自动全额退回预扣额度"]
```

### 2.1 标准模型 ID 与底层映射解耦

- **对外统一采用厂商官方标准模型 ID**（由 `model/canonical_model.go` 规范化，绝不向客户暴露带供应商前缀或内部渠道后缀的模型名）：
  - **通义万相 / 千问系列**：`happywan`、`happywan-prime`、`wan3.0-video`、`wan3.0-video-prime`、`wan2.7-t2v`、`wan2.7-i2v`、`happyhorse-1.1`、`happyhorse-1.0`、`qwen-image-3.0`、`qwen-image-2.0-pro`、`qwen-image-2.0`、`wan2.7-image`
  - **字节火山方舟豆包视频系列**：`doubao-seedance-2.5`、`doubao-seedance-2.5-flash`、`doubao-seedance-2.0`、`doubao-seedance-2.0-fast`、`doubao-seedance-2.0-mini`、`doubao-seedance-2.0-lite`
  - **MiniMax 海螺视频系列**：`MiniMax-H3`、`MiniMax-H3-Fast`
- **底层透明映射**：每条上游渠道通过 `model_mapping` 将标准模型 ID 映射为上游实际模型标识或官方日期快照 ID（如 `doubao-seedance-2-5-260628`）；计费引擎始终优先按标准模型 ID（`OriginModelName`）匹配官方基准价表达式。

### 2.2 通道（Passage）多上游聚合机制

- **通道是面向客户的业务档位与统一计价单元**（如“官方全规格通道”“高速优选通道”“标准视频通道”）。
- 一条通道可聚合多条底层供应商渠道（`channel_ids: [主渠道ID, ...成员渠道ID]`，同一底层渠道不可被两条通道重复认领）。
- 同一通道内的所有成员渠道共享统一的对外通道名称、开放用户组与折扣单价；请求进入该通道后在健康成员间自动负载均衡与故障切换，**无论底层由哪条上游承接，均严格按该通道统一价格计费**（跨通道重试时自动刷新计费快照并安全补退差额）。

### 2.3 官方原价单层直折覆盖制（绝不折上折）与默认组兜底

1. **人民币（CNY）官方原价基线**：
   - 所有模型的基准价均按**厂商官方未折扣标准原价**配置，通过 `pkg/billingexpr` 阶梯表达式（`tiered_expr`）精确计量分辨率档位（`480P` / `720P` / `768P` / `1080P` / `4K` / `4K HDR`）、输出时长（`seconds`）、视频 Token（`tokens`）、输入参考视频秒数（`input_seconds`）与超额参考图片张数（`input_images`）。
2. **默认用户组（`default`）全站统一兜底**：
   - **未登录访客**或**未分配专有用户组的账号**，在官网、模型库 `/market`、模型定价 `/pricing`、控制台、在线体验 `/playground` 及实际 API 计费中，一律展示并执行 **`default` 默认用户组的计费方式与折扣价格**。
   - 属于**专有用户组**（非专项白名单封锁组）的客户，若管理员未单独给该用户组配置某模型或某通道的专属折扣，系统**自动回退继承 `default` 默认用户组的计费方式与折扣价**。
3. **五级唯一生效折扣优先级链（直接作用于官方原价，绝不叠乘折上折）**：
   $$\text{客户实付价格} = \text{官方标准原价（或通道显式固定单价）} \times \text{唯一生效折扣率}$$
   系统按以下顺序取**第一个已配置的值**作为唯一生效折扣（支持 `0%`–`1000%`，填 `0%` 即免费，留空则向下继承）：
   1. **通道 × 当前用户组 × 单模型专属折扣**（`group_model_ratios[group][model]`）
   2. **通道 × 当前用户组 × 整通道统一折扣**（`group_ratios[group]`）
   3. **当前非默认用户组的全局折扣**（`group != "default"` 且 `GroupRatio[group] != 1`）
   4. **通道默认用户组（`default`）档位折扣**（`group_model_ratios["default"][model]` → `group_ratios["default"]` → `bases[model].scale` → `default_scale`）
   5. **默认用户组全局折扣兜底**（`GroupRatio["default"]`，未设置时为 `100%` 官方原价）
4. **专项白名单客户组（`RestrictedGroups`）与删除保护**：
   - 标记为“专项白名单客户组”的大客户组默认在全站所有通道与模型上不可见、不可调用，仅对显式勾选授权的通道/模型开放；新建常规通道时不会自动放开专项白名单组。
   - 在后台关闭某用户组对某通道或单模型的可见开关后，前台定价页、`/v1/models`、API Key 绑定列表与后端中继选路同步隐藏并拦截（返回 `403/404`）。
   - 删除用户组具备强引用保护：`default` 组不可删除；仍有用户归属或仍被通道规则引用的用户组拒绝删除。
5. **异步任务计费快照冻结**：
   - 视频/图像异步任务在提交预扣时刻冻结当时的计费表达式与折扣快照（`TieredBillingSnapshot`）；任务运行期间即使后台调整价格，在途任务仍按提交时刻快照准确结算，失败任务 100% 原路退回额度。

### 2.4 客户选路方式与通道规格硬校验

- **方式一（推荐）：API Key 直接绑定通道**（`tokens.channel_id`）。客户在控制台为 API Key 绑定目标通道后，业务代码可**零改动直接使用各厂商官方 SDK 与标准模型 ID**。
- **方式二：请求头按次指定通道**（`X-CXY-Channel-ID`）。
- **方式三：多通道规格智能匹配**。当 API Key 未锁定单一通道且同一模型存在多条能力不同的通道时（例如 `doubao-seedance-2.5` 同时存在仅支持 `5–30s` MP4 的兼容通道与支持 `4–30s` / `-1` / `adaptive` / `mov` / `return_last_frame` / `draft` 的方舟 v3 全规格通道），网关在入站解码阶段自动识别高级规格（`requiresArkV3`）与通道 `capabilities[model]`，在 `PrepareTaskPluginEndpoint` 与 `TaskPluginRoute` 中精准路由至具备该能力的通道。
- **零扣费前置拦截**：任何超出目标通道支持范围的分辨率、比例、时长或格式，均在**额度预扣之前**直接返回清晰的 `HTTP 400` 错误说明，绝不静默篡改客户参数或产生误扣费。

---

## 3. 多模态官方 SDK 协议 1:1 对齐矩阵

网关同时提供**平台统一标准接口**与**各大模型厂商官方原生 SDK 接口**，底层自动完成跨协议入站解析、媒体角色转换与出站状态还原：

| 协议体系 | 对外标准端点 | 核心能力与跨协议兼容标准 |
| --- | --- | --- |
| **OpenAI / 平台统一视频协议** | `POST /v1/videos`<br/>`POST /v1/video/generations`<br/>`GET /v1/videos`（分页列表）<br/>`GET /v1/videos/{task_id}`<br/>`GET\|HEAD /v1/videos/{task_id}/content`<br/>`GET /v1/tasks/{task_id}/artifacts` | 同时支持 `application/json` 与 `multipart/form-data`（支持 `-F input_reference=@first.png`、`-F image_url=@first.png` 二进制直传）；完整兼容 `media` / `medias` / `content` 多模态数组、字符串或 `{image_url}` 对象格式 `input_reference`、`generate_audio` / `enable_audio` / `audio` 音频开关，以及 `16:9` / `9:16` / `1:1` / `4:3` / `3:4` / `21:9` / `adaptive` 与像素 `size`（按像素面积精准归档至 `480P` / `720P` / `1080P` / `4K`） |
| **OpenAI Responses 协议** | `POST /v1/responses`（同步 / `background: true` / SSE）<br/>`GET /v1/responses`（WebSocket）<br/>`GET /v1/responses/{response_id}` | 支持文本模型与全部 16 款视频模型、图像生成模型统一通过 Responses SDK 提交、流式订阅进度与拉取生成产物 |
| **阿里云百炼 DashScope 官方协议** | `POST /api/v1/services/aigc/video-generation/video-synthesis`<br/>`POST /api/v1/services/aigc/image2video/video-synthesis`<br/>`POST /api/v1/services/aigc/multimodal-generation/generation`<br/>`POST /api/v1/services/aigc/image-generation/generation`<br/>`GET /api/v1/tasks/{task_id}` | 可直接将百炼官方 `dashscope` SDK 的 `base_http_api_url` 指向 `https://<域名>/api/v1`；完整兼容 `first_frame_url` / `head_frame`、`last_frame_url` / `tail_frame`、`ref_images_url`、`input.media`、`parameters.size`（`*` 或 `x`）、`aspect_ratio` / `ratio`、`prompt_extend`、`shot_type` 及 `callback_url` |
| **字节火山方舟 Ark v3 官方协议** | `POST /api/v3/contents/generations/tasks`<br/>`GET /api/v3/contents/generations/tasks`（列表与筛选）<br/>`GET /api/v3/contents/generations/tasks/{id}`<br/>`DELETE /api/v3/contents/generations/tasks/{id}` | 可直接将火山方舟官方 SDK `base_url` 指向 `https://<域名>/api/v3`；完整兼容 `content[]` 角色（逆序 `[last_frame, first_frame]` 自动重排、多张 `reference_image` 自动路由参考生视频）、提示词尾部 `--rs/--rt/--dur/--wm/--seed/--cf/--fps/--draft` 指令解析、`frames` 自动换算时长、`return_last_frame`、`service_tier` 及 `callback_url` |
| **MiniMax 海螺官方 v2 & v1 协议** | `POST /v2/video_generation`<br/>`GET /v2/query/video_generation/{task_id}`<br/>`POST /v1/video_generation`<br/>`GET /v1/query/video_generation`<br/>`GET /v1/files/retrieve` | 1:1 兼容 MiniMax H3 v2 多模态接口与海螺 v1 接口（含 v1 业务错误码 `base_resp.status_code` 规范、首尾帧与主体参考图、前 5 张参考图免输入费及 `MiniMax-H3-Fast` 专属 `seed` 支持） |
| **对话 / 图像 / 语音 / 向量协议** | `POST /v1/chat/completions`<br/>`POST /v1/messages`（Anthropic）<br/>`POST /v1beta/models/{model}:generateContent`（Gemini）<br/>`POST /v1/images/generations` & `/v1/images/edits`<br/>`POST /v1/embeddings` & `/v1/rerank` | 基于 `relaykit` 实现四大文本协议请求、响应、工具调用与推理流式互转；图像接口同时兼容 OpenAI Image SDK 与百炼千问/万相生图模型 |

> **安全异步 Webhook 回调（`service/task_webhook.go`）**：原生协议传入的 `callback_url` 均经过严格 HTTPS 与公网 IP 防 SSRF 校验（拦截回环、内网、链路本地与云元数据地址），任务到达终态后由网关按对应厂商官方报文结构主动推送通知。

---

## 4. 双云素材库与结果驱动即时清理闭环

针对多模态视频/图像生成中的参考图片、参考视频与驱动音频，系统内置了**双云分域直传 + 免费临时中转池结果驱动即时回收 + 付费长期存储池**的完整闭环。

### 4.1 按模型生态自动归云与直传核验

- **火山引擎 TOS**（素材前缀 `img_` / `vid_` / `aud_`）：服务火山方舟 Seedance 系列模型。
- **阿里云 OSS**（素材前缀 `img_oss_` / `vid_oss_` / `aud_oss_`）：服务阿里百炼、万镜一刻及 MiniMax 系列模型。
- **接入流程**：客户端调用 `POST /v1/assets`（或兼容接口 `POST /v1/video-assets`）获取短时受限直传 `upload_url` → 客户端直传二进制文件至云对象存储 → 调用 `GET /v1/assets/{id}`（或由每分钟后台巡检自动触发）完成服务端真实文件头、字节大小与音视频时长核验。
- **规格边界**：图片（PNG / JPEG / WebP）`≤ 30 MB`；音频（MP3 / WAV）`≤ 15 MB`；参考视频（MP4 / MOV / WebM）`≤ 50 MB` 且时长 `2–30 秒`。

### 4.2 1 GB 免费临时中转池（`grant_id = 0`）与结果驱动即时清理

1. **免费临时空间**：每个账号自带 **1 GB**（`1,000,000,000` 字节，账号级总量控制，多 API Key 不可绕过）免费临时池，专用于单次任务提交素材中转。
2. **结果驱动即时回收（`service/task_temp_media_cleanup.go`）**：
   - 在异步任务排队与上游生成期间，临时池素材保持有效供上游拉取；
   - **一旦上游完成生成并返回结果链接（`TaskStatusSuccess`，涵盖后台轮询完成、Webhook 回调完成与同步任务返回）**，网关立即核查该用户是否仍有其他未结束的并发任务正在引用同一素材——若无并发占用，**即刻自动退役该临时素材并异步物理删除 OSS/TOS 对象、秒级释放 1 GB 免费空间配额**；
   - 若用户上传至免费池后一直未提交任务或任务中途失败便于排障重试，保留最长 **24 小时**超时兜底清理。
3. **内联 Base64 与 `multipart` 图片即时回收（`service/arkmedia/inline_image.go`）**：
   - 单次请求最多支持 16 张 `data:image/<png|jpeg|webp>;base64,...` 内联图或 `multipart` 上传图（单张 `≤ 10 MiB`）；
   - 网关先在内存完成图像解码校验（校验失败零云端写入），仅在额度预扣成功后暂存至对应云 `chaoxinyun/inline-ref-v1/<UTC日期>/`，并在任务终态（成功或失败）返回时**立即物理删除暂存对象**。

### 4.3 付费长期存储池（`grant_id > 0`）与下行流量分段计费

- **长期空间订阅**：需要跨任务长期反复复用的角色图、片头视频等素材，可按 `100 GB/块` 订阅长期存储空间（`grant_id > 0`），**绝不随单次任务完成而清理**；支持通过 `PATCH /v1/assets/{id}`（`{"action": "save", "grant_id": ...}`）将免费池素材一键转入长期空间且保持原 `asset_id` 不变。
- **下行流量分时计费与双账本对账**：上传与模型内部核验免流量费；外网预览/下载按北京时间闲时（`00:00–08:00`）与忙时（`08:00–24:00`）分段独立计费，每 5 分钟对网关交付记录与云端私有访问日志双重对账，严防漏扣与重复扣费。
- **密钥级租户隔离**：API Key 上传的素材严格绑定 `(user_id, token_id)`，跨 Key 不可越权访问；控制台上传的素材（`token_id = 0`）供同账号下所有 API Key 共享；所有下行读取链接均强制校验用途绑定的 HMAC 签名（`preview` / `download` / `model` 签名不可混用）。

---

## 5. 代码目录与需求快速定位导航

| 业务领域 | 核心代码位置 |
| --- | --- |
| **官网、模型广场与文档中心** | 前端：`web/src/features/chaoxinyun/`（`home.tsx`、`market.tsx`、`guide.tsx`、`model-document.tsx`、`storage.tsx`、`navigation.tsx`）<br/>后端：`router/chaoxinyun.go`、`router/chaoxinyun.gohtml`、`router/cxy_catalog.go`、`router/cxy_handbook.go`、`router/cxy_model_guides.go` |
| **前台模型定价与多通道规格展示** | 前端：`web/src/features/pricing/`（`index.tsx`、`detail-page.tsx`、`price-summary.tsx`、`components/video-duration-quote.tsx`）<br/>后端：`controller/pricing.go` |
| **后台类 Excel 通道调价工作台** | 前端：`web/src/features/system-settings/models/`（`channel-pricing-card.tsx`、`channel-pricing-sheet.tsx`、`single-group-pricing-view.tsx`、`simple-group-manager-card.tsx`、`model-base-pricing-card.tsx`）<br/>后端：`model/channel_pricing.go`、`controller/channel_pricing.go`、`setting/operation_setting/cxy_settlement.go` |
| **API Key 绑定通道与路由选路** | 后端：`middleware/auth.go`、`middleware/distributor.go`、`middleware/task_plugin.go`、`middleware/task_plugin_model.go`、`service/channel_select.go`、`model/token.go`<br/>前端：`web/src/features/keys/` |
| **视频/图像任务插件与多协议渲染** | 插件：`plugins/tasks/cxy-video/plugin.js`（百炼 / 火山方舟 v3 / MiniMax / OpenAI Videos）、`plugins/tasks/yike/plugin.js`（阿里云万镜一刻全协议适配）<br/>宿主：`relay/relay_task.go`、`relay/channel/task/jsplugin/adaptor.go`、`service/task_polling.go`、`service/task_webhook.go`<br/>全矩阵测试：`plugins/video_commercial_matrix_test.go`、`plugins/cxy_video_test.go`、`plugins/yike_test.go` |
| **阶梯计费表达式引擎** | `pkg/billingexpr/`（编译、AST 追踪、整型标量归一化与固定/用量计价校验）、`setting/billing_setting/tiered_billing.go`、`service/tiered_settle.go` |
| **双云素材库、即时清理与流量结算** | 后端：`controller/media_library.go`、`controller/media_pricing.go`、`controller/media_maintenance.go`、`model/media_library.go`、`service/task_temp_media_cleanup.go`、`service/arkmedia/inline_image.go`<br/>前端：`web/src/features/media-library/` |
| **多租户隔离、细粒度权限与支付** | 权限与审计：`service/authz/`、`controller/model.go`、`controller/user.go`、`model/audit_log.go`<br/>支付宝电脑网站支付：`controller/alipay_page.go`、`service/alipay_page.go`、`model/alipay_page.go` |

---

## 6. 后续开发、质量门禁与生产维护标准

为保障商业化生产环境长期零故障、零账本偏差运行，后续所有功能开发与日常运维**必须严格遵守以下工程标准**。

### 6.1 代码与架构红线规范

1. **四模块独立编译铁律**：
   - `relaykit/`、`tokenkit/`、`pluginkit/` 严禁反向引用根模块 `new-api` 的任何包或配置。修改任一子模块后，必须单独执行 `(cd <模块> && GOWORK=off go build ./... && GOWORK=off go test ./...)` 验证通过。
2. **JSON 编解码与数据库安全规范**：
   - 根模块业务代码严禁直接调用 `encoding/json` 的 `Marshal`/`Unmarshal`，必须统一使用 `common.Marshal`、`common.Unmarshal`、`common.UnmarshalJsonStr`、`common.DecodeJson`（`relaykit` 内使用 `kitutil.*`，`pluginkit` 内使用 `pluginkit/json.go`）。
   - GORM v2 行级悲观锁必须统一调用 `lockForUpdate(tx)`（严禁使用已失效的 GORM v1 `gorm:query_option` 写法）；涉及余额扣减与退款的逻辑必须保证幂等与并发安全（遵循 `.agents/rules/billing.md`）。
3. **新增或修改模型参数时的“五处同步”标准**：
   每当上架新多模态模型、调整时长/分辨率/比例范围或增改协议字段时，必须同步更新以下 5 处，确保网关校验、计费、文档与 OpenAPI 100% 一致：
   - 任务插件实现：`plugins/tasks/cxy-video/plugin.js` 或 `plugins/tasks/yike/plugin.js`（及 `plugins/video_commercial_matrix_test.go` 矩阵用例）
   - 后端规格与指南配置：`router/cxy_formats.json`、`router/cxy_model_guides.json`、`router/cxy_model_guides.go`
   - 前端规格与指南定义：`web/src/features/chaoxinyun/formats.ts`、`web/src/features/chaoxinyun/model-guides.ts`
   - 公开 OpenAPI 规范：`web/public/cxy/openapi.json`
   - 多语言词条：`web/src/i18n/locales/*.json`（7 种语言同步，调用 `Intl` 前必须经 `toIntlLocale()` 转换）
4. **多租户隐私与 OWASP 认证安全红线**：
   - 非管理员账号访问的任何接口与页面，**严禁**返回全站排行、他人调用统计或全站渠道内部供应商备注。
   - 认证、会话、短信验证码与密码重置逻辑必须符合 OWASP ASVS 规范（服务端一次性消费、频率限制、会话轮换，审计日志严禁记录明文密码、验证码、私钥或可用会话令牌）。
   - 服务端公开 HTML 缓存（`router/cxy_html_cache.go`）只允许缓存匿名 `default` 组公开信息，绝不可将登录用户的专属折扣写入公共缓存。

### 6.2 提交与上线前必跑质量门禁

本地开发在仓库根目录执行以下完整校验，**全部零错误通过后方可提交与打包**：

```bash
# 1. 前端类型检查、代码规范、单元测试与生产构建
cd web
bun install --frozen-lockfile
bun check -b
./node_modules/.bin/oxlint -c .oxlintrc.json ../plugins/tasks/cxy-video/plugin.js ../plugins/tasks/yike/plugin.js src/features/system-settings/models src/features/pricing src/features/chaoxinyun src/features/keys src/features/media-library
bun run test
bun run build
cd ..

# 2. 四个 Go 模块独立编译检查
for mod in relaykit tokenkit pluginkit .; do
  (cd "$mod" && GOWORK=off go build ./...)
done

# 3. 核心插件矩阵（16 款视频模型全协议矩阵）、计费引擎、路由与子模块测试
go test ./pkg/billingexpr ./plugins ./service/arkmedia ./relay/channel/task/jsplugin -count=1
(cd relaykit && GOWORK=off go test ./...)
(cd tokenkit && GOWORK=off go test ./...)
(cd pluginkit && GOWORK=off go test ./...)
```

> **数据库集成测试隔离原则**：需要连接 PostgreSQL 的模型与选路集成测试，必须使用专用的可丢弃测试库（通过 `TEST_POSTGRES_DSN` 指定，且绝不可与生产 `SQL_DSN` / `LOG_SQL_DSN` 相同）。**严禁**在本机加载生产环境变量运行测试。

### 6.3 生产集群零停机发布、回滚与三大运维红线

生产环境采用 **NGINX + 同机四实例（`cxy@1..4`，监听 `127.0.0.1:31701..31704`）+ 共享 PostgreSQL + Redis** 高可用架构，所有变更通过受控运维工具 `cxy-maintain` 原子切换：

1. **标准无感发布流程**：
   - 先完成代码提交并推送到 GitHub `main` 分支，确认 `git status` 干净；
   - 构建前端 `web/dist`，通过 `git archive --format=zip HEAD` 生成与当前提交完全一致的合规公开源码包 `cxy/source.zip`，生成 `SHA256SUMS` 并以摘要前 10 位命名 `assets-<hash10>`；
   - 交叉编译 Linux `amd64` 静态二进制（`CGO_ENABLED=0 GOOS=linux GOARCH=amd64 GOWORK=off go build -trimpath`），以二进制 SHA-256 前 10 位命名 `releases/<code10>`，写入配对的 `assets` 标识并执行 `restorecon`；
   - 执行 `cxy-maintain release <code10> <assets-hash10>`：脚本将自动锁定操作锁 → 调用 `cxy-backup` 完成切换前 PostgreSQL 备份并校验 → 校验二进制与前端 `SHA256SUMS` 及 NGINX 读取权限 → 原子切换 `/srv/chaoxinyun/current` 与 `/var/www/chaoxinyun.com/cxy` 软链 → 按 `cxy@4 → cxy@3 → cxy@2 → cxy@1` 顺序逐台重启、探测 `/health/ready` 并等待 NGINX 流量池确认恢复后再重启下一台；任一实例异常将自动触发成对回退。
2. **日常健康巡检与三方账本对账**：
   - 实例与流量池巡检：`cxy-maintain status` 与 `cxy-maintain pool`（确保 `4/4` 实例就绪）。
   - 账本一致性核对：定期核查已完成任务的 `SUM(tasks.quota)`、消费与退款净额 `SUM(logs.quota)` 与用户累计消耗 `SUM(users.used_quota)` 三方恒等，确保失败任务 `0` 漏退、用户余额 `0` 负值。
3. **三大绝对安全红线**：
   - **零凭据入库与泄露**：严禁将服务器 IP/SSH 密码、数据库 DSN、阿里云/火山 AK/SK、上游 API Key、支付宝私钥或运维压缩包写入代码仓库、`web/dist`、公开 `/cxy/source.zip` 或日志输出；临时运维目录用毕立即彻底清理。
   - **零真实付费生成测试**：线上验收一律采用前置参数校验拦截探针（零扣费 `HTTP 400`）或虚假任务 ID 状态查询探针验证链路与上游鉴权，严禁在自动化测试中触发真实上游扣费生成，验收前后必须核对 `app.logs` 与 `app.users` 额度零变动。
   - **零真实手机号短信测试**：严禁向真实客户或随机手机号触发真实阿里云短信发送测试。

---

## 7. 开源许可证与上游致谢（License & Attribution）

本项目遵循 **[GNU Affero General Public License v3.0 (AGPLv3)](./LICENSE)** 开源许可证发布，并通过公开站点的 `/cxy/source.zip` 提供与线上运行版本完全对应的合规源代码包。

根据 AGPLv3 第 7 条附加条款（Section 7 Additional Terms），任何修改或衍生版本必须在法律声明及用户界面显著位置（关于页、页脚或法律信息处）完整保留以下作者署名与原始项目链接：

- 署名声明：`Frontend design and development by New API contributors.`
- 原始上游项目：<https://github.com/QuantumNous/new-api>（基于 [One API](https://github.com/songquanpeng/one-api) MIT License 开发）

第三方依赖许可证与版权声明详见 [NOTICE](./NOTICE) 与 [THIRD-PARTY-LICENSES.md](./THIRD-PARTY-LICENSES.md)。
