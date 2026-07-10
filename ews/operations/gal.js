/* ews/operations/gal.js — 全局地址簿 GAL (stub, Phase 2)
 * 接口定义: ResolveNames 查询企业全局通讯录。
 * 真实实现留待 Phase 2。
 */

/**
 * ResolveNames: 查询 GAL 解析联系人 (stub)。
 * @param {object} client
 * @param {string} query - 姓名或邮箱前缀
 * @param {object} [opts] - { returnFullContactData: boolean }
 * @returns {Promise<Array>} 解析到的联系人列表
 */
export async function resolveGAL(client, query, opts = {}) {
  throw new Error("GAL 解析尚未实现 (Phase 2). 接口: resolveGAL(client, query, opts)");
}

/**
 * 搜索 GAL (stub) - 支持 findPeople (Exchange 2013+)。
 */
export async function findPeopleInGAL(client, query) {
  throw new Error("GAL 搜索尚未实现 (Phase 2). 接口: findPeopleInGAL(client, query)");
}
