/* ews/soap.js — SOAP 信封构造 + DOMParser 解析 (自研, 无外部依赖)
 * 满足硬约束: 不依赖闭源库, 核心 EWS 解析/请求自主实现。
 * 使用浏览器内置 DOMParser 解析 XML 响应。
 */

const EWS_NAMESPACES = {
  t: "http://schemas.microsoft.com/exchange/services/2006/types",
  m: "http://schemas.microsoft.com/exchange/services/2006/messages",
  soap: "http://schemas.xmlsoap.org/soap/envelope/",
};

const SCHEMA_VERSION = "Exchange2016";

/**
 * 构造 SOAP 信封 (字符串模板, 不依赖外部 XML 库)。
 * @param {string} bodyInner - m: 命名空间下的请求体 XML
 * @returns {string} 完整 SOAP 信封
 */
function buildEnvelope(bodyInner) {
  return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="${EWS_NAMESPACES.soap}"
               xmlns:t="${EWS_NAMESPACES.t}"
               xmlns:m="${EWS_NAMESPACES.m}">
  <soap:Body>
    ${bodyInner}
  </soap:Body>
</soap:Envelope>`;
}

/**
 * 构造 RequestServerVersion 元素。
 */
function requestServerVersion() {
  return `<t:RequestServerVersion Version="${SCHEMA_VERSION}"/>`;
}

/**
 * 解析 XML 字符串为 Document (使用内置 DOMParser)。
 * @param {string} xml
 * @returns {Document}
 */
function parseXML(xml) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, "application/xml");
  // 检测解析错误
  const parseError = doc.querySelector("parsererror");
  if (parseError) {
    throw new Error("XML 解析失败: " + parseError.textContent.slice(0, 200));
  }
  return doc;
}

/**
 * 从 SOAP 响应中提取 EWS ResponseCode / ResponseClass。
 * @param {Document} doc
 * @returns {{ class: string, code: string, messageText?: string }}
 */
function extractResponseStatus(doc) {
  const respClass = doc.getElementsByTagName("m:ResponseClass")[0];
  const respCode = doc.getElementsByTagName("m:ResponseCode")[0];
  const msgText = doc.getElementsByTagName("m:MessageText")[0];
  const result = {
    class: respClass ? respClass.textContent : "Error",
    code: respCode ? respCode.textContent : "Unknown",
    messageText: msgText ? msgText.textContent : "",
  };
  return result;
}

/**
 * 提取 SOAP Fault (HTTP 层错误, 如 401/403 伴随的 Fault)。
 * @param {Document} doc
 * @returns {{ faultcode?: string, faultstring?: string }|null}
 */
function extractFault(doc) {
  const fault = doc.getElementsByTagName("soap:Fault")[0];
  if (!fault) return null;
  return {
    faultcode:
      fault.getElementsByTagName("faultcode")[0]?.textContent || "",
    faultstring:
      fault.getElementsByTagName("faultstring")[0]?.textContent || "",
  };
}

/**
 * 发送 SOAP 请求到 EWS 端点。
 * @param {object} opts
 * @param {string} opts.url - EWS 端点 (如 https://webmail.tcl.com/EWS/Exchange.asmx)
 * @param {object} opts.headers - 鉴权等头 (由 auth 模块提供)
 * @param {string} opts.body - SOAP 信封
 * @param {number} [opts.timeout=30000] - 超时 ms
 * @returns {Promise<Document>} 解析后的响应 XML
 */
async function sendSOAP({ url, headers, body, timeout = 30000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "text/xml; charset=utf-8",
        ...headers,
      },
      body,
      signal: controller.signal,
    });

    const text = await resp.text();
    const doc = parseXML(text);

    // HTTP 错误状态映射到结构化异常
    if (!resp.ok) {
      const fault = extractFault(doc);
      const err = new Error(
        `EWS HTTP ${resp.status}: ${
          fault ? fault.faultstring : text.slice(0, 200)
        }`
      );
      err.httpStatus = resp.status;
      err.fault = fault;
      err.doc = doc;
      throw err;
    }
    return doc;
  } finally {
    clearTimeout(timer);
  }
}

export {
  buildEnvelope,
  requestServerVersion,
  parseXML,
  extractResponseStatus,
  extractFault,
  sendSOAP,
  EWS_NAMESPACES,
  SCHEMA_VERSION,
};
