/* ews/auth/mfa.js — MFA 二次验证鉴权 (接口定义 + stub, 本次不实现)
 * 状态机: NEED_PRIMARY -> CHALLENGE_MFA -> AUTHENTICATED
 * 后续 Phase 4 实现企业 MFA (短信/验证器/推送) 流程。
 *
 * 设计接口:
 *   primaryAuth(password) -> challenge   // 主认证, 返回 MFA 挑战
 *   submitMfa(code) -> token             // 提交二次验证码
 *   getHeaders() -> { Authorization: ... }
 */

export class MfaAuth {
  /**
   * @param {object} config
   * @param {string} config.username
   * @param {string} config.mfaEndpoint
   */
  constructor(config) {
    this.config = config;
    this.state = "NEED_PRIMARY";
    this.sessionToken = null;
    this.challenge = null;
  }

  /**
   * 主认证 (stub)。
   * @param {string} password
   * @returns {Promise<object>} challenge { type: "sms"|"totp"|"push", target: string }
   */
  async primaryAuth(password) {
    throw new Error("MFA 主认证尚未实现 (Phase 4).");
  }

  /**
   * 提交 MFA 验证码 (stub)。
   * @param {string} code
   * @returns {Promise<string>} session_token
   */
  async submitMfa(code) {
    throw new Error("MFA 二次验证尚未实现 (Phase 4).");
  }

  getHeaders() {
    if (this.state !== "AUTHENTICATED" || !this.sessionToken) {
      throw new Error("MFA 未完成认证");
    }
    return { Authorization: `Bearer ${this.sessionToken}` };
  }

  static get method() {
    return "mfa";
  }
}
