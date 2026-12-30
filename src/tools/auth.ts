/**
 * The `auth` command: how the runs that a build from source starts sign in.
 * The published plugin starts none and is built without this file.
 */

import { BIN, FILES } from "../brand.js";
import type { AuthMode } from "../types.js";
import { authConfigPath, loadAuthConfig, loadCursorApiKey, saveAuthConfig, saveCursorApiKey } from "../utils/auth-config.js";
import { detectAuthOptions } from "../utils/auth-detect.js";
import { formatDetectionBlock, hasAnyAuth, promptAuthChoice, promptCursorApiKey } from "../utils/auth-prompt.js";
import { checkLogin } from "../utils/login-check.js";

/**
 * Print detection block + saved choice (if any).
 */
async function printAuthStatus(): Promise<void> {
  const saved = loadAuthConfig();
  console.log(formatDetectionBlock(detectAuthOptions()));
  console.log(saved ? `\nCurrent mode: ${saved.mode} (saved ${saved.chosenAt})` : "\nCurrent mode: not configured (using heuristic fallback)");
  console.log(`Config file:  ${authConfigPath()}${saved ? "" : " (will be created on first choice)"}`);
  const login = await checkLogin();
  const label = { ok: "OK", failed: "FAILED", unknown: "UNKNOWN" }[login.state];
  console.log(`\nLogin check:  ${label} — ${login.detail}`);
  if (login.state === "failed") {
    console.log(login.fix);
    process.exitCode = 1;
  }
}

export async function runAuth(args: string[]): Promise<void> {
  const sub = args[0];
  if (sub === "status" || sub === "show") {
    await printAuthStatus();
    return;
  }
  if (sub === "use" || sub === "set") {
    const mode = args[1];
    if (mode !== "subscription" && mode !== "api_key" && mode !== "cursor_sdk") {
      console.error(`Usage: ${BIN} auth use <subscription|api_key|cursor_sdk>`);
      process.exit(1);
    }
    if (mode === "cursor_sdk") {
      // Non-interactive set still requires a key — read from
      // CURSOR_API_KEY env or refuse politely.
      if (!loadCursorApiKey() && !process.env.CURSOR_API_KEY) {
        console.error(
          "cursor_sdk mode requires a key. Set CURSOR_API_KEY in env, or run\n" +
            `  ${BIN} auth          (interactive — paste key when prompted)`,
        );
        process.exit(1);
      }
      if (process.env.CURSOR_API_KEY && !loadCursorApiKey()) {
        saveCursorApiKey(process.env.CURSOR_API_KEY);
        console.log(`  Saved Cursor API key from env to ~/.config/${FILES}/cursor.yaml (chmod 600)`);
      }
    }
    saveAuthConfig(mode as AuthMode);
    console.log(`Saved auth mode: ${mode} (${authConfigPath()})`);
    return;
  }
  if (sub === undefined || sub === "choose") {
    const options = detectAuthOptions();
    console.log("Sign-in for the audit");
    console.log(formatDetectionBlock(options));
    const saved = loadAuthConfig();
    if (saved) console.log(`\nCurrent mode: ${saved.mode} (saved ${saved.chosenAt})`);
    console.log("");
    if (!hasAnyAuth(options)) {
      console.error(`No authentication detected. Set ANTHROPIC_API_KEY or run \`claude /login\`, then re-run \`${BIN} auth\`.`);
      process.exit(1);
    }
    if (!process.stdin.isTTY) {
      console.error(`\`${BIN} auth\` requires an interactive terminal. Use \`${BIN} auth use <subscription|api_key|cursor_sdk>\` non-interactively.`);
      process.exit(1);
    }
    const choice = await promptAuthChoice(options);
    if (!choice) {
      console.log("Cancelled. No change.");
      return;
    }
    if (choice === "cursor_sdk" && !options.cursorSdk?.present) {
      const key = await promptCursorApiKey();
      if (!key) {
        console.log("Cursor API key paste cancelled. No change.");
        return;
      }
      saveCursorApiKey(key);
      console.log(`  Saved Cursor API key: ~/.config/${FILES}/cursor.yaml (chmod 600)`);
    }
    saveAuthConfig(choice);
    console.log(`Saved auth mode: ${choice} (${authConfigPath()})`);
    return;
  }
  console.error(`Unknown 'auth' subcommand: ${sub}`);
  console.error("Available: (none)|choose, status|show, use|set <subscription|api_key|cursor_sdk>");
  process.exit(1);
}
