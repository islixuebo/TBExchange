/* ews/operations/mail.js — SendItem / 标记已读星标 / DeleteItem
 * 邮件发送与状态回写服务器。
 */

function escapeXml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * SendItem: 发送邮件。
 * @param {object} client
 * @param {object} item - { subject, body, toRecipients, ccRecipients, isHtml }
 * @returns {Promise<void>}
 */
export async function sendItem(client, item) {
  const toXml = (item.toRecipients || [])
    .map((r) => `<t:Mailbox><t:EmailAddress>${escapeXml(r.email || r)}</t:EmailAddress></t:Mailbox>`)
    .join("");
  const ccXml = (item.ccRecipients || [])
    .map((r) => `<t:Mailbox><t:EmailAddress>${escapeXml(r.email || r)}</t:EmailAddress></t:Mailbox>`)
    .join("");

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
 * @param {object} client
 * @param {string} itemId
 * @param {boolean} [isRead]
 * @param {boolean} [isFlagged]
 * @returns {Promise<void>}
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
 * @param {object} client
 * @param {string} itemId
 * @param {string} [deleteType="MoveToDeletedItems"] - HardDelete|SoftDelete|MoveToDeletedItems
 * @returns {Promise<void>}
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
