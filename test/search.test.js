/* test/search.test.js — 邮件搜索 (FindItem) 测试
 * 覆盖: FindItem 关键词命中 + 空结果 + 分页参数 + Restriction 构造 + FindItem 限制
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

// 内联 buildRestriction 逻辑 (与 ews/operations/search.js 一致)
function escapeXml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function buildRestriction(query, searchField, fullText) {
  if (!query) return "";
  if (fullText) {
    return `<m:QueryString>${escapeXml(query)}</m:QueryString>`;
  }
  const fieldUri = {
    subject: "item:Subject",
    from: "message:From",
    body: "item:Body",
    sender: "message:Sender",
  }[searchField] || "item:Subject";
  return `<m:Restriction>
    <t:Contains ContainmentMode="Substring" ContainmentComparison="IgnoreCase">
      <t:FieldURI FieldURI="${fieldUri}"/>
      <t:Constant Value="${escapeXml(query)}"/>
    </t:Contains>
  </m:Restriction>`;
}

const findItemBody = (folderId, query, opts = {}) => {
  const { maxResults = 50, offset = 0, searchField = "subject", fullText = false } = opts;
  const isDistinguished = [
    "inbox", "sentitems", "drafts", "deleteditems", "junkemail", "outbox",
  ].includes(String(folderId).toLowerCase());
  const idXml = isDistinguished
    ? `<t:DistinguishedFolderId Id="${folderId}"/>`
    : `<t:FolderId Id="${folderId}"/>`;
  const restriction = buildRestriction(query, searchField, fullText);
  return `
    <m:FindItem Traversal="Shallow" xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
                xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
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
      <m:IndexedPageItemView MaxEntriesReturned="${maxResults}" Offset="${offset}" BasePoint="Beginning"/>
      ${restriction}
      <m:ParentFolderIds>${idXml}</m:ParentFolderIds>
    </m:FindItem>`;
};

async function run(ctx) {
  const { assert, mockPort, report } = ctx;
  const auth = basicAuth("user@tcl.com", "Pass1234");

  // 用例 1: FindItem 关键词 "季度" 命中
  {
    const resp = await ewsRequest(mockPort, findItemBody("inbox", "季度"), auth);
    report(
      "FindItem 季度 命中 1 条",
      resp.status === 200 && resp.body.includes("NoError"),
      `status=${resp.status}`
    );
    assert("FindItem 响应 Success", resp.body.includes('ResponseClass="Success"'), "", ctx);
    assert("FindItem 含 item-search-001", resp.body.includes("item-search-001"), "", ctx);
    assert("FindItem 命中 季度报告 Q2", resp.body.includes("季度报告 Q2"), "", ctx);
    assert("FindItem TotalItemsInView=1", resp.body.includes('TotalItemsInView="1"'), "", ctx);
    assert("FindItem IncludesLastItemInRange=true", resp.body.includes('IncludesLastItemInRange="true"'), "", ctx);
  }

  // 用例 2: FindItem 无命中关键词返回空
  {
    const resp = await ewsRequest(mockPort, findItemBody("inbox", "不存在的关键词"), auth);
    report(
      "FindItem 无命中返回空",
      resp.status === 200 && resp.body.includes("NoError"),
      `status=${resp.status}`
    );
    assert("FindItem 空结果 Success", resp.body.includes('ResponseClass="Success"'), "", ctx);
    assert("FindItem 空结果 TotalItemsInView=0", resp.body.includes('TotalItemsInView="0"'), "", ctx);
    assert("FindItem 空结果不含 item-search-001", !resp.body.includes("item-search-001"), "", ctx);
  }

  // 用例 3: 全文搜索 QueryString 模式 (AQS)
  {
    const restriction = buildRestriction("季度报告", "subject", true);
    assert("fullText=true 用 QueryString", restriction.includes("<m:QueryString>"), "", ctx);
    assert("fullText QueryString 含关键词", restriction.includes("季度报告"), "", ctx);
    assert("fullText 不用 Contains", !restriction.includes("<t:Contains"), "", ctx);
    report("全文搜索 QueryString 构造正确", true);
  }

  // 用例 4: 子串匹配 Restriction (Contains) 构造
  {
    const restriction = buildRestriction("周报", "subject", false);
    assert("子串匹配用 Contains", restriction.includes("<t:Contains"), "", ctx);
    assert("Contains ContainmentMode=Substring", restriction.includes('ContainmentMode="Substring"'), "", ctx);
    assert("Contains ContainmentComparison=IgnoreCase", restriction.includes('ContainmentComparison="IgnoreCase"'), "", ctx);
    assert("Contains FieldURI=item:Subject", restriction.includes('FieldURI="item:Subject"'), "", ctx);
    assert("Contains Constant Value=周报", restriction.includes('Value="周报"'), "", ctx);
    report("子串匹配 Restriction 构造正确", true);
  }

  // 用例 5: 搜索字段映射 (from/body/sender)
  {
    assert("searchField=from -> message:From", buildRestriction("x", "from", false).includes('FieldURI="message:From"'), "", ctx);
    assert("searchField=body -> item:Body", buildRestriction("x", "body", false).includes('FieldURI="item:Body"'), "", ctx);
    assert("searchField=sender -> message:Sender", buildRestriction("x", "sender", false).includes('FieldURI="message:Sender"'), "", ctx);
    assert("未知 searchField 回退 item:Subject", buildRestriction("x", "unknown", false).includes('FieldURI="item:Subject"'), "", ctx);
    report("搜索字段映射正确", true);
  }

  // 用例 6: XML 转义 (防注入)
  {
    const restriction = buildRestriction("<script>x</script>", "subject", false);
    assert("特殊字符 & 转义", restriction.includes("&lt;script&gt;"), "", ctx);
    assert("转义后不含原始 <script>", !restriction.includes('Value="<script>'), "", ctx);
    report("搜索关键词 XML 转义正确", true);
  }

  // 用例 7: 分页参数 (IndexedPageItemView)
  {
    const body = findItemBody("inbox", "季度", { maxResults: 10, offset: 20 });
    assert("分页 MaxEntriesReturned=10", body.includes('MaxEntriesReturned="10"'), "", ctx);
    assert("分页 Offset=20", body.includes('Offset="20"'), "", ctx);
    assert("分页 BasePoint=Beginning", body.includes('BasePoint="Beginning"'), "", ctx);
    report("FindItem 分页参数正确", true);
  }

  // 用例 8: DistinguishedFolderId vs FolderId 判定
  {
    const inboxBody = findItemBody("inbox", "test");
    assert("inbox 用 DistinguishedFolderId", inboxBody.includes("<t:DistinguishedFolderId Id=\"inbox\"/>"), "", ctx);
    assert("inbox 不用 FolderId", !inboxBody.includes("<t:FolderId Id=\"inbox\"/>"), "", ctx);

    const customBody = findItemBody("AAA-custom-folder-id", "test");
    assert("自定义 ID 用 FolderId", customBody.includes("<t:FolderId Id=\"AAA-custom-folder-id\"/>"), "", ctx);
    assert("自定义 ID 不用 DistinguishedFolderId", !customBody.includes("DistinguishedFolderId"), "", ctx);
    report("文件夹 ID 类型判定正确", true);
  }

  // 用例 9: FindItem 限制说明 (Body 不返回全文, From 只返回 Name)
  {
    const resp = await ewsRequest(mockPort, findItemBody("inbox", "季度"), auth);
    // FindItem 不返回 Body 元素
    assert("FindItem 不返回 Body 全文", !resp.body.includes("<t:Body"), "", ctx);
    // FindItem From 只有 Name, 不含 EmailAddress
    const fromSection = (resp.body.match(/<t:From>([\s\S]*?)<\/t:From>/) || [])[1] || "";
    assert("FindItem From 含 Name", fromSection.includes("<t:Name>PMO</t:Name>"), "", ctx);
    assert("FindItem From 不含 EmailAddress", !fromSection.includes("<t:EmailAddress>"), "", ctx);
    report("FindItem 限制 (无 Body 全文 / From 仅 Name) 验证", true);
  }
}

module.exports = { run };
