import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KEY_TAG = /^\s*\[key\]\s*/i;

function readStdin() {
  return new Promise((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => (data += chunk));
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", () => resolve(data));
  });
}

function timestamp(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const offset = `${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} (UTC${offset})`;
}

function fenced(text) {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}text\n${text}\n${fence}`;
}

function append(file, title, entry) {
  mkdirSync(path.dirname(file), { recursive: true });
  if (!existsSync(file)) writeFileSync(file, `# ${title}\n`);
  appendFileSync(file, entry);
}

async function main() {
  const raw = await readStdin();
  const input = JSON.parse(raw || "{}");
  const prompt = typeof input.prompt === "string" ? input.prompt : "";
  if (!prompt.trim()) return;

  const root = process.env.CLAUDE_PROJECT_DIR ||
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
  const docs = path.join(root, "docs");
  const ts = timestamp();

  append(path.join(docs, "prompt-log.md"), "Prompt log", `\n## ${ts}\n\n${fenced(prompt)}\n`);

  if (KEY_TAG.test(prompt)) {
    const text = prompt.replace(KEY_TAG, "");
    append(path.join(docs, "key-prompts.md"), "Key prompts", `\n## ${ts}\n\n${fenced(text)}\n\nOutcome:\n`);
  }
}

main()
  .catch((err) => {
    try { process.stderr.write(`log-prompt hook: ${err?.message ?? err}\n`); } catch {}
  })
  .finally(() => process.exit(0));
