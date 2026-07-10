/* ui/options.js — 选项页逻辑 */
document.addEventListener("DOMContentLoaded", async () => {
  applyI18n();
  // 加载同步周期
  const data = await browser.storage.local.get("tbexchange:prefs");
  const prefs = data["tbexchange:prefs"] || {};
  if (prefs.syncIntervalMs) {
    document.getElementById("syncInterval").value =
      Math.round(prefs.syncIntervalMs / 60000);
  }

  // 保存同步周期
  document.getElementById("syncInterval").addEventListener("change", async (e) => {
    const minutes = parseInt(e.target.value, 10);
    if (minutes < 5 || minutes > 1440) {
      alert("同步周期需在 5~1440 分钟之间");
      return;
    }
    await browser.storage.local.set({
      "tbexchange:prefs": { ...prefs, syncIntervalMs: minutes * 60000 },
    });
  });

  document.getElementById("openWizard").addEventListener("click", () => {
    browser.tabs.create({ url: "wizard/wizard.html" });
  });
  document.getElementById("openSyncPanel").addEventListener("click", () => {
    browser.tabs.create({ url: "panels/sync-panel.html" });
  });
  document.getElementById("openErrorLog").addEventListener("click", () => {
    browser.tabs.create({ url: "panels/error-log.html" });
  });
});

function applyI18n() {
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    const msg = browser.i18n.getMessage(key);
    if (msg) el.textContent = msg;
  });
}
