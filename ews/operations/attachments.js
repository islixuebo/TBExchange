/* ews/operations/attachments.js — 附件下载 (GetAttachment)
 * 两步流程: GetItem(item:Attachments) 拿附件 ID -> GetAttachment 拉内容。
 * 超大附件兼容: Base64 一次性返回, 串行下载, 捕获 ErrorDataSizeLimitExceeded。
 */

/**
 * GetAttachment: 批量拉取附件内容 (Base64)。
 * @param {object} client - EWSClient
 * @param {string[]} attachmentIds - 附件 ID 列表 (单批建议 ≤50)
 * @returns {Promise<Array<{ attachmentId, name, contentType, content(Base64), size, isInline }>>}
 */
export async function getAttachments(client, attachmentIds) {
  if (!attachmentIds.length) return [];
  // 单批限制 50, 避免 throttling 预算耗尽
  const BATCH = 50;
  const results = [];
  for (let i = 0; i < attachmentIds.length; i += BATCH) {
    const batch = attachmentIds.slice(i, i + BATCH);
    const idsXml = batch.map((id) => `<t:AttachmentId Id="${id}"/>`).join("");

    const bodyInner = `
      <m:GetAttachment>
        <m:AttachmentShape>
          <t:BaseShape>IdOnly</t:BaseShape>
          <t:AdditionalProperties>
            <t:FieldURI FieldURI="item:Attachments"/>
          </t:AdditionalProperties>
        </m:AttachmentShape>
        <m:AttachmentIds>${idsXml}</m:AttachmentIds>
      </m:GetAttachment>`;

    const doc = await client._send(bodyInner);
    const fileAttachments = doc.getElementsByTagName("t:FileAttachment");
    for (let j = 0; j < fileAttachments.length; j++) {
      results.push(parseFileAttachment(fileAttachments[j]));
    }
    // ItemAttachment (嵌套邮件项附件)
    const itemAttachments = doc.getElementsByTagName("t:ItemAttachment");
    for (let j = 0; j < itemAttachments.length; j++) {
      results.push(parseItemAttachment(itemAttachments[j]));
    }
  }
  return results;
}

/**
 * 从邮件详情 (GetItem 响应) 提取附件元数据列表。
 * 配合 getItem 使用: GetItem 时 AdditionalProperties 加 item:Attachments。
 *
 * @param {Document} getItemDoc - GetItem 响应 Document
 * @param {string} itemId - 邮件 ID
 * @returns {Array<{ attachmentId, name, contentType, size, isInline }>}
 */
export function extractAttachmentMeta(getItemDoc, itemId) {
  const messages = getItemDoc.getElementsByTagName("t:Message");
  const result = [];
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    const msgItemId =
      msg.getElementsByTagName("t:ItemId")[0]?.getAttribute("Id") || "";
    if (itemId && msgItemId !== itemId) continue;
    const attachments = msg.getElementsByTagName("t:Attachments")[0];
    if (!attachments) continue;
    const fileNodes = attachments.getElementsByTagName("t:FileAttachment");
    for (let j = 0; j < fileNodes.length; j++) {
      result.push(parseFileAttachment(fileNodes[j], true));
    }
  }
  return result;
}

function parseFileAttachment(node, metaOnly = false) {
  const getText = (tag) =>
    node.getElementsByTagName(tag)[0]?.textContent || "";
  const getAttr = (tag, attr) =>
    node.getElementsByTagName(tag)[0]?.getAttribute(attr) || "";

  const attachment = {
    type: "file",
    attachmentId: getAttr("t:AttachmentId", "Id"),
    name: getText("t:Name"),
    contentType: getText("t:ContentType"),
    size: parseInt(getText("t:Size") || "0", 10),
    isInline: getText("t:IsInline") === "true",
    contentId: getText("t:ContentId"),
  };
  if (!metaOnly) {
    // GetAttachment 响应含 Content (Base64)
    attachment.content = getText("t:Content"); // Base64 编码的二进制
  }
  return attachment;
}

function parseItemAttachment(node) {
  const getText = (tag) =>
    node.getElementsByTagName(tag)[0]?.textContent || "";
  const getAttr = (tag, attr) =>
    node.getElementsByTagName(tag)[0]?.getAttribute(attr) || "";
  return {
    type: "item",
    attachmentId: getAttr("t:AttachmentId", "Id"),
    name: getText("t:Name"),
    contentType: getText("t:ContentType"),
    isInline: getText("t:IsInline") === "true",
  };
}
