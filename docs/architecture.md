# TBExchange 技术架构设计

## 1. 总览

TBExchange 是面向 Thunderbird 152.0.1 的开源 Exchange EWS 插件, 对标 Owl for Exchange, 解决 TB152 无可用 EWS 完整插件痛点。

本骨架已实现邮件同步闭环, 联系人/日历/任务/OAuth/MFA 按设计留接口与 stub。

## 2. 分层模块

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

| 层 | 职责 | 关键文件 |
|---|---|---|
| UI 层 | 账户配置向导、同步进度可视化、错误日志、选项页 | `ui/` |
| 编排层 | 同步调度器、账户状态机、增量同步触发、错误分类 | `background/background.js`, `sync/engine.js` |
| 业务模块 | 邮件/联系人/日历/任务各自的同步逻辑 | `sync/{mail,contacts,calendar,tasks}.js` |
| EWS 客户端 | Autodiscover、SOAP transport、EWS 操作封装 | `ews/` |
| Experiment | 账户类型注册、Lightning provider、凭证、文件缓存 | `experiments/` |

## 3. 关键技术判断

### 3.1 WebExtension Experiment (特权桥接)
TB152 纯无特权 MailExtension 无法实现 Owl 同款能力 (注册自定义账户类型、Lightning provider、`nsILoginManager` 凭证)。这些必须通过 **WebExtension Experiment** 实现。

Experiment 是 MailExtension 官方 sanctioned 的特权通道 (`experiments` manifest key + chrome JS 实现), **不是**废弃的 Legacy XUL。Owl/ExQuilla 均采用此方式, 满足 "不使用废弃 Legacy XUL 接口" 硬约束。

实现见 [experiments/api.js](../experiments/api.js), [experiments/accounts.js](../experiments/accounts.js)。

### 3.2 自研 SOAP/XML (无外部依赖)
满足 "不依赖外部闭源库, 核心 EWS 解析、SOAP 请求自主实现" 硬约束:
- 纯 JS (ES modules), 无外部运行时依赖
- SOAP 信封手工构造 (字符串模板): [ews/soap.js](../ews/soap.js)
- XML 解析用浏览器内置 `DOMParser`
- 不引入 xml2js / ewsjs / node-ews 等库

## 4. 协议交互流程 (邮件增量同步闭环)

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

闭环代码路径:
1. [background.js](../background/background.js) `createAccount` 消息 → 创建账户 + 存凭证 + 启动引擎
2. [ews/autodiscover.js](../ews/autodiscover.js) 探测 EWS 端点
3. [ews/operations/folders.js](../ews/operations/folders.js) `GetFolder` 拿 folderId
4. [ews/operations/items.js](../ews/operations/items.js) `SyncFolderItems` + `GetItem`
5. [storage/cache.js](../storage/cache.js) IndexedDB 写缓存
6. [sync/state.js](../sync/state.js) 持久化 syncState

## 5. 数据缓存方案

| 数据类型 | 存储位置 | 说明 |
|---|---|---|
| 邮件正文 | IndexedDB (`tbexchange-cache` 库, `mail` store) | Blob 友好, 支持离线浏览 |
| 元数据/syncState/folderId 映射 | `storage.local` (JSON) | 轻量键值 |
| 凭证 | `nsILoginManager` (经 Experiment) | 主密钥加密 |
| 账户配置 | `storage.local` (`account:<id>` 键) | email/ewsUrl/displayName |
| 错误日志 | `storage.local` (`errorLog` 键) | 最近 100 条 |

缓存键命名空间: `<accountId>/<folderId>/<itemId>` 三级, 见 [storage/cache.js](../storage/cache.js) `cacheKey()`。

## 6. 账户注入实现逻辑

Thunderbird 账户中心 "添加账户" 向导出现 Exchange 选项的实现:

