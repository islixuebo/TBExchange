/* ews/client.js — EWSClient: 高层操作编排
 * 聚合 Autodiscover + 各 operations, 提供统一 EWS 客户端入口。
 * 骨架闭环: autodiscover -> getFolder -> syncFolderItems -> getItem。
 */

import { autodiscover } from "./autodiscover.js";
import { sendSOAP, buildEnvelope, requestServerVersion, extractResponseStatus } from "./soap.js";
import { getFolder, syncFolderHierarchy } from "./operations/folders.js";
import { syncFolderItems, getItem } from "./operations/items.js";
import { sendItem, markItem, deleteItem } from "./operations/mail.js";

/**
 * EWS 客户端。
 */
export class EWSClient {
  /**
   * @param {object} opts
   * @param {string} [opts.serverUrl] - 已知 EWS URL (跳过 Autodiscover)
   * @param {object} opts.auth - 鉴权器实例 (BasicAuth/OAuth2Auth/MfaAuth)
   * @param {object} opts.account - 账户元信息 { email, displayName }
   */
  constructor({ serverUrl, auth, account }) {
    this.serverUrl = serverUrl || null;
    this.auth = auth;
    this.account = account;
  }

  /**
   * Autodiscover 探测 EWS 端点。
   * @param {string} [email] - 默认用 account.email
   * @returns {Promise<{ ewsUrl: string, displayName?: string }>}
   */
  async autodiscover(email = this.account.email) {
    const result = await autodiscover({
      email,
      headers: this.auth.getHeaders(),
    });
    this.serverUrl = result.ewsUrl;
    return result;
  }

  /**
   * 内部: 发送 EWS SOAP 请求。
   * @param {string} bodyInner - m: 命名空间下的请求体
   * @returns {Promise<Document>}
   */
  async _send(bodyInner) {
    if (!this.serverUrl) {
      throw new Error("EWS serverUrl 未设置, 请先 autodiscover 或手动指定");
    }
    const body = buildEnvelope(`${requestServerVersion()}${bodyInner}`);
    const doc = await sendSOAP({
      url: this.serverUrl,
      headers: this.auth.getHeaders(),
      body,
    });
    // 校验 EWS 层响应
    const status = extractResponseStatus(doc);
    if (status.class !== "Success") {
      const err = new Error(
        `EWS 错误 [${status.code}]: ${status.messageText}`
      );
      err.code = status.code;
      err.ewsMessage = status.messageText;
      throw err;
    }
    return doc;
  }

  // —— 邮件操作 (本次实现) ——
  getFolder(folderId) {
    return getFolder(this, folderId);
  }

  syncFolderHierarchy(folderId, syncState) {
    return syncFolderHierarchy(this, folderId, syncState);
  }

  syncFolderItems(folderId, syncState) {
    return syncFolderItems(this, folderId, syncState);
  }

  getItem(itemIds) {
    return getItem(this, itemIds);
  }

  sendItem(item) {
    return sendItem(this, item);
  }

  markItem(itemId, isRead, isFlagged) {
    return markItem(this, itemId, isRead, isFlagged);
  }

  deleteItem(itemId, deleteType = "MoveToDeletedItems") {
    return deleteItem(this, itemId, deleteType);
  }

  // —— stubs (接口定义, 本次不实现, Phase 2-4) ——
  syncContacts(folderId, syncState) {
    return Promise.reject(
      new Error("联系人同步尚未实现 (Phase 2). 接口已定义, 见 ews/operations/contacts.js")
    );
  }

  syncCalendar(folderId, syncState) {
    return Promise.reject(
      new Error("日历同步尚未实现 (Phase 3). 接口已定义, 见 ews/operations/calendar.js")
    );
  }

  syncTasks(folderId, syncState) {
    return Promise.reject(
      new Error("任务同步尚未实现 (Phase 3). 接口已定义, 见 ews/operations/tasks.js")
    );
  }

  resolveGAL(query) {
    return Promise.reject(
      new Error("GAL 解析尚未实现 (Phase 2). 接口已定义, 见 ews/operations/gal.js")
    );
  }
}
