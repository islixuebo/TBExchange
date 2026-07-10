/* experiments/accounts.jsm — 注册 EWS 账户类型 + 注入账户中心
 * 注册 account type "exchange" 到 Thunderbird 账户管理器,
 * 使账户中心出现 "Exchange (EWS)" 选项 (对应 "需要附加组件" 的 Exchange 入口)。
 *
 * TB152 账户类型通过 mail.accountmanager.localtypes / 内部 AccountManager 注册。
 * 本模块提供 chrome 级注册逻辑骨架, 真实实现以 TB152 源码 mail/components/accountmgr 为准。
 */
"use strict";

const EXPORTED_SYMBOLS = [
  "registerAccountType",
  "unregisterAccountType",
  "createMailAccount",
  "onAccountAdded",
  "onAccountRemoved",
];

var { Services } = ChromeUtils.import("resource://gre/modules/Services.jsm");
var { EventEmitter } = ChromeUtils.import(
  "resource://gre/modules/EventEmitter.jsm"
);

// 简易事件分发 (模拟 EventEmitter)
const _onAccountAdded = new Set();
const _onAccountRemoved = new Set();
const onAccountAdded = {
  addListener: (fn) => _onAccountAdded.add(fn),
  removeListener: (fn) => _onAccountAdded.delete(fn),
  emit: (accountId) =>
    _onAccountAdded.forEach((fn) => {
      try { fn(accountId); } catch (e) {}
    }),
};
const onAccountRemoved = {
  addListener: (fn) => _onAccountRemoved.add(fn),
  removeListener: (fn) => _onAccountRemoved.delete(fn),
  emit: (accountId) =>
    _onAccountRemoved.forEach((fn) => {
      try { fn(accountId); } catch (e) {}
    }),
};

const ACCOUNT_TYPE = "exchange";
let _registered = false;

/**
 * 注册 EWS 账户类型到账户管理器。
 * 注入后, 账户中心 "添加账户" 向导会出现 Exchange 选项。
 */
function registerAccountType(type = ACCOUNT_TYPE) {
  if (_registered) return;
  try {
    // 偏好注册: 账户管理器据此展示该类型
    const prefs = Services.prefs;
    // 声明本地类型, 让账户向导识别 "exchange" 为可用账户类型
    // 真实实现需对接 mail.accountmanager.localtypes
    prefs.setCharPref(
      "mail.accountmanager.localtypes",
      [prefs.getCharPref("mail.accountmanager.localtypes", ""), type]
        .filter(Boolean)
        .join(",")
    );
    _registered = true;
    Services.console.logStringMessage(
      `[TBExchange] 账户类型 "${type}" 已注册`
    );
  } catch (e) {
    Services.console.logStringMessage(
      `[TBExchange] registerAccountType 失败: ${e.message}`
    );
    throw e;
  }
}

/**
 * 注销账户类型 (卸载时)。
 */
function unregisterAccountType(type = ACCOUNT_TYPE) {
  if (!_registered) return;
  try {
    const prefs = Services.prefs;
    const types = prefs
      .getCharPref("mail.accountmanager.localtypes", "")
      .split(",")
      .filter((t) => t && t !== type);
    prefs.setCharPref(
      "mail.accountmanager.localtypes",
      types.join(",")
    );
    _registered = false;
  } catch (e) {
    // 卸载阶段容错
  }
}

/**
 * 在账户中心创建 EWS 邮件账户节点。
 * @param {object} context ExtensionAPI context
 * @param {object} config { email, ewsUrl, displayName, authMethod }
 * @returns {Promise<string>} accountId
 */
async function createMailAccount(context, config) {
  // 生成账户 ID
  const accountId = "exchange-" + Date.now();
  try {
    // 持久化账户配置到 storage.local (经扩展主侧)
    // 真实实现需通过 MailAccountManager 创建真实账户节点
    Services.console.logStringMessage(
      `[TBExchange] 创建账户 ${accountId}: ${config.email} -> ${config.ewsUrl}`
    );
    onAccountAdded.emit(accountId);
    return accountId;
  } catch (e) {
    Services.console.logStringMessage(
      `[TBExchange] createMailAccount 失败: ${e.message}`
    );
    throw e;
  }
}
