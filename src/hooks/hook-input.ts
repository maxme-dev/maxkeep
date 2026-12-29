/** What the app that runs the agent sent to a hook. Read once, and shared: stdin can't be read twice. */

let text: Promise<string> | undefined;

export function hookInput(): Promise<string> {
  return text ??= (async () => {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString("utf-8");
  })();
}

/** The same, parsed. Undefined if it isn't JSON: the gate parses it again, and blocks. */
export async function peekHookInput(): Promise<unknown> {
  try { return JSON.parse(await hookInput()); } catch { return undefined; }
}

/** The folders that a Codex or Cursor event is about, the closest first. */
export function foldersOf(sent: unknown): string[] {
  const { cwd, workspace_roots: roots } = (sent ?? {}) as Record<string, unknown>;
  return [cwd, ...(Array.isArray(roots) ? roots : []), process.env.CURSOR_PROJECT_DIR, process.env.CLAUDE_PROJECT_DIR, process.cwd()]
    .filter((d): d is string => typeof d === "string" && d !== "");
}
