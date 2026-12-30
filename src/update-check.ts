/**
 * Tells the user that a newer version exists. Never downloads or installs it:
 * this tool runs on every command, so a person decides when it changes.
 *
 * Only our own releases are consulted (RELEASE_REPO). While that is null the
 * check does nothing and makes no request.
 *
 * Skipped when there is no release repo, in dev builds, within 24 hours of the
 * last check, or when ENV.NO_UPDATE_CHECK is set.
 */

import { ENV, FILES } from "./brand.js";
import { homedir } from "node:os";
import { join } from "node:path";
import { readJson, writeJson } from "./storage/engine.js";
import { RELEASE_REPO } from "./brand.js";
import { APP_VERSION } from "./types.js";

const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const API_TIMEOUT_MS = 5_000;

interface UpdateCache {
  checkedAt: string;
  latestVersion: string;
}

export interface UpdateCheckOptions {
  repo?: string | null;
  currentVersion?: string;
  cacheFile?: string;
  fetchImpl?: typeof fetch;
  now?: number;
}

/** True when version `a` is newer than `b`. A leading "v" is ignored. */
export function isNewer(a: string, b: string): boolean {
  const parts = (v: string) => v.replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pa = parts(a);
  const pb = parts(b);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  }
  return false;
}

async function fetchLatestVersion(repo: string, fetchImpl: typeof fetch): Promise<string | null> {
  const resp = await fetchImpl(`https://api.github.com/repos/${repo}/releases?per_page=30`, {
    headers: { Accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  if (!resp.ok) return null;
  const releases = (await resp.json()) as Array<{ tag_name: string; draft?: boolean; prerelease?: boolean }>;
  const tag = releases.find((r) => !r.draft && !r.prerelease && /^v[0-9]/.test(r.tag_name))?.tag_name;
  return tag ? tag.replace(/^v/, "") : null;
}

/** A line about a newer version for `<bin> status`, or null. Never throws. */
export async function checkForUpdate(opts: UpdateCheckOptions = {}): Promise<string | null> {
  try {
    const repo = opts.repo === undefined ? RELEASE_REPO : opts.repo;
    const current = opts.currentVersion ?? APP_VERSION;
    if (!repo || current.startsWith("0.0.0") || process.env[ENV.NO_UPDATE_CHECK]) return null;

    const cacheFile = opts.cacheFile ?? join(homedir(), ".config", FILES, "update_check.json");
    const now = opts.now ?? Date.now();
    const cache = readJson<UpdateCache>(cacheFile);
    let latest = cache?.latestVersion ?? null;
    if (!cache || !(now - Date.parse(cache.checkedAt) < CHECK_INTERVAL_MS)) {
      latest = await fetchLatestVersion(repo, opts.fetchImpl ?? fetch);
      writeJson(cacheFile, { checkedAt: new Date(now).toISOString(), latestVersion: latest ?? current });
    }
    if (latest && isNewer(latest, current)) {
      return `Version ${latest} is available (you have ${current}): https://github.com/${repo}/releases. It is not installed automatically.`;
    }
  } catch {
    // Offline or rate limited: try again next time.
  }
  return null;
}
