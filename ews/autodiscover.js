/* ews/autodiscover.js — EWS Autodiscover 自动发现
 * 按邮箱地址探测企业 EWS 端点, 失败回退手动填写。
 *
 * 探测顺序 (对标 Owl/Outlook):
 *   1. https://<domain>/autodiscover/autodiscover.xml
 *   2. https://autodiscover.<domain>/autodiscover/autodiscover.xml
 *   3. (可选) SRV 记录重定向 — 本骨架暂不实现
 *
 * 网络层: 优先 Experiment fetchEWS (SSL/代理), fallback fetch。
 */

import { parseXML } from "./soap.js";

function escapeXml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * 构造 Autodiscover 请求体。
 */
function buildAutodiscoverBody(email) {
  return `<?xml version="1.0" encoding="utf-8"?>
<Autodiscover xmlns="http://schemas.microsoft.com/exchange/autodiscover/outlook/requestschema/2006">
  <Request>
    <EMailAddress>${escapeXml(email)}</EMailAddress>
    <AcceptableResponseSchema>http://schemas.microsoft.com/exchange/autodiscover/outlook/responseschema/2006a</AcceptableResponseSchema>
  </Request>
</Autodiscover>`;
}

/**
 * 从 Autodiscover 响应解析 EWS URL。
 */
function parseAutodiscoverResponse(doc) {
  const ewsUrlNodes = doc.getElementsByTagName("EwsUrl");
  if (!ewsUrlNodes.length) {
    throw new Error("Autodiscover 响应未包含 EwsUrl");
  }
  const ewsUrl = ewsUrlNodes[0].textContent.trim();
  const displayNameNodes = doc.getElementsByTagName("DisplayName");
  const displayName = displayNameNodes.length
    ? displayNameNodes[0].textContent
    : undefined;
  return { ewsUrl, displayName };
}

/**
 * 生成候选 Autodiscover URL 列表。
 */
function candidateUrls(email) {
  const domain = email.split("@")[1];
  if (!domain) throw new Error("邮箱格式无效: " + email);
  return [
    `https://${domain}/autodiscover/autodiscover.xml`,
    `https://autodiscover.${domain}/autodiscover/autodiscover.xml`,
  ];
}

/**
 * 单次 HTTP POST (优先特权 fetchEWS, fallback fetch)。
 */
async function httpPost(url, headers, body, timeout, allowUntrustedCert, proxy) {
  if (typeof browser !== "undefined" && browser.tbexchange && browser.tbexchange.fetchEWS) {
    return browser.tbexchange.fetchEWS({
      url,
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8", ...headers },
      body,
      timeoutMs: timeout,
      allowUntrustedCert,
      proxy,
    });
  }
  // Node 测试环境
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8", ...headers },
      body,
      signal: controller.signal,
    });
    const text = await resp.text();
    return { status: resp.status, body: text, ok: resp.ok, statusText: resp.statusText };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 执行 Autodiscover 探测。
 * @param {object} opts
 * @param {string} opts.email
 * @param {object} opts.headers - 鉴权头
 * @param {number} [opts.timeout=15000]
 * @param {boolean} [opts.allowUntrustedCert=false]
 * @param {object} [opts.proxy]
 * @returns {Promise<{ ewsUrl: string, displayName?: string }>}
 */
export async function autodiscover({
  email,
  headers,
  timeout = 15000,
  allowUntrustedCert = false,
  proxy,
}) {
  const candidates = candidateUrls(email);
  const errors = [];
  for (const url of candidates) {
    try {
      const body = buildAutodiscoverBody(email);
      const resp = await httpPost(url, headers, body, timeout, allowUntrustedCert, proxy);
      if (!resp.ok) {
        errors.push(`${url} -> HTTP ${resp.status}`);
        continue;
      }
      const doc = parseXML(resp.body);
      const result = parseAutodiscoverResponse(doc);
      return result;
    } catch (e) {
      errors.push(`${url} -> ${e.message}`);
    }
  }
  const err = new Error(
    "Autodiscover 全部候选地址探测失败: " + errors.join("; ")
  );
  err.candidates = candidates;
  err.subErrors = errors;
  throw err;
}

export { buildAutodiscoverBody, parseAutodiscoverResponse, candidateUrls };
