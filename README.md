# TBExchange

开源 Thunderbird EWS 插件 — 对标 Owl for Exchange / ExQuilla, 解决 Thunderbird 152 无可用 EWS 完整插件痛点。

## 状态

当前版本 `v0.2.0` — **生产加固版** (TB152 Experiment API 合规 + EWS 协议补全)。

已实现 (可跑通闭环):
- WebExtension Experiment 注册 EWS 账户类型 (`tbexchange-ews`, 避免与 TB145+ 原生 `exchange` 冲突)
- Autodiscover 自动发现 EWS 端点 (失败回退手动填写)
- Basic Auth 鉴权 (`nsILoginManager` 异步 API 加密存储凭证)
- 邮件增量同步 (SyncFolderItems + GetItem + IndexedDB 缓存)
- 邮件发送 / 标记已读星标 / 删除
- **邮件回复 / 转发** (CreateItem + ReplyAllToItem/ReplyToItem/ForwardItem + ReferenceItemId)
- **附件下载** (GetAttachment, 批量 ≤50, Base64 内容, 超大附件错误识别)
- **邮件搜索** (FindItem + Restriction/QueryString, 本地 IndexedDB 优先 + 远程兜底)
- **共享邮箱代理访问** (GetFolder/SyncFolderItems + DistinguishedFolderId + Mailbox)
- **特权网络传输** (`fetchEWS` 经 XMLHttpRequest + `mozBackgroundRequest`, 支持自签证书 + 代理)
- 同步引擎 (调度 + 指数退避 + 错误分类)
- UI: 账户向导 / 同步面板 / 错误日志 / 选项页

后续阶段 (接口已定义, 留 stub):
- Phase 2: 联系人 + GAL 双向同步
- Phase 3: 日历 (Lightning provider) + 任务
- Phase 4: OAuth2 + MFA + 应用专用密码
- Phase 5: 共享邮箱文件夹、会议室资源日历

## 对接

目标服务器: TCL 企业邮箱 `https://webmail.tcl.com/EWS/Exchange.asmx` (兼容任意 on-prem Exchange 2016+)。

## 技术要点

- **WebExtension Experiment** 特权桥接 (非废弃 Legacy XUL, Owl/ExQuilla 同方式)
  - TB152 ESM 导入 (`ChromeUtils.importESModule`), `context.callOnClose` 生命周期
  - 账户类型 `tbexchange-ews` (避免与 TB145+ 原生 `exchange` 冲突)
  - `nsILoginManager` 异步 API (`searchLoginsAsync` / `addLoginAsync` / `removeLoginAsync`)
- **自研 SOAP/XML** (无外部依赖, 浏览器内置 DOMParser)
- **特权网络传输** `fetchEWS` (XMLHttpRequest + `mozBackgroundRequest` + 证书/SSL 回调)
  - 支持企业内网自签证书 (`allowUntrustedCert`, 用户显式开启)
  - 支持 HTTP/SOCKS 代理
- **凭证加密** (nsILoginManager 主密钥加密)
- 宿主锁定 Thunderbird 152.x

## 目录

```
manifest.json           扩展清单 (experiment_apis 声明)
background/             service worker (调度 + 状态机)
experiments/            特权 API (账户注册/凭证/Lightning/AB)
ews/                    EWS 客户端 (soap/autodiscover/operations/auth)
sync/                   同步引擎 (mail 实现 + contacts/calendar/tasks stub)
storage/                缓存 (IndexedDB) + 凭证 + 偏好
ui/                     账户向导 / 同步面板 / 错误日志 / 选项页
test/                   Mock EWS 服务器 + 测试用例
docs/                   架构 / SOAP 示例 / TCL 配置 / 测试说明
```

## 构建

```bash
./build.sh              # 产出 dist/tbexchange-0.2.0.xpi
```

安装: Thunderbird → 附加组件 → 齿轮 → 从文件安装附加组件 → 选择 XPI。

## 测试

```bash
node test/runner.js     # 176 项测试 (Mock EWS 服务器)
```

覆盖: Autodiscover 探测、Basic Auth 登录、账户锁定、MFA 二次验证、增量同步、冲突退避、网络超时排错、缓存逻辑、附件下载 (GetAttachment + Base64)、邮件搜索 (FindItem + Restriction)、回复/转发 (CreateItem + ReferenceItemId)、标记/删除 (UpdateItem/DeleteItem)、共享邮箱代理访问 (delegate Mailbox)。

## 文档

- [docs/architecture.md](docs/architecture.md) — 分层架构 / 协议流程 / 缓存方案 / 账户注入
- [docs/soap-examples.md](docs/soap-examples.md) — EWS SOAP 请求示例
- [docs/tcl-config.md](docs/tcl-config.md) — TCL 对接配置 / 鉴权异常处理
- [docs/test-cases.md](docs/test-cases.md) — 测试用例说明
- [docs/superpowers/specs/2026-07-10-tbexchange-design.md](docs/superpowers/specs/2026-07-10-tbexchange-design.md) — 设计规格

## 许可

MIT © islixuebo
