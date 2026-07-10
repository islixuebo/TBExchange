/* background/background.js — service worker: 调度器 + 消息路由 + 账户状态机
 * 启动时注册账户类型, 监听账户增删, 维护每账户 SyncEngine。
 * 透传 SSL 证书校验控制与代理配置到 EWSClient。
 */

import { EWSClient } from "../ews/client.js";
import { BasicAuth } from "../ews/auth/basic.js";
import { SyncEngine } from "../sync/engine.js";
import { getCredential, setCredential } from "../storage/credentials.js";
import {
  getPrefs,
  getAccountConfig,
  setAccountConfig,
  removeAccountConfig,
} from "../storage/prefs.js";
import { clearAllSyncState } from "../sync/state.js";
import {
  clearAccountCache,
  searchMailLocal,
} from "../storage/cache.js";

// 账户 -> SyncEngine 映射
const engines = new Map();

/**
 * 创建 EWSClient (注入凭证 + SSL/代理配置)。
 */
async function createClient(accountId) {
  const config = await getAccountConfig(accountId);
  if (!config) throw new Error("账户配置不存在: " + accountId);

  const cred = await getCredential(accountId);
  if (!cred) throw new Error("凭证缺失, 请重新登录: " + accountId);

  const prefs = await getPrefs();
  const auth = new BasicAuth(cred);
  const client = new EWSClient({
    serverUrl: config.ewsUrl,
    auth,
    account: { email: config.email, displayName: config.displayName },
    allowUntrustedCert: prefs.allowUntrustedCert,
    proxy: prefs.proxy,
  });
  return client;
}

/**
 * 启动账户同步引擎。
 */
async function startEngine(accountId) {
  if (engines.has(accountId)) return;
  const client = await createClient(accountId);
  const prefs = await getPrefs();
  const engine = new SyncEngine({
    client,
    accountId,
    intervalMs: prefs.syncIntervalMs,
    onProgress: (info) => notifyProgress(accountId, info),
    onError: (err) => notifyError(accountId, err),
  });
  engines.set(accountId, engine);
  engine.start();
}

function stopEngine(accountId) {
  const engine = engines.get(accountId);
  if (engine) {
    engine.stop();
    engines.delete(accountId);
  }
}

function notifyProgress(accountId, info) {
  browser.notifications.create({
    type: "basic",
    title: "TBExchange",
    message: `同步中: ${info.folderId} (${info.phase})`,
  });
}

function notifyError(accountId, errInfo) {
  const e = errInfo.error;
  const msg = classifyError(e);
  browser.notifications.create({
    type: "basic",
    title: "TBExchange 同步失败",
    message: `[${accountId}] ${msg}`,
  });
  browser.storage.local.get("errorLog").then((data) => {
    const log = data.errorLog || [];
    log.push({
      time: new Date().toISOString(),
      accountId,
      folderId: errInfo.folderId,
      message: msg,
      code: e.code || e.httpStatus || "",
    });
    const trimmed = log.slice(-100);
    browser.storage.local.set({ errorLog: trimmed });
  });
}

/**
 * 错误分类 (友好提示)。
 */
function classifyError(e) {
  if (!e) return "未知错误";
  if (e.isTimeout) return "网络超时";
  if (e.isNetworkError) return "网络错误 (无法连接服务器)";
  if (e.httpStatus === 401) {
    if (e.code === "ErrorAccountIsLocked")
      return "账户已被锁定, 请联系管理员";
    return "用户名或密码错误";
  }
  if (e.httpStatus === 403) return "服务器拒绝访问 (IP 策略或权限不足)";
  if (e.code === "mfaRequired") return "需要二次验证 (MFA)";
  if (e.code === "ErrorAccessDenied") return "权限不足";
  if (e.code === "ErrorItemNotFound") return "邮件已不存在 (服务器已删除)";
  if (e.code === "ErrorDataSizeLimitExceeded")
    return "附件超出服务器大小限制, 请用 OWA/Outlook 下载";
  if (e.code === "ErrorServerBusy")
    return "服务器繁忙 (限流), 稍后自动重试";
  if (e.message && e.message.includes("certificate"))
    return "SSL 证书校验失败 (可在设置中开启允许自签证书, 有风险)";
  return e.message || "未知错误";
}

