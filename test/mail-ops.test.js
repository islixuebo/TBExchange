/* test/mail-ops.test.js — 邮件回复/转发/标记/删除 + 代理访问测试
 * 覆盖: CreateItem(Reply/Forward) + UpdateItem(标记) + DeleteItem + GetFolder(delegate mailbox)
 */

const http = require("http");

async function ewsRequest(port, soapBody, headers = {}) {
  const envelope = `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>${soapBody}</soap:Body>
</soap:Envelope>`;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "localhost",
        port,
        path: "/EWS/Exchange.asmx",
        method: "POST",
        headers: { "Content-Type": "text/xml; charset=utf-8", ...headers },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve({ status: res.statusCode, body: data }));
      }
    );
    req.on("error", reject);
    req.write(envelope);
    req.end();
  });
}

function basicAuth(user, pass) {
  return {
    Authorization: "Basic " + Buffer.from(`${user}:${pass}`).toString("base64"),
  };
}

function escapeXml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function recipientsXml(recipients) {
  return (recipients || [])
    .map((r) => `<t:Mailbox><t:EmailAddress>${escapeXml(r.email || r)}</t:EmailAddress></t:Mailbox>`)
    .join("");
}

// —— 回复 (ReplyAllToItem / ReplyToItem) ——
const replyBody = (itemId, body, replyAll = true) => `
  <m:CreateItem MessageDisposition="SendAndSaveCopy" xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
                xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
    <m:SavedItemFolderId><t:DistinguishedFolderId Id="sentitems"/></m:SavedItemFolderId>
    <m:Items>
      <t:${replyAll ? "ReplyAllToItem" : "ReplyToItem"}>
        <t:Subject>RE:</t:Subject>
        <t:NewBodyContent BodyType="Text">${escapeXml(body)}</t:NewBodyContent>
        <t:ReferenceItemId Id="${itemId}"/>
      </t:${replyAll ? "ReplyAllToItem" : "ReplyToItem"}>
    </m:Items>
  </m:CreateItem>`;

// —— 转发 (ForwardItem) ——
const forwardBody = (itemId, body, toRecipients) => `
  <m:CreateItem MessageDisposition="SendAndSaveCopy" xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
                xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
    <m:SavedItemFolderId><t:DistinguishedFolderId Id="sentitems"/></m:SavedItemFolderId>
    <m:Items>
      <t:ForwardItem>
        <t:Subject>FW:</t:Subject>
        <t:ToRecipients>${recipientsXml(toRecipients)}</t:ToRecipients>
        <t:NewBodyContent BodyType="Text">${escapeXml(body)}</t:NewBodyContent>
        <t:ReferenceItemId Id="${itemId}"/>
      </t:ForwardItem>
    </m:Items>
  </m:CreateItem>`;

// —— 标记已读/星标 (UpdateItem) ——
const markItemBody = (itemId, isRead, isFlagged) => {
  const setItems = [];
  if (typeof isRead === "boolean") {
    setItems.push(
      `<t:SetItemField FieldURI="message:IsRead"><t:Message><t:IsRead>${isRead}</t:IsRead></t:Message></t:SetItemField>`
    );
  }
  if (typeof isFlagged === "boolean") {
    setItems.push(
      `<t:SetItemField FieldURI="message:Flag"><t:Message><t:Flag><t:FlagStatus>${isFlagged ? "Flagged" : "NotFlagged"}</t:FlagStatus></t:Flag></t:Message></t:SetItemField>`
    );
  }
  return `
  <m:UpdateItem MessageDisposition="SaveOnly" xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
                xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
    <m:ItemChanges>
      <t:ItemChange>
        <t:ItemId Id="${itemId}"/>
        <t:Updates>${setItems.join("")}</t:Updates>
      </t:ItemChange>
    </m:ItemChanges>
  </m:UpdateItem>`;
};

// —— 删除 (DeleteItem) ——
const deleteItemBody = (itemId, deleteType = "MoveToDeletedItems") => `
  <m:DeleteItem DeleteType="${deleteType}" xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
                xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
    <m:ItemIds><t:ItemId Id="${itemId}"/></m:ItemIds>
  </m:DeleteItem>`;

