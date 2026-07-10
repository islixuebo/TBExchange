/* ews/operations/mail.js — SendItem / 标记 / DeleteItem / Reply / Forward
 * 邮件发送、状态回写、回复转发 (CreateItem + ReferenceItemId)。
 */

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

/**
 * SendItem: 发送新邮件。
 */
export async function sendItem(client, item) {
  const toXml = recipientsXml(item.toRecipients);
  const ccXml = recipientsXml(item.ccRecipients);
  const bodyType = item.isHtml ? "HTML" : "Text";

  const bodyInner = `
    <m:CreateItem MessageDisposition="SendAndSaveCopy">
      <m:SavedItemFolderId>
        <t:DistinguishedFolderId Id="sentitems"/>
      </m:SavedItemFolderId>
      <m:Items>
        <t:Message>
          <t:Subject>${escapeXml(item.subject)}</t:Subject>
          <t:Body BodyType="${bodyType}">${escapeXml(item.body)}</t:Body>
          <t:ToRecipients>${toXml}</t:ToRecipients>
          ${ccXml ? `<t:CcRecipients>${ccXml}</t:CcRecipients>` : ""}
        </t:Message>
      </m:Items>
    </m:CreateItem>`;

  await client._send(bodyInner);
}

/**
 * 标记邮件已读/未读 + 星标。
 */
export async function markItem(client, itemId, isRead, isFlagged) {
  const setItems = [];
  if (typeof isRead === "boolean") {
    setItems.push(
      `<t:SetItemField FieldURI="message:IsRead">
        <t:Message><t:IsRead>${isRead}</t:IsRead></t:Message>
      </t:SetItemField>`
    );
  }
  if (typeof isFlagged === "boolean") {
    setItems.push(
      `<t:SetItemField FieldURI="message:Flag">
        <t:Message>
          <t:Flag><t:FlagStatus>${isFlagged ? "Flagged" : "NotFlagged"}</t:FlagStatus></t:Flag>
        </t:Message>
      </t:SetItemField>`
    );
  }
  if (!setItems.length) return;

  const bodyInner = `
    <m:UpdateItem MessageDisposition="SaveOnly">
      <m:ItemChanges>
        <t:ItemChange>
          <t:ItemId Id="${itemId}"/>
          <t:Updates>${setItems.join("")}</t:Updates>
        </t:ItemChange>
      </m:ItemChanges>
    </m:UpdateItem>`;

  await client._send(bodyInner);
}

/**
 * DeleteItem: 删除邮件。
 */
export async function deleteItem(
  client,
  itemId,
  deleteType = "MoveToDeletedItems"
) {
  const bodyInner = `
    <m:DeleteItem DeleteType="${deleteType}">
      <m:ItemIds>
        <t:ItemId Id="${itemId}"/>
      </m:ItemIds>
    </m:DeleteItem>`;

  await client._send(bodyInner);
}

/**
 * 回复邮件 (ReplyToItem / ReplyAllToItem)。
 * @param {object} client
 * @param {string} itemId - 原邮件 ID
 * @param {string} body - 回复正文 (NewBodyContent)
 * @param {boolean} [replyAll=true] - true=ReplyAllToItem, false=ReplyToItem
 */
export async function replyToItem(client, itemId, body, replyAll = true) {
  const itemTag = replyAll ? "ReplyAllToItem" : "ReplyToItem";
  const bodyInner = `
    <m:CreateItem MessageDisposition="SendAndSaveCopy">
      <m:SavedItemFolderId>
        <t:DistinguishedFolderId Id="sentitems"/>
      </m:SavedItemFolderId>
      <m:Items>
        <t:${itemTag}>
          <t:Subject>RE:</t:Subject>
          <t:NewBodyContent BodyType="Text">${escapeXml(body)}</t:NewBodyContent>
          <t:ReferenceItemId Id="${itemId}"/>
        </t:${itemTag}>
      </m:Items>
    </m:CreateItem>`;

  await client._send(bodyInner);
}

/**
 * 转发邮件 (ForwardItem)。
 * @param {object} client
 * @param {string} itemId - 原邮件 ID
 * @param {string} body - 转发附言 (NewBodyContent)
 * @param {Array} toRecipients - 转发目标收件人
 */
export async function forwardItem(client, itemId, body, toRecipients) {
  const toXml = recipientsXml(toRecipients);
  const bodyInner = `
    <m:CreateItem MessageDisposition="SendAndSaveCopy">
      <m:SavedItemFolderId>
        <t:DistinguishedFolderId Id="sentitems"/>
      </m:SavedItemFolderId>
      <m:Items>
        <t:ForwardItem>
          <t:Subject>FW:</t:Subject>
          <t:ToRecipients>${toXml}</t:ToRecipients>
          <t:NewBodyContent BodyType="Text">${escapeXml(body)}</t:NewBodyContent>
          <t:ReferenceItemId Id="${itemId}"/>
        </t:ForwardItem>
      </m:Items>
    </m:CreateItem>`;

  await client._send(bodyInner);
}
