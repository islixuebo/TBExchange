/* ui/wizard/wizard.js — 账户配置向导逻辑
 * 测试连接 (Autodiscover) -> 创建账户 -> 启动同步
 */

document.addEventListener("DOMContentLoaded", () => {
  applyI18n();
  const form = document.getElementById("accountForm");
  const testBtn = document.getElementById("testBtn");
  const status = document.getElementById("status");

  // 测试连接: Autodiscover 探测
  testBtn.addEventListener("click", async () => {
    const email = document.getElementById("email").value.trim();
    const username = document.getElementById("username").value.trim();
    const password = document.getElementById("password").value;
    if (!email || !username || !password) {
      setStatus("error", "请填写邮箱、用户名、密码");
      return;
    }
    setStatus("info", "正在探测 EWS 服务地址...");
    const resp = await browser.runtime.sendMessage({
      type: "autodiscover",
      email,
      username,
      password,
    });
    if (resp.ok) {
      // 自动填入探测到的 EWS URL
      document.getElementById("ewsUrl").value = resp.result.ewsUrl;
      setStatus("success", "连接成功, EWS: " + resp.result.ewsUrl);
    } else {
      setStatus("error", "探测失败: " + resp.error + " (可手动填写 EWS 地址)");
    }
  });

  // 创建账户
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("email").value.trim();
    const username = document.getElementById("username").value.trim();
    const password = document.getElementById("password").value;
    const ewsUrl = document.getElementById("ewsUrl").value.trim();
    const displayName = document.getElementById("displayName").value.trim();

    if (!email || !username || !password || !ewsUrl) {
      setStatus("error", "请填写邮箱、用户名、密码、EWS 地址");
      return;
    }
    setStatus("info", "正在创建账户并启动同步...");
    const resp = await browser.runtime.sendMessage({
      type: "createAccount",
      email,
      username,
      password,
      ewsUrl,
      displayName,
    });
    if (resp.ok) {
      setStatus("success", "账户创建成功, 同步已启动");
    } else {
      setStatus("error", "创建失败: " + resp.error);
    }
  });

  function setStatus(type, msg) {
    status.textContent = msg;
    status.className = "status " + type;
  }
});

function applyI18n() {
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    const msg = browser.i18n.getMessage(key);
    if (msg) el.textContent = msg;
  });
}
