/* experiments/calendar.jsm — Lightning provider 注册 (本次 stub)
 * 后续阶段对接 calICalendarManager 注册 EWS 日历 provider。
 */
"use strict";

const EXPORTED_SYMBOLS = ["registerCalendarProvider"];

var { Services } = ChromeUtils.import("resource://gre/modules/Services.jsm");

function registerCalendarProvider(name = "exchange") {
  // TODO Phase 3: 调用 cal.getCalendarManager() 注册 EWS 日历 provider
  // 当前仅记录注册状态, 真实日历同步留待后续阶段
  Services.console.logStringMessage(
    `[TBExchange] Lightning provider "${name}" 注册 (stub, Phase 3 实现)`
  );
}
