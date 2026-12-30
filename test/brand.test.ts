import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { BIN, ENV, MCP_SERVER, OLD_BIN, PRODUCT, STORAGE_DIR } from "../src/brand.js";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf-8");
const json = (p: string) => JSON.parse(read(p));

describe("product name", () => {
  it("is spelled only in src/brand.ts", () => {
    const files = (readdirSync(join(root, "src"), { recursive: true }) as string[])
      .filter((f) => f.endsWith(".ts") && f !== "brand.ts");
    assert.ok(files.length > 40, "the scan must see the source tree");
    const name = new RegExp(`axme|${BIN}|${OLD_BIN}|${PRODUCT}`, "i");
    assert.deepEqual(files.filter((f) => name.test(read(join("src", f)))), []);
  });

  it("matches in the files that cannot import it", () => {
    assert.deepEqual(json("package.json").bin, { [BIN]: `./dist/${BIN}.js`, [OLD_BIN]: `./dist/${OLD_BIN}.js` });
    assert.equal(json(".claude-plugin/plugin.json").name, BIN);
    for (const f of [".mcp.json", "templates/mcp.json"]) {
      assert.deepEqual(json(f).mcpServers, { [MCP_SERVER]: { command: BIN, args: ["serve"] } });
    }
    assert.equal(json(".claude-plugin/plugin.json").version, json("package.json").version);
  });

  it("shares no path or variable with AXME Code, so both can be installed", () => {
    assert.notEqual(STORAGE_DIR, ".axme-code");
    assert.notEqual(BIN, "axme-code");
    for (const v of Object.values(ENV)) assert.doesNotMatch(v, /^AXME_/);
  });
});

describe("licence", () => {
  it("keeps the original copyright beside ours", () => {
    const text = read("LICENSE");
    assert.match(text, /^Copyright \(c\) 2026 AXME AI$/m);
    assert.match(text, /^Copyright \(c\) 2026 the MAXME authors/m);
    assert.match(text, /The above copyright notice and this permission notice shall be included/);
    assert.ok(text.indexOf("Sustainable Use License") < text.indexOf("## MIT License, for the parts from AXME Code"));
  });

  it("credits AXME Code in a notice that ships with the package", () => {
    assert.match(read("NOTICE.md"), /based on \[AXME Code\]\(https:\/\/github\.com\/AxmeAI\/axme-code\)/);
    const files = json("package.json").files as string[];
    assert.ok(files.includes("NOTICE.md") && files.includes("LICENSE"));
  });

  it("cannot be published by accident", () => {
    // The release is the plugin only, so this stays on in a release too.
    assert.equal(json("package.json").private, true);
  });
});
