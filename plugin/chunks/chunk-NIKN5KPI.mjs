// src/utils/secrets.ts
var KNOWN = [
  ["a private key", /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY/],
  ["an Anthropic key", /\bsk-ant-[\w-]{16,}/],
  ["an API key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}/],
  ["a Stripe key", /\b[srp]k_live_[A-Za-z0-9]{16,}/],
  ["a GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ["a GitLab token", /\bglpat-[\w-]{18,}/],
  ["an npm token", /\bnpm_[A-Za-z0-9]{30,}/],
  ["an AWS key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ["a Slack token", /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/],
  ["a Google API key", /\bAIza[\w-]{35}/],
  ["a signed token (JWT)", /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/]
];
var URL_PASSWORD = /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]*:([^\s:/@]{6,})@/gi;
var ASSIGNMENT = /(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credential)s?["'`]?\s*(?:=|:)\s*(?:bearer\s+)?["'`]?([^\s"'`,;)]{12,})/gi;
var BEARER = /\bbearer\s+([\w.~+/-]{20,}=*)/gi;
function findSecret(text) {
  for (const [name, pattern] of KNOWN) {
    const m = pattern.exec(text);
    if (m && !isPlaceholder(m[0])) return name;
  }
  for (const m of text.matchAll(URL_PASSWORD)) if (!isPlaceholder(m[1])) return "a password in a URL";
  for (const m of [...text.matchAll(ASSIGNMENT), ...text.matchAll(BEARER)]) {
    if (looksRandom(m[1]) && !isPlaceholder(m[1])) return "a password or token";
  }
  return null;
}
function redactSecrets(text) {
  const cut = "[REDACTED]";
  text = text.replace(/-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z]+ )*PRIVATE KEY-----|$)/g, cut);
  for (const [, pattern] of KNOWN) text = text.replace(new RegExp(pattern.source, "g"), (m) => isPlaceholder(m) ? m : cut);
  text = text.replace(URL_PASSWORD, (m, value) => isPlaceholder(value) ? m : m.replace(`:${value}@`, `:${cut}@`));
  for (const pattern of [ASSIGNMENT, BEARER]) {
    text = text.replace(pattern, (m, value) => looksRandom(value) && !isPlaceholder(value) ? m.slice(0, m.lastIndexOf(value)) + cut : m);
  }
  return text;
}
function isPlaceholder(value) {
  return /^[$<{[%*]|\$\{|process\.env|os\.environ|\.\.\.|x{4,}|\*{3,}|0{8,}|example|placeholder|your[_-]|changeme|redacted|^pass(?:word)?$|^secret$/i.test(value);
}
function looksRandom(value) {
  if (/[/\\](?=.*[/\\])|^[\w-]+\.[a-z]{2,4}$|\(/.test(value)) return false;
  return /\d/.test(value) && /[A-Za-z]/.test(value) && !/^(?:[a-z]+|v?\d{1,8}|[a-z]+\d{1,4})(?:[-_.:](?:[a-z]+|v?\d{1,8}|[a-z]+\d{1,4}))*$/i.test(value);
}

export {
  findSecret,
  redactSecrets
};
