import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BIN } from "../src/brand.js";
import { isOwnHookCommand, withoutOwnHooks } from "../src/utils/own-hooks.js";

const ours = `"/usr/bin/node" "/opt/x/dist/${BIN}.js" hook pre-tool-use --workspace "/p"`;

describe("own hook detection", () => {
  it("recognises the forms setup has written", () => {
    assert.ok(isOwnHookCommand(ours));
    assert.ok(isOwnHookCommand(`${BIN} hook session-end --workspace /p`));
    assert.ok(isOwnHookCommand(`${BIN} hook instructions-loaded --workspace /p`));
    assert.ok(isOwnHookCommand(`"C:\\apps\\${BIN}.cmd" hook post-tool-use`));
  });

  it("leaves a user's hook alone when it only mentions the name", () => {
    assert.ok(!isOwnHookCommand(`/work/${BIN}/scripts/check.sh`));
    assert.ok(!isOwnHookCommand(`node /work/${BIN}/lint.js hook pre-tool-use`));
  });

  it("leaves AXME Code's hooks alone", () => {
    assert.ok(!isOwnHookCommand("axme-code hook pre-tool-use --workspace /p"));
    assert.ok(!isOwnHookCommand('"/usr/bin/node" "/opt/axme-code.js" hook pre-tool-use'));
  });

  it("keeps a user's hook that shares a group with ours", () => {
    const mine = { type: "command", command: "./mine.sh" };
    assert.deepEqual(
      withoutOwnHooks([{ matcher: "Bash", hooks: [{ type: "command", command: ours }, mine] }, { hooks: [{ command: ours }] }]),
      [{ matcher: "Bash", hooks: [mine] }],
    );
  });
});