1. `manifest.json` 声明 `experiment_apis.tbexchange` → 指向 `experiments/schema.json` + `experiments/api.js`
2. `experiments/api.js` `onStartup()` 注册时调用 `accounts.registerAccountType("exchange")`
3. `experiments/accounts.js` `registerAccountType()` 写入 `mail.accountmanager.localtypes` 偏好, 声明 "exchange" 为可用账户类型
4. 账户向导识别该类型, 展示 "Exchange (EWS)" 选项 (对应 UI "需要附加组件" 的 Exchange 入口)
5. 用户填表后, `background.js` 调 `browser.tbexchange.createMailAccount()` 创建账户节点, 并 `setCredential()` 加密存凭证

> 注: TB152 账户管理的具体注册 API 以源码 `mail/components/extensions` 为准, 本骨架基于公开 MailExtension 文档设计, 实现阶段以 TB152 源码核对。

## 7. 技术栈选型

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
| EWS Schema | Exchange2016 | 覆盖 on-prem 2016/2019 |
| i18n | `_locales/` + `i18n` API | TB 标准 |
| 宿主锁定 | `strict_min_version: 152.0, strict_max_version: 152.*` | Experiment API 跨版本风险 |

## 8. 工程目录结构

```
tbexchange/
  manifest.json
  background/background.js
  experiments/ (schema.json, api.js, accounts.js, auth.js, calendar.js, addressbook.js)
  ews/ (client.js, autodiscover.js, soap.js, auth/, operations/)
  sync/ (engine.js, mail.js, state.js, contacts.js, calendar.js, tasks.js)
  storage/ (cache.js, credentials.js, prefs.js)
  ui/ (options, wizard/, panels/, common.css)
  _locales/ (en-US, zh-CN)
  test/ (mock-server/, *.test.js, runner.js)
  docs/ (architecture, soap-examples, tcl-config, test-cases)
  build.sh
```

## 9. 模块接口定义

### 9.1 EWSClient (`ews/client.js`)
| 方法 | 实现 | 说明 |
|---|---|---|
| `autodiscover(email)` | ✅ | 探测 EWS 端点 |
| `getFolder(folderId)` | ✅ | 获取文件夹 |
| `syncFolderItems(folderId, syncState)` | ✅ | 增量同步邮件项 |
| `getItem(itemIds)` | ✅ | 批量拉邮件详情 |
| `sendItem(item)` | ✅ | 发送邮件 |
| `markItem(itemId, isRead, isFlagged)` | ✅ | 标记已读/星标 |
| `deleteItem(itemId)` | ✅ | 删除邮件 |
| `syncContacts(folderId, syncState)` | stub | Phase 2 |
| `syncCalendar(folderId, syncState)` | stub | Phase 3 |
| `syncTasks(folderId, syncState)` | stub | Phase 3 |
| `resolveGAL(query)` | stub | Phase 2 |

### 9.2 鉴权接口 (`ews/auth/`)
| 类 | 实现 | 状态机 |
|---|---|---|
| `BasicAuth` | ✅ | 无 (直接凭证) |
| `OAuth2Auth` | stub | NEED_AUTH → HAS_CODE → HAS_TOKEN → EXPIRED → REFRESHING |
| `MfaAuth` | stub | NEED_PRIMARY → CHALLENGE_MFA → AUTHENTICATED |

### 9.3 Experiment API (`experiments/schema.json`)
| 函数 | 说明 |
|---|---|
| `registerAccountType(type)` | 注册 EWS 账户类型 |
| `createMailAccount(config)` | 创建账户节点 |
| `setCredential/getCredential/removeCredential` | nsILoginManager 凭证 |
| `registerCalendarProvider(name)` | Lightning provider (stub) |
| `registerAddressBook(name)` | AB 目录 (stub) |
| `onAccountAdded/onAccountRemoved` | 账户增删事件 |

## 10. 后续迭代路径

| Phase | 内容 |
|---|---|
| Phase 2 | 联系人 + GAL 双向同步 |
| Phase 3 | 日历 (Lightning provider 完整实现) + 任务 |
| Phase 4 | OAuth2 + MFA + 应用专用密码生产实现 |
| Phase 5 | 共享邮箱文件夹、会议室资源日历 |
| Phase 6 | 跨平台安装包签名、自动更新 |
