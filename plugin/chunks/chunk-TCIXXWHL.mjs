// src/hooks/hook-input.ts
var text;
function hookInput() {
  return text ??= (async () => {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    return Buffer.concat(chunks).toString("utf-8");
  })();
}
async function peekHookInput() {
  try {
    return JSON.parse(await hookInput());
  } catch {
    return void 0;
  }
}
function foldersOf(sent) {
  const { cwd, workspace_roots: roots } = sent ?? {};
  return [cwd, ...Array.isArray(roots) ? roots : [], process.env.CURSOR_PROJECT_DIR, process.env.CLAUDE_PROJECT_DIR, process.cwd()].filter((d) => typeof d === "string" && d !== "");
}

export {
  hookInput,
  peekHookInput,
  foldersOf
};
