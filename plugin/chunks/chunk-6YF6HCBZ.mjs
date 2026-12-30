import {
  trustKey
} from "./chunk-LEFYAKYC.mjs";
import {
  atomicWrite,
  readSafe
} from "./chunk-LR3JQIFO.mjs";
import {
  STORAGE_DIR
} from "./chunk-YAFGQ22W.mjs";

// src/storage/automatic-switch.ts
import { homedir } from "node:os";
import { join } from "node:path";
var switchFile = () => join(homedir(), STORAGE_DIR, "automatic-on");
var turnedOn = () => readSafe(switchFile()).split("\n").filter(Boolean);
var automaticIsOn = (projectPath) => turnedOn().includes(trustKey(projectPath));
function setAutomatic(projectPath, on) {
  const others = turnedOn().filter((l) => l !== trustKey(projectPath));
  atomicWrite(switchFile(), [...others, ...on ? [trustKey(projectPath)] : [], ""].join("\n"));
}

export {
  automaticIsOn,
  setAutomatic
};
