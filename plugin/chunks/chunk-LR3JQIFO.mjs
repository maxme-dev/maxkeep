// src/storage/engine.ts
import { writeSync, readFileSync, renameSync, mkdirSync, existsSync, unlinkSync, openSync, fsyncSync, closeSync } from "node:fs";
import { join, dirname } from "node:path";
import { randomUUID } from "node:crypto";
function atomicWrite(filePath, content) {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const tmpPath = join(dir, `.tmp-${randomUUID()}`);
  try {
    const fd = openSync(tmpPath, "w");
    try {
      writeSync(fd, Buffer.from(content, "utf-8"));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      unlinkSync(tmpPath);
    } catch {
    }
    throw err;
  }
}
function appendLine(filePath, line) {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const fd = openSync(filePath, "a");
  try {
    const buf = Buffer.from(line + "\n", "utf-8");
    writeSync(fd, buf);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
function readSafe(filePath) {
  try {
    return readFileSync(filePath, "utf-8");
  } catch {
    return "";
  }
}
function readJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, "utf-8"));
  } catch {
    return null;
  }
}
function writeJson(filePath, data) {
  atomicWrite(filePath, JSON.stringify(data, null, 2) + "\n");
}
function ensureDir(dirPath) {
  mkdirSync(dirPath, { recursive: true });
}
function pathExists(filePath) {
  return existsSync(filePath);
}
function removeFile(filePath) {
  try {
    unlinkSync(filePath);
    return true;
  } catch {
    return false;
  }
}

export {
  atomicWrite,
  appendLine,
  readSafe,
  readJson,
  writeJson,
  ensureDir,
  pathExists,
  removeFile
};
