/* storage/cache.js — IndexedDB 邮件缓存
 * 邮件正文 Blob 友好, 支持离线浏览。
 * 缓存键: <accountId>/<folderId>/<itemId> 三级命名空间。
 */

const DB_NAME = "tbexchange-cache";
const DB_VERSION = 1;
const STORE_MAIL = "mail";

let _dbPromise = null;

function openDB() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_MAIL)) {
        const store = db.createObjectStore(STORE_MAIL, { keyPath: "key" });
        // 索引: 按账户+文件夹查, 按 accountId 查
        store.createIndex("byFolder", "folderKey", { unique: false });
        store.createIndex("byAccount", "accountId", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return _dbPromise;
}

function cacheKey(accountId, folderId, itemId) {
  return `${accountId}/${folderId}/${itemId}`;
}

/**
 * 写入/更新邮件缓存。
 * @param {string} accountId
 * @param {string} folderId
 * @param {object} item - 邮件对象 (含 itemId)
 */
export async function putMail(accountId, folderId, item) {
  const db = await openDB();
  const key = cacheKey(accountId, folderId, item.itemId);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_MAIL, "readwrite");
    const store = tx.objectStore(STORE_MAIL);
    store.put({
      key,
      folderKey: `${accountId}/${folderId}`,
      accountId,
      folderId,
      itemId: item.itemId,
      item,
      cachedAt: Date.now(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * 读取单封邮件。
 * @param {string} accountId
 * @param {string} folderId
 * @param {string} itemId
 * @returns {Promise<object|null>}
 */
export async function getMail(accountId, folderId, itemId) {
  const db = await openDB();
  const key = cacheKey(accountId, folderId, itemId);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_MAIL, "readonly");
    const req = tx.objectStore(STORE_MAIL).get(key);
    req.onsuccess = () => resolve(req.result ? req.result.item : null);
    req.onerror = () => reject(req.error);
  });
}

/**
 * 列出文件夹下所有缓存邮件 (离线浏览)。
 * @param {string} accountId
 * @param {string} folderId
 * @returns {Promise<Array>}
 */
export async function listMail(accountId, folderId) {
  const db = await openDB();
  const folderKey = `${accountId}/${folderId}`;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_MAIL, "readonly");
    const idx = tx.objectStore(STORE_MAIL).index("byFolder");
    const req = idx.getAll(IDBKeyRange.only(folderKey));
    req.onsuccess = () =>
      resolve(req.result.map((r) => ({ ...r.item, cachedAt: r.cachedAt })));
    req.onerror = () => reject(req.error);
  });
}

/**
 * 删除邮件缓存。
 */
export async function deleteMail(accountId, folderId, itemId) {
  const db = await openDB();
  const key = cacheKey(accountId, folderId, itemId);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_MAIL, "readwrite");
    tx.objectStore(STORE_MAIL).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * 清除账户所有缓存 (账户删除时)。
 */
export async function clearAccountCache(accountId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_MAIL, "readwrite");
    const idx = tx.objectStore(STORE_MAIL).index("byAccount");
    const req = idx.openCursor(IDBKeyRange.only(accountId));
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * 本地搜索缓存邮件 (离线搜索)。
 * 在 IndexedDB 内按 subject/from/body 子串匹配。
 * @param {string} accountId
 * @param {string} folderId - 限定文件夹 (可选, 传 null 搜全部文件夹)
 * @param {string} query - 搜索关键词
 * @param {object} [opts] - { limit }
 * @returns {Promise<Array>}
 */
export async function searchMailLocal(accountId, folderId, query, opts = {}) {
  const { limit = 100 } = opts;
  if (!query) return [];
  const lowerQuery = query.toLowerCase();

  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_MAIL, "readonly");
    const idx = tx.objectStore(STORE_MAIL).index("byAccount");
    const req = idx.openCursor(IDBKeyRange.only(accountId));
    const results = [];
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        const { folderId: fId, item } = cursor.value;
        // 文件夹过滤
        if (!folderId || fId === folderId) {
          // 子串匹配 subject/from/body
          const subject = (item.subject || "").toLowerCase();
          const fromEmail =
            (item.from && (item.from.email || "").toLowerCase()) || "";
          const fromName =
            (item.from && (item.from.name || "").toLowerCase()) || "";
          const body = (item.body || "").toLowerCase();
          if (
            subject.includes(lowerQuery) ||
            fromEmail.includes(lowerQuery) ||
            fromName.includes(lowerQuery) ||
            body.includes(lowerQuery)
          ) {
            results.push(item);
            if (results.length >= limit) {
              resolve(results);
              return;
            }
          }
        }
        cursor.continue();
      } else {
        resolve(results);
      }
    };
    req.onerror = () => reject(req.error);
  });
}
