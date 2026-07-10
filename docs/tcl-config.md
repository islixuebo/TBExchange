# TCL 企业邮箱对接配置

目标服务器: TCL 企业邮箱 EWS 服务 `https://webmail.tcl.com/EWS/Exchange.asmx`

## 1. 配置示例

### 1.1 账户向导配置

| 字段 | 值 | 说明 |
|---|---|---|
| 邮箱地址 | `user@tcl.com` | TCL 企业邮箱 |
| 用户名 | `TCL\user` 或 `user@tcl.com` | 域\账号 或 UPN, 取决于企业 AD 配置 |
| 密码 | (企业域密码) | 经 nsILoginManager 加密存储 |
| EWS 服务地址 | `https://webmail.tcl.com/EWS/Exchange.asmx` | 留空则 Autodiscover 自动发现 |
| 显示名称 | 我的 TCL 邮箱 | 自定义 |

### 1.2 Autodiscover 探测路径

插件按以下顺序探测 (见 [ews/autodiscover.js](../ews/autodiscover.js) `candidateUrls()`):
1. `https://tcl.com/autodiscover/autodiscover.xml`
2. `https://autodiscover.tcl.com/autodiscover/autodiscover.xml`

任一成功返回 `<EwsUrl>` 即采用。全失败则回退手动填写 `https://webmail.tcl.com/EWS/Exchange.asmx`。

### 1.3 存储结构

| 键 | 存储位置 | 内容 |
|---|---|---|
| `account:<id>` | `storage.local` | `{ email, ewsUrl, displayName, authMethod }` |
| 凭证 | `nsILoginManager` (realm `TBExchange:<id>`) | username + password (主密钥加密) |
| `syncState:<id>:inbox` | `storage.local` | 增量同步断点 |
| IndexedDB `tbexchange-cache` | IndexedDB | 邮件正文缓存 |

## 2. 鉴权方式

### 2.1 Basic Auth (本次实现, 可跑通)
- 仅限内网/HTTPS 环境
- 凭证 Base64 编码放 `Authorization` 头
- `nsILoginManager` 加密落盘, 不明文直传存储
- **公网风险提示**: Basic Auth 在非 HTTPS 下会暴露凭证, UI 已明确警告

### 2.2 OAuth2 (Phase 4, 接口已定义)
TCL on-prem Exchange 若启用 OAuth, 需向 IT 管理员获取:
- `client_id` / `client_secret`
- `token_endpoint` (通常 `https://webmail.tcl.com/adfs/oauth2/token`)
- `scopes` (如 `https://webmail.tcl.com/EWS/.default`)
- 授权码流程 → access_token → `Authorization: Bearer <token>`

接口见 [ews/auth/oauth.js](../ews/auth/oauth.js) `OAuth2Auth`。

### 2.3 MFA 企业二次验证 (Phase 4, 接口已定义)
若 TCL 企业策略强制 MFA:
- 主认证 (账密) → 服务器返回 `mfaRequired` 挑战
- 用户提交二次验证码 (短信/验证器/推送)
- 验证通过获 session_token

接口见 [ews/auth/mfa.js](../ews/auth/mfa.js) `MfaAuth`。

### 2.4 应用专用密码
部分企业策略禁用直连账密, 要求生成应用专用密码。本插件在账户向导允许填入专用密码替代域密码 (走 Basic Auth 路径)。

## 3. 鉴权异常捕获处理

实现见 [background/background.js](../background/background.js) `classifyError()` 与 [sync/engine.js](../sync/engine.js) `isAuthError()`。

| 异常场景 | 检测 | 处理 |
|---|---|---|
| 密码错误 | HTTP 401 + `ErrorInvalidCredentials` | UI 提示 "用户名或密码错误", 清 syncState 全量重试 |
| 账户锁定 | HTTP 401 + `ErrorAccountIsLocked` | UI 提示联系管理员, 停止重试 |
| MFA 二次验证 | HTTP 401 + `mfaRequired` | 触发 MfaAuth 状态机 (本次 stub 提示) |
| 服务器拦截 IP | HTTP 403 | UI 提示网络/策略限制, 退避重试 |
| 权限不足 | `ErrorAccessDenied` | UI 提示权限问题, 停止重试 |
| 证书校验失败 | `fetch` reject + cert error | UI 提示证书问题, 不静默跳过 |
| Autodiscover 失败 | 多域名探测全失败 | 回退手动填写 EWS URL |
| 同步冲突 | `SyncFolderItems` 返回冲突项 | 服务器优先, 记日志, 不阻塞 |
| 网络超时 | `fetch` timeout / abort | 指数退避, 最多 3 次, 失败上报错误面板 |
| 邮件不存在 | `ErrorItemNotFound` | 删除本地缓存项 |

## 4. 企业安全适配

### 4.1 禁用明文密码直传
- 凭证写入 `nsILoginManager` (主密钥加密), 不以明文落盘
- 运行时凭证不长期持有明文, 用时从 `nsILoginManager` 取
- HTTPS 强制 (EWS 端点必须 https)

### 4.2 SSL 证书校验
- 默认严格校验, 证书错误不静默跳过
- `allowUntrustedCert` 偏好默认 `false` (见 [storage/prefs.js](../storage/prefs.js))
- 企业内网自签证书场景需用户显式开启 (有风险提示)
- 实现: `fetchEWS` 经 Experiment 特权 XMLHttpRequest + `mozBackgroundRequest`, 注册 `nsIBadCertListener2` / `nsISSLErrorListener` 回调按 `allowUntrustedCert` 决定放行 (见 [experiments/api.js](../experiments/api.js) `fetchEWS`)

### 4.3 网络代理
- `proxy` 偏好支持 `http` / `socks` 类型 (见 [storage/prefs.js](../storage/prefs.js))
- `fetchEWS` 透传 `proxy` 配置到 XMLHttpRequest 通道, 适配企业内网代理环境
- `EWSClient` 构造函数与所有操作透传 `proxy` (见 [ews/client.js](../ews/client.js))

### 4.4 共享邮箱 / 代理访问 (delegate)
- `getFolder`/`syncFolderItems`/`getItem` 等操作接受 `opts.mailbox` 参数
- SOAP 层在 `DistinguishedFolderId` 内嵌 `<t:Mailbox><t:EmailAddress>` 元素
- 适用: 行政助理查领导邮箱、公共邮箱 `shared@tcl.com`、会议室资源日历
- 前提: 账户在 Exchange 已被授予对目标邮箱的 delegate 权限

## 5. 真实对接排错清单

1. **确认 EWS 端点可达**: 浏览器访问 `https://webmail.tcl.com/EWS/Exchange.asmx` 应返回 XML (需鉴权)
2. **确认 EWS 功能启用**: Exchange 管理员确认 `EWS` 已启用 (`Get-OrganizationConfig | fl EwsEnabled`)
3. **Autodiscover 失败**: 直接手动填 `https://webmail.tcl.com/EWS/Exchange.asmx`
4. **用户名格式**: 尝试 `TCL\user` (域\账号) 或 `user@tcl.com` (UPN)
5. **MFA 提示**: 若企业强制 MFA, 当前版本会提示 "需要二次验证 (MFA)", 需等 Phase 4
6. **证书错误**: 内网自签证书需在偏好开启 `allowUntrustedCert` (有风险)
7. **同步无数据**: 检查错误日志面板 (`ui/panels/error-log.html`), 查看 syncState 是否异常
