/* storage/credentials.js — 凭证读写 (经 Experiment auth API)
 * 调用 browser.tbexchange.* 读写 nsILoginManager 加密凭证。
 * 本身不持有明文, 用时取。
 */

/**
 * 保存凭证 (加密存储到 nsILoginManager)。
 * @param {string} accountId
 * @param {object} credential { username, password }
 */
export async function setCredential(accountId, credential) {
  await browser.tbexchange.setCredential(accountId, credential);
}

/**
 * 读取凭证。
 * @param {string} accountId
 * @returns {Promise<{username, password}|null>}
 */
export async function getCredential(accountId) {
  return browser.tbexchange.getCredential(accountId);
}

/**
 * 删除凭证。
 */
export async function removeCredential(accountId) {
  await browser.tbexchange.removeCredential(accountId);
}
