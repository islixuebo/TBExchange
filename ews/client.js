/* ews/client.js — EWSClient: 高层操作编排
 * 聚合 Autodiscover + 各 operations, 提供统一 EWS 客户端入口。
 * 透传 SSL 证书校验控制与代理配置 (生产级网络层)。
 */

import { autodiscover } from "./autodiscover.js";
import { sendSOAP, buildEnvelope, requestServerVersion, extractResponseStatus } from "./soap.js";
import { getFolder, syncFolderHierarchy } from "./operations/folders.js";
import { syncFolderItems, getItem } from "./operations/items.js";
import { sendItem, markItem, deleteItem, replyToItem, forwardItem } from "./operations/mail.js";
import { getAttachments } from "./operations/attachments.js";
import { findItems } from "./operations/search.js";

/**
 * EWS 客户端。
 */
export class EWSClient {
  /**
   * @param {object} opts
   * @param {string} [opts.serverUrl] - 已知 EWS URL (跳过 Autodiscover)
   * @param {object} opts.auth - 鉴权器实例 (BasicAuth/OAuth2Auth/MfaAuth)
   * @param {object} opts.account - 账户元信息 { email, displayName }
   * @param {boolean} [opts.allowUntrustedCert=false] - 是否允许自签证书
   * @param {object} [opts.proxy] - 代理配置 { type, host, port, username, password }
   */
  constructor({ serverUrl, auth, account, allowUntrustedCert = false, proxy }) {
    this.serverUrl = serverUrl || null;
    this.auth = auth;
    this.account = account;
    this.allowUntrustedCert = allowUntrustedCert;
    this.proxy = proxy;
  }

  /**
   * Autodiscover 探测 EWS 端点。
   */
  async autodiscover(email = this.account.email) {
    const result = await autodiscover({
      email,
      headers: this.auth.getHeaders(),
      allowUntrustedCert: this.allowUntrustedCert,
      proxy: this.proxy,
    });
    this.serverUrl = result.ewsUrl;
    return result;
  }

  /**
   * 内部: 发送 EWS SOAP 请求 (透传 SSL/代理)。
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
      allowUntrustedCert: this.allowUntrustedCert,
      proxy: this.proxy,
    });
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

  // —— 邮件操作 ——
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

  replyToItem(itemId, body, replyAll = true) {
    return replyToItem(this, itemId, body, replyAll);
  }

  forwardItem(itemId, body, toRecipients) {
    return forwardItem(this, itemId, body, toRecipients);
  }

  // —— 附件 (生产实现) ——
  getAttachments(attachmentIds) {
    return getAttachments(this, attachmentIds);
  }

  // —— 邮件搜索 (远程 FindItem) ——
  findItems(folderId, query, options) {
    return findItems(this, folderId, query, options);
  }

  // —— stubs (Phase 2-4) ——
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
