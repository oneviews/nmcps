# AI 项目地图

本仓库是**一个 Git 根目录 + 多个部署单元**的 monorepo。目录可以分开，AI 上下文必须统一。
本文件是给 AI 的最短事实源；细节以对应代码为准。
`.clinerules/00-project-map.md` 只保留 Cline 入口与硬约束，目录 / 命令 / 影响矩阵以本文件为准。

## 系统边界

| 路径 | 职责 | 部署 |
|---|---|---|
| `app/`、`layers/*/app/` | Nuxt 4 前端与业务页面 | Nuxt 构建 |
| `server/`、`layers/*/server/` | Nitro BFF，浏览器唯一出口 | 随 Nuxt 构建 |
| `services/mininet-api/` | FastAPI + Mininet 实验后端 | 独立 Linux 服务/容器 |
| `packages/contracts/` | FastAPI OpenAPI 生成快照 | 随前端构建消费 |
| `packages/mininet-client/` | 下一阶段的 Lab REST/WS 客户端（尚未创建） | 随前端构建 |
| `layers/scenario/` | 场景筹划 + 仿真网页面、`/api/mininet/**` BFF 路由、路由白名单与自查脚本 | Nuxt 构建 |
| `_reference/` | 只读参考代码 | 不部署 |

旧 Vite 前端不在本仓库内，位于外部归档目录；**不要把它当作事实源**。

## 数据流

```text
Browser/Tauri
  → /api/**        → Nitro BFF → 主 API :8888
  → /api/mininet/** → Nitro BFF → Mininet API :8000（GET 查询 + 写端点白名单，逐条能力位）
  → /mininet-ws/*   → Nitro BFF（验一次性票）→ Mininet API WebSocket（sniffer / terminal / logs / monitor）
```

> `/api/sim/**`（8001 仿真平台）已于 2026-11-25 随 `NMCPS-ADR-0027` §4 R8 退役：通道、白名单与
> openapi 快照一次删净，实验面只剩 `/api/mininet/**` 与 `/mininet-ws/*`。

BFF 与上游**前缀同形**（`NMCPS-ADR-0022` D11）：同一串 `/api/mininet/**` 在浏览器侧是 Nitro 路径，
在出站侧拼在租户实例 `baseUrl` 之后 —— 排障时按「有没有主机 / 端口」区分，别按前缀猜。

浏览器**不得**直连 `:8000`。所有 Lab 写操作、终端、抓包都必须经过 BFF 鉴权与审计。

## 常用命令

| 命令 | 用途 |
|---|---|
| `pnpm dev` / `pnpm dev:web` | 启动 Nuxt |
| `pnpm dev:lab-api` | 启动 Mininet FastAPI（`127.0.0.1:8000`） |
| `pnpm lab:check` | 导入后端并校验 HTTP/WS 路由（CI 只跑 `--source-only` 的源码守卫，见 `lab-api` 步骤） |
| `pnpm check:lab-bff` | 校验 `/api/mininet/**` BFF 通道（白名单 / 台账归属 / 会话通道 / 导出 / iperf 的 504 / 409 透传 / 审计），需先 `build:server`；CI 步骤 `Lab BFF channel checks`（结论键 `lab-bff`，与 bff / ui 同一 job、排在 Playwright 安装之前） |
| `pnpm check:lab-flows` | 校验流表编辑纯函数（草稿校验 / 请求体 / 清流请求体 / 行号口径） |
| `pnpm check:lab-run` | 校验运行控制纯函数（运行态三态 / iperf 校验与请求体 / pingall 与 iperf 文本化） |
| `pnpm check:lab-ws` | 校验 `/mininet-ws/*` 纯函数（四通道登记表 / `target` 形状 / 上游地址 / 票归一 / 监控帧 / PTY 文本清洗） |
| `pnpm check:lab-terminal` | 校验 Webshell 按键 → PTY 字节的等价性（真 `bash` + 伪终端，需 POSIX；裁决见 `NMCPS-ADR-0025`） |
| `pnpm check:lab-real` | 真 Mininet 端到端手验（五标签右栏 + 真 PTY 键盘 + 真 iperf + 真 `snmpwalk`）；默认跳过，`CHECK_REAL_MININET=1` 才跑，需要 root 后端 `:8000` 与 `build:server` |
| `pnpm check:lab-real:root` | 同一手验的提权包装（`layers/scenario/scripts/check-lab-real-root.mjs`）：组装 `PATH` / `CHECK_REAL_MININET` / `REAL_MININET_BASE` 后走 `sudo -A env`，root 下 tc 层真断言 |
| `pnpm contracts:gen` | 重新生成 Mininet OpenAPI 快照 |
| `pnpm contracts:check` | 校验快照是否过期 |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | vue-tsc |
| `pnpm check:governance` | 文档 / 规则 / CI 治理守卫 |

