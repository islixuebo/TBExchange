/* test/mock-server/ews.js — 模拟 webmail.tcl.com EWS 服务器
 * 响应 Autodiscover / GetFolder / SyncFolderItems / GetItem / CreateItem。
 * 用 Node http 起服务, 无外部依赖。
 *
 * 用法: node test/mock-server/ews.js [port]
 * 默认端口 8443 (HTTPS 需自签证书, 测试用 HTTP 即可)
 */

const http = require("http");

const PORT = parseInt(process.argv[2] || "8080", 10);

// —— 模拟数据 ——
const ACCOUNTS = {
  "user@tcl.com": {
    password: "Pass1234",
    locked: false,
    requiresMfa: false,
    folderId: "AAA-inbox",
    items: [
      {
        itemId: "item-001",
        subject: "欢迎使用 TCL 企业邮箱",
        body: "<p>这是一封测试邮件</p>",
        isRead: false,
        from: { name: "Postmaster", email: "postmaster@tcl.com" },
        dateReceived: "2026-07-10T08:00:00Z",
      },
      {
        itemId: "item-002",
        subject: "周报提醒",
        body: "<p>请于周五前提交周报</p>",
        isRead: true,
        from: { name: "PMO", email: "pmo@tcl.com" },
        dateReceived: "2026-07-10T09:00:00Z",
      },
    ],
  },
  "locked@tcl.com": { password: "Pass1234", locked: true, requiresMfa: false },
  "mfa@tcl.com": {
    password: "Pass1234",
    locked: false,
    requiresMfa: true,
    folderId: "AAA-inbox",
    items: [],
  },
};

// 内存 syncState -> 变更序列 (模拟增量)
const syncStates = new Map();

/**
 * 解析 Basic Auth 头。
 */
function parseBasicAuth(req) {
  const auth = req.headers["authorization"];
  if (!auth || !auth.startsWith("Basic ")) return null;
  const decoded = Buffer.from(auth.slice(6), "base64").toString("utf-8");
  const [username, password] = decoded.split(":");
  return { username, password };
}

/**
 * 校验凭证 -> 账户配置 (或返回错误)。
 */
function authenticate(req) {
  const cred = parseBasicAuth(req);
  if (!cred) return { ok: false, httpStatus: 401, error: "missing_auth" };
  // username 可能是 TCL\user 形式, 取邮箱从 SOAP body 推断, 简化: 用 username 匹配
  const email = cred.username.includes("@")
    ? cred.username
    : cred.username.replace(/^.*\\/, "") + "@tcl.com";
  const account = ACCOUNTS[email] || ACCOUNTS[cred.username];
  if (!account || account.password !== cred.password) {
    return { ok: false, httpStatus: 401, error: "ErrorInvalidCredentials" };
  }
  if (account.locked) {
    return { ok: false, httpStatus: 401, error: "ErrorAccountIsLocked" };
  }
  if (account.requiresMfa) {
    return { ok: false, httpStatus: 401, error: "mfaRequired" };
  }
  return { ok: true, account, email };
}

/**
 * 构造 SOAP 响应信封。
 */
function soapEnvelope(bodyInner) {
  return `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
  <s:Body>${bodyInner}</s:Body>
</s:Envelope>`;
}

/**
 * 处理 EWS SOAP 请求。
 */
