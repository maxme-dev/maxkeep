import { realpathSync } from "node:fs";

/**
 * The node binary to write into hook commands.
 *
 * Homebrew runs node from a folder named after its version, which an upgrade
 * deletes. A safety hook that cannot start blocks every tool call, so use
 * Homebrew's own link, which survives upgrades.
 */
export function stableNodePath(execPath = process.execPath, resolveLink: (p: string) => string = realpathSync): string {
  const cellar = execPath.indexOf("/Cellar/");
  if (cellar === -1) return execPath;
  const link = `${execPath.slice(0, cellar)}/bin/node`;
  try {
    return resolveLink(link) === resolveLink(execPath) ? link : execPath;
  } catch {
    return execPath;
  }
}
