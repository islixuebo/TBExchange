# TBExchange — Thunderbird EWS 插件设计规格

- 日期: 2026-07-10
- 状态: Approved (设计已确认, 待 spec 复核)
- 对标产品: Owl for Exchange / ExQuilla
- 宿主: Mozilla Thunderbird 152.0.1 (MailExtension)
- 目标服务器: TCL 企业邮箱 `https://webmail.tcl.com/EWS/Exchange.asmx`
- 许可: MIT

## 1. 目标与范围

### 1.1 目标
构建开源 EWS 插件替代 Owl/ExQuilla, 解决 TB152 无可用 EWS 完整插件痛点, 支持 Windows/macOS 跨平台, 对接 TCL 企业邮箱。

### 1.2 本次交付形态
**设计文档 + 参考实现骨架**。

- 完整架构设计文档 (6 项交付要求全覆盖)
- 可安装工程骨架, 跑通最小闭环: 加载扩展 → 注册 EWS 账户类型 → Autodiscover 探测 → Basic Auth 登录 → `SyncFolderItems` 拉取收件箱增量邮件 → 写入本地缓存
- 其余模块 (联系人/日历/任务/MFA/OAuth/GAL/共享文件夹) 按设计文档留接口与 stub, 本次不实现生产逻辑

### 1.3 非目标 (本次不做)
- OAuth2 / MFA / 应用专用密码的生产实现 (仅设计接口与状态机)
- 联系人/日历/任务模块的生产同步逻辑 (仅定义接口与 stub)
- 共享邮箱文件夹、会议室资源日历的完整实现
- 跨平台安装包签名 (仅产出 XPI)

## 2. 关键技术判断

### 2.1 MailExtension 特权约束
TB152 的纯无特权 MailExtension 无法实现 Owl 同款能力:
- "账户中心新增独立 Exchange(EWS) 入口" 需注册自定义账户类型 (account type registration)
- 日历对接 Lightning 需注册 calendar provider
- 凭证加密存储需调用 `nsILoginManager`

这些必须通过 **WebExtension Experiment (特权 chrome 桥接)** 实现。

### 2.2 Experiment 合规性
Experiment **不是**废弃的 Legacy XUL 接口。它是 MailExtension 官方 sanctioned 的特权通道 (`experiments` manifest key + chrome JS 实现), Owl/ExQuilla 均采用此方式。满足硬性约束 "不使用废弃 Legacy XUL 接口"。

### 2.3 自研 SOAP/XML
硬性约束 "不依赖外部闭源库, 核心 EWS 解析、SOAP 请求自主实现"。采用:
- 纯 JS (ES modules), 无外部运行时依赖
- SOAP 信封手工构造 (字符串模板)
- XML 解析用浏览器内置 `DOMParser`
- 不引入 xml2js / ewsjs / node-ews 等库

## 3. 实现路线决策

**采用路线 A: Experiment + 自研 EWS** (备选 B/C 已否决)。

- Experiment API 注册 EWS 账户类型 / Lightning provider / AB 类型
- 自研最小 SOAP 信封构造 + 解析
- 凭证经 Experiment 调 `nsILoginManager` 加密存储 (TB 内置密码管理器, 主密钥加密)
- 骨架可跑通闭环采用 **Basic Auth (HTTPS)** 作为真实可执行路径; Basic Auth 仅限内网/HTTPS, 文档与 UI 明确风险提示

## 4. 分层架构

```
┌─────────────────────────────────────────────────────────────┐
│  UI 层: 账户向导 / 同步面板 / 错误日志 / 选项页               │
├─────────────────────────────────────────────────────────────┤
│  编排层: background service (sync scheduler / 账户状态机)    │
├───────────────┬───────────────┬─────────────────────────────┤
│  Mail Sync    │ Contacts Sync │ Calendar/Tasks Sync         │
├───────────────┴───────────────┴─────────────────────────────┤
│  EWS 客户端: Autodiscover / SOAP transport / operations      │
├─────────────────────────────────────────────────────────────┤
│  Experiment API: 账户类型注册 / Lightning provider /          │
│                  nsILoginManager 凭证 / 文件系统缓存           │
└─────────────────────────────────────────────────────────────┘
```

