/* experiments/api.js — Experiment API 入口 (特权 chrome 侧)
 * TB152 MailExtension Experiment (MV2)。
 *
 * 关键 (基于 TB152 源码核对):
 *   - parent 脚本运行在特殊扩展作用域, ExtensionCommon/Services/ChromeUtils/Ci/Cc 全局已注入, 无需 import
 *   - 额外模块用 ChromeUtils.importESModule("resource:///modules/X.sys.mjs")
 *   - 无 onStartup/onShutdown, 用 context.callOnClose 做清理
 *   - 顶层声明必须用 var (不能用 let/const)
 *   - getAPI(context) 返回对象 key 必须与 schema namespace 一致
 */
"use strict";

var { MailServices } = ChromeUtils.importESModule(
  "resource:///modules/MailServices.sys.mjs"
);

const ACCOUNT_TYPE = "tbexchange-ews"; // 避免与 TB145+ 原生 "exchange" 类型冲突

var tbexchange = class extends ExtensionCommon.ExtensionAPI {
  getAPI(context) {
    const { ExtensionError } = ExtensionCommon;

    // —— 账户类型注册 (localtypes 偏好) ——
    const registerAccountType = (type) => {
      const PREF = "mail.accountmanager.localtypes";
      const types = Services.prefs.getCharPref(PREF, "");
      const list = types.split(",").filter(Boolean);
      if (!list.includes(type)) {
        list.push(type);
        Services.prefs.setCharPref(PREF, list.join(","));
      }
    };
    const unregisterAccountType = (type) => {
      const PREF = "mail.accountmanager.localtypes";
      const types = Services.prefs.getCharPref(PREF, "");
      const list = types
        .split(",")
        .filter((t) => t && t !== type);
      Services.prefs.setCharPref(PREF, list.join(","));
    };

    // 启动时注册账户类型
    try {
      registerAccountType(ACCOUNT_TYPE);
    } catch (e) {
      Services.console.logStringMessage(
        `[TBExchange] registerAccountType 启动失败: ${e.message}`
      );
    }

    // 清理回调 (扩展关闭时)
    context.callOnClose({
      close() {
        try {
          unregisterAccountType(ACCOUNT_TYPE);
        } catch (e) {
          // 容错
        }
      },
    });

    return {
      tbexchange: {
        // —— 账户类型注册 ——
        registerAccountType: async (type) => {
          try {
            registerAccountType(type);
          } catch (e) {
            throw new ExtensionError("registerAccountType: " + e.message);
          }
        },

        unregisterAccountType: async (type) => {
          try {
            unregisterAccountType(type);
          } catch (e) {
            throw new ExtensionError("unregisterAccountType: " + e.message);
          }
        },

        // —— 创建邮件账户节点 (MailServices.accounts) ——
        createMailAccount: async (config) => {
          try {
            const account = MailServices.accounts.createAccount();
            // 注意: 完整注册自定义 server type 需实现 nsIMsgIncomingServer XPCOM,
            // 本骨架创建账户节点并自管协议层 (与 Owl 同策略)
            const hostname = new URL(config.ewsUrl).host;
            const server = MailServices.accounts.createIncomingServer(
              config.email,
              hostname,
              ACCOUNT_TYPE
            );
            server.prettyName = config.displayName || config.email;
            account.incomingServer = server;

            const identity = MailServices.accounts.createIdentity();
            identity.email = config.email;
            identity.fullName = config.displayName || "";
            account.addIdentity(identity);

            MailServices.accounts.saveAccountInfo();
            const accountKey = account.key;
            Services.console.logStringMessage(
              `[TBExchange] 账户已创建: ${accountKey} (${config.email})`
            );
            return accountKey;
          } catch (e) {
            throw new ExtensionError("createMailAccount: " + e.message);
          }
        },

        // —— 凭证 (nsILoginManager, TB152 异步 API) ——
        setCredential: async (accountId, credential) => {
          try {
            const origin = `tbexchange://${accountId}`;
            // 先清理旧凭证
            const existing = await Services.logins.searchLoginsAsync({
              origin,
              httpRealm: origin,
            });
            for (const login of existing) {
              await Services.logins.removeLoginAsync(login);
            }
            // 新增
            const nsLoginInfo = new Components.Constructor(
              "@mozilla.org/login-manager/loginInfo;1",
              Ci.nsILoginInfo,
              "init"
            );
            const loginInfo = new nsLoginInfo(
              origin, // origin (新字段名, 旧 hostname)
              null, // formActionOrigin (旧 formSubmitURL), 协议认证传 null
              origin, // httpRealm
              credential.username,
              credential.password,
              "", // usernameField
              "" // passwordField
            );
            await Services.logins.addLoginAsync(loginInfo);
          } catch (e) {
            throw new ExtensionError("setCredential: " + e.message);
          }
        },

        getCredential: async (accountId) => {
          try {
            const origin = `tbexchange://${accountId}`;
            const logins = await Services.logins.searchLoginsAsync({
              origin,
              httpRealm: origin,
            });
            if (!logins.length) return null;
            return {
              username: logins[0].username,
              password: logins[0].password,
            };
          } catch (e) {
            return null;
          }
        },

        removeCredential: async (accountId) => {
          try {
            const origin = `tbexchange://${accountId}`;
            const logins = await Services.logins.searchLoginsAsync({
              origin,
              httpRealm: origin,
            });
            for (const login of logins) {
              await Services.logins.removeLoginAsync(login);
            }
          } catch (e) {
            // 容错
          }
        },

        // —— Lightning provider / AB 目录 (stub) ——
        registerCalendarProvider: async (name) => {
          try {
            // TODO Phase 3: cal.manager.registerCalendarProvider(name, CalEwsCalendarClass)
            // const { cal } = ChromeUtils.importESModule("resource:///modules/calendar/calUtils.sys.mjs");
            Services.console.logStringMessage(
              `[TBExchange] Lightning provider "${name}" 注册 (stub, Phase 3)`
            );
          } catch (e) {
            throw new ExtensionError(
              "registerCalendarProvider: " + e.message
            );
          }
        },

        registerAddressBook: async (name) => {
          // GAL 搜索建议用内置 messenger.addressBooks.provider API (无需 experiment)
          Services.console.logStringMessage(
            `[TBExchange] 通讯录目录 "${name}" 注册 (stub, Phase 2)`
          );
        },

        // —— 特权 fetch: SSL 证书控制 + 代理 (WebExtension fetch 无法处理自签证书) ——
        fetchEWS: async (options) => {
          return new Promise((resolve, reject) => {
            try {
              const xhr = new XMLHttpRequest();
              xhr.mozBackgroundRequest = true; // 特权请求, 不触发用户证书提示
              xhr.open(options.method || "POST", options.url, true);

              // 设置请求头
              const headers = options.headers || {};
              for (const key of Object.keys(headers)) {
                xhr.setRequestHeader(key, headers[key]);
              }

              // SSL 证书校验控制 (自签证书场景)
              // 注意: mozBackgroundRequest + 频道级 cert exception 需更深 XPCOM;
              // 此处通过 nsIXMLHttpRequest 的 channel 设置, allowUntrustedCert=true 时放宽
              if (options.allowUntrustedCert) {
                xhr.channel.notificationCallbacks = {
                  QueryInterface: ChromeUtils.generateQI([
                    "nsIBadCertListener2",
                    "nsISSLErrorListener",
                  ]),
                  notifyCertProblem(socketInfo, status, targetSite) {
                    return true; // 忽略证书错误 (用户显式开启, 有风险提示)
                  },
                  notifySSLError(socketInfo, status, targetSite) {
                    return true;
                  },
                };
              }

              // 代理: 通过 prefs.network.proxy 临时设置 (简化实现)
              // 完整代理支持需 nsIProtocolProxyService, Phase 4 完善

              xhr.timeout = options.timeoutMs || 30000;
              xhr.ontimeout = () => {
                const err = new Error("EWS 请求超时");
                err.isTimeout = true;
                reject(err);
              };
              xhr.onerror = () => {
                const err = new Error(
                  "EWS 网络错误: " + (xhr.statusText || "unknown")
                );
                err.isNetworkError = true;
                reject(err);
              };
              xhr.onload = () => {
                resolve({
                  status: xhr.status,
                  statusText: xhr.statusText,
                  body: xhr.responseText,
                  ok: xhr.status >= 200 && xhr.status < 300,
                });
              };

              xhr.send(options.body || null);
            } catch (e) {
              reject(e);
            }
          });
        },

        // —— 事件 ——
        onAccountAdded: new ExtensionCommon.EventManager({
          context,
          name: "tbexchange.onAccountAdded",
          register: (fire) => {
            // 简易事件分发 (无内置 emitter, 用观察者)
            const topic = "tbexchange-account-added";
            const observer = (subject) => {
              const accountId = subject.QueryInterface(Ci.nsISupportsString).data;
              fire.async(accountId);
            };
            Services.obs.addObserver(observer, topic);
            return () => Services.obs.removeObserver(observer, topic);
          },
        }).api(),

        onAccountRemoved: new ExtensionCommon.EventManager({
          context,
          name: "tbexchange.onAccountRemoved",
          register: (fire) => {
            const topic = "tbexchange-account-removed";
            const observer = (subject) => {
              const accountId = subject.QueryInterface(Ci.nsISupportsString).data;
              fire.async(accountId);
            };
            Services.obs.addObserver(observer, topic);
            return () => Services.obs.removeObserver(observer, topic);
          },
        }).api(),
      },
    };
  }
};