// —— 消息路由 (UI -> background) ——
browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      switch (msg.type) {
        case "autodiscover": {
          const { email, username, password } = msg;
          const prefs = await getPrefs();
          const auth = new BasicAuth({ username, password });
          const probeClient = new EWSClient({
            auth,
            account: { email },
            allowUntrustedCert: prefs.allowUntrustedCert,
            proxy: prefs.proxy,
          });
          const result = await probeClient.autodiscover(email);
          sendResponse({ ok: true, result });
          break;
        }
        case "createAccount": {
          const { email, ewsUrl, username, password, displayName } = msg;
          const accountId = await browser.tbexchange.createMailAccount({
            email,
            ewsUrl,
            displayName: displayName || email,
            authMethod: "basic",
          });
          await setAccountConfig(accountId, {
            email,
            ewsUrl,
            displayName: displayName || email,
            authMethod: "basic",
          });
          await setCredential(accountId, { username, password });
          await startEngine(accountId);
          sendResponse({ ok: true, accountId });
          break;
        }
        case "removeAccount": {
          const { accountId } = msg;
          stopEngine(accountId);
          await clearAllSyncState(accountId);
          await clearAccountCache(accountId);
          await removeAccountConfig(accountId);
          await browser.tbexchange.removeCredential(accountId);
          sendResponse({ ok: true });
          break;
        }
        case "syncNow": {
          const { accountId, folderId } = msg;
          const engine = engines.get(accountId);
          if (!engine) {
            sendResponse({ ok: false, error: "引擎未运行" });
            break;
          }
          await engine.syncFolder(folderId || "inbox");
          sendResponse({ ok: true });
          break;
        }
        case "getErrorLog": {
          const data = await browser.storage.local.get("errorLog");
          sendResponse({ ok: true, log: data.errorLog || [] });
          break;
        }
        // —— 新增: 邮件搜索 (本地优先, 远程兜底) ——
        case "searchMail": {
          const { accountId, folderId, query, remote } = msg;
          if (!query) {
            sendResponse({ ok: true, items: [] });
            break;
          }
          // 本地缓存优先 (离线可用, 快)
          const local = await searchMailLocal(accountId, folderId, query);
          if (local.length || !remote) {
            sendResponse({ ok: true, items: local, source: "local" });
            break;
          }
          // 本地无结果且允许远程 -> FindItem
          const client = engines.get(accountId)?.client;
          if (!client) {
            sendResponse({ ok: true, items: local, source: "local" });
            break;
          }
          const remoteResult = await client.findItems(
            folderId || "inbox",
            query,
            { fullText: true }
          );
          sendResponse({
            ok: true,
            items: remoteResult.items,
            source: "remote",
            totalItemsInView: remoteResult.totalItemsInView,
          });
          break;
        }
        // —— 新增: 拉取附件 ——
        case "getAttachments": {
          const { accountId, attachmentIds } = msg;
          const client = engines.get(accountId)?.client;
          if (!client) {
            sendResponse({ ok: false, error: "引擎未运行" });
            break;
          }
          const attachments = await client.getAttachments(attachmentIds);
          sendResponse({ ok: true, attachments });
          break;
        }
        // —— 新增: 回复/转发 ——
        case "replyMail": {
          const { accountId, itemId, body, replyAll } = msg;
          const client = engines.get(accountId)?.client;
          if (!client) {
            sendResponse({ ok: false, error: "引擎未运行" });
            break;
          }
          await client.replyToItem(itemId, body, replyAll !== false);
          sendResponse({ ok: true });
          break;
        }
        case "forwardMail": {
          const { accountId, itemId, body, toRecipients } = msg;
          const client = engines.get(accountId)?.client;
          if (!client) {
            sendResponse({ ok: false, error: "引擎未运行" });
            break;
          }
          await client.forwardItem(itemId, body, toRecipients);
          sendResponse({ ok: true });
          break;
        }
        default:
          sendResponse({ ok: false, error: "未知消息类型: " + msg.type });
      }
    } catch (e) {
      sendResponse({ ok: false, error: e.message });
    }
  })();
  return true; // 异步响应
});

// —— 启动: 恢复已有账户的同步引擎 ——
browser.runtime.onStartup.addListener(restoreEngines);
browser.runtime.onInstalled.addListener(restoreEngines);

async function restoreEngines() {
  const all = await browser.storage.local.get(null);
  for (const key of Object.keys(all)) {
    if (key.startsWith("account:")) {
      const accountId = key.slice("account:".length);
      try {
        await startEngine(accountId);
      } catch (e) {
        console.error(`[TBExchange] 恢复账户 ${accountId} 失败:`, e);
      }
    }
  }
}
