/* ews/operations/contacts.js — 联系人操作 (stub, Phase 2)
 * 接口定义: GetContact / CreateItem(Contact) / UpdateItem / ResolveNames(GAL)
 * 真实实现留待 Phase 2。
 */

/**
 * 同步联系人文件夹 (stub)。
 * @param {object} client
 * @param {string} folderId - contacts 文件夹 ID
 * @param {string} [syncState]
 * @returns {Promise<{ changes: Array, newSyncState: string }>}
 */
export async function syncContacts(client, folderId, syncState) {
  throw new Error("联系人同步尚未实现 (Phase 2). 接口: syncContacts(client, folderId, syncState)");
}

/**
 * 创建联系人 (stub)。
 * @param {object} client
 * @param {object} contact
 */
export async function createContact(client, contact) {
  throw new Error("创建联系人尚未实现 (Phase 2). 接口: createContact(client, contact)");
}

/**
 * 更新联系人 (stub)。
 */
export async function updateContact(client, itemId, updates) {
  throw new Error("更新联系人尚未实现 (Phase 2). 接口: updateContact(client, itemId, updates)");
}

/**
 * 删除联系人 (stub)。
 */
export async function deleteContact(client, itemId) {
  throw new Error("删除联系人尚未实现 (Phase 2). 接口: deleteContact(client, itemId)");
}
