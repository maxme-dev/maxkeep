import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Writable } from "node:stream";
import { finishOutput } from "../src/utils/finish-output.js";

describe("finishing the output before leaving", () => {
  it("waits until a slow reader has everything", async () => {
    let got = "";
    const slow = new Writable({ write(chunk, _e, next) { setTimeout(() => { got += chunk; next(); }, 20); } });
    slow.write("a".repeat(9000)); slow.write("b");
    await finishOutput(slow);
    assert.equal(got.length, 9001);
  });

  it("goes on when the reader is gone or stuck", async () => {
    await finishOutput(new Writable({ write(_c, _e, next) { next(new Error("EPIPE")); } }));
    const stuck = new Writable({ write() { /* never done */ } });
    stuck.write("x");
    const from = Date.now();
    await finishOutput(stuck, 50);
    assert.ok(Date.now() - from < 1000);
  });
});
