/* ews/operations/tasks.js — 任务操作 (stub, Phase 3)
 * 接口定义: CreateItem(Task) / UpdateItem / 同步任务文件夹
 * 对接 TB 任务, 真实实现留待 Phase 3。
 */

/**
 * 同步任务文件夹 (stub)。
 * @param {object} client
 * @param {string} folderId - tasks 文件夹 ID
 * @param {string} [syncState]
 */
export async function syncTasks(client, folderId, syncState) {
  throw new Error("任务同步尚未实现 (Phase 3). 接口: syncTasks(client, folderId, syncState)");
}

/**
 * 创建任务 (stub)。
 * @param {object} client
 * @param {object} task - { subject, dueDate, status, importance }
 */
export async function createTask(client, task) {
  throw new Error("创建任务尚未实现 (Phase 3). 接口: createTask(client, task)");
}

/**
 * 更新任务状态 (stub)。
 * @param {object} client
 * @param {string} itemId
 * @param {object} updates - { status, percentComplete, dueDate }
 */
export async function updateTask(client, itemId, updates) {
  throw new Error("更新任务尚未实现 (Phase 3). 接口: updateTask(client, itemId, updates)");
}
