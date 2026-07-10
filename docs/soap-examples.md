# EWS SOAP 请求示例

本文档列出 TBExchange 核心操作的 EWS SOAP 请求/响应示例。所有请求针对 TCL 企业邮箱 EWS 端点 `https://webmail.tcl.com/EWS/Exchange.asmx`, 鉴权用 Basic Auth (HTTPS)。

EWS Schema 版本: `Exchange2016`。命名空间:
- `t:` `http://schemas.microsoft.com/exchange/services/2006/types`
- `m:` `http://schemas.microsoft.com/exchange/services/2006/messages`
- `soap:` `http://schemas.xmlsoap.org/soap/envelope/`

## 1. Autodiscover (自动发现)

非 SOAP, 独立 schema。探测企业 EWS 端点。

**POST** `https://webmail.tcl.com/autodiscover/autodiscover.xml`
**Header:** `Authorization: Basic <base64(user:pass)>`

```xml
<?xml version="1.0" encoding="utf-8"?>
<Autodiscover xmlns="http://schemas.microsoft.com/exchange/autodiscover/outlook/requestschema/2006">
  <Request>
    <EMailAddress>user@tcl.com</EMailAddress>
    <AcceptableResponseSchema>http://schemas.microsoft.com/exchange/autodiscover/outlook/responseschema/2006a</AcceptableResponseSchema>
  </Request>
</Autodiscover>
```

响应关键字段 `<EwsUrl>` 即 EWS 端点。实现见 [ews/autodiscover.js](../ews/autodiscover.js)。

## 2. GetFolder (获取文件夹)

获取 inbox 文件夹 ID 与统计信息。

**POST** `https://webmail.tcl.com/EWS/Exchange.asmx`

```xml
<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"
               xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types"
               xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages">
  <soap:Body>
    <t:RequestServerVersion Version="Exchange2016"/>
    <m:GetFolder>
      <m:FolderShape>
        <t:BaseShape>Default</t:BaseShape>
      </m:FolderShape>
      <m:FolderIds>
        <t:DistinguishedFolderId Id="inbox"/>
      </m:FolderIds>
    </m:GetFolder>
  </soap:Body>
</soap:Envelope>
```

响应含 `<t:FolderId Id="..."/>` (folderId)、`<t:TotalCount>`、`<t:UnreadCount>`。实现见 [ews/operations/folders.js](../ews/operations/folders.js) `getFolder()`。

**共享邮箱代理访问** (delegate): `DistinguishedFolderId` 内嵌 `Mailbox` 元素指定他人邮箱:
```xml
<m:FolderIds>
  <t:DistinguishedFolderId Id="inbox">
    <t:Mailbox><t:EmailAddress>shared@tcl.com</t:EmailAddress></t:Mailbox>
  </t:DistinguishedFolderId>
</m:FolderIds>
```
`getFolder(folderId, { mailbox: "shared@tcl.com" })` 透传, 适用于 SyncFolderItems/GetItem 等所有操作。

## 3. SyncFolderItems (邮件增量同步)

按 syncState 增量拉取文件夹内邮件变更 (create/update/delete)。

```xml
<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"
               xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types"
               xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages">
  <soap:Body>
    <t:RequestServerVersion Version="Exchange2016"/>
    <m:SyncFolderItems>
      <m:ItemShape>
        <t:BaseShape>IdOnly</t:BaseShape>
      </m:ItemShape>
      <m:SyncFolderId>
        <t:DistinguishedFolderId Id="inbox"/>
      </m:SyncFolderId>
      <m:SyncState>上次的syncState字符串</m:SyncState>
      <m:MaxChangesReturned>50</m:MaxChangesReturned>
    </m:SyncFolderItems>
  </soap:Body>
</soap:Envelope>
```

首次同步省略 `<m:SyncState>`, 服务器返回全部邮件的 create 变更。

