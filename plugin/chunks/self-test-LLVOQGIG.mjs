import {
  BIN,
  PRODUCT,
  STORAGE_DIR
} from "./chunk-SPPRDQP3.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/self-test.ts
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
var results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  const icon = ok ? "\u2713" : "\u2717";
  process.stdout.write(`  ${icon} ${name.padEnd(28)} ${detail}
`);
}
async function checkStorageWrite() {
  const tmpDir = mkdtempSync(join(tmpdir(), `${BIN}-selftest-`));
  try {
    const { atomicWrite } = await import("./engine-Z6Z25QWQ.mjs");
    const target = join(tmpDir, STORAGE_DIR, "memory", "patterns", "selftest.md");
    atomicWrite(target, "selftest content\n");
    if (!existsSync(target)) {
      record("storage write", false, "atomicWrite returned but file missing");
      return;
    }
    const back = readFileSync(target, "utf-8");
    if (back !== "selftest content\n") {
      record("storage write", false, `content mismatch: ${JSON.stringify(back.slice(0, 40))}`);
      return;
    }
    record("storage write", true, `${target}`);
  } catch (err) {
    record("storage write", false, err.message);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}
async function checkHookParseAndDeny() {
  try {
    const { cursorInputAdapter, cursorOutputAdapter } = await import("./cursor-KBMY3Z5Q.mjs");
    const { claudeCodeInputAdapter, claudeCodeOutputAdapter } = await import("./claude-code-B53AE7FF.mjs");
    const cursorEvent = cursorInputAdapter.parse(
      {
        cursor_version: "1.7",
        conversation_id: "selftest",
        workspace_roots: ["/tmp"],
        tool_name: "Shell",
        tool_input: { command: "git push --force origin main" }
      },
      "preToolUse"
    );
    if (cursorEvent.toolName !== "Bash") {
      record("hook parse (Cursor)", false, `expected toolName=Bash, got=${cursorEvent.toolName}`);
      return;
    }
    if (cursorEvent.ide !== "cursor") {
      record("hook parse (Cursor)", false, `expected ide=cursor, got=${cursorEvent.ide}`);
      return;
    }
    record("hook parse (Cursor)", true, "Shell\u2192Bash + ide=cursor");
    const cursorDeny = cursorOutputAdapter.emitDeny("test deny", "preToolUse");
    const cursorJson = JSON.parse(cursorDeny.stdout);
    if (cursorDeny.exitCode !== 2 || cursorJson.permission !== "deny" || !cursorJson.user_message.includes(`[${PRODUCT} Safety]`)) {
      record("hook deny (Cursor)", false, `exit=${cursorDeny.exitCode}, json=${cursorDeny.stdout.slice(0, 100)}`);
      return;
    }
    record("hook deny (Cursor)", true, `exit 2 + permission:deny + [${PRODUCT} Safety]`);
    const claudeEvent = claudeCodeInputAdapter.parse(
      { tool_name: "Bash", tool_input: { command: "git push --force origin main" }, session_id: "claude-x" },
      "preToolUse"
    );
    if (claudeEvent.toolName !== "Bash" || claudeEvent.ide !== "claude-code") {
      record("hook parse (Claude)", false, `tool=${claudeEvent.toolName} ide=${claudeEvent.ide}`);
      return;
    }
    record("hook parse (Claude)", true, "Bash + ide=claude-code");
    const claudeDeny = claudeCodeOutputAdapter.emitDeny("test deny", "preToolUse");
    const claudeJson = JSON.parse(claudeDeny.stdout);
    if (claudeDeny.exitCode !== 0 || claudeJson.hookSpecificOutput?.permissionDecision !== "deny" || !String(claudeJson.hookSpecificOutput?.permissionDecisionReason ?? "").includes(`[${PRODUCT} Safety]`)) {
      record("hook deny (Claude)", false, `exit=${claudeDeny.exitCode}, json=${claudeDeny.stdout.slice(0, 100)}`);
      return;
    }
    record("hook deny (Claude)", true, "exit 0 + hookSpecificOutput.permissionDecision:deny");
  } catch (err) {
    record("hook parse/deny", false, err.message);
  }
}
async function checkMcpServerBoot(binaryPath) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [binaryPath, "serve"], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let resolved = false;
    const finish = (ok, detail) => {
      if (resolved) return;
      resolved = true;
      try {
        child.kill();
      } catch {
      }
      record("MCP server boot", ok, detail);
      resolve();
    };
    const timer = setTimeout(() => finish(false, "no response after 5s"), 5e3);
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
      if (stdout.includes('"protocolVersion"')) {
        clearTimeout(timer);
        finish(true, "stdio handshake ok");
      }
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      finish(false, err.message);
    });
    child.on("exit", (code) => {
      if (resolved) return;
      clearTimeout(timer);
      finish(false, `exited prematurely (code ${code})`);
    });
    child.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "selftest", version: "0.0.2" } }
      }) + "\n"
    );
  });
}
async function runSelfTest() {
  process.stdout.write(`${BIN} self-test
`);
  process.stdout.write("====================\n\n");
  await checkStorageWrite();
  await checkHookParseAndDeny();
  const selfPath = process.argv[1];
  if (selfPath && existsSync(selfPath)) {
    await checkMcpServerBoot(selfPath);
  } else {
    record("MCP server boot", false, "cannot locate own binary at process.argv[1]");
  }
  const failed = results.filter((r) => !r.ok);
  process.stdout.write("\n");
  if (failed.length === 0) {
    process.stdout.write(`All ${results.length} checks passed.
`);
    return 0;
  }
  process.stdout.write(`${failed.length} of ${results.length} checks FAILED:
`);
  for (const f of failed) {
    process.stdout.write(`  - ${f.name}: ${f.detail}
`);
  }
  return 1;
}
export {
  runSelfTest
};
