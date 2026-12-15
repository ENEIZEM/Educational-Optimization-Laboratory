import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverFile = path.join(projectRoot, "scripts", "serve.js");

function freePort() {
  return new Promise(function (resolve, reject) {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", function () {
      const address = probe.address();
      probe.close(function (error) {
        if (error) reject(error);
        else resolve(address.port);
      });
    });
  });
}

test("local preview server serves the application, ES modules and 404 responses", async function () {
  const port = await freePort();
  const child = spawn(process.execPath, [serverFile], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port) },
    stdio: "ignore"
  });
  const baseUrl = "http://127.0.0.1:" + port;
  let readyResponse = null;

  try {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      try {
        readyResponse = await fetch(baseUrl + "/");
        break;
      } catch {
        await new Promise(function (resolve) { setTimeout(resolve, 100); });
      }
    }

    assert.ok(readyResponse, "The preview server did not start.");
    assert.equal(readyResponse.status, 200);
    assert.match(readyResponse.headers.get("content-type") || "", /text\/html/);
    const page = await readyResponse.text();
    assert.match(page, /Практическая работа/);
    assert.match(page, /src\/app\.js/);

    const moduleResponse = await fetch(baseUrl + "/src/app.js");
    assert.equal(moduleResponse.status, 200);
    assert.match(moduleResponse.headers.get("content-type") || "", /javascript/);
    assert.match(await moduleResponse.text(), /solveOptimization/);

    const missingResponse = await fetch(baseUrl + "/not-found.js");
    assert.equal(missingResponse.status, 404);
  } finally {
    child.kill();
  }
});