响应:
```xml
<m:SyncFolderItemsResponseMessage ResponseClass="Success">
  <m:ResponseCode>NoError</m:ResponseCode>
  <m:SyncState>新的syncState</m:SyncState>
  <m:IncludesLastItemInRange>true</m:IncludesLastItemInRange>
  <m:Changes>
    <t:Create>
      <t:Message>
        <t:ItemId Id="item-001" ChangeKey="ck1"/>
      </t:Message>
    </t:Create>
    <t:Update>...</t:Update>
    <t:Delete>
      <t:ItemId Id="item-old"/>
    </t:Delete>
  </m:Changes>
</m:SyncFolderItemsResponseMessage>
```

实现见 [ews/operations/items.js](../ews/operations/items.js) `syncFolderItems()`。

## 4. GetItem (批量拉邮件详情)

```xml
<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope ...>
  <soap:Body>
    <t:RequestServerVersion Version="Exchange2016"/>
    <m:GetItem>
      <m:ItemShape>
        <t:BaseShape>Default</t:BaseShape>
        <t:AdditionalProperties>
          <t:FieldURI FieldURI="item:MimeContent"/>
          <t:FieldURI FieldURI="item:Body"/>
          <t:FieldURI FieldURI="item:HasAttachments"/>
          <t:FieldURI FieldURI="message:IsRead"/>
          <t:FieldURI FieldURI="message:Flag"/>
        </t:AdditionalProperties>
      </m:ItemShape>
      <m:ItemIds>
        <t:ItemId Id="item-001"/>
        <t:ItemId Id="item-002"/>
      </m:ItemIds>
    </m:GetItem>
  </soap:Body>
</soap:Envelope>
```

响应含每封邮件的 Subject/Body/From/ToRecipients/IsRead/DateTimeReceived 等。实现见 [ews/operations/items.js](../ews/operations/items.js) `getItem()`。

## 5. CreateItem — 发送邮件

`MessageDisposition="SendAndSaveCopy"` 发送并保存到已发送。

```xml
<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope ...>
  <soap:Body>
    <t:RequestServerVersion Version="Exchange2016"/>
    <m:CreateItem MessageDisposition="SendAndSaveCopy">
      <m:SavedItemFolderId>
        <t:DistinguishedFolderId Id="sentitems"/>
      </m:SavedItemFolderId>
      <m:Items>
        <t:Message>
          <t:Subject>周报</t:Subject>
          <t:Body BodyType="HTML">&lt;p&gt;本周工作汇报&lt;/p&gt;</t:Body>
          <t:ToRecipients>
            <t:Mailbox><t:EmailAddress>boss@tcl.com</t:EmailAddress></t:Mailbox>
          </t:ToRecipients>
          <t:CcRecipients>
            <t:Mailbox><t:EmailAddress>team@tcl.com</t:EmailAddress></t:Mailbox>
          </t:CcRecipients>
        </t:Message>
      </m:Items>
    </m:CreateItem>
  </soap:Body>
</soap:Envelope>
```

实现见 [ews/operations/mail.js](../ews/operations/mail.js) `sendItem()`。

## 5.1 CreateItem — 回复 / 转发 (ReferenceItemId)

回复/转发用 `CreateItem` + `ReplyAllToItem`/`ReplyToItem`/`ForwardItem`, 经 `ReferenceItemId` 关联原邮件。

**回复全部:**
```xml
<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope ...>
  <soap:Body>
    <t:RequestServerVersion Version="Exchange2016"/>
    <m:CreateItem MessageDisposition="SendAndSaveCopy">
      <m:SavedItemFolderId>
        <t:DistinguishedFolderId Id="sentitems"/>
      </m:SavedItemFolderId>
      <m:Items>
        <t:ReplyAllToItem>
          <t:Subject>RE:</t:Subject>
          <t:NewBodyContent BodyType="Text">收到, 本周内处理</t:NewBodyContent>
          <t:ReferenceItemId Id="item-001"/>
        </t:ReplyAllToItem>
      </m:Items>
    </m:CreateItem>
  </soap:Body>
</soap:Envelope>
```

**转发** (额外含 `ToRecipients`):
```xml
<t:ForwardItem>
  <t:Subject>FW:</t:Subject>
  <t:ToRecipients>
    <t:Mailbox><t:EmailAddress>colleague@tcl.com</t:EmailAddress></t:Mailbox>
  </t:ToRecipients>
  <t:NewBodyContent BodyType="Text">请查阅</t:NewBodyContent>
  <t:ReferenceItemId Id="item-002"/>
</t:ForwardItem>
```

