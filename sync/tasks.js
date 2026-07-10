/* sync/tasks.js — 任务同步 (stub, Phase 3) */
import { syncTasks } from "../ews/operations/tasks.js";

export async function syncTasksFolder(client, folderId, syncState) {
  return syncTasks(client, folderId, syncState);
}
