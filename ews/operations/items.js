/* ews/operations/items.js — SyncFolderItems / GetItem
 * 邮件项增量同步 + 详情拉取。闭环核心。
 */

/**
 * SyncFolderItems: 文件夹内邮件项增量同步。
 * 返回变更集 (create/update/delete) + 新 syncState。
 *
 * @param {object} client - EWSClient 实例
 * @param {string} folderId - 文件夹 ID 或 distinguished 名称
 * @param {string} [syncState] - 上次同步状态
 * @param {number} [maxChanges=50] - 单次最大变更数
 * @returns {Promise<{ changes: Array, newSyncState: string, includesLastItemInRange: boolean }>}
 */
export async function syncFolderItems(
  client,
  folderId,
  syncState,
  maxChanges = 50
) {
  const isDistinguished = ["inbox", "sentitems", "drafts", "deleteditems", "junkemail", "outbox"].includes(
    String(folderId).toLowerCase()
  );
  const idXml = isDistinguished
    ? `<t:DistinguishedFolderId Id="${folderId}"/>`
    : `<t:FolderId Id="${folderId}"/>`;

  const syncStateXml = syncState
    ? `<m:SyncState>${syncState}</m:SyncState>`
    : "";

  const bodyInner = `
    <m:SyncFolderItems>
      <m:ItemShape>
        <t:BaseShape>IdOnly</t:BaseShape>
      </m:ItemShape>
      <m:SyncFolderId>${idXml}</m:SyncFolderId>
      ${syncStateXml}
      <m:MaxChangesReturned>${maxChanges}</m:MaxChangesReturned>
    </m:SyncFolderItems>`;

  const doc = await client._send(bodyInner);
  const changesNode = doc.getElementsByTagName("m:Changes")[0];

  const changes = [];
  if (changesNode) {
    for (const createNode of changesNode.getElementsByTagName("t:Create")) {
      changes.push({ type: "create", item: parseItemRef(createNode) });
    }
    for (const updateNode of changesNode.getElementsByTagName("t:Update")) {
      changes.push({ type: "update", item: parseItemRef(updateNode) });
    }
    for (const deleteNode of changesNode.getElementsByTagName("t:Delete")) {
      const itemId =
        deleteNode
          .getElementsByTagName("t:ItemId")[0]
          ?.getAttribute("Id") || "";
      changes.push({ type: "delete", itemId });
    }
  }

  const newSyncState =
    doc.getElementsByTagName("m:SyncState")[0]?.textContent || "";
  const includesLast =
    doc.getElementsByTagName("m:IncludesLastItemInRange")[0]?.textContent ===
    "true";

  return { changes, newSyncState, includesLastItemInRange: includesLast };
}

function parseItemRef(node) {
  // Create/Update 下可能是 Message/CalendarItem/Contact/Task 等
  const itemNode =
    node.getElementsByTagName("t:Message")[0] ||
    node.getElementsByTagName("t:Item")[0];
  if (!itemNode) return null;
  const itemId = itemNode
    .getElementsByTagName("t:ItemId")[0]
    ?.getAttribute("Id");
  return { itemId };
}

/**
 * GetItem: 批量拉取邮件详情 (含 MimeContent / 正文 / 附件引用)。
 * @param {object} client
 * @param {string[]} itemIds - 邮件项 ID 列表
 * @returns {Promise<Array>} 邮件详情数组
 */
export async function getItem(client, itemIds) {
  if (!itemIds.length) return [];
  const idsXml = itemIds
    .map((id) => `<t:ItemId Id="${id}"/>`)
    .join("");

  const bodyInner = `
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
      <m:ItemIds>${idsXml}</m:ItemIds>
    </m:GetItem>`;

  const doc = await client._send(bodyInner);
  const items = [];
  const messageNodes = doc.getElementsByTagName("t:Message");
  for (let i = 0; i < messageNodes.length; i++) {
    items.push(parseMessageNode(messageNodes[i]));
  }
  return items;
}

function parseMessageNode(node) {
  const getText = (tag) =>
    node.getElementsByTagName(tag)[0]?.textContent || "";
  const getAttr = (tag, attr) =>
    node.getElementsByTagName(tag)[0]?.getAttribute(attr) || "";

  return {
    itemId: getAttr("t:ItemId", "Id"),
    subject: getText("t:Subject"),
    body: getText("t:Body"),
    bodyType:
      node.getElementsByTagName("t:Body")[0]?.getAttribute("BodyType") ||
      "Text",
    mimeContent: getText("t:MimeContent"),
    hasAttachments: getText("t:HasAttachments") === "true",
    isRead: getText("t:IsRead") === "true",
    from: parseEmailAddress(node.getElementsByTagName("t:From")[0]),
    toRecipients: parseEmailList(node, "t:ToRecipients"),
    ccRecipients: parseEmailList(node, "t:CcRecipients"),
    dateReceived: getText("t:DateTimeReceived"),
    dateSent: getText("t:DateTimeSent"),
    importance: getText("t:Importance"),
    size: parseInt(getText("t:Size") || "0", 10),
    conversationId: getAttr("t:ConversationId", "Id"),
    categories: Array.from(node.getElementsByTagName("t:Category")).map(
      (n) => n.textContent
    ),
  };
}

function parseEmailAddress(node) {
  if (!node) return null;
  const name =
    node.getElementsByTagName("t:Name")[0]?.textContent || "";
  const email =
    node.getElementsByTagName("t:EmailAddress")[0]?.textContent || "";
  return { name, email };
}

function parseEmailList(node, containerTag) {
  const container = node.getElementsByTagName(containerTag)[0];
  if (!container) return [];
  return Array.from(container.getElementsByTagName("t:Mailbox")).map(
    (mb) => ({
      name: mb.getElementsByTagName("t:Name")[0]?.textContent || "",
      email:
        mb.getElementsByTagName("t:EmailAddress")[0]?.textContent || "",
    })
  );
}