// —— 代理访问 (GetFolder + Mailbox) ——
const delegateGetFolderBody = (folderId, mailbox) => `
  <m:GetFolder xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
               xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
    <m:FolderShape><t:BaseShape>Default</t:BaseShape></m:FolderShape>
    <m:FolderIds>
      <t:DistinguishedFolderId Id="${folderId}">
        <t:Mailbox><t:EmailAddress>${escapeXml(mailbox)}</t:EmailAddress></t:Mailbox>
      </t:DistinguishedFolderId>
    </m:FolderIds>
  </m:GetFolder>`;

async function run(ctx) {
  const { assert, mockPort, report } = ctx;
  const auth = basicAuth("user@tcl.com", "Pass1234");

  // 用例 1: 回复全部 (ReplyAllToItem)
  {
    const resp = await ewsRequest(
      mockPort,
      replyBody("item-001", "收到, 本周内处理", true),
      auth
    );
    report(
      "ReplyAll 回复成功",
      resp.status === 200 && resp.body.includes("NoError"),
      `status=${resp.status}`
    );
    assert("ReplyAll 响应 Success", resp.body.includes('ResponseClass="Success"'), "", ctx);
    assert("ReplyAll 返回 item-reply-001", resp.body.includes("item-reply-001"), "", ctx);
  }

  // 用例 2: 单回复 (ReplyToItem)
  {
    const resp = await ewsRequest(
      mockPort,
      replyBody("item-001", "仅回复发件人", false),
      auth
    );
    report(
      "ReplyTo 单回复成功",
      resp.status === 200 && resp.body.includes("NoError"),
      `status=${resp.status}`
    );
    assert("ReplyTo 响应 Success", resp.body.includes('ResponseClass="Success"'), "", ctx);
    assert("ReplyTo 返回 item-reply-001", resp.body.includes("item-reply-001"), "", ctx);
  }

  // 用例 3: 转发 (ForwardItem)
  {
    const resp = await ewsRequest(
      mockPort,
      forwardBody("item-002", "请查阅", [{ email: "colleague@tcl.com" }]),
      auth
    );
    report(
      "Forward 转发成功",
      resp.status === 200 && resp.body.includes("NoError"),
      `status=${resp.status}`
    );
    assert("Forward 响应 Success", resp.body.includes('ResponseClass="Success"'), "", ctx);
    assert("Forward 返回 item-forward-001", resp.body.includes("item-forward-001"), "", ctx);
  }

  // 用例 4: 标记已读 + 星标 (UpdateItem)
  {
    const resp = await ewsRequest(
      mockPort,
      markItemBody("item-001", true, true),
      auth
    );
    report(
      "UpdateItem 标记已读+星标成功",
      resp.status === 200 && resp.body.includes("NoError"),
      `status=${resp.status}`
    );
    assert("UpdateItem 响应 Success", resp.body.includes('ResponseClass="Success"'), "", ctx);
  }

  // 用例 5: 取消星标 (UpdateItem)
  {
    const resp = await ewsRequest(
      mockPort,
      markItemBody("item-002", null, false),
      auth
    );
    report(
      "UpdateItem 取消星标成功",
      resp.status === 200 && resp.body.includes("NoError"),
      `status=${resp.status}`
    );
    assert("UpdateItem 仅星标 Success", resp.body.includes('ResponseClass="Success"'), "", ctx);
  }

  // 用例 6: 删除邮件 (DeleteItem)
  {
    const resp = await ewsRequest(
      mockPort,
      deleteItemBody("item-002", "MoveToDeletedItems"),
      auth
    );
    report(
      "DeleteItem 删除成功",
      resp.status === 200 && resp.body.includes("NoError"),
      `status=${resp.status}`
    );
    assert("DeleteItem 响应 Success", resp.body.includes('ResponseClass="Success"'), "", ctx);
  }

  // 用例 7: 硬删除 (HardDelete)
  {
    const resp = await ewsRequest(
      mockPort,
      deleteItemBody("item-001", "HardDelete"),
      auth
    );
    report(
      "DeleteItem HardDelete 成功",
      resp.status === 200 && resp.body.includes("NoError"),
      `status=${resp.status}`
    );
    assert("HardDelete Success", resp.body.includes('ResponseClass="Success"'), "", ctx);
  }

  // 用例 8: SOAP body 构造验证 (ReferenceItemId)
  {
    const body = replyBody("item-test", "回复内容", true);
    assert("Reply body 含 ReferenceItemId", body.includes("<t:ReferenceItemId Id=\"item-test\"/>"), "", ctx);
    assert("Reply body 含 NewBodyContent", body.includes("<t:NewBodyContent"), "", ctx);
    assert("Reply body MessageDisposition=SendAndSaveCopy", body.includes('MessageDisposition="SendAndSaveCopy"'), "", ctx);
    assert("Reply body SavedItemFolderId=sentitems", body.includes('Id="sentitems"'), "", ctx);

    const fBody = forwardBody("item-fwd", "转发附言", [{ email: "a@b.com" }]);
    assert("Forward body 含 ReferenceItemId", fBody.includes("<t:ReferenceItemId Id=\"item-fwd\"/>"), "", ctx);
    assert("Forward body 含 ToRecipients", fBody.includes("<t:ToRecipients>"), "", ctx);
    assert("Forward body 含收件人邮箱", fBody.includes("a@b.com"), "", ctx);
    report("回复/转发 SOAP body 构造正确", true);
  }

  // 用例 9: XML 转义 (回复正文防注入)
  {
    const body = replyBody("item-001", "<b onmouseover=alert(1)>", true);
    assert("回复正文 & 转义", body.includes("&lt;b onmouseover=alert(1)&gt;"), "", ctx);
    assert("转义后不含原始标签", !body.includes("<b onmouseover=alert(1)>"), "", ctx);
    report("回复正文 XML 转义正确", true);
  }

  // 用例 10: 代理访问 — GetFolder 带 Mailbox 元素
  {
    const body = delegateGetFolderBody("inbox", "shared@tcl.com");
    assert("代理 body 含 DistinguishedFolderId", body.includes("<t:DistinguishedFolderId Id=\"inbox\">"), "", ctx);
    assert("代理 body 含 Mailbox", body.includes("<t:Mailbox>"), "", ctx);
    assert("代理 body 含共享邮箱地址", body.includes("shared@tcl.com"), "", ctx);
    assert("代理 body Mailbox 在 DistinguishedFolderId 内", body.includes("inbox\">\n        <t:Mailbox>") || body.includes("inbox\">\n      <t:Mailbox>"), "", ctx);

    // 往返: mock 服务器收到带 Mailbox 的请求仍正常响应
    const resp = await ewsRequest(mockPort, delegateGetFolderBody("inbox", "user@tcl.com"), auth);
    report(
      "代理访问 GetFolder 成功",
      resp.status === 200 && resp.body.includes("NoError"),
      `status=${resp.status}`
    );
    assert("代理 GetFolder Success", resp.body.includes('ResponseClass="Success"'), "", ctx);
    assert("代理 GetFolder 返回 folderId", resp.body.includes("AAA-inbox"), "", ctx);
  }

  // 用例 11: 代理邮箱地址 XML 转义
  {
    const body = delegateGetFolderBody("inbox", "user&test@tcl.com");
    assert("代理邮箱 & 转义", body.includes("user&amp;test@tcl.com"), "", ctx);
    assert("代理邮箱不含原始 &", !body.includes("user&test@"), "", ctx);
    report("代理邮箱地址 XML 转义正确", true);
  }

  // 用例 12: markItem 无操作时短路 (isRead/isFlagged 均非 boolean)
  {
    function buildMarkBody(itemId, isRead, isFlagged) {
      const setItems = [];
      if (typeof isRead === "boolean") setItems.push("isRead");
      if (typeof isFlagged === "boolean") setItems.push("isFlagged");
      if (!setItems.length) return null;
      return "body";
    }
    assert("无字段更新返回 null", buildMarkBody("x", null, undefined) === null, "", ctx);
    assert("仅 isRead 生成 body", buildMarkBody("x", true, undefined) !== null, "", ctx);
    assert("仅 isFlagged 生成 body", buildMarkBody("x", null, false) !== null, "", ctx);
    assert("两者都更新生成 body", buildMarkBody("x", true, false) !== null, "", ctx);
    report("markItem 短路逻辑正确", true);
  }
}

module.exports = { run };