### 4.1 各层职责

| 层 | 职责 | 关键文件 |
|---|---|---|
| UI 层 | 账户配置向导、同步进度可视化、错误日志、选项页 | `ui/` |
| 编排层 | 同步调度器、账户状态机、增量同步触发 | `background/background.js`, `sync/engine.js` |
| 业务模块 | 邮件/联系人/日历/任务各自的同步逻辑 | `sync/{mail,contacts,calendar,tasks}.js` |
| EWS 客户端 | Autodiscover、SOAP transport、EWS 操作封装 | `ews/` |
| Experiment | 账户类型注册、Lightning provider、凭证、文件缓存 | `experiments/` |

### 4.2 协议交互流程 (邮件增量同步闭环)

```
用户填邮箱 → Autodiscover POST /autodiscover/autodiscover.xml
            ↓ (失败回退直连 EWS URL)
            得到 EWS URL = https://webmail.tcl.com/EWS/Exchange.asmx
            ↓
            Basic Auth 凭证存 nsILoginManager
            ↓
            GetFolder (DistinguishedFolderId: inbox) → 拿 folderId + syncState
            ↓
            SyncFolderItems (syncState 增量) → 变更集 (create/update/delete)
            ↓
            GetItem (批量拉详情 + 附件) → 写本地缓存
            ↓
            持久化 syncState → 下次增量同步从 syncState 继续
```

### 4.3 数据缓存方案

- **邮件正文**: IndexedDB (Blob 友好, 支持离线浏览)
- **元数据/syncState/folderId 映射**: `storage.local` (JSON)
- **凭证**: `nsILoginManager` (经 Experiment, 主密钥加密)
- **缓存键**: `<accountId>/<folderId>/<itemId>` 三级命名空间

## 5. 工程目录结构

```
tbexchange/
  manifest.json
  background/
    background.js              # service worker: 调度器、消息路由、账户状态机
  experiments/
    schema.json                # Experiment API schema 声明
    accounts.js                # 注册 EWS 账户类型, 注入账户中心
    calendar.js                # Lightning provider 注册 (stub)
    addressbook.js             # AB 目录注册 (stub)
    auth.js                    # nsILoginManager 凭证封装
    api.js                     # Experiment API 入口 (实现 bootstrap API)
  ews/
    client.js                  # EWSClient: 高层操作编排
    autodiscover.js            # Autodiscover 探测
    soap.js                    # SOAP 信封构造 + DOMParser 解析
    operations/
      folders.js               # GetFolder / SyncFolderHierarchy
      items.js                 # SyncFolderItems / GetItem
      mail.js                  # 邮件相关: Send/Reply/Forward/标记
      contacts.js              # 联系人 (stub 接口)
      calendar.js              # 日历 (stub 接口)
      tasks.js                 # 任务 (stub 接口)
      gal.js                   # 全局地址簿 (stub 接口)
    auth/
      basic.js                 # Basic Auth (可跑通)
      oauth.js                 # OAuth2 (接口定义, stub)
      mfa.js                   # MFA (接口定义, stub)
  sync/
    engine.js                  # 同步引擎: 调度、增量、冲突
    mail.js                    # 邮件同步实现
    contacts.js                # 联系人同步 (stub)
    calendar.js                # 日历同步 (stub)
    tasks.js                   # 任务同步 (stub)
    state.js                   # syncState 持久化
  storage/
    cache.js                   # IndexedDB 封装
    credentials.js             # 凭证读写 (调 Experiment auth)
    prefs.js                   # 偏好设置封装
  ui/
    options.html, options.js   # 选项页
    wizard/                    # 账户配置向导
    panels/                    # 同步面板、错误日志
  _locales/
    en-US/, zh-CN/             # i18n
  test/
    mock-server/               # 模拟 webmail.tcl.com EWS
    *.test.js                  # 测试用例
  docs/
    architecture.md            # 分层架构 + 协议流程 + 缓存方案
    soap-examples.md           # EWS SOAP 请求示例
    tcl-config.md              # TCL 对接配置 + 鉴权异常处理
    test-cases.md              # 测试用例说明
  build.sh                     # 打 XPI
```

