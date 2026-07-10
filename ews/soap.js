/* ews/soap.js — SOAP 信封构造 + DOMParser 解析 + 特权 fetch 传输
 * 自研, 无外部依赖。满足硬约束: 不依赖闭源库, 核心 EWS 解析/请求自主实现。
 *
 * 网络层加固 (生产级):
 *   - 优先用 Experiment browser.tbexchange.fetchEWS (支持 SSL 自签证书 + 代理, 经 XMLHttpRequest 特权通道)
 *   - 测试环境 (Node) 无 browser API 时 fallback 到全局 fetch
 *   - 超时控制、证书错误不静默跳过 (除非用户显式 allowUntrustedCert)
 */

const EWS_NAMESPACES = {
  t: "http://schemas.microsoft.com/exchange/services/2006/types",
  m: "http://schemas.microsoft.com/exchange/services/2006/messages",
  soap: "http://schemas.xmlsoap.org/soap/envelope/",
};

const SCHEMA_VERSION = "Exchange2016";

/**
 * 构造 SOAP 信封 (字符串模板, 不依赖外部 XML 库)。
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

function requestServerVersion() {
  return `<t:RequestServerVersion Version="${SCHEMA_VERSION}"/>`;
}

/**
 * 解析 XML 字符串为 Document (使用内置 DOMParser)。
 * Node 环境无 DOMParser, 用兜底正则提取 (测试用)。
 */
function parseXML(xml) {
  if (typeof DOMParser !== "undefined") {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, "application/xml");
    const parseError = doc.querySelector("parsererror");
    if (parseError) {
      throw new Error("XML 解析失败: " + parseError.textContent.slice(0, 200));
    }
    return doc;
  }
  // Node 测试环境兜底: 返回带 getElementsByTagName 的伪 Document
  return createPseudoDoc(xml);
}

/**
 * Node 环境伪 Document (仅测试用, 实现 getElementsByTagName/textContent)。
 */
function createPseudoDoc(xml) {
  return {
    _xml: xml,
    getElementsByTagName(tag) {
      // 处理带命名空间前缀的 tag (如 t:Subject) 和无前缀
      // \b 防止 t:Content 误匹配 t:ContentType (前缀碰撞)
      const cleanTag = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`<${cleanTag}\\b[^>]*>([\\s\\S]*?)</${cleanTag}>`, "g");
      const nodes = [];
      let m;
      while ((m = re.exec(xml)) !== null) {
        nodes.push({
          textContent: m[1].trim(),
          getAttribute(attr) {
            const tagRe = new RegExp(`<${cleanTag}[^>]*\\s${attr}="([^"]*)"`);
            const tm = tagRe.exec(xml);
            return tm ? tm[1] : "";
          },
        });
      }
      return nodes;
    },
    querySelector() {
      return null;
    },
  };
}

/**
 * 从 SOAP 响应中提取 EWS ResponseCode / ResponseClass。
 */
function extractResponseStatus(doc) {
  const respClass = doc.getElementsByTagName("m:ResponseClass")[0];
  const respCode = doc.getElementsByTagName("m:ResponseCode")[0];
  const msgText = doc.getElementsByTagName("m:MessageText")[0];
  return {
    class: respClass ? respClass.textContent : "Error",
    code: respCode ? respCode.textContent : "Unknown",
    messageText: msgText ? msgText.textContent : "",
  };
}

/**
 * 提取 SOAP Fault。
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
 * 优先用 Experiment fetchEWS (特权, SSL/代理), fallback 到普通 fetch。
 *
 * @param {object} opts
 * @param {string} opts.url
 * @param {object} opts.headers - 鉴权等头
 * @param {string} opts.body - SOAP 信封
 * @param {number} [opts.timeout=30000]
 * @param {boolean} [opts.allowUntrustedCert=false] - 是否允许自签证书 (有风险提示)
 * @param {object} [opts.proxy] - 代理配置
 * @returns {Promise<Document>} 解析后的响应 XML
 */
async function sendSOAP({
  url,
  headers,
  body,
  timeout = 30000,
  allowUntrustedCert = false,
  proxy,
}) {
  const reqHeaders = {
    "Content-Type": "text/xml; charset=utf-8",
    ...headers,
  };

  let respText, respStatus;

  // 优先用 Experiment 特权 fetch (TB 运行时)
  if (typeof browser !== "undefined" && browser.tbexchange && browser.tbexchange.fetchEWS) {
    const resp = await browser.tbexchange.fetchEWS({
      url,
      method: "POST",
      headers: reqHeaders,
      body,
      timeoutMs: timeout,
      allowUntrustedCert,
      proxy,
    });
    respText = resp.body;
    respStatus = resp.status;
  } else {
    // 测试环境 (Node) 用全局 fetch
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const resp = await fetch(url, {
        method: "POST",
        headers: reqHeaders,
        body,
        signal: controller.signal,
      });
      respText = await resp.text();
      respStatus = resp.status;
    } finally {
      clearTimeout(timer);
    }
  }

  const doc = parseXML(respText);

  // HTTP 错误状态映射到结构化异常
  if (respStatus < 200 || respStatus >= 300) {
    const fault = extractFault(doc);
    const err = new Error(
      `EWS HTTP ${respStatus}: ${
        fault ? fault.faultstring : respText.slice(0, 200)
      }`
    );
    err.httpStatus = respStatus;
    err.fault = fault;
    err.doc = doc;
    throw err;
  }
  return doc;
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
