# 超信云 · 源码与构建

本发行版于 2026-12-16 基于 [QuantumNous/new-api v1.0.0-rc.52](https://github.com/QuantumNous/new-api/releases/tag/v1.0.0-rc.52) 制作。保留上游的 GNU AGPL v3、附加条款、版权和第三方声明。请一并阅读 LICENSE、NOTICE 和 THIRD-PARTY-LICENSES.md。Frontend design and development by New API contributors.

## 定制内容

- `chaoxinyun.go` 和 `main.go` 提供站点默认标志、名称及文档，以及本机版文件触发的优雅停机。管理员的站点配置优先。保留上游计费逻辑。新增手机号认证，在集群模式下由主节点负责迁移，其他节点等待初始化。
- `web/src/features/cxy-console` 提供账户概览、API Keys、Token 用量、请求日志、团队管理、财务中心与账户安全入口。平台管理按角色展示。服务端路由清单、客户端路由守卫和 API 权限分别检查。旧的重复入口和已下线地址不再返回首页。
- `web/src/features/chaoxinyun`、`web/src/routes` 及 `web/public/cxy` 提供首页、模型库、开发文档、模型定价、服务器与 CDN 方案、关于页面、品牌标志和主视觉。调整了首页入口、公共导航、计价页布局、登录与注册布局、配色、中文和英文词条、网页元数据及构建配置。配置自定义首页时沿用上游渲染方式。
- `packaging/launcher` 是独立 Windows 启动器。首次启动通过 New API 的本机管理接口设置管理员、站点、免费本地渠道及免费模型预扣选项。初始密码及服务密钥由系统随机源生成，使用当前用户的 DPAPI 保护。账号数据库及日志仍需单独保护。
- `packaging/server` 和 `packaging/windows` 包含相应的启动文件及说明。服务器版需要独立配置管理员和渠道。
- 前端使用 React 19、TypeScript、TanStack Router 和 Rsbuild。Go 通过 `router/chaoxinyun.go` 及 `router/chaoxinyun.gohtml` 为公开页面生成首次响应 HTML、标题、描述、规范链接、分享标签和 JSON-LD。React 加载后接管交互。模型名称仅来自原有匿名访客权限过滤，沿用 `middleware/header_nav.go` 和 `controller/pricing.go` 的规则。定制正文调整时请同步更新服务端模板和 React 组件。公开页面用 `router/cxy_routes.json` 描述，生成的 HTML 按公开数据、站点和路径分开缓存，支持条件请求。登录及控制台页面不进此缓存。
- `/sitemap.xml` 和 `/robots.txt` 使用“系统设置”保存的站点访问地址。若设置为自用模式、尚未初始化，或改用自定义首页，对应页面不再由公开模板呈现。仅能通过登录访问的价格、后台和其他非公开前端路由会收到 X-Robots-Tag 禁止索引。此规则是索引提示，资源访问仍由原有鉴权逻辑负责。
- 模型库只把定价接口返回的可用模型视为已接入。支持厂商、类别和关键词筛选。示例使用部署站点的 HTTPS 地址。本地 HTTP 环境仅显示协议路径与配置提示。部署时从域名根路径提供服务。
- 本版由 AI 辅助开发，视觉布局参考 [PPIO 大语言模型服务](https://ppio.com/ai-computing/llm-api)。未包含 PPIO 的站点代码、商标或客户数据。
- 超信云的图形、中文字标与英文 `CHAO XIN YUN` 由站点方提供的 Illustrator 文件导出，网页标志使用本站蓝色 `#165DFF`，深色背景使用白色。`web/public/cxy/brand.svg` 为完整组合标，`mark.svg` 为独立图形。网站通过 CSS 蒙版沿用原始图形与字标轮廓，图形使用蓝色渐变，文字使用深蓝。首页采用矢量玻璃方块背景，登录页保留基于品牌图形生成的插画。源代码包不包含 Illustrator 原文件。使用此发行版自建其他品牌时，请更换站点标志与品牌插画，并保留 New API 的版权及许可声明。

## 开发文档与公开价格

`router/cxy_docs.json` 是文档内容源，供 Go 和 React 共用。静态输出含正文、接口路径、表格、示例和页面元数据。修改时请同步检查 `web/public/cxy/openapi.json`，并运行 `web/src/features/chaoxinyun/handbook.test.ts`。API 文档下载区提供上游署名、许可及对应源码。定价页使用 `/api/pricing` 的模型、分组和计费配置。估算器仅计算常规文本 Token 或按次费用，复杂计费在模型详情展示。

## 手机号认证

本次增加 `web/src/features/auth/phone` 和 `web/src/features/security/components/phone-binding.tsx`。`/sign-in` 提供手机号密码登录与短信验证码登录。`/sign-up` 通过短信验证后设置密码并登录。新用户不会通过短信登录自动注册。所有交互式登录仅使用手机号。已关闭用户名、邮箱、第三方和独立通行密钥登录，以及旧的邮箱重置入口。手机号通过后仍须完成账户已配置的二次验证。未绑定的主管理员由站点所有者在主机上执行 `bind-admin-phone` 首次绑定，使用标准输入，保留既有密码。

- `router/api-router.go`、`middleware/cxy_phone.go`、`controller/cxy_phone.go` 实现 `/api/user/phone` 下的申请验证码、密码登录、短信登录、注册、状态和绑定接口。旧 `POST /api/user/register` 也要求相同的手机注册凭据。自用或关闭注册的站点无法使用手机注册。密码加密、人机验证和已启用的条款检查在服务端执行。外部站点请使用受信任的 HTTPS 源。
- `model/cxy_phone.go` 复用 `external_identity_claims` 和 `auth_flows`。一个手机号只绑定一个账户，一个账户只能绑定一个手机号。使用 `CRYPTO_SECRET` 生成带密钥的号码摘要，用户显示名默认只含末四位。务必保留原密钥和数据库。不要把已有的数字用户名当作已验证号码。短信发送时阿里云会接收目标号码和模板参数。
- `service/cxy_sms.go` 调用阿里云官方 Go SDK 的 [SendSms](https://help.aliyun.com/zh/sms/developer-reference/api-dysmsapi-2017-05-25-sendsms)，签名为 **超信云计算**，模板为 `SMS_334270878`，参数只有 `${code}`。服务端读取 `CXY_SMS_ACCESS_KEY_ID`、`CXY_SMS_ACCESS_KEY_SECRET` 和可选的 `CXY_SMS_SECURITY_TOKEN`。未配置时拒绝发送。仅以阿里云业务响应 OK 为受理成功，超时不自动重试。Windows 可用配置脚本输入，Linux 见部署指南。
- 6 位数字由密码学安全随机源生成，5 分钟有效。浏览器持有独立的随机请求标识，服务端只保存其摘要。验证码按请求、手机号、用途做 HMAC，并使用带盐的口令散列。绑定流程同时校验会话和账号版本。验证前原子扣减尝试次数，最多 5 次，验证成功后只能消费一次。再次发送同用途短信会使此前的验证码失效。绑定和更换还需操作专用安全证明，随后更新认证版本和当前会话，撤销其他设备的登录。
- 短信申请按单号每 60 秒 1 次、每小时 5 次、每 24 小时 10 次和单 IP 每 10 分钟 10 次、每小时 40 次限流。全站每 24 小时默认最多 500 次申请，可用 `CXY_SMS_DAILY_LIMIT` 调整，0 表示停发。手机号密码登录限制为每 10 分钟每号 8 次、每 IP 50 次，另受原站通用限流约束。集群模式在同一 PostgreSQL 事务中锁定初始化记录，再检查并预留手机号及 IP 额度。生产环境请配合网关限流和供应商费用限制。

### 登录前的 Cap 安全验证

三个公开入口都使用本站托管的 [Cap 组件](https://capjs.js.org/guide/widget.html) 0.1.66 和 [HashWX](https://capjs.js.org/guide/hashwx.html) 模块。验证脚本只在首次点击时加载，计算在浏览器的 Worker 中完成。服务端用 Go 和 wazero 运行同一份固定的 WebAssembly 模块，按 Cap v2 协议核验。无需 Cap 云端、额外进程或独立密钥。未启用行为采集。Cap 只用于限制自动化请求，密码、短信、来源检查、频率限制和已设置的第二因素仍独立生效。

| 入口 | 验证时机 | 提交时的检查 |
| --- | --- | --- |
| 手机号和密码 | 每次登录前 | `/api/user/phone/password` 先消费 `password` 用途的 `cap_token`，再验证密码。 |
| 短信登录 | 每次申请登录短信前 | `/api/user/phone/send` 消费 `login` 凭证。`/api/user/phone/login` 校验带签名的短信流程和验证码。 |
| 手机注册 | 每次申请注册短信前 | 发送时消费 `register` 凭证。`/api/user/phone/register` 和旧版 `/api/user/register` 均校验同一注册流程。 |

- 验证接口为 `POST /api/user/phone/cap/{purpose}/challenge` 和 `POST /api/user/phone/cap/{purpose}/redeem`，只接受本站或配置的可信源发出的 JSON 请求。两者合计每个 IP 每分钟最多 60 次，与登录限流分别计数。验证数据通过请求正文提交，不写入网址、日志和本地持久化存储。
- 挑战有效 3 分钟，验证凭证有效 2 分钟。挑战和凭证均使用 32 字节安全随机数，按阶段和用途分开保存摘要。Redis 通过原子删除保证并发只有一次消费成功。已配置的 Redis 不可用时拒绝验证。未使用 Redis 的单实例安装使用有容量限制的内存记录，重启后须重新验证。
- 短信受理后，返回的 `flow_token` 以站点密钥绑定手机号、用途和一次性短信流程。同一条短信提交时无需再点 Cap。短信有效期和尝试上限保持不变。重新发短信须重新验证。升级前已打开的旧登录页需要刷新，旧短信流程须重新申请。
- 代理应保留 `Origin` 头，以 `application/wasm` 返回 `/static/wasm/` 资源，放行同源脚本、WebAssembly 与 Blob Worker。所有副本共用相同的 Redis 与 `CRYPTO_SECRET`。构建时若升级 `@cap.js/wasm`，同步核对 `internal/capgate/hashwx.wasm` 和兼容性测试的校验值。
- 验证参考 [OWASP ASVS 5.0.0 第六章](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x15-V6-Authentication.md) 6.1.1、6.1.3、6.3.1、6.3.4、6.5.1、6.6.2 和 6.6.3，以及 [OWASP 认证](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)、[会话管理](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)和 [CSRF 防护](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)。回归覆盖错误答案、跨用途、过期、并发重复使用、旧注册路径、跨站请求和存储失败。独立 PostgreSQL 测试站验证了密码登录、模拟短信登录及注册取码。未验证运营商真实投递。以上是本次变更的检查范围。

## 构建站点

使用 Go 1.26.10、Bun 1.4.4 和 Python 3.10 或更新版本。在解压后的源码根目录运行下列命令。Windows 可在 Git Bash 中执行，输出文件按平台加上 .exe。构建过程需要下载外部开源依赖。运行数据库测试前，使用两个隔离、空白、可丢弃的 PostgreSQL 测试库分别设置 `TEST_POSTGRES_DSN` 和 `CXY_TEST_PG_DSN`，不要填写实际站点的数据库。渠道测试使用 `TEST_POSTGRES_DSN`，也可用 `TEST_CHANNEL_SQL_DSN` 指向另一套隔离的 PostgreSQL 测试库。测试账号需要创建模式的权限，每条渠道用例结束时会清理自己创建的模式。

```bash
cd web
bun install --frozen-lockfile
bun check -b
bun run test src/features/auth src/features/security src/features/chaoxinyun src/features/pricing src/features/cxy-console src/features/keys
cd ..
CGO_ENABLED=0 GOWORK=off go test -trimpath ./common ./model ./router -count=1 -run 'TestCXYPhone|TestCustomerTeams|TestCluster|TestEmptyPricing|TestConcurrentPricing|TestPublic|TestHandbook|TestCNYHistory|TestInviteSummary|TestUsageSummary'
CGO_ENABLED=0 GOWORK=off go test -trimpath ./controller -count=1 -run '^(TestCxyChannelSummaryFollowsTheWholeFilter|TestYuan.*|TestAddChannel.*|TestMultiKeyEnableRestoresOnlyExhaustedChannels) 'TestPublicPagesServe|TestPublicMetadata|TestHeaderNav|TestServeFrontendFiles'
python3 packaging/make-source.py
cd web
VITE_REACT_APP_VERSION=v1.0.0-rc.52 bun run build
cd ..
CGO_ENABLED=0 GOWORK=off go build -trimpath -ldflags "-s -w -X github.com/QuantumNous/new-api/common.Version=v1.0.0-rc.52" -o new-api .
```

按需在 go build 前设置 GOOS=linux GOARCH=amd64 或 GOOS=windows GOARCH=amd64。前端路由树由构建生成。打包前如有新增、移动或删除源码，请先审查并更新 `packaging/source-files.txt` 中的相对路径和权限，再执行 make-source.py，保证 `/cxy/source.zip` 与实际部署版本对应。清单只包含发布源码，排除依赖目录、运行数据、生成的源码包自身和私密环境文件。不要把运行目录作为网站静态目录。

## Linux 服务器

把编译出的 Linux 可执行文件命名为 new-api，和根目录下的 LICENSE、NOTICE、THIRD-PARTY-LICENSES.md、CHAOXINYUN.md 一起放到 `packaging/server` 的副本中。保留隐藏的 .dockerignore。执行 `chmod +x new-api *.sh`，按《启动指南》操作。使用预编译包时请采用包内的脚本。

在源码根目录也可以直接构建单节点镜像。首次运行先确认使用的是全新目录和空数据卷，然后创建仅当前用户可读的 `.env`。已有配置需要原样恢复，不能重新生成。请保留 `packaging/server/postgres-init.sh` 的可执行权限。

```bash
umask 077
( set -C
  for k in SESSION_SECRET CRYPTO_SECRET PG_ADMIN_PASSWORD PG_PASSWORD REDIS_PASSWORD
  do
    printf '%s=%s\n' "$k" "$(openssl rand -hex 32)"
  done > .env
) || exit 1
docker compose -f docker-compose.yml config --quiet
docker compose -f docker-compose.yml up -d --build
```

默认访问 `127.0.0.1:3000`，先通过本机或 SSH 隧道初始化。开发环境可将上面两条命令中的文件换成 `docker-compose.dev.yml`，另在 web 目录启动前端开发服务。两个 Compose 项目分开存储数据，同机运行要用不同的端口。源码构建时由 Python 独立构建阶段生成对应源码包。

### 集群模式

`packaging/server/init.sh` 默认使用 PostgreSQL、Redis 和 HAProxy，生成权限为 600 的环境文件。主节点和工作节点共享数据库、缓存及配套的服务密钥。使用外部服务时请先在新目录执行 `./init.sh prepare external` 并配置地址。跨主机可用原生进程或包内的 Kubernetes 模板。自带的入口、数据库和缓存各为单实例。单进程版也使用 PostgreSQL 和 Redis。

`common/cxy_cluster.go` 检查集群必需参数。`router/cxy_cluster.go` 只在集群模式下注册 `/health/live` 和 `/health/ready`。工作节点在主库初始化前等待。主节点故障时已完成设置的工作节点可以继续接受业务请求。数据库和 Redis 均须可用。新站点上线前须通过内网完成 `/setup`，并核实反向代理和 HTTPS 配置。

## Windows x64 分发目录

```bash
cd packaging/launcher
GOWORK=off GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o cxyctl.exe .
```

1. 将 `packaging/windows` 下的启动文件和使用说明复制到一个新目录。在 engine 子目录放入 cxyctl.exe 和 Windows 版 new-api.exe。在“开源许可”子目录保留上述版权、变更及许可文件。在 `engine/pgsql` 放入 PostgreSQL 16.16 Windows x64 的 `bin`、`lib`、`share` 和许可文件。新建实例用本机 39072 端口启动数据库。
2. “本地模型”目录使用独立发行的开源组件。下载 [llama.cpp b12977 Windows CPU x64](https://github.com/ggml-org/llama.cpp/releases/download/b12977/llama-b12977-bin-win-cpu-x64.zip)，保留 llama-server.exe、所有随附的 DLL、LLVM/OpenMP 许可和 [llama.cpp 许可](https://github.com/ggml-org/llama.cpp/blob/b12977/LICENSE)。压缩包 SHA-256 为 `1c61e1b217253870cd32b1f8b066c8d9873776b30a3f26720f33468361dd78f8`。
3. 同目录放入 [Qwen3-0.6B-Q8_0.gguf](https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/23749fefcc72300e3a2ad315e1317431b06b590a/Qwen3-0.6B-Q8_0.gguf) 和[对应许可](https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/blob/23749fefcc72300e3a2ad315e1317431b06b590a/LICENSE)。模型 SHA-256 为 `9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031`。
4. 双击“启动超信云.cmd”，按提示输入管理员手机号，随后用“查看初始账号.cmd”查看首次密码。分发时只打包新目录，禁止带入运行后的 data 目录。

## 验收范围

前端回归覆盖登录、两步验证、密钥、团队、用量、模型定价、在线体验和公开页面。定制数据库用例在独立 PostgreSQL 测试库运行。手机号泄露保护、并发验证、过期、禁止重复消费、用户状态、绑定会话、团队隔离和额度锁分别测试。测试会创建和清理数据，严禁指向真实业务库。

采用独立测试站和模拟短信发送器验证模板、注册、两种登录、错误验证码、发送失败、重发冷却、来源限制、禁止单独解绑、更换后旧号码失效、跨设备会话撤销、两步验证及重复提交拦截。模拟发送器与测试凭据未打入程序。没有使用真实 AccessKey，签名审核、权限、余额、真实投递和费用需由运营方在阿里云及授权手机上核验。原站本机验收包括管理员登录、重启持久化、模型调用、SSE、用量和令牌撤销。

安全设计参考 [OWASP ASVS 5.0.0](https://owasp.org/www-project-application-security-verification-standard/) 的 6.3.1、6.3.4、6.3.8、6.5.1 至 6.5.5、6.6.1 至 6.6.3，以及 OWASP 的[认证](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)、[会话](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)、[密码存储](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)、[多因素验证](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html)、[CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)和[密钥管理](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)指南。短信存在补卡和拦截风险，不能满足高保证级别的认证要求。管理员应启用通行密钥或 TOTP 两步验证。未完成外部投递、所有登录途径的时序差异、生产环境和全量 ASVS 审计，不能据此宣称合规。

CGO_ENABLED=0 GOWORK=off go test -trimpath ./router ./middleware -run 'TestPublicPagesServe|TestPublicMetadata|TestHeaderNav|TestServeFrontendFiles'
python3 packaging/make-source.py
cd web
VITE_REACT_APP_VERSION=v1.0.0-rc.52 bun run build
cd ..
CGO_ENABLED=0 GOWORK=off go build -trimpath -ldflags "-s -w -X github.com/QuantumNous/new-api/common.Version=v1.0.0-rc.52" -o new-api .
```

按需在 go build 前设置 GOOS=linux GOARCH=amd64 或 GOOS=windows GOARCH=amd64。前端路由树由构建生成。打包前如有新增、移动或删除源码，请先审查并更新 `packaging/source-files.txt` 中的相对路径和权限，再执行 make-source.py，保证 `/cxy/source.zip` 与实际部署版本对应。清单只包含发布源码，排除依赖目录、运行数据、生成的源码包自身和私密环境文件。不要把运行目录作为网站静态目录。

## Linux 服务器

把编译出的 Linux 可执行文件命名为 new-api，和根目录下的 LICENSE、NOTICE、THIRD-PARTY-LICENSES.md、CHAOXINYUN.md 一起放到 `packaging/server` 的副本中。保留隐藏的 .dockerignore。执行 `chmod +x new-api *.sh`，按《启动指南》操作。使用预编译包时请采用包内的脚本。

在源码根目录也可以直接构建单节点镜像。首次运行先确认使用的是全新目录和空数据卷，然后创建仅当前用户可读的 `.env`。已有配置需要原样恢复，不能重新生成。请保留 `packaging/server/postgres-init.sh` 的可执行权限。

```bash
umask 077
( set -C
  for k in SESSION_SECRET CRYPTO_SECRET PG_ADMIN_PASSWORD PG_PASSWORD REDIS_PASSWORD
  do
    printf '%s=%s\n' "$k" "$(openssl rand -hex 32)"
  done > .env
) || exit 1
docker compose -f docker-compose.yml config --quiet
docker compose -f docker-compose.yml up -d --build
```

默认访问 `127.0.0.1:3000`，先通过本机或 SSH 隧道初始化。开发环境可将上面两条命令中的文件换成 `docker-compose.dev.yml`，另在 web 目录启动前端开发服务。两个 Compose 项目分开存储数据，同机运行要用不同的端口。源码构建时由 Python 独立构建阶段生成对应源码包。

### 集群模式

`packaging/server/init.sh` 默认使用 PostgreSQL、Redis 和 HAProxy，生成权限为 600 的环境文件。主节点和工作节点共享数据库、缓存及配套的服务密钥。使用外部服务时请先在新目录执行 `./init.sh prepare external` 并配置地址。跨主机可用原生进程或包内的 Kubernetes 模板。自带的入口、数据库和缓存各为单实例。单进程版也使用 PostgreSQL 和 Redis。

`common/cxy_cluster.go` 检查集群必需参数。`router/cxy_cluster.go` 只在集群模式下注册 `/health/live` 和 `/health/ready`。工作节点在主库初始化前等待。主节点故障时已完成设置的工作节点可以继续接受业务请求。数据库和 Redis 均须可用。新站点上线前须通过内网完成 `/setup`，并核实反向代理和 HTTPS 配置。

## Windows x64 分发目录

```bash
cd packaging/launcher
GOWORK=off GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o cxyctl.exe .
```

1. 将 `packaging/windows` 下的启动文件和使用说明复制到一个新目录。在 engine 子目录放入 cxyctl.exe 和 Windows 版 new-api.exe。在“开源许可”子目录保留上述版权、变更及许可文件。在 `engine/pgsql` 放入 PostgreSQL 16.16 Windows x64 的 `bin`、`lib`、`share` 和许可文件。新建实例用本机 39072 端口启动数据库。
2. “本地模型”目录使用独立发行的开源组件。下载 [llama.cpp b12977 Windows CPU x64](https://github.com/ggml-org/llama.cpp/releases/download/b12977/llama-b12977-bin-win-cpu-x64.zip)，保留 llama-server.exe、所有随附的 DLL、LLVM/OpenMP 许可和 [llama.cpp 许可](https://github.com/ggml-org/llama.cpp/blob/b12977/LICENSE)。压缩包 SHA-256 为 `1c61e1b217253870cd32b1f8b066c8d9873776b30a3f26720f33468361dd78f8`。
3. 同目录放入 [Qwen3-0.6B-Q8_0.gguf](https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/23749fefcc72300e3a2ad315e1317431b06b590a/Qwen3-0.6B-Q8_0.gguf) 和[对应许可](https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/blob/23749fefcc72300e3a2ad315e1317431b06b590a/LICENSE)。模型 SHA-256 为 `9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031`。
4. 双击“启动超信云.cmd”，按提示输入管理员手机号，随后用“查看初始账号.cmd”查看首次密码。分发时只打包新目录，禁止带入运行后的 data 目录。

## 验收范围

前端回归覆盖登录、两步验证、密钥、团队、用量、模型定价、在线体验和公开页面。定制数据库用例在独立 PostgreSQL 测试库运行。手机号泄露保护、并发验证、过期、禁止重复消费、用户状态、绑定会话、团队隔离和额度锁分别测试。测试会创建和清理数据，严禁指向真实业务库。

采用独立测试站和模拟短信发送器验证模板、注册、两种登录、错误验证码、发送失败、重发冷却、来源限制、禁止单独解绑、更换后旧号码失效、跨设备会话撤销、两步验证及重复提交拦截。模拟发送器与测试凭据未打入程序。没有使用真实 AccessKey，签名审核、权限、余额、真实投递和费用需由运营方在阿里云及授权手机上核验。原站本机验收包括管理员登录、重启持久化、模型调用、SSE、用量和令牌撤销。

安全设计参考 [OWASP ASVS 5.0.0](https://owasp.org/www-project-application-security-verification-standard/) 的 6.3.1、6.3.4、6.3.8、6.5.1 至 6.5.5、6.6.1 至 6.6.3，以及 OWASP 的[认证](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)、[会话](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)、[密码存储](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)、[多因素验证](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html)、[CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)和[密钥管理](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)指南。短信存在补卡和拦截风险，不能满足高保证级别的认证要求。管理员应启用通行密钥或 TOTP 两步验证。未完成外部投递、所有登录途径的时序差异、生产环境和全量 ASVS 审计，不能据此宣称合规。
