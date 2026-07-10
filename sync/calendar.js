/* sync/calendar.js — 日历同步 (stub, Phase 3) */
import { syncCalendar } from "../ews/operations/calendar.js";

export async function syncCalendarFolder(client, folderId, syncState) {
  return syncCalendar(client, folderId, syncState);
}
