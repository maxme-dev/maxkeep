import { createHash } from "node:crypto";

/** A file name for a title. Keeps letters and digits of every script. */
export function slugify(text: string, max: number): string {
  const slug = [...text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "")].slice(0, max).join("");
  if (slug || !text.trim()) return slug;
  return `untitled-${createHash("sha256").update(text).digest("hex").slice(0, 8)}`; // only symbols, such as an emoji
}
