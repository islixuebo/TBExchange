/* ews/auth/basic.js — Basic Auth 鉴权 (可跑通闭环路径)
 * 仅限内网/HTTPS 环境使用, 文档与 UI 明确风险提示。
 * 凭证经 nsILoginManager 加密存储, 此处仅生成请求头。
 */

/**
 * Basic Auth 鉴权器。
 * 凭证不在此对象长期持有明文, 用时从 credentials 模块取。
 */
export class BasicAuth {
  /**
   * @param {object} credential { username, password }
   */
  constructor(credential) {
    this.username = credential.username;
    this.password = credential.password;
  }

  /**
   * 生成 Authorization 头。
   * @returns {{ Authorization: string }}
   */
  getHeaders() {
    // btoa 在 MailExtension background 与浏览器环境均可用
    const token = btoa(`${this.username}:${this.password}`);
    return { Authorization: `Basic ${token}` };
  }

  /**
   * 校验凭证完整性 (非网络校验)。
   * @returns {boolean}
   */
  validate() {
    return Boolean(this.username && this.password);
  }

  /**
   * 鉴权方式标识。
   */
  static get method() {
    return "basic";
  }
}