实现见 [ews/operations/mail.js](../ews/operations/mail.js) `replyToItem()` / `forwardItem()`。

## 5.2 GetAttachment — 附件下载

两步流程: GetItem (含 `item:Attachments`) 拿附件 ID → GetAttachment 拉 Base64 内容。

```xml
<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope ...>
  <soap:Body>
    <t:RequestServerVersion Version="Exchange2016"/>
    <m:GetAttachment>
      <m:AttachmentShape>
        <t:BaseShape>IdOnly</t:BaseShape>
        <t:AdditionalProperties>
          <t:FieldURI FieldURI="item:Attachments"/>
        </t:AdditionalProperties>
      </m:AttachmentShape>
      <m:AttachmentIds>
        <t:AttachmentId Id="att-001"/>
      </m:AttachmentIds>
    </m:GetAttachment>
  </soap:Body>
</soap:Envelope>
```

响应:
```xml
<m:GetAttachmentResponseMessage ResponseClass="Success">
  <m:ResponseCode>NoError</m:ResponseCode>
  <m:Attachments>
    <t:FileAttachment>
      <t:AttachmentId Id="att-001"/>
      <t:Name>report.pdf</t:Name>
      <t:ContentType>application/pdf</t:ContentType>
      <t:Size>1024</t:Size>
      <t:IsInline>false</t:IsInline>
      <t:Content>dGVzdCBjb250ZW50</t:Content>
    </t:FileAttachment>
  </m:Attachments>
</m:GetAttachmentResponseMessage>
```

> 限制: Base64 一次性返回, 单附件约 48MB 上限。批量建议 ≤50 防 throttling。超大附件返回 `ErrorDataSizeLimitExceeded`。

实现见 [ews/operations/attachments.js](../ews/operations/attachments.js) `getAttachments()` / `extractAttachmentMeta()`。

## 5.3 FindItem — 邮件搜索

`FindItem` + `Restriction` (Contains 子串匹配) 或 `QueryString` (AQS 全文)。

```xml
<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope ...>
  <soap:Body>
    <t:RequestServerVersion Version="Exchange2016"/>
    <m:FindItem Traversal="Shallow">
      <m:ItemShape>
        <t:BaseShape>IdOnly</t:BaseShape>
        <t:AdditionalProperties>
          <t:FieldURI FieldURI="item:Subject"/>
          <t:FieldURI FieldURI="item:DateTimeReceived"/>
          <t:FieldURI FieldURI="item:HasAttachments"/>
          <t:FieldURI FieldURI="message:From"/>
          <t:FieldURI FieldURI="message:IsRead"/>
          <t:FieldURI FieldURI="message:Size"/>
        </t:AdditionalProperties>
      </m:ItemShape>
      <m:IndexedPageItemView MaxEntriesReturned="50" Offset="0" BasePoint="Beginning"/>
      <m:Restriction>
        <t:Contains ContainmentMode="Substring" ContainmentComparison="IgnoreCase">
          <t:FieldURI FieldURI="item:Subject"/>
          <t:Constant Value="季度"/>
        </t:Contains>
      </m:Restriction>
      <m:ParentFolderIds>
        <t:DistinguishedFolderId Id="inbox"/>
      </m:ParentFolderIds>
    </m:FindItem>
  </soap:Body>
</soap:Envelope>
```

> 限制: FindItem 仅返回可流式属性前 512 字节, **不返回 Body 全文**; From 只返回 Name, 不返回 EmailAddress。需完整详情用 GetItem。全文搜索优先 `QueryString` (走内容索引)。

实现见 [ews/operations/search.js](../ews/operations/search.js) `findItems()`。

## 6. UpdateItem — 标记已读/星标

