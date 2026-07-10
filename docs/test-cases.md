# 测试用例说明

测试采用自研 runner (无外部依赖), 用 Node 内置 http 起模拟 EWS 服务器, 覆盖登录、二次验证、同步、附件、搜索、回复转发、代理访问、排错逻辑。

运行: `node test/runner.js`

## 1. 测试架构

```
test/
  mock-server/ews.js    模拟 webmail.tcl.com EWS 服务器
  runner.js             自研测试 runner (收集 + 执行 + 汇总)
  autodiscover.test.js  Autodiscover 探测测试
  login.test.js         Basic Auth 登录测试
  mfa.test.js           MFA 二次验证场景测试
  sync.test.js          增量同步 + 冲突 + 超时排错测试
  cache.test.js         缓存键 + 离线浏览逻辑测试
  attachments.test.js   附件下载 (GetAttachment) 测试
  search.test.js        邮件搜索 (FindItem) 测试
  mail-ops.test.js      回复/转发/标记/删除 + 代理访问测试
```

## 2. Mock EWS 服务器 (mock-server/ews.js)

模拟 TCL 企业邮箱 EWS, 监听本地端口, 响应:
- `/autodiscover/autodiscover.xml` — Autodiscover 响应 (含 `<EwsUrl>`)
- `/EWS/Exchange.asmx` — EWS SOAP 端点, 支持:
  - `GetFolder` (含 delegate Mailbox 代理访问)
  - `SyncFolderItems` (首次全量 + syncState 增量)
  - `GetItem` (批量拉详情)
  - `CreateItem` (新邮件 / ReplyAllToItem / ReplyToItem / ForwardItem, 区分返回 item-sent/reply/forward-001)
  - `UpdateItem` (标记已读/星标)
  - `DeleteItem` (HardDelete / MoveToDeletedItems)
  - `GetAttachment` (FileAttachment + Base64 内容 `dGVzdCBjb250ZW50`)
  - `FindItem` (关键词 "季度" 命中 1 条, 其他返回空)

预置测试账号:
| 账号 | 密码 | 场景 |
|---|---|---|
| `user@tcl.com` | `Pass1234` | 正常账户, 含 2 封测试邮件 |
| `locked@tcl.com` | `Pass1234` | 账户锁定 (401 + `ErrorAccountIsLocked`) |
| `mfa@tcl.com` | `Pass1234` | MFA 二次验证要求 (401 + `mfaRequired`) |

## 3. 测试用例清单

### 3.1 autodiscover.test.js — Autodiscover 探测
| 用例 | 验证 |
|---|---|
| 正常 Autodiscover 成功 | 200 + 响应含 `<EwsUrl>`, 指向本地 mock |
| 错误密码返回 401 | 401 状态 |
| 无鉴权头返回 401 | 401 状态 |

### 3.2 login.test.js — Basic Auth 登录
| 用例 | 验证 |
|---|---|
| 正常登录 GetFolder 成功 | 200 + `ResponseClass="Success"` + folderId |
| 密码错误 | 401 + `ErrorInvalidCredentials` |
| 账户锁定 | 401 + `ErrorAccountIsLocked` |
| 鉴权异常分类逻辑 | 401→密码错误, 401+locked→锁定, 403→服务器拒绝 |

### 3.3 mfa.test.js — MFA 二次验证
| 用例 | 验证 |
|---|---|
| MFA 账号返回 401 + mfaRequired | 401 + `mfaRequired` |
| MFA 状态机流转 | NEED_PRIMARY → CHALLENGE_MFA → AUTHENTICATED |
| MFA 错误分类 | `mfaRequired` → "需要二次验证 (MFA)" |

### 3.4 sync.test.js — 增量同步 + 排错
| 用例 | 验证 |
|---|---|
| 首次同步返回变更集 | 200 + `<t:Create>` + `<m:SyncState>` + `IncludesLastItemInRange=true` |
| 增量同步无变化 | 200 + Changes 为空 |
| GetItem 批量拉取详情 | 200 + 含 Subject/Body + item-001/002 |
| 同步冲突处理 | 401 判定鉴权错误, 网络错误非鉴权错误 |
| 退避重试上限 | 最多 3 次重试 |
| 网络超时排错 | 连接不存在端口 → 正确捕获连接错误 |

