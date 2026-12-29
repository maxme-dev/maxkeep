/**
 * Questions that a person answers in a form in Claude Code. The server sends the
 * form and gets the answer straight from Claude Code, so it never passes through
 * the model. Where nobody can answer, such as in `claude -p`, it comes back empty.
 */

export interface ChoiceField { type: "string"; title: string; enum: string[]; default?: string }
export interface TextField { type: "string"; title: string; default?: string }
export type Fields = Record<string, ChoiceField | TextField>;
export type Answers = Record<string, string>;

/** Shows one form. Null if the person declined or closed it, or there is nobody to ask. */
export type AskForm = (message: string, fields: Fields) => Promise<Answers | null>;

/** Clients may cut a longer message, and what is approved must be what was shown. */
export const MESSAGE_LIMIT = 3500;

/**
 * In its terminal version, Claude Code 2.1.358 cuts the text of a form after a few lines.
 * Nobody should approve what they can't see, so a longer one isn't asked there.
 */
export class CutOffError extends Error {}
const TERMINAL_LINES = 3, TERMINAL_WIDTH = 76;
export const showsWhole = (message: string, terminal: boolean): boolean =>
  !terminal || message.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / TERMINAL_WIDTH)), 0) <= TERMINAL_LINES;
/** Not known counts as the terminal. */
export const inTerminalVersion = (env = process.env): boolean => (env.CLAUDE_CODE_ENTRYPOINT ?? "cli") === "cli";

/** Without a preset the person has to choose, so a form that nobody touched can't look like an answer. */
export const choice = (title: string, options: string[], preset?: string): ChoiceField =>
  ({ type: "string", title, enum: options, ...(preset === undefined ? {} : { default: preset }) });
/** The questions that have to be answered. */
export const required = (fields: Fields): string[] => Object.entries(fields).filter(([, f]) => "enum" in f && f.default === undefined).map(([k]) => k);
export const text = (title: string, preset?: string): TextField => ({ type: "string", title, ...(preset ? { default: preset } : {}) });

/** Text that others wrote, marked on each line, so that it can't pass for a part of the form. */
export const quoted = (s: string): string => s.split("\n").map((l) => `> ${l}`).join("\n");

/** Cuts a long text into parts that a form shows whole, at the ends of lines where possible. */
export function parts(message: string, limit = MESSAGE_LIMIT): string[] {
  const out: string[] = [];
  let rest = message;
  while (rest.length > limit) {
    const at = rest.lastIndexOf("\n", limit);
    const cut = at > limit / 2 ? at : limit;
    out.push(rest.slice(0, cut));
    rest = rest.slice(at > limit / 2 ? cut + 1 : cut);
    // A quoted line that was cut in the middle goes on as one.
    if (cut === limit) rest = `> ${rest}`;
  }
  return [...out, rest];
}

const READ_ON = "Read on", STOP = "Stop here";

/** Asks after the whole message was shown, with a form for each part if it is long. */
export async function askLong(ask: AskForm, message: string, fields: Fields): Promise<Answers | null> {
  const all = parts(message);
  for (const [i, part] of all.slice(0, -1).entries()) {
    const a = await ask(`${part}\n\n(Part ${i + 1} of ${all.length})`, { go: choice("Next", [READ_ON, STOP], READ_ON) });
    if (a?.go !== READ_ON) return null;
  }
  return ask(all.at(-1)!, fields);
}

/**
 * The questions of a terminal command as forms. What it prints is shown with its next
 * question, and `rest` gives what came after the last one.
 */
export function asForms(ask: AskForm): { ask: (question: string) => Promise<string | null>; print: (text: string) => void; rest: () => string } {
  let printed: string[] = [];
  const rest = () => { const all = printed.join("\n").trim(); printed = []; return all; };
  return {
    rest,
    print: (line) => { printed.push(line); },
    ask: async (question) => {
      const yesNo = /\s*\[y\/N\]\s*$/i;
      const q = question.trim();
      const isYesNo = yesNo.test(q);
      const label = q.replace(yesNo, "").replace(/:$/, "");
      const a = await askLong(ask, [rest(), label].filter(Boolean).join("\n\n"), { answer: isYesNo ? choice("Your answer", ["No", "Yes"]) : text("Your answer") });
      if (!a) return null;
      return isYesNo ? (a.answer === "Yes" ? "y" : "n") : a.answer ?? "";
    },
  };
}
