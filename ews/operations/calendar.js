/* ews/operations/calendar.js — 日历操作 (stub, Phase 3)
 * 接口定义: CreateItem(CalendarItem) / UpdateItem / FindItem / 会议邀请响应
 * 对接 Lightning provider, 真实实现留待 Phase 3。
 */

/**
 * 同步日历文件夹 (stub)。
 * @param {object} client
 * @param {string} folderId - calendar 文件夹 ID
 * @param {string} [syncState]
 * @returns {Promise<{ changes: Array, newSyncState: string }>}
 */
export async function syncCalendar(client, folderId, syncState) {
  throw new Error("日历同步尚未实现 (Phase 3). 接口: syncCalendar(client, folderId, syncState)");
}

/**
 * 创建日程 (stub)。
 * @param {object} client
 * @param {object} event - { subject, start, end, attendees, isAllDay, recurrence }
 */
export async function createCalendarItem(client, event) {
  throw new Error("创建日程尚未实现 (Phase 3). 接口: createCalendarItem(client, event)");
}

/**
 * 回复会议邀请 (stub)。
 * @param {object} client
 * @param {string} itemId - 会议邀请 itemId
 * @param {string} response - "Accept"|"Decline"|"Tentatively"
 */
export async function respondToMeeting(client, itemId, response) {
  throw new Error("会议邀请回复尚未实现 (Phase 3). 接口: respondToMeeting(client, itemId, response)");
}
