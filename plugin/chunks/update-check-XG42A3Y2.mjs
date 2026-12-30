import {
  APP_VERSION
} from "./chunk-JZ26DZMD.mjs";
import {
  readJson,
  writeJson
} from "./chunk-LR3JQIFO.mjs";
import {
  ENV,
  FILES,
  RELEASE_REPO
} from "./chunk-YAFGQ22W.mjs";
import "./chunk-KU5ELU4C.mjs";

// src/update-check.ts
import { homedir } from "node:os";
import { join } from "node:path";
var CHECK_INTERVAL_MS = 24 * 60 * 60 * 1e3;
var API_TIMEOUT_MS = 5e3;
function isNewer(a, b) {
  const parts = (v) => v.replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pa = parts(a);
  const pb = parts(b);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  }
  return false;
}
async function fetchLatestVersion(repo, fetchImpl) {
  const resp = await fetchImpl(`https://api.github.com/repos/${repo}/releases?per_page=30`, {
    headers: { Accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(API_TIMEOUT_MS)
  });
  if (!resp.ok) return null;
  const releases = await resp.json();
  const tag = releases.find((r) => !r.draft && !r.prerelease && /^v[0-9]/.test(r.tag_name))?.tag_name;
  return tag ? tag.replace(/^v/, "") : null;
}
async function checkForUpdate(opts = {}) {
  try {
    const repo = opts.repo === void 0 ? RELEASE_REPO : opts.repo;
    const current = opts.currentVersion ?? APP_VERSION;
    if (!repo || current.startsWith("0.0.0") || process.env[ENV.NO_UPDATE_CHECK]) return null;
    const cacheFile = opts.cacheFile ?? join(homedir(), ".config", FILES, "update_check.json");
    const now = opts.now ?? Date.now();
    const cache = readJson(cacheFile);
    let latest = cache?.latestVersion ?? null;
    if (!cache || !(now - Date.parse(cache.checkedAt) < CHECK_INTERVAL_MS)) {
      latest = await fetchLatestVersion(repo, opts.fetchImpl ?? fetch);
      writeJson(cacheFile, { checkedAt: new Date(now).toISOString(), latestVersion: latest ?? current });
    }
    if (latest && isNewer(latest, current)) {
      return `Version ${latest} is available (you have ${current}): https://github.com/${repo}/releases. It is not installed automatically.`;
    }
  } catch {
  }
  return null;
}
export {
  checkForUpdate,
  isNewer
};