function handleEWS(req, res, account) {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    // 简化: 按 SOAP 操作名路由
    if (body.includes("GetFolder")) {
      const resp = soapEnvelope(`
        <m:GetFolderResponse xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
                             xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
          <m:ResponseMessages>
            <m:GetFolderResponseMessage ResponseClass="Success">
              <m:ResponseCode>NoError</m:ResponseCode>
              <m:Folders>
                <t:Folder>
                  <t:FolderId Id="${account.folderId}" ChangeKey="ck1"/>
                  <t:DisplayName>inbox</t:DisplayName>
                  <t:TotalCount>${account.items.length}</t:TotalCount>
                  <t:UnreadCount>${account.items.filter((i) => !i.isRead).length}</t:UnreadCount>
                  <t:ChildFolderCount>0</t:ChildFolderCount>
                </t:Folder>
              </m:Folders>
            </m:GetFolderResponseMessage>
          </m:ResponseMessages>
        </m:GetFolderResponse>`);
      respond(res, 200, resp);
      return;
    }

    if (body.includes("SyncFolderItems")) {
      // 首次同步: 返回全部 items 的 create
      const stateKey = `${account.folderId}`;
      const hasSyncState = body.includes("<m:SyncState>");
      let items;
      if (!hasSyncState || !syncStates.has(stateKey)) {
        items = account.items;
        syncStates.set(stateKey, "sync-state-v1");
      } else {
        items = []; // 增量无变化
      }
      const changesXml = items
        .map(
          (it) => `<t:Create><t:Message><t:ItemId Id="${it.itemId}"/></t:Message></t:Create>`
        )
        .join("");
      const resp = soapEnvelope(`
        <m:SyncFolderItemsResponse xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
                                   xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
          <m:ResponseMessages>
            <m:SyncFolderItemsResponseMessage ResponseClass="Success">
              <m:ResponseCode>NoError</m:ResponseCode>
              <m:SyncState>sync-state-v1</m:SyncState>
              <m:IncludesLastItemInRange>true</m:IncludesLastItemInRange>
              <m:Changes>${changesXml}</m:Changes>
            </m:SyncFolderItemsResponseMessage>
          </m:ResponseMessages>
        </m:SyncFolderItemsResponse>`);
      respond(res, 200, resp);
      return;
    }

    if (body.includes("GetItem")) {
      const itemsXml = account.items
        .map(
          (it) => `<t:Message>
            <t:ItemId Id="${it.itemId}"/>
            <t:Subject>${it.subject}</t:Subject>
            <t:Body BodyType="HTML">${it.body}</t:Body>
            <t:HasAttachments>false</t:HasAttachments>
            <t:IsRead>${it.isRead}</t:IsRead>
            <t:DateTimeReceived>${it.dateReceived}</t:DateTimeReceived>
            <t:From><t:Mailbox><t:Name>${it.from.name}</t:Name><t:EmailAddress>${it.from.email}</t:EmailAddress></t:Mailbox></t:From>
          </t:Message>`
        )
        .join("");
      const resp = soapEnvelope(`
        <m:GetItemResponse xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
                           xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
          <m:ResponseMessages>
            <m:GetItemResponseMessage ResponseClass="Success">
              <m:ResponseCode>NoError</m:ResponseCode>
              <m:Items>${itemsXml}</m:Items>
            </m:GetItemResponseMessage>
          </m:ResponseMessages>
        </m:GetItemResponse>`);
      respond(res, 200, resp);
      return;
    }

    if (body.includes("CreateItem")) {
      // 区分回复/转发 (ReplyAllToItem/ForwardItem) 与新邮件
      const isReply = body.includes("ReplyAllToItem") || body.includes("ReplyToItem");
      const isForward = body.includes("ForwardItem");
      const itemId = isReply ? "item-reply-001" : isForward ? "item-forward-001" : "item-sent-001";
      const resp = soapEnvelope(`
        <m:CreateItemResponse xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
                              xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
          <m:ResponseMessages>
            <m:CreateItemResponseMessage ResponseClass="Success">
              <m:ResponseCode>NoError</m:ResponseCode>
              <m:Items><t:Message><t:ItemId Id="${itemId}"/></t:Message></m:Items>
            </m:CreateItemResponseMessage>
          </m:ResponseMessages>
        </m:CreateItemResponse>`);
      respond(res, 200, resp);
      return;
    }

    if (body.includes("GetAttachment")) {
      // 模拟附件内容 (Base64 "test content")
      const resp = soapEnvelope(`
        <m:GetAttachmentResponse xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
                                 xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
          <m:ResponseMessages>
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
          </m:ResponseMessages>
        </m:GetAttachmentResponse>`);
      respond(res, 200, resp);
      return;
    }

    if (body.includes("FindItem")) {
      // 模拟搜索: 含 "季度" 关键词返回 1 条
      const itemsXml = body.includes("季度")
        ? `<t:Message>
            <t:ItemId Id="item-search-001"/>
            <t:Subject>季度报告 Q2</t:Subject>
            <t:DateTimeReceived>2026-07-10T08:30:00Z</t:DateTimeReceived>
            <t:HasAttachments>true</t:HasAttachments>
            <t:IsRead>false</t:IsRead>
            <t:From><t:Mailbox><t:Name>PMO</t:Name></t:Mailbox></t:From>
            <t:Size>4096</t:Size>
          </t:Message>`
        : "";
      const total = body.includes("季度") ? 1 : 0;
      const resp = soapEnvelope(`
        <m:FindItemResponse xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
                            xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
          <m:ResponseMessages>
            <m:FindItemResponseMessage ResponseClass="Success">
              <m:ResponseCode>NoError</m:ResponseCode>
              <m:RootFolder IndexedPagingOffset="1" TotalItemsInView="${total}" IncludesLastItemInRange="true">
                <t:Items>${itemsXml}</t:Items>
              </m:RootFolder>
            </m:FindItemResponseMessage>
          </m:ResponseMessages>
        </m:FindItemResponse>`);
      respond(res, 200, resp);
      return;
    }

    if (body.includes("UpdateItem")) {
      const resp = soapEnvelope(`
        <m:UpdateItemResponse xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
                              xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
          <m:ResponseMessages>
            <m:UpdateItemResponseMessage ResponseClass="Success">
              <m:ResponseCode>NoError</m:ResponseCode>
            </m:UpdateItemResponseMessage>
          </m:ResponseMessages>
        </m:UpdateItemResponse>`);
      respond(res, 200, resp);
      return;
    }

    if (body.includes("DeleteItem")) {
      const resp = soapEnvelope(`
        <m:DeleteItemResponse xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
                              xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
          <m:ResponseMessages>
            <m:DeleteItemResponseMessage ResponseClass="Success">
              <m:ResponseCode>NoError</m:ResponseCode>
            </m:DeleteItemResponseMessage>
          </m:ResponseMessages>
        </m:DeleteItemResponse>`);
      respond(res, 200, resp);
      return;
    }

    // 未匹配
    respond(res, 500, soapEnvelope(`<m:UnknownRequest/>`));
  });
}

