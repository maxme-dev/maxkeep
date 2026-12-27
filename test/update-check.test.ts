import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkForUpdate, isNewer } from "../src/update-check.js";
import { RELEASE_REPO } from "../src/brand.js";

let dir = "";
let calls: string[] = [];
const respond = (tags: object[]) => (async (url: string) => {
  calls.push(String(url));
  return new Response(JSON.stringify(tags));
}) as unknown as typeof fetch;

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "update-check-")); calls = []; });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const base = () => ({ repo: "us/ours", currentVersion: "1.0.0", cacheFile: join(dir, "cache.json") });

describe("update check", () => {
  it("never points at the upstream project's releases", () => {
    assert.doesNotMatch(RELEASE_REPO ?? "", /axmeai/i);
  });

  it("makes no request while there is no release repo", async () => {
    assert.equal(await checkForUpdate({ ...base(), repo: null, fetchImpl: respond([{ tag_name: "v9.0.0" }]) }), null);
    assert.deepEqual(calls, []);
  });

  it("announces a newer version and installs nothing", async () => {
    const msg = await checkForUpdate({ ...base(), fetchImpl: respond([{ tag_name: "v1.1.0" }]) });
    assert.match(msg ?? "", /1\.1\.0 is available/);
    assert.deepEqual(calls, ["https://api.github.com/repos/us/ours/releases?per_page=30"]);
    assert.deepEqual(readdirSync(dir), ["cache.json"]);
  });

  it("skips drafts, prereleases and other tags", async () => {
    const msg = await checkForUpdate({ ...base(), fetchImpl: respond([
      { tag_name: "extension-v8.0.0" }, { tag_name: "v3.0.0", draft: true }, { tag_name: "v2.0.0", prerelease: true }, { tag_name: "v1.0.0" },
    ]) });
    assert.equal(msg, null);
  });

  it("asks once a day and repeats the message from its cache", async () => {
    const opts = { ...base(), fetchImpl: respond([{ tag_name: "v1.1.0" }]), now: Date.parse("2026-01-01T00:00:00Z") };
    await checkForUpdate(opts);
    assert.match((await checkForUpdate({ ...opts, now: opts.now + 3_600_000 })) ?? "", /1\.1\.0/);
    assert.equal(calls.length, 1);
    await checkForUpdate({ ...opts, now: opts.now + 25 * 3_600_000 });
    assert.equal(calls.length, 2);
  });

  it("survives a network failure", async () => {
    const failing = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    assert.equal(await checkForUpdate({ ...base(), fetchImpl: failing }), null);
  });

  it("compares versions numerically", () => {
    assert.equal(isNewer("v0.10.0", "0.9.9"), true);
    assert.equal(isNewer("1.0.0", "1.0.0"), false);
    assert.equal(isNewer("0.1.0", "0.2.0"), false);
  });
});
