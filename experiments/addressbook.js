/* experiments/addressbook.jsm — 通讯录目录注册 (本次 stub)
 * 后续阶段对接 nsIAbManager 注册 EWS 通讯录目录 (个人 + GAL)。
 */
"use strict";

const EXPORTED_SYMBOLS = ["registerAddressBook"];

var { Services } = ChromeUtils.import("resource://gre/modules/Services.jsm");

function registerAddressBook(name = "exchange") {
  // TODO Phase 2: 调用 MailServices.ab 注册 EWS 通讯录目录 (个人联系人 + GAL)
  Services.console.logStringMessage(
    `[TBExchange] 通讯录目录 "${name}" 注册 (stub, Phase 2 实现)`
  );
}
