/* ews/operations/folders.js — GetFolder / SyncFolderHierarchy
 * 邮件文件夹操作: 获取文件夹、文件夹层级增量同步。
 */

const DISTINGUISHED_FOLDERS = [
  "inbox",
  "sentitems",
  "drafts",
  "deleteditems",
  "junkemail",
  "outbox",
];

function escapeXml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * GetFolder: 按文件夹 ID 或 DistinguishedFolderId 获取文件夹信息。
 * @param {object} client - EWSClient 实例
 * @param {string} folderId - 文件夹 ID 或 distinguished 名称
 * @param {object} [opts] - { mailbox: 共享邮箱地址 (delegate 访问) }
 * @returns {Promise<{ folderId: string, displayName: string, totalCount: number, unreadCount: number, childFolderCount: number }>}
 */
export async function getFolder(client, folderId, opts = {}) {
  const isDistinguished = DISTINGUISHED_FOLDERS.includes(
    folderId.toLowerCase()
  );
  // 共享邮箱 delegate 访问: DistinguishedFolderId 下加 Mailbox 元素
  const mailboxXml = opts.mailbox
    ? `<t:Mailbox><t:EmailAddress>${escapeXml(opts.mailbox)}</t:EmailAddress></t:Mailbox>`
    : "";
  const idXml = isDistinguished
    ? `<t:DistinguishedFolderId Id="${folderId}">${mailboxXml}</t:DistinguishedFolderId>`
    : `<t:FolderId Id="${folderId}"/>`;

  const bodyInner = `
    <m:GetFolder>
      <m:FolderShape>
        <t:BaseShape>Default</t:BaseShape>
      </m:FolderShape>
      <m:FolderIds>${idXml}</m:FolderIds>
    </m:GetFolder>`;

  const doc = await client._send(bodyInner);
  const folder = doc.getElementsByTagName("t:Folder")[0];
  if (!folder) throw new Error("GetFolder 响应未包含 Folder");

  return {
    folderId:
      folder.getElementsByTagName("t:FolderId")[0]?.getAttribute("Id") ||
      folderId,
    displayName:
      folder.getElementsByTagName("t:DisplayName")[0]?.textContent || "",
    totalCount: parseInt(
      folder.getElementsByTagName("t:TotalCount")[0]?.textContent || "0",
      10
    ),
    unreadCount: parseInt(
      folder.getElementsByTagName("t:UnreadCount")[0]?.textContent || "0",
      10
    ),
    childFolderCount: parseInt(
      folder.getElementsByTagName("t:ChildFolderCount")[0]?.textContent ||
        "0",
      10
    ),
  };
}

/**
 * SyncFolderHierarchy: 文件夹层级增量同步。
 * @param {object} client
 * @param {string} folderId - 根文件夹 ID (默认 msgfolderroot)
 * @param {string} [syncState] - 上次同步状态
 * @returns {Promise<{ changes: Array, newSyncState: string, includesLastItemInRange: boolean }>}
 */
export async function syncFolderHierarchy(
  client,
  folderId = "msgfolderroot",
  syncState
) {
  const syncStateXml = syncState
    ? `<m:SyncState>${syncState}</m:SyncState>`
    : "";
  const bodyInner = `
    <m:SyncFolderHierarchy>
      <m:FolderShape>
        <t:BaseShape>Default</t:BaseShape>
      </m:FolderShape>
      <m:SyncFolderId>
        <t:DistinguishedFolderId Id="${folderId}"/>
      </m:SyncFolderId>
      ${syncStateXml}
    </m:SyncFolderHierarchy>`;

  const doc = await client._send(bodyInner);
  const changesNode = doc.getElementsByTagName("m:Changes")[0];

  const changes = [];
  if (changesNode) {
    // create / update / delete
    for (const createNode of changesNode.getElementsByTagName(
      "t:Create"
    )) {
      const folder = createNode.getElementsByTagName("t:Folder")[0];
      if (folder) {
        changes.push({
          type: "create",
          folder: parseFolderNode(folder),
        });
      }
    }
    for (const updateNode of changesNode.getElementsByTagName(
      "t:Update"
    )) {
      const folder = updateNode.getElementsByTagName("t:Folder")[0];
      if (folder) {
        changes.push({
          type: "update",
          folder: parseFolderNode(folder),
        });
      }
    }
    for (const deleteNode of changesNode.getElementsByTagName(
      "t:Delete"
    )) {
      const folderId =
        deleteNode.getElementsByTagName("t:FolderId")[0]?.getAttribute("Id");
      if (folderId) changes.push({ type: "delete", folderId });
    }
  }

  const newSyncState =
    doc.getElementsByTagName("m:SyncState")[0]?.textContent || "";
  const includesLast =
    doc.getElementsByTagName("m:IncludesLastFolderInRange")[0]
      ?.textContent === "true";

  return { changes, newSyncState, includesLastItemInRange: includesLast };
}

function parseFolderNode(folder) {
  return {
    folderId:
      folder.getElementsByTagName("t:FolderId")[0]?.getAttribute("Id") || "",
    displayName:
      folder.getElementsByTagName("t:DisplayName")[0]?.textContent || "",
    totalCount: parseInt(
      folder.getElementsByTagName("t:TotalCount")[0]?.textContent || "0",
      10
    ),
    unreadCount: parseInt(
      folder.getElementsByTagName("t:UnreadCount")[0]?.textContent || "0",
      10
    ),
    childFolderCount: parseInt(
      folder.getElementsByTagName("t:ChildFolderCount")[0]?.textContent ||
        "0",
      10
    ),
  };
}
