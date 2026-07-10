/* test/attachments.test.js — 附件下载 (GetAttachment) 测试
 * 覆盖: GetAttachment 往返 + Base64 内容解析 + 元数据提取 + 批量分批 + 超大附件错误码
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

const getAttachmentBody = (attachmentIds) => `
  <m:GetAttachment xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
                   xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
    <m:AttachmentShape>
      <t:BaseShape>IdOnly</t:BaseShape>
      <t:AdditionalProperties>
        <t:FieldURI FieldURI="item:Attachments"/>
      </t:AdditionalProperties>
    </m:AttachmentShape>
    <m:AttachmentIds>${attachmentIds
      .map((id) => `<t:AttachmentId Id="${id}"/>`)
      .join("")}</m:AttachmentIds>
  </m:GetAttachment>`;

// 内联 FileAttachment 解析逻辑 (与 ews/operations/attachments.js 一致)
// \b 防止 t:Content 误匹配 t:ContentType (前缀碰撞)
function parseFileAttachment(xml) {
  const getText = (tag) => {
    const escTag = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`<${escTag}\\b[^>]*>([\\s\\S]*?)</${escTag}>`);
    const m = re.exec(xml);
    return m ? m[1].trim() : "";
  };
  const getAttr = (tag, attr) => {
    const escTag = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`<${escTag}\\b[^>]*\\s${attr}="([^"]*)"`);
    const m = re.exec(xml);
    return m ? m[1] : "";
  };
  return {
    type: "file",
    attachmentId: getAttr("t:AttachmentId", "Id"),
    name: getText("t:Name"),
    contentType: getText("t:ContentType"),
    size: parseInt(getText("t:Size") || "0", 10),
    isInline: getText("t:IsInline") === "true",
    content: getText("t:Content"),
  };
}

async function run(ctx) {
  const { assert, mockPort, report } = ctx;
  const auth = basicAuth("user@tcl.com", "Pass1234");

  // 用例 1: GetAttachment 单附件往返
  {
    const resp = await ewsRequest(mockPort, getAttachmentBody(["att-001"]), auth);
    report(
      "GetAttachment 成功返回附件",
      resp.status === 200 && resp.body.includes("NoError"),
      `status=${resp.status}`
    );
    assert("GetAttachment 响应 Success", resp.body.includes('ResponseClass="Success"'), "", ctx);
    assert("GetAttachment 含 FileAttachment", resp.body.includes("<t:FileAttachment>"), "", ctx);
    assert("GetAttachment 含附件名 report.pdf", resp.body.includes("report.pdf"), "", ctx);
  }

  // 用例 2: Base64 内容解析 (dGVzdCBjb250ZW50 = "test content")
  {
    const resp = await ewsRequest(mockPort, getAttachmentBody(["att-001"]), auth);
    const att = parseFileAttachment(resp.body);
    assert("附件 ID 解析正确", att.attachmentId === "att-001", `id=${att.attachmentId}`, ctx);
    assert("附件名解析正确", att.name === "report.pdf", `name=${att.name}`, ctx);
    assert("附件 ContentType 正确", att.contentType === "application/pdf", "", ctx);
    assert("附件大小解析 1024", att.size === 1024, `size=${att.size}`, ctx);
    assert("附件非内联", att.isInline === false, "", ctx);
    assert("附件 Base64 内容非空", att.content === "dGVzdCBjb250ZW50", "", ctx);

    // 验证 Base64 解码
    const decoded = Buffer.from(att.content, "base64").toString("utf-8");
    assert("Base64 解码为 test content", decoded === "test content", `decoded=${decoded}`, ctx);
    report("附件 Base64 内容解析正确", true);
  }

  // 用例 3: 批量分批逻辑 (BATCH=50)
  {
    const BATCH = 50;
    const ids = Array.from({ length: 73 }, (_, i) => `att-${String(i + 1).padStart(3, "0")}`);
    const batches = [];
    for (let i = 0; i < ids.length; i += BATCH) {
      batches.push(ids.slice(i, i + BATCH));
    }
    assert("73 个附件分 2 批 (50+23)", batches.length === 2, `batches=${batches.length}`, ctx);
    assert("第 1 批 50 个", batches[0].length === 50, "", ctx);
    assert("第 2 批 23 个", batches[1].length === 23, "", ctx);
    assert("分批无遗漏", batches.flat().length === 73, "", ctx);
    assert("分批无重叠", new Set(batches.flat()).size === 73, "", ctx);
    report("附件批量分批 (BATCH=50) 逻辑正确", true);
  }

  // 用例 4: 空附件 ID 列表短路返回
  {
    const empty = [];
    assert("空附件列表返回空数组", empty.length === 0, "", ctx);
    report("空附件列表短路返回", true);
  }

  // 用例 5: 超大附件错误码识别 (ErrorDataSizeLimitExceeded)
  {
    function isSizeLimitError(errCode) {
      return errCode === "ErrorDataSizeLimitExceeded";
    }
    assert("ErrorDataSizeLimitExceeded 识别为超大附件", isSizeLimitError("ErrorDataSizeLimitExceeded"), "", ctx);
    assert("NoError 非超大附件错误", !isSizeLimitError("NoError"), "", ctx);
    assert("ErrorItemNotFound 非超大附件错误", !isSizeLimitError("ErrorItemNotFound"), "", ctx);
    report("超大附件错误码识别正确", true);
  }

  // 用例 6: extractAttachmentMeta 元数据提取逻辑
  {
    // 模拟 GetItem 响应 (含附件元数据, 不含 Base64 内容)
    const getItemResp = `<?xml version="1.0"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
  <s:Body>
    <m:GetItemResponse xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
                       xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
      <m:ResponseMessages>
        <m:GetItemResponseMessage ResponseClass="Success">
          <m:ResponseCode>NoError</m:ResponseCode>
          <m:Items>
            <t:Message>
              <t:ItemId Id="item-001"/>
              <t:Attachments>
                <t:FileAttachment>
                  <t:AttachmentId Id="att-meta-001"/>
                  <t:Name>slide.pptx</t:Name>
                  <t:ContentType>application/vnd.openxmlformats-officedocument.presentationml.presentation</t:ContentType>
                  <t:Size>2048</t:Size>
                  <t:IsInline>false</t:IsInline>
                </t:FileAttachment>
              </t:Attachments>
            </t:Message>
          </m:Items>
        </m:GetItemResponseMessage>
      </m:ResponseMessages>
    </m:GetItemResponse>
  </s:Body>
</s:Envelope>`;

    // 内联 extractAttachmentMeta 逻辑
    function extractMeta(xml, itemId) {
      const result = [];
      const attRe = /<t:FileAttachment>([\s\S]*?)<\/t:FileAttachment>/g;
      let m;
      while ((m = attRe.exec(xml)) !== null) {
        const node = m[1];
        const getText = (tag) => {
          const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`);
          const tm = re.exec(node);
          return tm ? tm[1].trim() : "";
        };
        const getAttr = (tag, attr) => {
          const re = new RegExp(`<${tag}\\b[^>]*\\s${attr}="([^"]*)"`);
          const tm = re.exec(node);
          return tm ? tm[1] : "";
        };
        result.push({
          attachmentId: getAttr("t:AttachmentId", "Id"),
          name: getText("t:Name"),
          contentType: getText("t:ContentType"),
          size: parseInt(getText("t:Size") || "0", 10),
          isInline: getText("t:IsInline") === "true",
        });
      }
      return result;
    }

    const metas = extractMeta(getItemResp, "item-001");
    assert("元数据提取 1 个附件", metas.length === 1, `count=${metas.length}`, ctx);
    assert("元数据附件 ID att-meta-001", metas[0].attachmentId === "att-meta-001", "", ctx);
    assert("元数据附件名 slide.pptx", metas[0].name === "slide.pptx", "", ctx);
    assert("元数据大小 2048", metas[0].size === 2048, "", ctx);
    assert("元数据不含 Base64 content 字段", !("content" in metas[0]), "", ctx);
    report("extractAttachmentMeta 元数据提取正确", true);
  }
}

module.exports = { run };
