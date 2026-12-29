import type { Writable } from "node:stream";

/**
 * Waits until what was written to a stream is out. On macOS a pipe takes it in parts, and
 * leaving at once cuts off the rest. Never waits longer than `ms`: the reader may be gone.
 */
export function finishOutput(stream: Writable, ms = 1000): Promise<void> {
  return new Promise((done) => {
    const timer = setTimeout(done, ms);
    const end = () => { clearTimeout(timer); done(); };
    stream.once("error", end); // nobody reads it any more
    stream.write("", end);
  });
}