/**
 * 处理 Autodiscover 请求。
 */
function handleAutodiscover(req, res, account) {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const resp = `<?xml version="1.0" encoding="utf-8"?>
<Autodiscover xmlns="http://schemas.microsoft.com/exchange/autodiscover/responseschema/2006">
  <Response xmlns="http://schemas.microsoft.com/exchange/autodiscover/outlook/responseschema/2006a">
    <User>
      <DisplayName>${account.from ? "TCL User" : "TCL User"}</DisplayName>
    </User>
    <Account>
      <AccountType>email</AccountType>
      <Action>settings</Action>
      <Protocol>
        <Type>EXCH</Type>
        <EwsUrl>http://localhost:${PORT}/EWS/Exchange.asmx</EwsUrl>
      </Protocol>
    </Account>
  </Response>
</Autodiscover>`;
    respond(res, 200, resp);
  });
}

function respond(res, status, body) {
  res.writeHead(status, { "Content-Type": "text/xml; charset=utf-8" });
  res.end(body);
}

/**
 * HTTP 服务器主入口。
 */
const server = http.createServer((req, res) => {
  const url = req.url || "/";
  // Autodiscover 端点
  if (url.includes("/autodiscover/autodiscover.xml")) {
    const auth = authenticate(req);
    if (!auth.ok) {
      respond(
        res,
        auth.httpStatus,
        soapEnvelope(
          `<s:Fault><faultcode>s:Client</faultcode><faultstring>${auth.error}</faultstring></s:Fault>`
        )
      );
      return;
    }
    handleAutodiscover(req, res, auth.account);
    return;
  }

  // EWS 端点
  if (url.includes("/EWS/Exchange.asmx")) {
    const auth = authenticate(req);
    if (!auth.ok) {
      respond(
        res,
        auth.httpStatus,
        soapEnvelope(
          `<s:Fault><faultcode>s:Client</faultcode><faultstring>${auth.error}</faultstring></s:Fault>`
        )
      );
      return;
    }
    handleEWS(req, res, auth.account);
    return;
  }

  respond(res, 404, "Not Found");
});

server.listen(PORT, () => {
  console.log(`[mock EWS] 模拟 webmail.tcl.com EWS 服务已启动: http://localhost:${PORT}`);
  console.log(`[mock EWS] EWS 端点: http://localhost:${PORT}/EWS/Exchange.asmx`);
  console.log(`[mock EWS] Autodiscover: http://localhost:${PORT}/autodiscover/autodiscover.xml`);
  console.log(`[mock EWS] 测试账号: user@tcl.com / Pass1234`);
  console.log(`[mock EWS] 锁定账号: locked@tcl.com / Pass1234`);
  console.log(`[mock EWS] MFA 账号: mfa@tcl.com / Pass1234`);
});

module.exports = { server, ACCOUNTS, PORT };
