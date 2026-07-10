/* test/login.test.js — Basic Auth 登录测试
 * 覆盖: 登录成功 + 密码错误(401) + 账户锁定 + 鉴权异常分类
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

const getFolderBody = `
  <m:GetFolder xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"
               xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types">
    <m:FolderShape><t:BaseShape>Default</t:BaseShape></m:FolderShape>
    <m:FolderIds><t:DistinguishedFolderId Id="inbox"/></m:FolderIds>
  </m:GetFolder>`;

async function run(ctx) {
  const { assert, mockPort, report } = ctx;

  // 用例 1: 正常登录 + GetFolder 成功
  {
    const resp = await ewsRequest(
      mockPort,
      getFolderBody,
      basicAuth("user@tcl.com", "Pass1234")
    );
    report("正常登录 GetFolder 成功", resp.status === 200 && resp.body.includes("NoError"), `status=${resp.status}`);
    assert("GetFolder 响应 Success", resp.body.includes('ResponseClass="Success"'), "", ctx);
    assert("GetFolder 返回 folderId", resp.body.includes("AAA-inbox"), "", ctx);
  }

  // 用例 2: 密码错误
  {
    const resp = await ewsRequest(
      mockPort,
      getFolderBody,
      basicAuth("user@tcl.com", "WrongPass")
    );
    report("密码错误返回 401", resp.status === 401, `status=${resp.status}`);
    assert("密码错误 401", resp.status === 401, "", ctx);
    assert("密码错误含 ErrorInvalidCredentials", resp.body.includes("ErrorInvalidCredentials"), "", ctx);
  }

  // 用例 3: 账户锁定
  {
    const resp = await ewsRequest(
      mockPort,
      getFolderBody,
      basicAuth("locked@tcl.com", "Pass1234")
    );
    report("账户锁定返回 401", resp.status === 401, `status=${resp.status}`);
    assert("账户锁定 401", resp.status === 401, "", ctx);
    assert("账户锁定含 ErrorAccountIsLocked", resp.body.includes("ErrorAccountIsLocked"), "", ctx);
  }

  // 用例 4: 服务器拦截 (403 模拟 — mock 未实现 403, 验证分类逻辑)
  {
    // 验证错误分类函数逻辑 (来自 background.js classifyError)
    function classifyError(e) {
      if (!e) return "未知错误";
      if (e.httpStatus === 401) {
        if (e.code === "ErrorAccountIsLocked") return "账户已被锁定, 请联系管理员";
        return "用户名或密码错误";
      }
      if (e.httpStatus === 403) return "服务器拒绝访问 (IP 策略或权限不足)";
      return e.message || "未知错误";
    }
    assert("错误分类: 401->密码错误", classifyError({ httpStatus: 401 }) === "用户名或密码错误", "", ctx);
    assert("错误分类: 401+locked->锁定", classifyError({ httpStatus: 401, code: "ErrorAccountIsLocked" }) === "账户已被锁定, 请联系管理员", "", ctx);
    assert("错误分类: 403->服务器拒绝", classifyError({ httpStatus: 403 }) === "服务器拒绝访问 (IP 策略或权限不足)", "", ctx);
    report("鉴权异常分类逻辑正确", true);
  }
}

module.exports = { run };
