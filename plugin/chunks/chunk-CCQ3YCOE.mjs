// src/utils/workspace-detector.ts
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, resolve, dirname, basename } from "node:path";
function detectWorkspace(cwd) {
  const root = resolve(cwd);
  const result = detectVSCodeWorkspace(root) ?? detectDotnetSolution(root) ?? detectJetBrains(root) ?? detectSublime(root) ?? detectRush(root) ?? detectPnpmWorkspace(root) ?? detectNpmWorkspace(root) ?? detectLerna(root) ?? detectNx(root) ?? detectGradle(root) ?? detectMaven(root) ?? detectGitSubmodules(root) ?? detectMultiGit(root);
  if (!result) {
    return { type: "single", root, projects: [{ path: ".", name: basename(root) }], manifestPath: null };
  }
  return enrichWithGitRepos(root, result);
}
function enrichWithGitRepos(root, ws) {
  const stripDotPrefix = (p) => p.replace(/^\.[\\/]?/, "");
  const knownPaths = new Set(ws.projects.map((p) => stripDotPrefix(p.path)));
  const newProjects = [...ws.projects];
  for (const entry of safeReaddir(root)) {
    if (entry.startsWith(".") || ["node_modules", "dist", "build", ".git"].includes(entry)) continue;
    const normalized = stripDotPrefix(entry);
    if (knownPaths.has(normalized)) continue;
    const entryPath = join(root, entry);
    if (isDir(entryPath) && existsSync(join(entryPath, ".git"))) {
      newProjects.push({ path: normalized, name: normalized });
      knownPaths.add(normalized);
    }
  }
  return { ...ws, projects: newProjects };
}
function detectVSCodeWorkspace(root) {
  const files = safeReaddir(root).filter((f) => f.endsWith(".code-workspace"));
  if (files.length === 0) return null;
  const filePath = join(root, files[0]);
  try {
    const raw = readFileSync(filePath, "utf-8");
    const cleaned = raw.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    const data = JSON.parse(cleaned);
    if (!data.folders || !Array.isArray(data.folders)) return null;
    const projects = data.folders.map((f) => ({ path: f.path ?? ".", name: f.name ?? basename(f.path ?? ".") })).filter((p) => p.path !== ".");
    if (projects.length === 0) return null;
    return { type: "vscode", root, projects, manifestPath: filePath };
  } catch {
    return null;
  }
}
function detectDotnetSolution(root) {
  const files = safeReaddir(root).filter((f) => f.endsWith(".sln"));
  if (files.length === 0) return null;
  const filePath = join(root, files[0]);
  try {
    const content = readFileSync(filePath, "utf-8");
    const projectRegex = /Project\("[^"]*"\)\s*=\s*"([^"]*)",\s*"([^"]*)"/g;
    const solutionFolderGuid = "2150E333-8FDC-42A3-9474-1A3956D46DE8";
    const projects = [];
    let match;
    while ((match = projectRegex.exec(content)) !== null) {
      if (content.substring(match.index - 40, match.index).includes(solutionFolderGuid)) continue;
      const name = match[1];
      const projPath = match[2].replace(/\\/g, "/");
      const dir = dirname(projPath);
      if (dir && dir !== "." && !projects.some((p) => p.path === dir)) {
        projects.push({ path: dir, name });
      }
    }
    if (projects.length < 2) return null;
    return { type: "dotnet", root, projects, manifestPath: filePath };
  } catch {
    return null;
  }
}
function detectJetBrains(root) {
  const modulesPath = join(root, ".idea", "modules.xml");
  if (!existsSync(modulesPath)) return null;
  try {
    const content = readFileSync(modulesPath, "utf-8");
    const moduleRegex = /filepath="\$PROJECT_DIR\$\/([^"]+\.iml)"/g;
    const projects = [];
    let match;
    while ((match = moduleRegex.exec(content)) !== null) {
      const dir = dirname(match[1]);
      if (dir && dir !== "." && !projects.some((p) => p.path === dir)) {
        projects.push({ path: dir, name: basename(dir) });
      }
    }
    if (projects.length < 2) return null;
    return { type: "jetbrains", root, projects, manifestPath: modulesPath };
  } catch {
    return null;
  }
}
function detectSublime(root) {
  const files = safeReaddir(root).filter((f) => f.endsWith(".sublime-project"));
  if (files.length === 0) return null;
  const filePath = join(root, files[0]);
  try {
    const data = JSON.parse(readFileSync(filePath, "utf-8"));
    if (!data.folders || !Array.isArray(data.folders)) return null;
    const projects = data.folders.filter((f) => f.path && f.path !== ".").map((f) => ({ path: f.path, name: f.name ?? basename(f.path) }));
    if (projects.length < 2) return null;
    return { type: "sublime", root, projects, manifestPath: filePath };
  } catch {
    return null;
  }
}
function detectRush(root) {
  const filePath = join(root, "rush.json");
  if (!existsSync(filePath)) return null;
  try {
    const data = JSON.parse(readFileSync(filePath, "utf-8"));
    if (!data.projects || !Array.isArray(data.projects)) return null;
    const projects = data.projects.map((p) => ({
      path: p.projectFolder,
      name: p.packageName ?? basename(p.projectFolder)
    }));
    if (projects.length < 2) return null;
    return { type: "rush", root, projects, manifestPath: filePath };
  } catch {
    return null;
  }
}
function detectPnpmWorkspace(root) {
  const filePath = join(root, "pnpm-workspace.yaml");
  if (!existsSync(filePath)) return null;
  try {
    const content = readFileSync(filePath, "utf-8");
    const packagesMatch = content.match(/packages:\s*\n((?:\s+-\s+.+\n?)*)/);
    if (!packagesMatch) return null;
    const globs = packagesMatch[1].split("\n").map((line) => line.replace(/^\s*-\s*['"]?/, "").replace(/['"]?\s*$/, "").trim()).filter(Boolean).filter((g) => !g.startsWith("!"));
    const projects = resolveGlobs(root, globs);
    if (projects.length < 2) return null;
    return { type: "pnpm", root, projects, manifestPath: filePath };
  } catch {
    return null;
  }
}
function detectNpmWorkspace(root) {
  const filePath = join(root, "package.json");
  if (!existsSync(filePath)) return null;
  try {
    const data = JSON.parse(readFileSync(filePath, "utf-8"));
    if (!data.workspaces) return null;
    const globs = Array.isArray(data.workspaces) ? data.workspaces : data.workspaces.packages ?? [];
    if (globs.length === 0) return null;
    const projects = resolveGlobs(root, globs);
    if (projects.length < 2) return null;
    return { type: "npm", root, projects, manifestPath: filePath };
  } catch {
    return null;
  }
}
function detectLerna(root) {
  const filePath = join(root, "lerna.json");
  if (!existsSync(filePath)) return null;
  try {
    const data = JSON.parse(readFileSync(filePath, "utf-8"));
    const globs = data.packages ?? ["packages/*"];
    const projects = resolveGlobs(root, globs);
    if (projects.length < 2) return null;
    return { type: "lerna", root, projects, manifestPath: filePath };
  } catch {
    return null;
  }
}
function detectNx(root) {
  if (!existsSync(join(root, "nx.json"))) return null;
  const projects = [];
  for (const dir of ["apps", "packages", "libs", "projects"]) {
    const fullDir = join(root, dir);
    if (!existsSync(fullDir)) continue;
    for (const entry of safeReaddir(fullDir)) {
      if (existsSync(join(fullDir, entry, "project.json"))) {
        projects.push({ path: join(dir, entry), name: entry });
      }
    }
  }
  for (const entry of safeReaddir(root)) {
    if (entry.startsWith(".") || ["node_modules", "dist", "build"].includes(entry)) continue;
    const entryPath = join(root, entry);
    if (isDir(entryPath) && existsSync(join(entryPath, "project.json")) && !projects.some((p) => p.path === entry)) {
      projects.push({ path: entry, name: entry });
    }
  }
  if (projects.length < 2) return null;
  return { type: "nx", root, projects, manifestPath: join(root, "nx.json") };
}
function detectGradle(root) {
  const groovyPath = join(root, "settings.gradle");
  const kotlinPath = join(root, "settings.gradle.kts");
  const filePath = existsSync(groovyPath) ? groovyPath : existsSync(kotlinPath) ? kotlinPath : null;
  if (!filePath) return null;
  try {
    const content = readFileSync(filePath, "utf-8");
    const includeRegex = /include\s*\(?([^)]+)\)?/g;
    const projects = [];
    let match;
    while ((match = includeRegex.exec(content)) !== null) {
      const modules = match[1].split(/[,\n]/).map((m) => m.replace(/['":\s]/g, "").trim()).filter(Boolean);
      for (const mod of modules) {
        const path = mod.replace(/:/g, "/");
        if (path && !projects.some((p) => p.path === path)) {
          projects.push({ path, name: basename(path) });
        }
      }
    }
    if (projects.length < 2) return null;
    return { type: "gradle", root, projects, manifestPath: filePath };
  } catch {
    return null;
  }
}
function detectMaven(root) {
  const filePath = join(root, "pom.xml");
  if (!existsSync(filePath)) return null;
  try {
    const content = readFileSync(filePath, "utf-8");
    const moduleRegex = /<module>([^<]+)<\/module>/g;
    const projects = [];
    let match;
    while ((match = moduleRegex.exec(content)) !== null) {
      const path = match[1].trim();
      if (path && !projects.some((p) => p.path === path)) {
        projects.push({ path, name: basename(path) });
      }
    }
    if (projects.length < 2) return null;
    return { type: "maven", root, projects, manifestPath: filePath };
  } catch {
    return null;
  }
}
function detectGitSubmodules(root) {
  const filePath = join(root, ".gitmodules");
  if (!existsSync(filePath)) return null;
  try {
    const content = readFileSync(filePath, "utf-8");
    const pathRegex = /path\s*=\s*(.+)/g;
    const projects = [];
    let match;
    while ((match = pathRegex.exec(content)) !== null) {
      const path = match[1].trim();
      if (path) projects.push({ path, name: basename(path) });
    }
    if (projects.length < 2) return null;
    return { type: "submodules", root, projects, manifestPath: filePath };
  } catch {
    return null;
  }
}
function detectMultiGit(root) {
  const projects = [];
  for (const entry of safeReaddir(root)) {
    if (entry.startsWith(".") || ["node_modules", "dist", "build", ".git"].includes(entry)) continue;
    const entryPath = join(root, entry);
    if (isDir(entryPath) && existsSync(join(entryPath, ".git"))) {
      projects.push({ path: entry, name: entry });
    }
  }
  if (projects.length < 2) return null;
  return { type: "multi-git", root, projects, manifestPath: null };
}
function safeReaddir(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}
function isDir(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
function resolveGlobs(root, globs) {
  const projects = [];
  for (const glob of globs) {
    if (glob.endsWith("/*") || glob.endsWith("/**") || glob.endsWith("\\*") || glob.endsWith("\\**")) {
      const dir = glob.replace(/[\\/]\*\*?$/, "");
      const fullDir = join(root, dir);
      if (!existsSync(fullDir)) continue;
      for (const entry of safeReaddir(fullDir)) {
        const entryPath = join(fullDir, entry);
        if (!isDir(entryPath)) continue;
        if (existsSync(join(entryPath, "package.json"))) {
          const path = join(dir, entry);
          if (!projects.some((p) => p.path === path)) {
            projects.push({ path, name: entry });
          }
        }
      }
    } else {
      const fullPath = join(root, glob);
      if (existsSync(fullPath) && isDir(fullPath)) {
        if (!projects.some((p) => p.path === glob)) {
          projects.push({ path: glob, name: basename(glob) });
        }
      }
    }
  }
  return projects;
}

export {
  detectWorkspace
};
