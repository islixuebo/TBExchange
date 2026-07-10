/* sync/contacts.js — 联系人同步 (stub, Phase 2) */
import { syncContacts } from "../ews/operations/contacts.js";

export async function syncContactsFolder(client, folderId, syncState) {
  return syncContacts(client, folderId, syncState);
}
