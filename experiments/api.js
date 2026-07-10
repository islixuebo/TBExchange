/* experiments/api.js — Experiment API 入口 (特权 chrome 侧)
 * 聚合 accounts/auth/calendar/addressbook 各子模块, 注册到 WebExtension 框架。
 * 运行在 chrome 权限进程, 可调用 XPCOM (nsILoginManager / 账户管理等)。
 *
 * 合规说明: Experiment 是 MailExtension 官方 sanctioned 的特权通道,
 * 非废弃 Legacy XUL。Owl/ExQuilla 均采用此方式。
 */
"use strict";

var { ExtensionCommon } = ChromeUtils.import(
  "resource://gre/modules/ExtensionCommon.jsm"
);
var { ExtensionUtils } = ChromeUtils.import(
  "resource://gre/modules/ExtensionUtils.jsm"
);
var { Services } = ChromeUtils.import("resource://gre/modules/Services.jsm");

const { ExtensionError } = ExtensionUtils;

// 子模块 (均为 chrome JS)
const accounts = ChromeUtils.import(
  "resource://tbexchange/experiments/accounts.jsm"
);
const auth = ChromeUtils.import(
  "resource://tbexchange/experiments/auth.jsm"
);
const calendar = ChromeUtils.import(
  "resource://tbexchange/experiments/calendar.jsm"
);
const addressbook = ChromeUtils.import(
  "resource://tbexchange/experiments/addressbook.jsm"
);

this.tbexchange = class extends ExtensionCommon.ExtensionAPI {
  /**
   * 扩展启动: 注册账户类型 / Lightning provider / AB 目录。
   * events: ["startup"] 触发。
   */
  onStartup() {
    try {
      accounts.registerAccountType("exchange");
      calendar.registerCalendarProvider("exchange");
      addressbook.registerAddressBook("exchange");
      Services.console.logStringMessage(
        "[TBExchange] Experiment API started, account type registered."
      );
    } catch (e) {
      Services.console.logStringMessage(
        "[TBExchange] onStartup error: " + e.message
      );
    }
  }

  /**
   * 扩展卸载: 清理注册。
   */
  onShutdown(isAppShutdown) {
    if (isAppShutdown) return;
    try {
      accounts.unregisterAccountType("exchange");
    } catch (e) {
      // 卸载阶段容错
    }
    Services.console.logStringMessage("[TBExchange] Experiment API shutdown.");
  }

  getAPI(context) {
    return {
      tbexchange: {
        // —— 账户类型注册 ——
        registerAccountType: async (type) => {
          try {
            accounts.registerAccountType(type);
            return;
          } catch (e) {
            throw new ExtensionError("registerAccountType: " + e.message);
          }
        },

        unregisterAccountType: async (type) => {
          try {
            accounts.unregisterAccountType(type);
            return;
          } catch (e) {
            throw new ExtensionError("unregisterAccountType: " + e.message);
          }
        },

        createMailAccount: async (config) => {
          try {
            const accountId = await accounts.createMailAccount(
              context,
              config
            );
            return accountId;
          } catch (e) {
            throw new ExtensionError("createMailAccount: " + e.message);
          }
        },

        // —— 凭证 (nsILoginManager) ——
        setCredential: async (accountId, credential) => {
          try {
            await auth.setCredential(accountId, credential);
            return;
          } catch (e) {
            throw new ExtensionError("setCredential: " + e.message);
          }
        },

        getCredential: async (accountId) => {
          try {
            return await auth.getCredential(accountId);
          } catch (e) {
            throw new ExtensionError("getCredential: " + e.message);
          }
        },

        removeCredential: async (accountId) => {
          try {
            await auth.removeCredential(accountId);
            return;
          } catch (e) {
            throw new ExtensionError("removeCredential: " + e.message);
          }
        },

        // —— Lightning provider / AB 目录 (本次 stub) ——
        registerCalendarProvider: async (name) => {
          try {
            calendar.registerCalendarProvider(name);
            return;
          } catch (e) {
            throw new ExtensionError(
              "registerCalendarProvider: " + e.message
            );
          }
        },

        registerAddressBook: async (name) => {
          try {
            addressbook.registerAddressBook(name);
            return;
          } catch (e) {
            throw new ExtensionError("registerAddressBook: " + e.message);
          }
        },

        // —— 事件 ——
        onAccountAdded: new ExtensionCommon.EventManager({
          context,
          name: "tbexchange.onAccountAdded",
          register: (fire) => {
            const listener = (accountId) => fire.async(accountId);
            accounts.onAccountAdded.addListener(listener);
            return () => accounts.onAccountAdded.removeListener(listener);
          },
        }).api(),

        onAccountRemoved: new ExtensionCommon.EventManager({
          context,
          name: "tbexchange.onAccountRemoved",
          register: (fire) => {
            const listener = (accountId) => fire.async(accountId);
            accounts.onAccountRemoved.addListener(listener);
            return () =>
              accounts.onAccountRemoved.removeListener(listener);
          },
        }).api(),
      },
    };
  }
};
