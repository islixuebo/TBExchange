/* ui/panels/error-log.js — 错误日志面板 */
document.addEventListener("DOMContentLoaded", load);

document.getElementById("refresh").addEventListener("click", load);
document.getElementById("clear").addEventListener("click", async () => {
  await browser.storage.local.set({ errorLog: [] });
  load();
});

async function load() {
  const resp = await browser.runtime.sendMessage({ type: "getErrorLog" });
  const log = resp.ok ? resp.log : [];
  const tbody = document.getElementById("logTable");
  tbody.innerHTML = "";
  if (!log.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center">暂无错误</td></tr>';
    return;
  }
  for (const entry of log.reverse()) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${entry.time}</td>
      <td>${entry.accountId}</td>
      <td>${entry.folderId || ""}</td>
      <td>${entry.code || ""}</td>
      <td>${entry.message}</td>
    `;
    tbody.appendChild(tr);
  }
}
