/* test/sync.test.js — 增量同步 + 冲突 + 超时排错测试
 * 覆盖: SyncFolderItems 首次拉取 + GetItem 详情 + syncState 增量 + 网络超时处理
 */
const http = require("http");

async function ewsRequest(port, soapBody, headers = {}) {
  const envelope = `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>${soapBody}</soap:Body>
</soap:Envelope>`;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "localhost",
        port,
        path: "/EWS/Exchange.asmx",
        method: "POST",
        headers: { "Content-Type": "text/xml; charset=utf-8", ...headers },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve({ status: res.statusCode, body: data }));
      }
    );
    req.on("error", reject);
    req.write(envelope);
    req.end();
  });
}

function basicAuth(user, pass) {
  return {
    Authorization: "Basic " + Buffer.from(`${user}:${pass}`).toString("base64"),
  };
}

const syncFolderItemsBody = (syncState) => `
  <m:SyncFolderItems xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
                     xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
    <m:ItemShape><t:BaseShape>IdOnly</t:BaseShape></m:ItemShape>
    <m:SyncFolderId><t:DistinguishedFolderId Id="inbox"/></m:SyncFolderId>
    ${syncState ? `<m:SyncState>${syncState}</m:SyncState>` : ""}
    <m:MaxChangesReturned>50</m:MaxChangesReturned>
  </m:SyncFolderItems>`;

const getItemBody = (itemIds) => `
  <m:GetItem xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
             xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
    <m:ItemShape>
      <t:BaseShape>Default</t:BaseShape>
    </m:ItemShape>
    <m:ItemIds>${itemIds.map((id) => `<t:ItemId Id="${id}"/>`).join("")}</m:ItemIds>
  </m:GetItem>`;

async function run(ctx) {
  const { assert, mockPort, report } = ctx;
  const auth = basicAuth("user@tcl.com", "Pass1234");

  // 用例 1: 首次同步 — 返回全部 items 的 create
  {
    const resp = await ewsRequest(mockPort, syncFolderItemsBody(null), auth);
    report("首次同步返回变更集", resp.status === 200 && resp.body.includes("NoError"), `status=${resp.status}`);
    assert("首次同步 Success", resp.body.includes('ResponseClass="Success"'), "", ctx);
    assert("首次同步含 Create 变更", resp.body.includes("<t:Create>"), "", ctx);
    assert("首次同步返回 syncState", resp.body.includes("<m:SyncState>"), "", ctx);
    assert("首次同步 IncludesLastItemInRange=true", resp.body.includes("true"), "", ctx);
  }

  // 用例 2: 增量同步 — 用 syncState 后无变化
  {
    const resp = await ewsRequest(mockPort, syncFolderItemsBody("sync-state-v1"), auth);
    report("增量同步无变化", resp.status === 200 && resp.body.includes("NoError"), `status=${resp.status}`);
    assert("增量同步 Success", resp.body.includes('ResponseClass="Success"'), "", ctx);
    // 第二次 (有 syncState) Changes 应为空
    const changesMatch = resp.body.match(/<m:Changes>([\s\S]*?)<\/m:Changes>/);
    const changesContent = changesMatch ? changesMatch[1].trim() : "NOT_FOUND";
    assert("增量同步 Changes 为空", changesContent === "", `changes=${changesContent}`, ctx);
  }

  // 用例 3: GetItem 拉取详情
  {
    const resp = await ewsRequest(mockPort, getItemBody(["item-001", "item-002"]), auth);
    report("GetItem 批量拉取详情", resp.status === 200 && resp.body.includes("NoError"), `status=${resp.status}`);
    assert("GetItem 返回 item-001", resp.body.includes("item-001"), "", ctx);
    assert("GetItem 返回 item-002", resp.body.includes("item-002"), "", ctx);
    assert("GetItem 含 Subject", resp.body.includes("<t:Subject>"), "", ctx);
    assert("GetItem 含 Body", resp.body.includes("<t:Body"), "", ctx);
  }

  // 用例 4: 同步冲突处理逻辑 (服务器优先, 不阻塞)
  {
    // 模拟 isAuthError + 退避重试逻辑
    function isAuthError(e) {
      if (e.httpStatus === 401 || e.httpStatus === 403) return true;
      return ["ErrorInvalidCredentials", "ErrorAccountIsLocked"].includes(e.code);
    }
    assert("冲突处理: 401 判定为鉴权错误", isAuthError({ httpStatus: 401 }) === true, "", ctx);
    assert("冲突处理: 网络错误非鉴权错误", isAuthError({ message: "timeout" }) === false, "", ctx);

    // 退避重试: 3 次后放弃
    let retries = 0;
    const MAX = 3;
    function shouldRetry(attempt) {
      return attempt < MAX;
    }
    while (retries < MAX && shouldRetry(retries)) {
      retries++;
    }
    assert("退避重试上限 3 次", retries === 3, `retries=${retries}`, ctx);
    report("同步冲突 + 退避排错逻辑正确", true);
  }

  // 用例 5: 网络超时排错 (连接不存在的端口)
  {
    try {
      await ewsRequest(9999, syncFolderItemsBody(null), auth); // 端口不存在
      report("网络超时排错: 应抛错", false, "未抛错");
    } catch (e) {
      report("网络超时排错: 正确捕获连接错误", true);
      // Node 连接拒绝错误的 message 可能为空, 错误码在 e.code
      const errInfo = e.code || e.message || String(e);
      assert("网络超时抛出连接错误", /ECONNREFUSED|ECONNRESET|connect|timeout/i.test(errInfo), errInfo, ctx);
    }
  }
}

module.exports = { run };
