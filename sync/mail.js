/* sync/mail.js — 邮件同步实现
 * 调 EWSClient.syncFolderItems 增量拉变更 -> GetItem 拉详情 -> 写缓存。
 */

import { putMail, deleteMail } from "../storage/cache.js";

/**
 * 同步邮件文件夹。
 * @param {object} client - EWSClient 实例
 * @param {string} folderId
 * @param {string} [syncState]
 * @returns {Promise<{ changes: Array, newSyncState: string }>}
 */
export async function syncMail(client, folderId, syncState) {
  // 1. 增量同步获取变更集
  const { changes, newSyncState } = await client.syncFolderItems(
    folderId,
    syncState
  );

  // 2. 分类处理变更
  const createUpdateIds = changes
    .filter((c) => (c.type === "create" || c.type === "update") && c.item)
    .map((c) => c.item.itemId);

  const deleteIds = changes
    .filter((c) => c.type === "delete")
    .map((c) => c.itemId);

  // 3. 批量拉取新增/更新邮件详情 (分批, 每批 50)
  const BATCH = 50;
  for (let i = 0; i < createUpdateIds.length; i += BATCH) {
    const batch = createUpdateIds.slice(i, i + BATCH);
    const items = await client.getItem(batch);
    for (const item of items) {
      await putMail(client.account.email, folderId, item);
    }
  }

  // 4. 删除本地缓存
  for (const itemId of deleteIds) {
    await deleteMail(client.account.email, folderId, itemId);
  }

  return { changes, newSyncState };
}
