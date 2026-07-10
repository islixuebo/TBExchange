/* storage/prefs.js — 偏好设置封装
 * 同步周期、EWS URL 覆盖、代理配置等持久化到 storage.local。
 */

const PREFS_KEY = "tbexchange:prefs";

const DEFAULT_PREFS = {
  syncIntervalMs: 5 * 60 * 1000, // 5 分钟
  defaultAuthMethod: "basic",
  allowUntrustedCert: false, // 证书校验失败不静默跳过
  proxy: null, // { type: "http"|"socks", host, port }
  maxConcurrentSync: 1,
};

/**
 * 读取全部偏好。
 * @returns {Promise<object>}
 */
export async function getPrefs() {
  const data = await browser.storage.local.get(PREFS_KEY);
  return { ...DEFAULT_PREFS, ...(data[PREFS_KEY] || {}) };
}

/**
 * 写入偏好 (合并)。
 * @param {object} partial
 */
export async function setPrefs(partial) {
  const current = await getPrefs();
  const merged = { ...current, ...partial };
  await browser.storage.local.set({ [PREFS_KEY]: merged });
  return merged;
}

/**
 * 读取账户级配置。
 * @param {string} accountId
 */
export async function getAccountConfig(accountId) {
  const key = `account:${accountId}`;
  const data = await browser.storage.local.get(key);
  return data[key] || null;
}

/**
 * 写入账户级配置。
 */
export async function setAccountConfig(accountId, config) {
  const key = `account:${accountId}`;
  await browser.storage.local.set({ [key]: config });
}

/**
 * 删除账户级配置。
 */
export async function removeAccountConfig(accountId) {
  const key = `account:${accountId}`;
  await browser.storage.local.remove(key);
}
