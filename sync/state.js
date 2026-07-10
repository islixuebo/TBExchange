/* sync/state.js — syncState 持久化
 * 每个账户每个文件夹独立保存 syncState, 支持增量同步断点续传。
 * 使用 browser.storage.local。
 */

const STATE_KEY_PREFIX = "syncState:";

/**
 * 读取文件夹同步状态。
 * @param {string} accountId
 * @param {string} folderId
 * @returns {Promise<string|null>}
 */
export async function getSyncState(accountId, folderId) {
  const key = `${STATE_KEY_PREFIX}${accountId}:${folderId}`;
  const data = await browser.storage.local.get(key);
  return data[key] || null;
}

/**
 * 写入文件夹同步状态。
 * @param {string} accountId
 * @param {string} folderId
 * @param {string} syncState
 */
export async function setSyncState(accountId, folderId, syncState) {
  const key = `${STATE_KEY_PREFIX}${accountId}:${folderId}`;
  await browser.storage.local.set({ [key]: syncState });
}

/**
 * 清除文件夹同步状态 (鉴权失败重试 / 全量重新同步时)。
 * @param {string} accountId
 * @param {string} folderId
 */
export async function clearSyncState(accountId, folderId) {
  const key = `${STATE_KEY_PREFIX}${accountId}:${folderId}`;
  await browser.storage.local.remove(key);
}

/**
 * 清除账户所有文件夹同步状态。
 * @param {string} accountId
 */
export async function clearAllSyncState(accountId) {
  const all = await browser.storage.local.get(null);
  const keys = Object.keys(all).filter((k) =>
    k.startsWith(`${STATE_KEY_PREFIX}${accountId}:`)
  );
  if (keys.length) await browser.storage.local.remove(keys);
}
