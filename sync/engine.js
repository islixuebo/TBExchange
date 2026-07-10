/* sync/engine.js — 同步引擎: 调度 + 增量 + 冲突处理 + 退避
 * 编排各业务模块 (mail/contacts/calendar/tasks) 的同步周期。
 */

import { syncMail } from "./mail.js";
import { getSyncState, setSyncState, clearAllSyncState } from "./state.js";

const DEFAULT_INTERVAL_MS = 5 * 60 * 1000; // 5 分钟
const MAX_RETRY = 3;

/**
 * 同步引擎。
 */
export class SyncEngine {
  /**
   * @param {object} opts
   * @param {object} opts.client - EWSClient 实例
   * @param {string} opts.accountId
   * @param {number} [opts.intervalMs] - 同步周期
   * @param {function} [opts.onProgress] - 进度回调
   * @param {function} [opts.onError] - 错误回调
   */
  constructor({
    client,
    accountId,
    intervalMs = DEFAULT_INTERVAL_MS,
    onProgress,
    onError,
  }) {
    this.client = client;
    this.accountId = accountId;
    this.intervalMs = intervalMs;
    this.onProgress = onProgress || (() => {});
    this.onError = onError || (() => {});
    this._timer = null;
    this._running = false;
  }

  /**
   * 同步邮件文件夹。
   * @param {string} folderId - 默认 inbox
   */
  async syncFolder(folderId = "inbox") {
    if (this._running) return;
    this._running = true;
    this.onProgress({ folderId, phase: "start" });

    try {
      const syncState = await getSyncState(this.accountId, folderId);
      const result = await this._retry(() =>
        syncMail(this.client, folderId, syncState)
      );
      await setSyncState(this.accountId, folderId, result.newSyncState);
      this.onProgress({
        folderId,
        phase: "done",
        changes: result.changes.length,
      });
      return result;
    } catch (e) {
      // 鉴权类错误: 清 syncState 下次全量重试
      if (isAuthError(e)) {
        await clearAllSyncState(this.accountId);
      }
      this.onError({ folderId, error: e });
      throw e;
    } finally {
      this._running = false;
    }
  }

  /**
   * 带指数退避的重试。
   */
  async _retry(fn, attempt = 0) {
    try {
      return await fn();
    } catch (e) {
      // 鉴权错误不重试, 直接抛
      if (isAuthError(e) || attempt >= MAX_RETRY) throw e;
      const delay = Math.pow(2, attempt) * 1000; // 1s, 2s, 4s
      await new Promise((r) => setTimeout(r, delay));
      return this._retry(fn, attempt + 1);
    }
  }

  /**
   * 启动自动同步调度。
   */
  start() {
    if (this._timer) return;
    const tick = async () => {
      try {
        await this.syncFolder("inbox");
      } catch (e) {
        // 错误已由 onError 处理
      }
      this._timer = setTimeout(tick, this.intervalMs);
    };
    tick();
  }

  /**
   * 停止调度。
   */
  stop() {
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
  }

  /**
   * 更新同步周期。
   */
  setInterval(ms) {
    this.intervalMs = ms;
    if (this._timer) {
      this.stop();
      this.start();
    }
  }
}

/**
 * 判断是否鉴权类错误 (不重试, 清 syncState)。
 */
function isAuthError(e) {
  if (!e) return false;
  if (e.httpStatus === 401 || e.httpStatus === 403) return true;
  const code = e.code || "";
  return [
    "ErrorInvalidCredentials",
    "ErrorAccountIsLocked",
    "ErrorAccessDenied",
  ].includes(code);
}
