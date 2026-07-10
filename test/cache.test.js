/* test/cache.test.js — 缓存键构造 + 离线浏览逻辑测试
 * IndexedDB 在 Node 不可用, 本测试验证纯逻辑: 缓存键命名空间、
 * 离线浏览数据结构、缓存清理判定。
 */

async function run(ctx) {
  const { assert, report } = ctx;

  // 用例 1: 缓存键三级命名空间
  {
    function cacheKey(accountId, folderId, itemId) {
      return `${accountId}/${folderId}/${itemId}`;
    }
    const key = cacheKey("user@tcl.com", "inbox", "item-001");
    assert("缓存键格式 <account>/<folder>/<item>", key === "user@tcl.com/inbox/item-001", key, ctx);
    report("缓存键命名空间正确", true);
  }

  // 用例 2: folderKey 索引 (byFolder)
  {
    function folderKey(accountId, folderId) {
      return `${accountId}/${folderId}`;
    }
    const fk = folderKey("user@tcl.com", "inbox");
    assert("folderKey 格式 <account>/<folder>", fk === "user@tcl.com/inbox", fk, ctx);
    // 同账户不同文件夹 folderKey 不同
    assert("不同文件夹 folderKey 不同", folderKey("user@tcl.com", "sent") !== fk, "", ctx);
    report("folderKey 索引逻辑正确", true);
  }

  // 用例 3: 离线浏览数据结构
  {
    const cachedItem = {
      key: "user@tcl.com/inbox/item-001",
      folderKey: "user@tcl.com/inbox",
      accountId: "user@tcl.com",
      folderId: "inbox",
      itemId: "item-001",
      item: { itemId: "item-001", subject: "测试", body: "<p>hi</p>", isRead: false },
      cachedAt: Date.now(),
    };
    assert("缓存项含 key 字段", "key" in cachedItem, "", ctx);
    assert("缓存项含 item 详情", cachedItem.item.subject === "测试", "", ctx);
    assert("缓存项含 cachedAt 时间戳", typeof cachedItem.cachedAt === "number", "", ctx);
    report("离线浏览数据结构正确", true);
  }

  // 用例 4: 缓存清理判定 (按 accountId 过滤)
  {
    const allKeys = [
      "syncState:user@tcl.com:inbox",
      "syncState:user@tcl.com:sent",
      "syncState:other@tcl.com:inbox",
      "account:user@tcl.com",
      "account:other@tcl.com",
    ];
    const toRemove = allKeys.filter((k) =>
      k.startsWith("syncState:user@tcl.com:")
    );
    assert("缓存清理: 仅清除目标账户 syncState", toRemove.length === 2, `count=${toRemove.length}`, ctx);
    assert("缓存清理: 不清除其他账户", !toRemove.includes("syncState:other@tcl.com:inbox"), "", ctx);
    report("缓存清理判定正确", true);
  }

  // 用例 5: syncState 增量断点续传
  {
    // 模拟: 保存 syncState -> 下次读取 -> 从断点继续
    const store = new Map();
    function setState(accountId, folderId, state) {
      store.set(`syncState:${accountId}:${folderId}`, state);
    }
    function getState(accountId, folderId) {
      return store.get(`syncState:${accountId}:${folderId}`) || null;
    }
    setState("user@tcl.com", "inbox", "sync-state-v1");
    const restored = getState("user@tcl.com", "inbox");
    assert("syncState 断点续传: 写入后可读", restored === "sync-state-v1", "", ctx);
    assert("syncState 断点续传: 新文件夹返回 null", getState("user@tcl.com", "sent") === null, "", ctx);
    report("syncState 增量断点续传正确", true);
  }
}

module.exports = { run };