## CI 排障口径

- **`gh run view --log` 的步骤列不可信**：日志归档缺步骤元数据时，每行中间那一列（步骤名）整份都是 `UNKNOWN STEP` —— 2026-11-23 的定时运行 `#45166946240` 与 2026-11-30 的 `main@59afad4` 运行都实测如此，不是「老归档才有」的毛病。按步骤名 grep 会一条不剩，于是「真没输出」与「取不到」分不开，脚本据此报错就是假红。取值要么改用 `--json jobs`（步骤名 / job 名 / 结论在 JSON 里可靠），要么在按步骤名取不到时退回全文匹配，并**打出这次走的是哪条路**（`scripts/ci-doctor.sh` 的到期体检即此写法）。
- **结论判读只看 `--json jobs` 或结论键**：前者给作业与步骤结论，后者由 `sh scripts/ci-summary.sh <key>` 的 `--expect` 决定 —— `ci.yml` 每个调用点都必须带 `--expect`（建议 `|| status=1`，已红的分支可 `|| true`），否则「跑了但没打结论」也算绿。
- **演练 issue 是一对**：`drill-nightly.yml` 失败时开 / 追加 issue，绿回来时用 `if: success()` 的步骤关掉它 —— 只开不关会让 `sh scripts/ci-doctor.sh nightly` 每周都报「还挂着未关的失败 issue」，久了没人当真。


## 改动影响矩阵

| 改动 | 必须同步 |
|---|---|
| Mininet 路由或 Pydantic schema | `packages/contracts/openapi/mininet.json`、BFF 白名单、client |
| Lab REST 调用 | `packages/mininet-client` → `layers/scenario`，禁止页面内 axios |
| Lab WebSocket | BFF/反代配置、ticket 鉴权、client 重连逻辑 |
| 新增 Lab 文案 | `i18n/locales/{cn,en}.json`，跑 `pnpm check:i18n` |
| 新增 Lab 页面 | `layers/scenario/app/pages/scenario`、导航、权限 meta |
| 后端特权操作 | 权限位、审计、二次确认、`allowWrite` 开关 |

## BFF 工具归属

- `server/utils/bff/` 是主网关共享层：`auth` / `session` / `config` / `iamRoles` 等服务登录、刷新、
  登出、改密和 Lab 鉴权共同使用，**留在根层**。
- 只服务 Lab 的实现（`labGuard` / `labLedger` / `labEgress` / `mininet` / `mininetConfig`）放在
  `layers/scenario/server/utils/bff/`。Nuxt 会把 scenario 层的 `/api/mininet/**` 路由并入根应用，但根层
  工具不得反向 import `layers/scenario`。
- `iamRoles.ts` 的 `clearLabRoleCache()` 被 `server/api/auth/{password,logout}.post.ts` 直接调用，
  因此不迁入 scenario 层；迁移会形成根层 → scenario 的反向依赖。

## 仿真端复刻计划