## 6. 技术栈选型

| 项 | 选型 | 理由 |
|---|---|---|
| 语言 | 纯 JS (ES modules) | TB MailExtension 原生支持, 无构建步骤 |
| 运行时依赖 | 无 | 满足 "不依赖外部闭源库" 硬约束 |
| XML 解析 | 浏览器内置 `DOMParser` | 无外部依赖 |
| HTTP 传输 | `fetch` (background) | MailExtension 标准 API |
| 本地缓存 | IndexedDB + `storage.local` | Blob 友好 + 元数据轻量 |
| 凭证存储 | `nsILoginManager` (Experiment) | TB 内置主密钥加密 |
| 构建 | `build.sh` (zip 成 XPI) | 无重打包工具链 |
| 测试 | Node 内置 http 起 Mock EWS + 自研断言 runner | 无外部测试框架依赖 |
| EWS Schema | 2016+ | 覆盖 on-prem Exchange 2016/2019 |
| i18n | `_locales/` + `i18n` API | TB 标准 |

## 7. 骨架可跑通闭环 (本次实现)

闭环路径 (Basic Auth):

1. `manifest.json` 加载, `experiments` key 声明特权 API
2. `experiments/api.js` 启动时注册 EWS 账户类型 ("需要附加组件"的 Exchange 选项注入)
3. 用户在账户向导填邮箱 → `ews/autodiscover.js` 探测 `webmail.tcl.com`
4. Autodiscover 失败回退手动填写 EWS URL
5. `ews/auth/basic.js` 凭证经 `nsILoginManager` 加密存储
6. `ews/operations/folders.js` `GetFolder(inbox)` 拿 folderId
7. `ews/operations/items.js` `SyncFolderItems` 增量拉取
8. `ews/operations/items.js` `GetItem` 拉邮件详情
9. `storage/cache.js` 写入 IndexedDB
10. `sync/state.js` 持久化 syncState, 下次增量继续

## 8. 模块接口定义 (本次实现 + stub)

### 8.1 EWSClient (`ews/client.js`)
```js
class EWSClient {
  constructor({ serverUrl, auth, account });
  autodiscover(email) → { ewsUrl, folderRootId };
  getFolder(folderId) → Folder;
  syncFolderItems(folderId, syncState) → { changes, newSyncState };
  getItem(itemIds) → Item[];
  sendItem(item) → void;
  // stubs (接口定义, 本次不实现)
  syncContacts(folderId, syncState);
  syncCalendar(folderId, syncState);
  syncTasks(folderId, syncState);
  resolveGAL(query);
}
```

### 8.2 鉴权接口 (`ews/auth/`)
```js
// basic.js (实现)
class BasicAuth { getHeaders() → { Authorization: "Basic ..." }; validate(); }

// oauth.js (stub, 接口定义)
class OAuth2Auth {
  // 状态机: NEED_AUTH → HAS_CODE → HAS_TOKEN → EXPIRED → REFRESHING
  authorize(interactive) → token;
  refreshToken() → token;
  getHeaders() → { Authorization: "Bearer ..." };
}

// mfa.js (stub, 接口定义)
class MfaAuth {
  // 状态机: NEED_PRIMARY → CHALLENGE_MFA → AUTHENTICATED
  primaryAuth(password) → challenge;
  submitMfa(code) → token;
}
```

### 8.3 Experiment API (`experiments/schema.json`)

命名空间 `tbexchange`, 提供以下函数 (具体 schema 在 `experiments/schema.json` 落地):

| 函数 | 参数 | 返回 | 说明 |
|---|---|---|---|
| `registerAccountType(type)` | `type: "exchange"` | `void` | 注册 EWS 账户类型, 注入账户中心 "需要附加组件" 的 Exchange 选项 |
| `getCredential(accountId)` | `accountId: string` | `{username, password}` | 从 `nsILoginManager` 读取凭证 |
| `setCredential(accountId, cred)` | `accountId, {username, password}` | `void` | 写入 `nsILoginManager` (主密钥加密) |
| `removeCredential(accountId)` | `accountId: string` | `void` | 删除凭证 |
| `registerCalendarProvider(name)` | `name: "exchange"` | `void` | 注册 Lightning provider (本次 stub) |
| `registerAddressBook(name)` | `name: string` | `void` | 注册 AB 目录 (本次 stub) |

