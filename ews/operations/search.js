/* ews/operations/search.js — 邮件搜索 (EWS FindItem)
 * 远程搜索: FindItem + Restriction + IndexedPageItemView。
 *
 * 关键限制 (基于微软官方文档):
 *   - FindItem 仅返回可流式属性前 512 字节, 不返回 Body 全文
 *   - From/Sender 只返回 Name, 不返回 EmailAddress
 *   - 列表后需 GetItem 拿完整详情
 *   - 全文搜索优先用 QueryString(AQS) 而非对 item:Body 用 Contains
 */

/**
 * FindItem: 搜索文件夹内邮件。
 * @param {object} client - EWSClient
 * @param {string} folderId - 文件夹 ID 或 distinguished 名称
 * @param {string} query - 搜索关键词 (匹配 Subject, 子串忽略大小写)
 * @param {object} [opts]
 * @param {number} [opts.maxResults=50] - 单页最大条数 (建议 50-1000)
 * @param {number} [opts.offset=0] - 分页偏移
 * @param {string} [opts.searchField="subject"] - 搜索字段: subject|from|body
 * @param {boolean} [opts.fullText=false] - true 用 QueryString(AQS) 全文搜索
 * @returns {Promise<{ items: Array, totalItemsInView: number, includesLastItemInRange: boolean }>}
 */
export async function findItems(client, folderId, query, opts = {}) {
  const {
    maxResults = 50,
    offset = 0,
    searchField = "subject",
    fullText = false,
  } = opts;

  const isDistinguished = [
    "inbox",
    "sentitems",
    "drafts",
    "deleteditems",
    "junkemail",
    "outbox",
  ].includes(String(folderId).toLowerCase());
  const idXml = isDistinguished
    ? `<t:DistinguishedFolderId Id="${folderId}"/>`
    : `<t:FolderId Id="${folderId}"/>`;

  // 构造 Restriction
  const restriction = buildRestriction(query, searchField, fullText);

  const bodyInner = `
    <m:FindItem Traversal="Shallow">
      <m:ItemShape>
        <t:BaseShape>IdOnly</t:BaseShape>
        <t:AdditionalProperties>
          <t:FieldURI FieldURI="item:Subject"/>
          <t:FieldURI FieldURI="item:DateTimeReceived"/>
          <t:FieldURI FieldURI="item:DateTimeSent"/>
          <t:FieldURI FieldURI="item:HasAttachments"/>
          <t:FieldURI FieldURI="item:Importance"/>
          <t:FieldURI FieldURI="message:From"/>
          <t:FieldURI FieldURI="message:Sender"/>
          <t:FieldURI FieldURI="message:IsRead"/>
          <t:FieldURI FieldURI="message:Size"/>
        </t:AdditionalProperties>
      </m:ItemShape>
      <m:IndexedPageItemView MaxEntriesReturned="${maxResults}" Offset="${offset}" BasePoint="Beginning"/>
      ${restriction}
      <m:SortOrder>
        <t:FieldOrder Order="Descending">
          <t:FieldURI FieldURI="item:DateTimeReceived"/>
        </t:FieldOrder>
      </m:SortOrder>
      <m:ParentFolderIds>${idXml}</m:ParentFolderIds>
    </m:FindItem>`;

  const doc = await client._send(bodyInner);
  const rootFolder = doc.getElementsByTagName("m:RootFolder")[0];

  const items = [];
  if (rootFolder) {
    const messages = rootFolder.getElementsByTagName("t:Message");
    for (let i = 0; i < messages.length; i++) {
      items.push(parseSearchResultItem(messages[i]));
    }
  }

  const totalItemsInView = parseInt(
    rootFolder?.getAttribute("TotalItemsInView") || "0",
    10
  );
  const includesLastItemInRange =
    rootFolder?.getAttribute("IncludesLastItemInRange") === "true";

  return { items, totalItemsInView, includesLastItemInRange };
}

/**
 * 构造 Restriction (搜索过滤)。
 * fullText=true 用 QueryString (AQS), 否则用 Contains 子串匹配。
 */
function buildRestriction(query, searchField, fullText) {
  if (!query) return "";

  if (fullText) {
    // AQS 全文搜索 (推荐, 走内容索引)
    return `<m:QueryString>${escapeXml(query)}</m:QueryString>`;
  }

  // Contains 子串匹配
  const fieldUri = {
    subject: "item:Subject",
    from: "message:From",
    body: "item:Body",
    sender: "message:Sender",
  }[searchField] || "item:Subject";

  return `<m:Restriction>
    <t:Contains ContainmentMode="Substring" ContainmentComparison="IgnoreCase">
      <t:FieldURI FieldURI="${fieldUri}"/>
      <t:Constant Value="${escapeXml(query)}"/>
    </t:Contains>
  </m:Restriction>`;
}

function parseSearchResultItem(node) {
  const getText = (tag) =>
    node.getElementsByTagName(tag)[0]?.textContent || "";
  const getAttr = (tag, attr) =>
    node.getElementsByTagName(tag)[0]?.getAttribute(attr) || "";

  // From 在 FindItem 中只返回 Name (不返回 EmailAddress)
  const fromNode = node.getElementsByTagName("t:From")[0];
  const fromName = fromNode
    ? fromNode.getElementsByTagName("t:Name")[0]?.textContent || ""
    : "";

  return {
    itemId: getAttr("t:ItemId", "Id"),
    subject: getText("t:Subject"),
    from: fromName, // FindItem 不返回邮箱地址, 需 GetItem
    dateReceived: getText("t:DateTimeReceived"),
    dateSent: getText("t:DateTimeSent"),
    hasAttachments: getText("t:HasAttachments") === "true",
    isRead: getText("t:IsRead") === "true",
    importance: getText("t:Importance"),
    size: parseInt(getText("t:Size") || "0", 10),
  };
}

function escapeXml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
