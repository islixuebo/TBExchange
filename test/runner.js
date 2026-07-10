/* test/runner.js — 自研测试 runner (无外部依赖)
 * 收集 *.test.js 用例, 顺序执行, 汇总结果。
 *
 * 用法: node test/runner.js
 * 测试用例用 Node http 直连 mock EWS 服务器 (由 ewsmock.js 提供)。
 */

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const results = { passed: 0, failed: 0, skipped: 0, details: [] };

async function main() {
  // 1. 启动 mock EWS 服务器
  const mockPort = 8090;
  const mockProc = spawn(process.execPath, [
    path.join(__dirname, "mock-server", "ews.js"),
    String(mockPort),
  ]);
  // 等待服务就绪
  await new Promise((r) => setTimeout(r, 500));

  // 捕获 mock 输出供调试
  mockProc.stdout.on("data", (d) => process.stdout.write(`[mock] ${d}`));
  mockProc.stderr.on("data", (d) => process.stderr.write(`[mock!] ${d}`));

  // 2. 收集测试文件
  const testDir = __dirname;
  const testFiles = fs
    .readdirSync(testDir)
    .filter((f) => f.endsWith(".test.js"));

  process.env.MOCK_EWS_PORT = String(mockPort);

  // 3. 逐个执行
  for (const file of testFiles) {
    const filePath = path.join(testDir, file);
    console.log(`\n▶ ${file}`);
    try {
      const mod = require(filePath);
      if (typeof mod.run !== "function") {
        console.log("  (跳过: 无 run 函数)");
        results.skipped++;
        continue;
      }
      await mod.run({
        assert,
        mockPort,
        report: (name, ok, detail) => {
          if (ok) {
            results.passed++;
            console.log(`  ✓ ${name}`);
          } else {
            results.failed++;
            console.log(`  ✗ ${name} — ${detail || ""}`);
          }
          results.details.push({ file, name, ok, detail });
        },
      });
    } catch (e) {
      results.failed++;
      console.log(`  !! 异常: ${e.message}`);
      results.details.push({ file, name: "(异常)", ok: false, detail: e.message });
    }
  }

  // 4. 汇总
  console.log(`\n${"=".repeat(50)}`);
  console.log(`通过 ${results.passed} | 失败 ${results.failed} | 跳过 ${results.skipped}`);
  console.log(`${"=".repeat(50)}`);

  mockProc.kill();
  process.exit(results.failed ? 1 : 0);
}

/**
 * 极简断言工具。
 */
function assert(name, cond, detail, ctx) {
  if (!ctx) throw new Error("assert 需 ctx");
  ctx.report(name, !!cond, detail);
  if (!cond) throw new Error("断言失败: " + name);
}

main().catch((e) => {
  console.error("Runner 异常:", e);
  process.exit(1);
});