```xml
<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope ...>
  <soap:Body>
    <t:RequestServerVersion Version="Exchange2016"/>
    <m:UpdateItem MessageDisposition="SaveOnly">
      <m:ItemChanges>
        <t:ItemChange>
          <t:ItemId Id="item-001"/>
          <t:Updates>
            <t:SetItemField FieldURI="message:IsRead">
              <t:Message><t:IsRead>true</t:IsRead></t:Message>
            </t:SetItemField>
            <t:SetItemField FieldURI="message:Flag">
              <t:Message>
                <t:Flag><t:FlagStatus>Flagged</t:FlagStatus></t:Flag>
              </t:Message>
            </t:SetItemField>
          </t:Updates>
        </t:ItemChange>
      </m:ItemChanges>
    </m:UpdateItem>
  </soap:Body>
</soap:Envelope>
```

实现见 [ews/operations/mail.js](../ews/operations/mail.js) `markItem()`。

## 7. DeleteItem — 删除邮件

`DeleteType`: `HardDelete` | `SoftDelete` | `MoveToDeletedItems`

```xml
<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope ...>
  <soap:Body>
    <t:RequestServerVersion Version="Exchange2016"/>
    <m:DeleteItem DeleteType="MoveToDeletedItems">
      <m:ItemIds>
        <t:ItemId Id="item-001"/>
      </m:ItemIds>
    </m:DeleteItem>
  </soap:Body>
</soap:Envelope>
```

## 8. CreateItem — 日历日程 (Phase 3, 接口已定义)

```xml
<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope ...>
  <soap:Body>
    <t:RequestServerVersion Version="Exchange2016"/>
    <m:CreateItem SendMeetingInvitations="SendToAllAndSaveCopy">
      <m:SavedItemFolderId>
        <t:DistinguishedFolderId Id="calendar"/>
      </m:SavedItemFolderId>
      <m:Items>
        <t:CalendarItem>
          <t:Subject>项目评审会</t:Subject>
          <t:Body BodyType="Text">评审 Q3 进度</t:Body>
          <t:Start>2026-07-15T10:00:00Z</t:Start>
          <t:End>2026-07-15T11:00:00Z</t:End>
          <t:IsAllDayEvent>false</t:IsAllDayEvent>
          <t:RequiredAttendees>
            <t:Attendee>
              <t:Mailbox><t:EmailAddress>reviewer@tcl.com</t:EmailAddress></t:Mailbox>
            </t:Attendee>
          </t:RequiredAttendees>
        </t:CalendarItem>
      </m:Items>
    </m:CreateItem>
  </soap:Body>
</soap:Envelope>
```

接口见 [ews/operations/calendar.js](../ews/operations/calendar.js) `createCalendarItem()` (stub, Phase 3 实现)。

## 9. 错误响应结构

### HTTP 层错误 (401/403, SOAP Fault)
```xml
<soap:Envelope xmlns:soap="...">
  <soap:Body>
    <soap:Fault>
      <faultcode>s:Client</faultcode>
      <faultstring>ErrorInvalidCredentials</faultstring>
    </soap:Fault>
  </soap:Body>
</soap:Envelope>
```

### EWS 层错误 (ResponseClass="Error")
```xml
<m:GetFolderResponseMessage ResponseClass="Error">
  <m:MessageText>Id is malformed.</m:MessageText>
  <m:ResponseCode>ErrorInvalidIdMalformed</m:ResponseCode>
</m:GetFolderResponseMessage>
```

错误处理见 [background.js](../background/background.js) `classifyError()` 与 [sync/engine.js](../sync/engine.js) `isAuthError()`。

## 10. 常见错误码

| ResponseCode | 含义 | 处理 |
|---|---|---|
| `NoError` | 成功 | — |
| `ErrorInvalidCredentials` | 用户名/密码错误 | UI 提示重新输入, 清 syncState |
| `ErrorAccountIsLocked` | 账户锁定 | 提示联系管理员, 停止重试 |
| `ErrorAccessDenied` | 权限不足 | 提示权限问题 |
| `ErrorInvalidIdMalformed` | itemId 格式错 | 跳过该项 |
| `ErrorItemNotFound` | 邮件已不存在 | 删本地缓存 |
| `ErrorDataSizeLimitExceeded` | 附件超大小上限 (~48MB) | 提示用户用 OWA 下载, 不阻塞同步 |
| `ErrorServerBusy` | 服务器限流 | 指数退避, 遵循 `BackOffMilliseconds` |
| `ErrorMailboxStoreUnavailable` | 邮箱存储不可用 | 退避重试 |