- 2.0 废弃仿真平台 `:8001`、由本仓重建其全部功能；参考实现在 `_reference/netsim`（只读）。
  **退役已落地（2026-11-25）**：`/api/sim/**`、`SIMULATOR_ROUTES`、openapi 快照与 `check:bff` 第 ⑨ 组一并删除（`NMCPS-ADR-0027` §4 R8）。
- 分档、端点对照、阶段划分见 `docs/ai/simulation-parity.md`（工程计划产物，不受 doc-system 治理）。
- 仿真端仍部署在 `90` 单机，管理面经 `runtimeConfig.mininet.baseUrl` 远程访问；一宿主一实例。
- M0 已落地：`services/mininet-api/mininet_gui_backend/engines/**`（`base`/`registry`/`dryrun`/`wired`/`wireless`）
  + `sessions.py`（`/api/simulation/**`）+ `auth.py`（`LAB_API_TOKEN` / WS 签名）；BFF 侧 `mininet.token`、
  `GET /api/mininet/version` 握手。自检：`pnpm check:engines`（零依赖）、`pnpm check:simulation`（无 root，dryrun）；
  两者都已进 `ci.yml`（前者 quality job，后者独立 `simulation` job + `ci-expectations.sh` 的 key 与日志样本）。
- M1 已落地：`wired` 引擎接管统一节点 / 链路 CRUD（适配 legacy `api.Host` 等模型与 `create_*`，不重写建网），
  BFF 白名单新增 12 条 `/api/mininet/sessions/**` → `/api/simulation/**`（权限位 + 台账 `session_id` 归属 + 审计）。
- M1.2 已落地（`NMCPS-ADR-0029`，上游 + BFF + 页面）：`Engine.update_node` / `update_link` 两条统一 PATCH
  （`PATCH /api/simulation/sessions/{id}/nodes/{node_id}` / `.../links/{link_id}`，回 `{node|link, applied}`），
  白名单因此 **66 条**（24 查询 + 42 写，会话 14 条）。页面切完：拖动落点、主机 / 路由器属性、链路属性
  全部走会话 PATCH，1.x 的 `node_position` / `PATCH hosts|routers` / `PUT links` 不再被页面调用
  （`check:ui` 11.13b 钉命中 0）；会话 id 由 `GET /api/mininet/channel` 的 `sessionId` 给出，`null` 时页面
  自动补建一条（`lab:create`）。**流表、统计、链路通断、OpenFlow 与抓包仍在 1.x**（ADR-0029 D7）。
- M1.1 读路径已收敛：`GET /api/mininet/nodes` 是五类分表的统一投影，与 `/sessions/{id}/nodes` 同形。
- M2 首增量（SNMP 采集面，`NMCPS-ADR-0028`）：`services/mininet-api/mininet_gui_backend/snmp/**`（自写 stdlib
  只读 v2c agent，每节点 netns 一份）+ 两个台账投影 GET（`/api/mininet/snmp/{state,topology}`，BFF 同名、
  `lab:read`）。自检：`pnpm check:snmp`（零依赖、无 root；CI 里是独立步骤 `SNMP agent self-check`，结论键
  `snmp` + 样本 `scripts/fixtures/ci-logs/snmp.log`）。真采集由外部 NMS 直连
  节点 IP，不经 BFF（2026-11-26 在 90 上以 net-snmp `snmpwalk` 闭环，见 ADR-0028 §5）。

## 禁止事项

- 不新增第二个 Git 根、submodule 或跨仓库相对引用。
- 不在 `.vue` / composable 里硬编码 `http://...:8000`。
- 不把旧 Vite 组件整页复制进 `layers/scenario`。
- 不把生产拓扑模型 `TopologyGraph` 和实验拓扑模型混用（仿真网页面只做只读投影）。
- 不手改生成文件 `packages/contracts/openapi/mininet.json`。
- 不在未隔离的多用户环境中暴露全局 `reset` / 终端 / 抓包。
