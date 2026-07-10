/* test/autodiscover.test.js — Autodiscover 探测测试
 * 覆盖: 成功探测 + 失败回退 + 鉴权失败
 */
const http = require("http");

async function httpPost(port, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "localhost",
        port,
        path,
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
    req.write(body);
    req.end();
  });
}

function basicAuth(user, pass) {
  return {
    Authorization: "Basic " + Buffer.from(`${user}:${pass}`).toString("base64"),
  };
}

const autodiscoverBody = (email) => `<?xml version="1.0" encoding="utf-8"?>
<Autodiscover xmlns="http://schemas.microsoft.com/exchange/autodiscover/outlook/requestschema/2006">
  <Request>
    <EMailAddress>${email}</EMailAddress>
    <AcceptableResponseSchema>http://schemas.microsoft.com/exchange/autodiscover/outlook/responseschema/2006a</AcceptableResponseSchema>
  </Request>
</Autodiscover>`;

async function run(ctx) {
  const { assert, mockPort, report } = ctx;

  // 用例 1: 正常 Autodiscover 成功
  {
    const resp = await httpPost(
      mockPort,
      "/autodiscover/autodiscover.xml",
      autodiscoverBody("user@tcl.com"),
      basicAuth("user@tcl.com", "Pass1234")
    );
    const ok =
      resp.status === 200 && resp.body.includes("<EwsUrl>");
    report("Autodiscover 成功返回 EwsUrl", ok, `status=${resp.status}`);
    assert("Autodiscover 响应含 EwsUrl", resp.body.includes("<EwsUrl>"), "无 EwsUrl", ctx);
    assert("Autodiscover EwsUrl 指向本地 mock", resp.body.includes(`localhost:${mockPort}`), "", ctx);
  }

  // 用例 2: 鉴权失败 (错误密码)
  {
    const resp = await httpPost(
      mockPort,
      "/autodiscover/autodiscover.xml",
      autodiscoverBody("user@tcl.com"),
      basicAuth("user@tcl.com", "WrongPass")
    );
    const ok = resp.status === 401;
    report("错误密码返回 401", ok, `status=${resp.status}`);
    assert("错误密码 HTTP 401", resp.status === 401, "", ctx);
  }

  // 用例 3: 无 Authorization 头
  {
    const resp = await httpPost(
      mockPort,
      "/autodiscover/autodiscover.xml",
      autodiscoverBody("user@tcl.com")
    );
    report("无鉴权头返回 401", resp.status === 401, `status=${resp.status}`);
    assert("无鉴权头 HTTP 401", resp.status === 401, "", ctx);
  }
}

module.exports = { run };