### 3.5 cache.test.js — 缓存逻辑
| 用例 | 验证 |
|---|---|
| 缓存键三级命名空间 | `<account>/<folder>/<item>` 格式 |
| folderKey 索引 | `<account>/<folder>`, 不同文件夹不同 |
| 离线浏览数据结构 | 含 key/item/cachedAt |
| 缓存清理判定 | 仅清目标账户 syncState, 不影响其他账户 |
| syncState 断点续传 | 写入后可读, 新文件夹返回 null |

### 3.6 attachments.test.js — 附件下载 (GetAttachment)
| 用例 | 验证 |
|---|---|
| GetAttachment 单附件往返 | 200 + `FileAttachment` + 附件名 report.pdf |
| Base64 内容解析 | ID/Name/ContentType/Size/IsInline + Base64 解码为 "test content" |
| 批量分批 (BATCH=50) | 73 个附件分 2 批 (50+23), 无遗漏无重叠 |
| 空附件列表短路 | 空数组直接返回 |
| 超大附件错误码 | `ErrorDataSizeLimitExceeded` 识别, 排除 NoError/ItemNotFound |
| extractAttachmentMeta | 从 GetItem 响应提取元数据, 不含 Base64 content 字段 |

### 3.7 search.test.js — 邮件搜索 (FindItem)
| 用例 | 验证 |
|---|---|
| FindItem "季度" 命中 | 200 + item-search-001 + `TotalItemsInView="1"` |
| FindItem 无命中返回空 | 200 + `TotalItemsInView="0"` |
| 全文搜索 QueryString | `fullText=true` 用 `<m:QueryString>`, 不用 Contains |
| 子串匹配 Restriction | Contains + Substring + IgnoreCase + FieldURI |
| 搜索字段映射 | from→message:From, body→item:Body, sender→message:Sender, 未知回退 subject |
| XML 转义防注入 | `<script>` 转义为 `&lt;script&gt;` |
| 分页参数 | MaxEntriesReturned/Offset/BasePoint |
| DistinguishedFolderId vs FolderId | inbox 用 Distinguished, 自定义 ID 用 FolderId |
| FindItem 限制 | 不返回 Body 全文, From 只含 Name 不含 EmailAddress |

### 3.8 mail-ops.test.js — 回复/转发/标记/删除 + 代理访问
| 用例 | 验证 |
|---|---|
| ReplyAll 回复 (ReplyAllToItem) | 200 + item-reply-001 |
| ReplyTo 单回复 (ReplyToItem) | 200 + item-reply-001 |
| Forward 转发 (ForwardItem) | 200 + item-forward-001 |
| UpdateItem 标记已读+星标 | 200 + Success |
| UpdateItem 仅取消星标 | 200 + Success |
| DeleteItem 移到已删除 | 200 + Success |
| DeleteItem HardDelete | 200 + Success |
| SOAP body 构造 | ReferenceItemId / NewBodyContent / ToRecipients / MessageDisposition |
| 回复正文 XML 转义 | `<b onmouseover=...>` 转义, 防注入 |
| 代理访问 GetFolder + Mailbox | DistinguishedFolderId 内嵌 Mailbox + 共享邮箱地址 |
| 代理访问往返 | 带 Mailbox 请求 200 + 返回 folderId |
| 代理邮箱 XML 转义 | `&` 转义为 `&amp;` |
| markItem 短路逻辑 | isRead/isFlagged 均非 boolean 时返回 null |

## 4. 运行结果

```
通过 176 | 失败 0 | 跳过 0
```

## 5. 真实服务器对接测试 (需凭证)

Mock 服务器验证闭环逻辑后, 真实对接需:
1. 启动 Thunderbird 152.0.1
2. 安装 `tbexchange@islixuebo.github.io` XPI
3. 账户向导填入真实 TCL 凭证
4. 观察 Autodiscover 探测、邮件拉取、错误日志面板

> 注: 加固版用 Mock 验证闭环 (176 项), 真实服务器对接需用户提供凭证实测 (见 [tcl-config.md](tcl-config.md) §5 排错清单)。
