/* ui/panels/sync-panel.js — 同步进度可视化 */
document.addEventListener("DOMContentLoaded", async () => {
  applyI18n();
  await refresh();
});

async function refresh() {
  const tbody = document.getElementById("syncTable");
  const all = await browser.storage.local.get(null);
  const accounts = Object.entries(all)
    .filter(([k]) => k.startsWith("account:"))
    .map(([k, v]) => ({ id: k.slice("account:".length), ...v }));

  tbody.innerHTML = "";
  for (const acc of accounts) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${acc.email}</td>
      <td>inbox</td>
      <td id="status-${acc.id}">—</td>
      <td>—</td>
      <td><button data-id="${acc.id}" class="syncBtn">立即同步</button></td>
    `;
    tbody.appendChild(tr);
  }

  document.querySelectorAll(".syncBtn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-id");
      document.getElementById("status-" + id).textContent = "同步中...";
      const resp = await browser.runtime.sendMessage({
        type: "syncNow",
        accountId: id,
        folderId: "inbox",
      });
      document.getElementById("status-" + id).textContent = resp.ok
        ? "完成"
        : "失败: " + resp.error;
    });
  });
}

function applyI18n() {
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    const msg = browser.i18n.getMessage(key);
    if (msg) el.textContent = msg;
  });
}
