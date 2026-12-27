/** Writes decisions and memories as versions before the entry format did, for tests that read them. */

import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { STORAGE_DIR } from "../src/brand.js";
import { slugify } from "../src/utils/slug.js";

export function oldDecision(dir: string, title: string, text: string, enforce: "required" | "advisory" | "" = "", reasoning = "r"): string {
  const folder = join(dir, STORAGE_DIR, "decisions");
  mkdirSync(folder, { recursive: true });
  const id = `D-${String(readdirSync(folder).filter((f) => f.startsWith("D-")).length + 1).padStart(3, "0")}`;
  const slug = slugify(title, 50);
  writeFileSync(join(folder, `${id}-${slug}.md`),
    `---\nid: ${id}\nslug: ${slug}\ntitle: ${title}\ndate: 2026-01-01\nsource: session\nenforce: ${enforce}\nsessionId: \n---\n\n# ${title}\n\n${text}\n\n## Reasoning\n\n${reasoning}\n`);
  return id;
}

export function oldMemory(dir: string, title: string, text: string, type: "feedback" | "pattern" = "pattern", details = "d"): string {
  const folder = join(dir, STORAGE_DIR, "memory", type === "feedback" ? "feedback" : "patterns");
  mkdirSync(folder, { recursive: true });
  const slug = slugify(title, 60);
  writeFileSync(join(folder, `${slug}.md`),
    `---\nslug: ${slug}\ntype: ${type}\ntitle: ${title}\nsource: session\ndate: 2026-01-01\nkeywords: test\nsessionId: \n---\n\n# ${title}\n\n${text}\n\n## Details\n\n${details}\n`);
  return slug;
}
