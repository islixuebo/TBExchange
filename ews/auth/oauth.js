/* ews/auth/oauth.js — OAuth2 鉴权 (接口定义 + stub, 本次不实现)
 * 状态机: NEED_AUTH -> HAS_CODE -> HAS_TOKEN -> EXPIRED -> REFRESHING
 * 后续 Phase 4 完整实现授权码流程 + token 刷新。
 *
 * 设计接口:
 *   authorize(interactive) -> token   // 触发授权码流程
 *   refreshToken() -> token           // 刷新 access_token
 *   getHeaders() -> { Authorization: "Bearer ..." }
 */

export class OAuth2Auth {
  /**
   * @param {object} config
   * @param {string} config.clientId
   * @param {string} config.clientSecret
   * @param {string[]} config.scopes
   * @param {string} config.tokenEndpoint
   * @param {string} config.authEndpoint
   * @param {string} config.redirectUri
   */
  constructor(config) {
    this.config = config;
    this.state = "NEED_AUTH";
    this.accessToken = null;
    this.refreshToken = null;
    this.expiresAt = 0;
  }

  /**
   * 触发授权码流程 (stub)。
   * @param {boolean} interactive - 是否弹窗交互
   * @returns {Promise<string>} access_token
   */
  async authorize(interactive = true) {
    throw new Error(
      "OAuth2 鉴权尚未实现 (Phase 4). 当前请使用 Basic Auth."
    );
  }

  /**
   * 刷新 token (stub)。
   * @returns {Promise<string>}
   */
  async refreshToken() {
    throw new Error("OAuth2 token 刷新尚未实现 (Phase 4).");
  }

  /**
   * 生成 Bearer 头 (stub)。
   */
  getHeaders() {
    if (!this.accessToken) {
      throw new Error("OAuth2 未授权, 请先调用 authorize()");
    }
    if (Date.now() >= this.expiresAt) {
      throw new Error("OAuth2 token 已过期, 请刷新");
    }
    return { Authorization: `Bearer ${this.accessToken}` };
  }

  static get method() {
    return "oauth2";
  }
}
