import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const PORT = "39268";
const child = spawn(process.execPath, [".next/standalone/server.js"], {
  stdio: "inherit",
  env: {
    ...process.env,
    HOSTNAME: "127.0.0.1",
    PORT,
  },
});
try {
  let response;
  for (let n = 0; n < 50 && !response; n++) {
    await wait(250);
    response = await fetch("http://127.0.0.1:" + PORT).catch(() => undefined);
  }
  assert.equal(response?.status, 200);
  const html = await response.text();
  assert.match(html, /dir="rtl"/);
  assert.match(html, /StockScan/);
  assert.doesNotMatch(html, /postgresql:\/\//);
  console.log("Standalone server smoke test passed.");
} finally {
  child.kill();
}