## 9. 鉴权异常捕获处理

| 异常场景 | 检测 | 处理 |
|---|---|---|
| 密码错误 | HTTP 401 + SOAP `ErrorInvalidCredentials` | UI 提示 "用户名或密码错误", 清 syncState 重试 |
| 账户锁定 | HTTP 401 + `AccountIsLocked` | UI 提示联系管理员, 停止重试 |
| MFA 二次验证要求 | `mfaRequired` 标记 (设计) | 触发 `MfaAuth` 状态机 (本次 stub 提示) |
| 服务器拦截 IP | HTTP 403 | UI 提示网络/策略限制, 退避重试 |
| 证书校验失败 | `fetch` reject + cert error | UI 提示证书问题, 不静默跳过 |
| Autodiscover 失败 | 多域名探测全失败 | 回退手动填写 EWS URL |
| 同步冲突 | `SyncFolderItems` 返回冲突项 | 服务器优先, 记日志, 不阻塞 |
| 网络超时 | `fetch` timeout | 指数退避, 最多 3 次, 失败上报错误面板 |

## 10. 测试用例 (test/)

| 用例 | 覆盖 |
|---|---|
| `test/mock-server/ews.js` | 模拟 webmail.tcl.com EWS, 响应 Autodiscover/GetFolder/SyncFolderItems/GetItem |
| `autodiscover.test.js` | Autodiscover 成功 + 失败回退 |
| `login.test.js` | Basic Auth 成功 + 密码错误 (401) + 账户锁定 |
| `mfa.test.js` | MFA 二次验证场景 (mock, 验证状态机流转) |
| `sync.test.js` | 增量同步成功 + 冲突 + 网络超时 + 排错逻辑 |
| `cache.test.js` | IndexedDB 写入/读取/离线浏览 |

## 11. 交付物映射 (对应需求 6 项)

| 需求 | 交付物 |
|---|---|
| 1. 技术架构设计 | `docs/architecture.md` (分层模块/协议流程/缓存方案) |
| 2. 技术栈选型 + 目录结构 | `docs/architecture.md` §技术栈 + 本规格 §5/§6 |
| 3. EWS SOAP 请求示例 | `docs/soap-examples.md` (Autodiscover/GetFolder/SyncFolderItems/GetItem/CreateItem 日历) |
| 4. TB 扩展注册 + 账户注入 | `experiments/accounts.js` + `manifest.json` + `docs/architecture.md` §账户注入 |
| 5. TCL 对接配置 + 鉴权异常 | `docs/tcl-config.md` + 本规格 §9 |
| 6. 测试用例 | `test/` + `docs/test-cases.md` |

## 12. 风险与已知限制

1. **Experiment API 稳定性**: TB 版本升级可能调整 Experiment 接口, 需在 manifest `strict_min_version`/`strict_max_version` 锁定 152.x
2. **TCL 真实可达性未验证**: 骨架用 Mock 验证闭环, 真服务器对接需用户提供凭证实测
3. **Basic Auth 公网风险**: 文档与 UI 明确提示仅限内网/HTTPS, 生产建议走 OAuth (后续阶段)
4. **EWS Schema 差异**: on-prem Exchange 版本差异可能导致部分字段缺失, 解析层做防御性可选字段处理
5. **Thunderbird 152 Experiment API 具体签名**: 需在实现时核对 TB152 源码 `mail/components/extensions` 实际 API, 本规格基于公开 MailExtension 文档设计, 实现阶段以源码为准

## 13. 后续迭代路径 (本次不做, 文档记录)

- Phase 2: 联系人 + GAL 双向同步
- Phase 3: 日历 (Lightning provider 完整实现) + 任务
- Phase 4: OAuth2 + MFA + 应用专用密码生产实现
- Phase 5: 共享邮箱文件夹、会议室资源日历
- Phase 6: 跨平台安装包签名、自动更新
