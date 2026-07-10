/* experiments/auth.jsm — 凭证加密存储 (nsILoginManager 封装)
 * TB 内置密码管理器, 凭证经主密钥加密后落盘, 满足 "凭证本地加密存储" 硬约束。
 */
"use strict";

const EXPORTED_SYMBOLS = ["setCredential", "getCredential", "removeCredential"];

var { Services } = ChromeUtils.import("resource://gre/modules/Services.jsm");

const LOGIN_MANAGER = Services.logins;
// 凭证 realm 前缀, 区分本插件与其他登录信息
const REALM_PREFIX = "TBExchange:";

/**
 * 写入凭证 (已存在则先删后写)。
 * @param {string} accountId
 * @param {object} credential { username, password }
 */
async function setCredential(accountId, credential) {
  const hostname = REALM_PREFIX + accountId;
  // 先清理旧凭证
  await removeCredential(accountId);

  const nsLoginInfo = new Components.Constructor(
    "@mozilla.org/login-manager/loginInfo;1",
    Ci.nsILoginInfo,
    "init"
  );
  const login = new nsLoginInfo(
    hostname,
    hostname,
    null,
    credential.username,
    credential.password,
    "username",
    "password"
  );
  try {
    LOGIN_MANAGER.addLogin(login);
  } catch (e) {
    throw new Error("凭证写入失败: " + e.message);
  }
}

/**
 * 读取凭证。
 * @param {string} accountId
 * @returns {Promise<{username, password}|null>}
 */
async function getCredential(accountId) {
  const hostname = REALM_PREFIX + accountId;
  try {
    const logins = LOGIN_MANAGER.findLogins(hostname, null, hostname);
    if (!logins.length) return null;
    return {
      username: logins[0].username,
      password: logins[0].password,
    };
  } catch (e) {
    return null;
  }
}

/**
 * 删除凭证。
 * @param {string} accountId
 */
async function removeCredential(accountId) {
  const hostname = REALM_PREFIX + accountId;
  try {
    const logins = LOGIN_MANAGER.findLogins(hostname, null, hostname);
    for (const login of logins) {
      LOGIN_MANAGER.removeLogin(login);
    }
  } catch (e) {
    // 容错: 凭证可能不存在
  }
}
