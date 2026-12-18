#!/usr/bin/env node
// hourlog-cli-version:0.4.0
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// src/cli/cli.ts
var path8 = __toESM(require("node:path"));
var import_node_util = require("node:util");

// src/core/categories.ts
var path5 = __toESM(require("node:path"));

// src/core/agents.ts
var fs = __toESM(require("node:fs"));
var path = __toESM(require("node:path"));
var SNIPPET_START = "<!-- hourlog:start -->";
var SNIPPET_END = "<!-- hourlog:end -->";
var INSTRUCTION_FILES = ["AGENTS.md", "CLAUDE.md"];
function agentSnippet(config) {
  return `${SNIPPET_START}
## Time tracking (Hourlog)

If the person started the Hourlog timer and asks you to close the session (or you finish the work), close it with:

\`\`\`
node .hourlog/hourlog.js stop --title "..." --description "..." --category "<category>" [--reference "..."]
\`\`\`

The minutes, date and times come from the timer: do not provide them. If the command says no timer is running, do not make one up: tell the person. Only in that case, or if they ask you to, record an estimate with:

\`\`\`
node .hourlog/hourlog.js add --title "..." --description "..." --minutes N --category "<category>" [--reference "..."]
\`\`\`

Entries are marked as done with an AI agent by default. If the person asks you to log work they did themselves, without an agent (for example something from two days ago, which you also place with \`--date YYYY-MM-DD\`), add \`--manual\` to \`add\` (or \`stop\`) so it is marked as manual. Use \`--manual\` only if the person said so; never guess it.

To check or start the timer:

\`\`\`
node .hourlog/hourlog.js status
node .hourlog/hourlog.js start [--ago N]
\`\`\`

- \`status\` only reports. Run \`start\` only if the person asks you to; \`--ago N\` starts it N minutes ago. If one is already running, it fails: do not restart it or write \`.hourlog/timer.json\` by hand.
- Never discard a timer on your own initiative. \`node .hourlog/hourlog.js cancel --confirm\` throws the running timer away without recording anything, and that time is lost: use it only if the person expressly asks you to. Without \`--confirm\` it refuses and tells you how much time would be lost.
- Valid categories: ${config.categories.join(", ")}.

To read the hours (they only read, they change nothing):

\`\`\`
node .hourlog/hourlog.js list [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--status proposed|confirmed] [--team] [--json]
node .hourlog/hourlog.js stats [--team] [--json]
node .hourlog/hourlog.js report [--print]
\`\`\`

- Use these instead of reading or adding up the CSVs yourself: they apply the same rules as VS Code (only confirmed entries count, the week goes from Monday to Sunday).
- By default they show the person's own hours; \`--team\` adds up everyone. \`report\` always covers everyone and saves a new file in \`hourlog/reports/\`; run it only if the person asks for a report.

Categories are shared by the whole team. You can manage them like the person can:

\`\`\`
node .hourlog/hourlog.js category list
node .hourlog/hourlog.js category add "<name>"
node .hourlog/hourlog.js category rename "<old>" "<new>"
node .hourlog/hourlog.js category remove "<name>" [--move-to "<other>"] --confirm
\`\`\`

- Use \`category add\` only if the person asks you to, or if none of the existing categories fits what you did. Use \`category rename\` only if the person asks you to; it renames the category in every person's entries too.
- \`category remove\` also changes the CSV of every person (the entries that use it move to \`--move-to\`), and it cannot be undone. Never run it with \`--confirm\` on your own initiative: only if the person expressly asked you to remove that category. Without \`--confirm\` it refuses and tells you what would change.

Proposals (the entries you record are saved as \`proposed\` and do not count until they are approved):

\`\`\`
node .hourlog/hourlog.js proposals
node .hourlog/hourlog.js approve --row N --confirm
node .hourlog/hourlog.js reject --row N --confirm
\`\`\`

- \`proposals\` lists them with a row number. It changes nothing.
- Never approve or reject a proposal on your own initiative, and never approve your own. Run \`approve\` or \`reject\` with \`--confirm\` only after the person has expressly told you, in this conversation, to approve or reject that proposal. \`reject\` deletes the entry and cannot be undone. Without \`--confirm\` they refuse and show you the entry. Use \`--all\` instead of \`--row N\` only if the person asked for all of them.
- Do not edit the hours CSVs by hand: always use these commands. If one fails, read the error and fix the data.
- The time is an honest estimate of your part of the session; do not invent long durations.
${SNIPPET_END}
`;
}
function writeAgentsSnippet(config, fileName, create) {
  const file = path.join(config.root, fileName);
  const snippet = agentSnippet(config);
  let text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const start = text.indexOf(SNIPPET_START);
  const end = text.indexOf(SNIPPET_END);
  if (start === -1 !== (end === -1) || start !== -1 && end < start) {
    throw new Error(`${fileName} has an unpaired Hourlog marker; fix it by hand. The file was not modified.`);
  }
  const hasBlock = start !== -1;
  if (!hasBlock && !create) return false;
  if (hasBlock) {
    text = text.slice(0, start) + snippet.trimEnd() + text.slice(end + SNIPPET_END.length);
  } else {
    text = text ? text.replace(/\s*$/, "\n\n") + snippet : snippet;
  }
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === text) return false;
  fs.writeFileSync(file, text, "utf8");
  return true;
}

// src/core/config.ts
var import_node_child_process = require("node:child_process");
var fs4 = __toESM(require("node:fs"));
var os2 = __toESM(require("node:os"));
var path4 = __toESM(require("node:path"));

// src/core/entries.ts
var fs3 = __toESM(require("node:fs"));
var path3 = __toESM(require("node:path"));

// src/core/csv.ts
function parseCsv(text) {
  text = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += c;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0] === ""));
}
function formatRow(fields) {
  return fields.map(formatField).join(",");
}
function formatField(value) {
  return /[",\r\n]|^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

// src/core/lock.ts
var import_node_crypto = require("node:crypto");
var fs2 = __toESM(require("node:fs"));
var os = __toESM(require("node:os"));
var path2 = __toESM(require("node:path"));
var held = /* @__PURE__ */ new Set();
var sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
var lockFileFor = (file) => path2.join(os.tmpdir(), `hourlog-${(0, import_node_crypto.createHash)("sha1").update(path2.resolve(file)).digest("hex").slice(0, 16)}.lock`);
function withFileLock(file, fn, options = {}) {
  const { timeoutMs = 5e3, staleMs = 3e4 } = options;
  const key = path2.resolve(file);
  if (held.has(key)) return fn();
  const lock = lockFileFor(file);
  const deadline = Date.now() + timeoutMs;
  let fd;
  let busy;
  for (; ; ) {
    try {
      fd = fs2.openSync(lock, "wx");
      break;
    } catch (e) {
      busy = e;
      if (!["EEXIST", "EPERM", "EACCES", "EBUSY"].includes(busy.code ?? "")) throw e;
    }
    try {
      if (Date.now() - fs2.statSync(lock).mtimeMs > staleMs) {
        fs2.unlinkSync(lock);
        continue;
      }
    } catch {
      continue;
    }
    if (Date.now() > deadline) {
      if (busy?.code === "EPERM" || busy?.code === "EACCES") throw busy;
      throw new Error(`${path2.basename(file)} is being modified by another process; try again in a moment.`);
    }
    sleep(20);
  }
  held.add(key);
  try {
    return fn();
  } finally {
    held.delete(key);
    fs2.closeSync(fd);
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        fs2.unlinkSync(lock);
        break;
      } catch (e) {
        if (e.code === "ENOENT") break;
        sleep(10);
      }
    }
  }
}

// src/core/entries.ts
var COLUMNS = [
  "date",
  "minutes",
  "start",
  "end",
  "title",
  "description",
  "reference",
  "category",
  "with_agent",
  "status"
];
var DEFAULT_CATEGORIES = ["code", "documentation", "meeting", "review", "presentation", "other"];
var plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
function normalizeCategory(value, categories) {
  return categories.find((c) => plain(c) === plain(value));
}
function isValidDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d;
}
function validateEntry(e, categories) {
  const errors = [];
  if (!isValidDate(e.date)) {
    errors.push(`invalid date "${e.date}" (format YYYY-MM-DD)`);
  }
  if (!Number.isInteger(e.minutes) || e.minutes < 1 || e.minutes > 1440) {
    errors.push(`invalid minutes "${e.minutes}" (integer between 1 and 1440)`);
  }
  for (const [name, value] of [["start", e.start], ["end", e.end]]) {
    if (value !== "" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
      errors.push(`invalid ${name} "${value}" (format HH:MM)`);
    }
  }
  if (!e.title.trim()) errors.push("title is empty");
  if (!e.description.trim()) errors.push("description is empty");
  if (!categories.includes(e.category)) {
    errors.push(`category "${e.category}" is not valid; use one of: ${categories.join(", ")}`);
  }
  if (e.with_agent !== "yes" && e.with_agent !== "no") errors.push("with_agent must be yes or no");
  if (e.status !== "proposed" && e.status !== "confirmed") errors.push("status must be proposed or confirmed");
  return errors;
}
function fromFields(fields, header, categories) {
  const get = (name) => (fields[header.indexOf(name)] ?? "").trim();
  const agent = plain(get("with_agent"));
  return {
    date: get("date"),
    minutes: Number(get("minutes")),
    start: get("start"),
    end: get("end"),
    title: get("title"),
    description: get("description"),
    reference: get("reference"),
    category: normalizeCategory(get("category"), categories) ?? get("category"),
    with_agent: agent === "yes" || agent === "no" ? agent : get("with_agent"),
    status: plain(get("status"))
  };
}
function toFields(e) {
  return [
    e.date,
    String(e.minutes),
    e.start,
    e.end,
    e.title,
    e.description,
    e.reference,
    e.category,
    e.with_agent,
    e.status
  ];
}
function parseEntries(text, categories) {
  const rows = parseCsv(text);
  if (rows.length === 0) return { entries: [], errors: [] };
  const header = rows[0].map((h) => h.trim());
  const missing = COLUMNS.filter((c) => !header.includes(c));
  if (missing.length) return { entries: [], errors: [`header: missing columns ${missing.join(", ")}`] };
  const entries = [];
  const errors = [];
  rows.slice(1).forEach((fields, i) => {
    const entry = fromFields(fields, header, categories);
    const errs = validateEntry(entry, categories);
    if (errs.length) errors.push(`row ${i + 2}: ${errs.join("; ")}`);
    else entries.push(entry);
  });
  return { entries, errors };
}
function readEntries(file, categories) {
  if (!fs3.existsSync(file)) return { entries: [], errors: [] };
  return parseEntries(fs3.readFileSync(file, "utf8"), categories);
}
function listCsvFiles(dir) {
  if (!fs3.existsSync(dir)) return [];
  return fs3.readdirSync(dir).filter((f) => f.endsWith(".csv")).sort().map((f) => path3.join(dir, f));
}
function cleanEntry(entry, categories) {
  const clean = {
    ...entry,
    title: entry.title.trim(),
    description: entry.description.trim(),
    reference: entry.reference.trim(),
    category: normalizeCategory(entry.category, categories) ?? entry.category
  };
  const errors = validateEntry(clean, categories);
  if (errors.length) throw new Error(errors.join("\n"));
  return clean;
}
function appendEntry(file, entry, categories) {
  const clean = cleanEntry(entry, categories);
  return withFileLock(file, () => appendRow(file, clean));
}
function appendRow(file, clean) {
  const header = formatRow(COLUMNS) + "\n";
  let prefix = "";
  if (!fs3.existsSync(file) || fs3.statSync(file).size === 0) {
    fs3.mkdirSync(path3.dirname(file), { recursive: true });
    prefix = header;
  } else {
    const text = fs3.readFileSync(file, "utf8");
    const firstRow = parseCsv(text)[0]?.map((h) => h.trim()) ?? [];
    if (COLUMNS.some((c) => !firstRow.includes(c))) {
      throw new Error(`${file} does not have the Hourlog header; it was not modified.`);
    }
    if (!text.endsWith("\n")) prefix = "\n";
  }
  fs3.appendFileSync(file, prefix + formatRow(toFields(clean)) + "\n", "utf8");
  return clean;
}
function updateEntries(file, categories, fn) {
  return withFileLock(file, () => rewriteEntries(file, categories, fn));
}
function rewriteEntries(file, categories, fn) {
  const { entries, errors } = readEntries(file, categories);
  if (errors.length) throw new Error(`The file has errors; fix them before modifying it:
${errors.join("\n")}`);
  let changed = 0;
  const next = [];
  entries.forEach((e, i) => {
    const r = fn(e, i);
    if (r === void 0) next.push(e);
    else {
      changed++;
      if (r !== null) next.push(r);
    }
  });
  if (changed === 0) return 0;
  const text = [formatRow(COLUMNS), ...next.map((e) => formatRow(toFields(e)))].join("\n") + "\n";
  const tmp = `${file}.tmp`;
  fs3.writeFileSync(tmp, text, "utf8");
  fs3.renameSync(tmp, file);
  return changed;
}
function reassignCategory(file, categories, from, to) {
  if (!fs3.existsSync(file)) return 0;
  return updateEntries(file, categories, (e) => e.category === from ? { ...e, category: to } : void 0);
}
function updateEntryAt(file, categories, index, expected, next) {
  const replacement = next === null ? null : cleanEntry(next, categories);
  const key = JSON.stringify(expected);
  return updateEntries(file, categories, (e, i) => i === index && JSON.stringify(e) === key ? replacement : void 0) > 0;
}

// src/core/config.ts
var CONFIG_FILE = ".hourlog.json";
var LOCAL_CONFIG_FILE = ".hourlog.local.json";
var slug = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "person";
var DEFAULT_DIR = "hourlog";
function gitUserName(cwd) {
  try {
    const name = (0, import_node_child_process.execFileSync)("git", ["config", "user.name"], {
      cwd,
      encoding: "utf8",
      timeout: 2e3,
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
    return name || void 0;
  } catch {
    return void 0;
  }
}
function findConfigDir(start) {
  let dir = path4.resolve(start);
  for (; ; ) {
    if (fs4.existsSync(path4.join(dir, CONFIG_FILE)) || fs4.existsSync(path4.join(dir, LOCAL_CONFIG_FILE))) return dir;
    const parent = path4.dirname(dir);
    if (parent === dir) return void 0;
    dir = parent;
  }
}
function readJson(file) {
  if (!fs4.existsSync(file)) return {};
  try {
    return JSON.parse(fs4.readFileSync(file, "utf8"));
  } catch {
    throw new Error(`${file} is not valid JSON.`);
  }
}
function loadConfig(start, overrides = {}) {
  const root = findConfigDir(start) ?? path4.resolve(start);
  const stored = readJson(path4.join(root, CONFIG_FILE));
  const local = readJson(path4.join(root, LOCAL_CONFIG_FILE));
  let person;
  let personSource;
  if (overrides.person) [person, personSource] = [overrides.person, "override"];
  else if (local.person) [person, personSource] = [local.person, "local"];
  else if (stored.person) [person, personSource] = [stored.person, "shared"];
  else {
    const git = gitUserName(root);
    [person, personSource] = git ? [git, "git"] : [os2.userInfo().username, "system"];
  }
  const file = overrides.file || local.file || stored.file || `${DEFAULT_DIR}/entries/${slug(person)}.csv`;
  const categories = stored.categories?.length ? stored.categories : DEFAULT_CATEGORIES;
  return {
    root,
    person,
    personSource,
    file: path4.resolve(root, file),
    reportsDir: path4.resolve(root, DEFAULT_DIR, "reports"),
    categories
  };
}
function updateJson(root, name, patch) {
  const file = path4.join(root, name);
  const current = readJson(file);
  fs4.writeFileSync(file, JSON.stringify({ ...current, ...patch }, null, 2) + "\n", "utf8");
}
var updateStoredConfig = (root, patch) => updateJson(root, CONFIG_FILE, patch);

// src/core/categories.ts
var MAX_CATEGORY = 40;
function categoryNameError(raw, categories, current) {
  const name = raw.trim();
  if (!name) return "The name cannot be empty";
  if (name.length > MAX_CATEGORY) return `At most ${MAX_CATEGORY} characters`;
  const same = normalizeCategory(name, categories);
  if (same && same !== current) return "That category already exists";
  return void 0;
}
var csvFiles = (config) => listCsvFiles(path5.dirname(config.file));
function countCategory(config, name) {
  return csvFiles(config).reduce(
    (n, f) => n + readEntries(f, config.categories).entries.filter((e) => e.category === name).length,
    0
  );
}
function moveEntries(config, from, to) {
  let moved = 0;
  const failed = [];
  for (const f of csvFiles(config)) {
    try {
      moved += reassignCategory(f, config.categories, from, to);
    } catch (e) {
      failed.push(`${path5.basename(f)}: ${e.message.replace(/\s*\n\s*/g, " ")}`);
    }
  }
  return { moved, failed };
}
function saveCategoryList(config, categories) {
  updateStoredConfig(config.root, { categories });
  const warnings = [];
  for (const f of INSTRUCTION_FILES) {
    try {
      writeAgentsSnippet({ root: config.root, categories }, f, false);
    } catch (e) {
      warnings.push(e.message);
    }
  }
  return warnings;
}

// src/core/report.ts
function formatMinutes(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h} h ${String(m).padStart(2, "0")} min (${(min / 60).toFixed(2)} h)`;
}
function formatShort(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
}
function groupMinutes(entries, key) {
  const totals = /* @__PURE__ */ new Map();
  for (const e of entries) totals.set(key(e), (totals.get(key(e)) ?? 0) + e.minutes);
  return [...totals].sort((a, b) => b[1] - a[1]);
}
var table = (title, rows) => [`### ${title}`, "", "| | Time |", "| --- | --- |", ...rows.map(([k, v]) => `| ${k} | ${formatMinutes(v)} |`), ""].join("\n");
function buildReport(byPerson) {
  const all = Object.values(byPerson).flat();
  const confirmed = all.filter((e) => e.status === "confirmed");
  const pending = all.length - confirmed.length;
  const sum = (es) => es.reduce((a, e) => a + e.minutes, 0);
  const out = ["# Hours log", ""];
  out.push(`Total confirmed: **${formatMinutes(sum(confirmed))}**.`);
  const withAgent = sum(confirmed.filter((e) => e.with_agent === "yes"));
  out.push(`Of which with an AI agent: ${formatMinutes(withAgent)}.`, "");
  if (pending) out.push(`> ${pending} entry(ies) with status "proposed" are not counted until they are confirmed.`, "");
  const people = Object.entries(byPerson).map(([name, es]) => [
    name,
    sum(es.filter((e) => e.status === "confirmed"))
  ]);
  out.push(table("By person", people));
  out.push(table("By category", groupMinutes(confirmed, (e) => e.category)));
  out.push(table("By reference", groupMinutes(confirmed, (e) => e.reference || "(no reference)")));
  out.push(table("With AI agent", groupMinutes(confirmed, (e) => e.with_agent === "yes" ? "With agent" : "Without agent")));
  return out.join("\n");
}

// src/core/stats.ts
var pad = (n) => String(n).padStart(2, "0");
var dateString = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function buildStats(entries, now = /* @__PURE__ */ new Date()) {
  const confirmed = entries.filter((e) => e.status === "confirmed");
  const sum = (es) => es.reduce((a, e) => a + e.minutes, 0);
  const sinceMonday = (now.getDay() + 6) % 7;
  const monday = dateString(new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday));
  const sunday = dateString(new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday + 6));
  const today2 = dateString(now);
  const month = today2.slice(0, 7);
  return {
    today: sum(confirmed.filter((e) => e.date === today2)),
    week: sum(confirmed.filter((e) => e.date >= monday && e.date <= sunday)),
    month: sum(confirmed.filter((e) => e.date.startsWith(month))),
    total: sum(confirmed),
    withAgent: sum(confirmed.filter((e) => e.with_agent === "yes")),
    pending: entries.length - confirmed.length,
    byCategory: groupMinutes(confirmed, (e) => e.category),
    byReference: groupMinutes(confirmed, (e) => e.reference || "(no reference)")
  };
}
function buildTeamStats(byPerson, now = /* @__PURE__ */ new Date()) {
  const people = Object.entries(byPerson).map(([name, es]) => [
    name,
    es.filter((e) => e.status === "confirmed").reduce((a, e) => a + e.minutes, 0)
  ]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return { ...buildStats(Object.values(byPerson).flat(), now), byPerson: people };
}

// src/core/team.ts
var fs5 = __toESM(require("node:fs"));
var path6 = __toESM(require("node:path"));
function readTeam(config) {
  const files = listCsvFiles(path6.dirname(config.file));
  const byPerson = {};
  const problems = [];
  for (const f of files) {
    const { entries, errors } = readEntries(f, config.categories);
    byPerson[path6.basename(f, ".csv")] = entries;
    problems.push(...errors.map((e) => `${path6.basename(f)}: ${e}`));
  }
  return { files, byPerson, problems };
}
function writeReport(config, now = /* @__PURE__ */ new Date()) {
  const { files, byPerson, problems } = readTeam(config);
  if (!files.length) return void 0;
  let content = buildReport(byPerson);
  if (problems.length) content += `
## Rows ignored because of errors

${problems.map((p) => `- ${p}`).join("\n")}
`;
  const pad4 = (n) => String(n).padStart(2, "0");
  const stamp = `${pad4(now.getHours())}${pad4(now.getMinutes())}${pad4(now.getSeconds())}`;
  const file = path6.join(config.reportsDir, `report-${dateString(now)}-${stamp}.md`);
  fs5.mkdirSync(config.reportsDir, { recursive: true });
  fs5.writeFileSync(file, content, "utf8");
  return { file, content, problems };
}

// src/core/timer.ts
var fs6 = __toESM(require("node:fs"));
var path7 = __toESM(require("node:path"));
var TIMER_FILE = path7.join(".hourlog", "timer.json");
var pad2 = (n) => String(n).padStart(2, "0");
var dateOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
var timeOf = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
var timerPath = (root) => path7.join(root, TIMER_FILE);
function readTimer(root) {
  try {
    const data = JSON.parse(fs6.readFileSync(timerPath(root), "utf8"));
    return Number.isFinite(data?.start) ? { start: data.start } : void 0;
  } catch {
    return void 0;
  }
}
function writeTimer(root, state) {
  const file = timerPath(root);
  fs6.mkdirSync(path7.dirname(file), { recursive: true });
  fs6.writeFileSync(file, JSON.stringify(state) + "\n", "utf8");
}
function clearTimer(root) {
  fs6.rmSync(timerPath(root), { force: true });
}
function elapsedFields(start, now = Date.now()) {
  return {
    date: dateOf(new Date(start)),
    start: timeOf(new Date(start)),
    end: timeOf(new Date(now)),
    minutes: Math.max(1, Math.round((now - start) / 6e4))
  };
}

// src/cli/cli.ts
var VERSION = false ? "development" : "0.4.0";
var HELP = `Hourlog ${VERSION} - time tracking

Usage:
  hourlog start [--ago N]
  hourlog status
  hourlog cancel --confirm
  hourlog add --title "..." --description "..." --minutes N [options]
  hourlog stop --title "..." --description "..." [options]
  hourlog validate
  hourlog list [--from DATE] [--to DATE] [--status S] [--team] [--json]
  hourlog stats [--team] [--json]
  hourlog report [--print]
  hourlog category list
  hourlog category add "name"
  hourlog category rename "old" "new"
  hourlog category remove "name" [--move-to "other"] --confirm
  hourlog proposals
  hourlog approve (--row N | --all) --confirm
  hourlog reject (--row N | --all) --confirm

Options of start (starts the timer, the same one the extension uses):
  --ago N   start N minutes ago (0 to 1440; default 0). Fails if one is already running.

status shows whether a timer is running and since when. It changes nothing.

cancel --confirm discards the running timer WITHOUT recording anything; the time is lost.
  Use it only if the person has expressly asked you to. Without --confirm it refuses, changes
  nothing, and tells you how much time would be lost.

list shows entries with their row number (the one approve and reject use). By default, yours; with
  --team, those of every person. --from/--to (YYYY-MM-DD) filter by date, --status is proposed,
  confirmed or all (default). --json prints them as JSON. It changes nothing.

stats shows today, this week (Monday to Sunday), this month, the total, the share with an AI agent
  and the breakdown by category and reference. Only confirmed entries count. With --team it adds up
  every person and shows the breakdown by person. --json prints it as JSON. It changes nothing.

report writes the Markdown report of every person to hourlog/reports/report-DATE-TIME.md (a new
  file each time) and prints its path; --print also prints the content. Same report as VS Code.

category list shows the valid categories. category add adds one (use it only if the person asks, or
  if none fits). category remove deletes one and ALSO changes the CSV of every person: the entries
  that use it move to --move-to (required if any does). It cannot be undone, so it refuses without
  --confirm; use --confirm only if the person expressly asked you to remove that category.
  category rename changes the name in the list and in the entries of every person (use it only if
  the person asks).
  Both keep .hourlog.json and the AGENTS.md / CLAUDE.md blocks up to date.

proposals lists the entries with status proposed in your CSV, with a row number. It changes nothing.
approve confirms a proposal; reject deletes it (it cannot be undone). Both refuse without --confirm
  and show you the entry. Use --confirm only after the person expressly told you, in this
  conversation, to approve or reject it; never approve your own proposals on your own initiative.
  --all applies to every proposal; use it only if the person asked for all of them.

Options of add:
  --date YYYY-MM-DD   (default: today)
  --start HH:MM --end HH:MM   (if you do not give --minutes, it is computed from these)
  --reference "..."   issue, ticket, URL...
  --category "..."    default: the first category (code)
  --manual            the work was done by the person without an AI agent (for example, when they
                      ask you to log something they did by hand); the entry gets with_agent=no.
                      Use it only if the person said so; otherwise the entry is marked as agent.

Options of stop (closes the timer the person started in VS Code):
  The minutes, date and start and end times come from the timer; do not provide them.
  Accepts --reference, --category and --manual. Fails if no timer is running.

General options:
  --file PATH   CSV to use (default: the one in .hourlog.local.json or .hourlog.json)
  --person NAME   (default: the one in .hourlog.local.json; if missing, git user.name)

The entries created by this command have with_agent=yes (with_agent=no if you pass --manual) and
status=proposed:
the person must confirm them from the extension. Do not edit the CSV by hand.`;
var pad3 = (n) => String(n).padStart(2, "0");
var today = () => {
  const d = /* @__PURE__ */ new Date();
  return `${d.getFullYear()}-${pad3(d.getMonth() + 1)}-${pad3(d.getDate())}`;
};
var toMin = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}
function parseCommandLine() {
  try {
    return (0, import_node_util.parseArgs)({
      allowPositionals: true,
      options: {
        title: { type: "string" },
        description: { type: "string" },
        minutes: { type: "string" },
        ago: { type: "string" },
        date: { type: "string" },
        start: { type: "string" },
        end: { type: "string" },
        reference: { type: "string" },
        category: { type: "string" },
        "move-to": { type: "string" },
        row: { type: "string" },
        from: { type: "string" },
        to: { type: "string" },
        status: { type: "string" },
        team: { type: "boolean" },
        json: { type: "boolean" },
        print: { type: "boolean" },
        all: { type: "boolean" },
        file: { type: "string" },
        person: { type: "string" },
        confirm: { type: "boolean" },
        manual: { type: "boolean" },
        version: { type: "boolean", short: "v" },
        help: { type: "boolean", short: "h" }
      }
    });
  } catch (e) {
    const err = e;
    const option = /'(-{1,2}[\w-]+)/.exec(err.message)?.[1] ?? "an option";
    if (err.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") {
      fail(`unknown option ${option}. Run "hourlog --help" to see the valid options.`);
    }
    if (err.code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE") {
      if (/ambiguous/.test(err.message)) fail(`the value of ${option} starts with a dash. Write it as ${option}=VALUE.`);
      if (/does not take an argument/.test(err.message)) fail(`${option} does not take a value.`);
      fail(`${option} needs a value.`);
    }
    fail(err.message);
  }
}
function categoryCommand(config, action, rawName, rawNewName, values) {
  const cats = config.categories;
  if (action === "list") return console.log(cats.join("\n"));
  if (action !== "add" && action !== "remove" && action !== "rename") {
    fail('use "category list", "category add NAME", "category rename OLD NEW" or "category remove NAME".');
  }
  if (rawName === void 0) fail(`category ${action} needs the name of the category.`);
  const name = rawName.trim();
  if (action === "rename") {
    const current = normalizeCategory(name, cats);
    if (!current) fail(`category "${name}" does not exist. Valid categories: ${cats.join(", ")}.`);
    if (rawNewName === void 0) fail('category rename needs the old and the new name: category rename "old" "new".');
    const next = rawNewName.trim();
    const problem = categoryNameError(next, cats, current);
    if (problem) fail(`${problem}: "${next}". Valid categories: ${cats.join(", ")}.`);
    if (next === current) fail(`"${current}" already has that name. Nothing was changed.`);
    const during = { ...config, categories: [...cats, next] };
    saveCategoryList(config, during.categories);
    const { moved, failed } = moveEntries(during, current, next);
    if (failed.length) {
      moveEntries(during, next, current);
      saveCategoryList(config, cats);
      fail(`"${current}" was not renamed because these files could not be updated: ${failed.join(" | ")}`);
    }
    const final = cats.map((c) => c === current ? next : c);
    const warnings2 = saveCategoryList(config, final);
    console.log(`Category "${current}" is now "${next}" (${moved} ${moved === 1 ? "entry" : "entries"} updated). Valid categories: ${final.join(", ")}.`);
    for (const w of warnings2) console.error(`Warning: ${w}`);
    return;
  }
  if (action === "add") {
    const problem = categoryNameError(name, cats);
    if (problem) fail(`${problem}: "${name}". Valid categories: ${cats.join(", ")}.`);
    const warnings2 = saveCategoryList(config, [...cats, name]);
    console.log(`Category "${name}" added. Valid categories: ${[...cats, name].join(", ")}.`);
    for (const w of warnings2) console.error(`Warning: ${w}`);
    return;
  }
  const old = normalizeCategory(name, cats);
  if (!old) fail(`category "${name}" does not exist. Valid categories: ${cats.join(", ")}.`);
  if (cats.length <= 1) fail("at least one category must remain.");
  const others = cats.filter((c) => c !== old);
  const used = countCategory(config, old);
  let target;
  if (used > 0) {
    if (values["move-to"] === void 0) {
      fail(
        `"${old}" is used by ${used} ${used === 1 ? "entry" : "entries"}. Say where they should go with --move-to (one of: ${others.join(", ")}). Nothing was changed.`
      );
    }
    target = normalizeCategory(values["move-to"], others);
    if (!target) fail(`--move-to "${values["move-to"]}" is not one of the remaining categories: ${others.join(", ")}.`);
  } else if (values["move-to"] !== void 0) {
    fail(`no entry uses "${old}", so --move-to is not needed.`);
  }
  if (!values.confirm) {
    fail(
      `refusing to remove "${old}": ${target ? `the ${used} ${used === 1 ? "entry" : "entries"} that use it, in the CSV of every person, would move to "${target}"; ` : "no entry uses it; "}this cannot be undone. Nothing was changed. If the person expressly asked you to remove it, repeat the command with --confirm.`
    );
  }
  if (target) {
    const { failed } = moveEntries(config, old, target);
    if (failed.length) {
      fail(`"${old}" was not removed because these files could not be updated: ${failed.join(" | ")}`);
    }
  }
  const warnings = saveCategoryList(config, others);
  console.log(
    `Category "${old}" removed${target ? `; its ${used} ${used === 1 ? "entry" : "entries"} moved to "${target}"` : ""}. Valid categories: ${others.join(", ")}.`
  );
  for (const w of warnings) console.error(`Warning: ${w}`);
}
var warnProblems = (problems) => {
  if (problems.length) console.error(`Warning: ${problems.length} row(s) with errors were ignored:
${problems.map((p) => `  ${p}`).join("\n")}`);
};
function loadScope(config, team) {
  if (team) return readTeam(config);
  const { entries, errors } = readEntries(config.file, config.categories);
  const name = path8.basename(config.file, ".csv");
  return { byPerson: { [name]: entries }, problems: errors.map((e) => `${path8.basename(config.file)}: ${e}`) };
}
function listCommand(config, values) {
  const { from, to } = values;
  for (const [flag, v] of [["--from", from], ["--to", to]]) {
    if (v !== void 0 && !isValidDate(v)) fail(`${flag} must be a real date as YYYY-MM-DD.`);
  }
  if (from && to && from > to) fail("--from is after --to.");
  const status = values.status ?? "all";
  if (!["all", "proposed", "confirmed"].includes(status)) fail("--status must be proposed, confirmed or all.");
  const { byPerson, problems } = loadScope(config, values.team);
  const rows = Object.entries(byPerson).flatMap(
    ([person, entries]) => entries.map((entry, i) => ({ person, row: i + 1, ...entry }))
  ).filter(
    (r) => (!from || r.date >= from) && (!to || r.date <= to) && (status === "all" || r.status === status)
  );
  warnProblems(problems);
  if (values.json) return console.log(JSON.stringify(rows, null, 2));
  if (!rows.length) return console.log("No entries.");
  for (const r of rows) {
    const who = values.team ? `${r.person} ` : "";
    const ref = r.reference ? ` [${r.reference}]` : "";
    const agent = r.with_agent === "yes" ? " (agent)" : "";
    console.log(`${who}row ${r.row}: ${r.date}, ${formatShort(r.minutes)}, ${r.category}, "${r.title}"${ref}${agent}, ${r.status}`);
  }
  const total = rows.filter((r) => r.status === "confirmed").reduce((n, r) => n + r.minutes, 0);
  console.log(`${rows.length} ${rows.length === 1 ? "entry" : "entries"}; confirmed time: ${formatShort(total)}.`);
}
function statsCommand(config, values) {
  const { byPerson, problems } = loadScope(config, values.team);
  const st = values.team ? buildTeamStats(byPerson) : buildStats(Object.values(byPerson).flat());
  warnProblems(problems);
  if (values.json) return console.log(JSON.stringify({ scope: values.team ? "team" : "me", ...st }, null, 2));
  const pct = st.total ? Math.round(st.withAgent / st.total * 100) : 0;
  console.log(values.team ? "Statistics of the team (confirmed entries only):" : `Statistics of ${config.person} (confirmed entries only):`);
  console.log(`  Today: ${formatShort(st.today)}`);
  console.log(`  This week: ${formatShort(st.week)}`);
  console.log(`  This month: ${formatShort(st.month)}`);
  console.log(`  Total: ${formatShort(st.total)}`);
  console.log(`  With AI agent: ${formatShort(st.withAgent)} (${pct}%)`);
  console.log(`  Unconfirmed proposals: ${st.pending}`);
  const section = (title, rows) => {
    if (!rows.length) return;
    console.log(`${title}:`);
    for (const [k, v] of rows) console.log(`  ${k}: ${formatShort(v)}`);
  };
  if (values.team) section("By person", st.byPerson);
  section("By category", st.byCategory);
  section("By reference", st.byReference);
}
function reportCommand(config, values) {
  const report = writeReport(config);
  if (!report) fail("there are no hours CSVs yet, so there is nothing to report.");
  warnProblems(report.problems);
  console.log(`Report saved to ${report.file}`);
  if (values.print) console.log(`
${report.content}`);
}
var describe = (e) => `${e.date}, ${e.minutes} min, ${e.category}, "${e.title}"`;
function proposalCommand(config, command, values) {
  const { entries, errors } = readEntries(config.file, config.categories);
  if (errors.length) fail(`${config.file}
${errors.join("\n")}`);
  const pending = entries.map((e2, i) => ({ e: e2, row: i + 1 })).filter((x) => x.e.status === "proposed");
  if (command === "proposals") {
    if (!pending.length) return console.log("No proposals are pending.");
    console.log(`${pending.length} pending ${pending.length === 1 ? "proposal" : "proposals"} in ${config.file}:`);
    for (const { e: e2, row: row2 } of pending) console.log(`  row ${row2}: ${describe(e2)}`);
    return;
  }
  if (values.all && values.row !== void 0) fail("use --row N or --all, not both.");
  const verb = command === "approve" ? "approve" : "reject (delete)";
  let chosen;
  if (values.all) {
    chosen = pending;
    if (!chosen.length) fail("no proposals are pending.");
  } else {
    if (values.row === void 0) fail(`say which proposal with --row N (see "proposals"), or use --all.`);
    const row2 = Number(values.row);
    if (!/^\d+$/.test(values.row) || row2 < 1 || row2 > entries.length) {
      fail(`--row must be a row number from "proposals" (1 to ${entries.length}).`);
    }
    const found = pending.find((x) => x.row === row2);
    if (!found) fail(`row ${row2} is not a proposal (it is already ${entries[row2 - 1].status}). Nothing was changed.`);
    chosen = [found];
  }
  if (!values.confirm) {
    fail(
      `refusing to ${verb} ${chosen.length === 1 ? "this proposal" : `these ${chosen.length} proposals`} without --confirm:
${chosen.map((x) => `  row ${x.row}: ${describe(x.e)}`).join("\n")}
Nothing was changed. If the person expressly told you to ${command} ${chosen.length === 1 ? "it" : "them"}, repeat the command with --confirm.`
    );
  }
  if (values.all) {
    const n = updateEntries(
      config.file,
      config.categories,
      (e2) => e2.status !== "proposed" ? void 0 : command === "approve" ? { ...e2, status: "confirmed" } : null
    );
    return console.log(`${n} ${n === 1 ? "proposal" : "proposals"} ${command === "approve" ? "approved" : "rejected and deleted"}.`);
  }
  const { e, row } = chosen[0];
  const done = updateEntryAt(config.file, config.categories, row - 1, e, command === "approve" ? { ...e, status: "confirmed" } : null);
  if (!done) fail('the entry changed since it was listed. Nothing was changed; run "proposals" again.');
  console.log(`Proposal row ${row} ${command === "approve" ? "approved" : "rejected and deleted"}: ${describe(e)}.`);
}
function main() {
  const { values, positionals } = parseCommandLine();
  const command = positionals[0];
  if (values.version) return console.log(VERSION);
  if (!command || values.help) return console.log(HELP);
  const config = loadConfig(process.cwd(), { file: values.file, person: values.person });
  if (command === "validate") {
    const { entries, errors } = readEntries(config.file, config.categories);
    if (errors.length) fail(`${config.file}
${errors.join("\n")}`);
    return console.log(`OK: ${entries.length} valid ${entries.length === 1 ? "entry" : "entries"} in ${config.file}`);
  }
  if (command === "list") return listCommand(config, values);
  if (command === "stats") return statsCommand(config, values);
  if (command === "report") return reportCommand(config, values);
  if (command === "category") return categoryCommand(config, positionals[1], positionals[2], positionals[3], values);
  if (command === "proposals" || command === "approve" || command === "reject") {
    return proposalCommand(config, command, values);
  }
  if (command === "status") {
    const timer = readTimer(config.root);
    if (!timer) return console.log("No timer is running.");
    const t = elapsedFields(timer.start);
    return console.log(`Timer running since ${t.start} on ${t.date} (${formatShort(t.minutes)} so far).`);
  }
  if (command === "cancel") {
    const timer = readTimer(config.root);
    if (!timer) fail("no timer is running; there is nothing to discard.");
    const t = elapsedFields(timer.start);
    const lost = `the timer running since ${t.start} on ${t.date} (${formatShort(t.minutes)} so far)`;
    if (!values.confirm) {
      fail(
        `refusing to discard ${lost}: that time would be lost and nothing would be recorded. Nothing was changed. If the person expressly asked you to discard it, run "cancel --confirm". Otherwise close it with "stop".`
      );
    }
    clearTimer(config.root);
    return console.log(`Timer discarded: ${lost} was thrown away. Nothing was recorded.`);
  }
  if (command === "start") {
    let ago = 0;
    if (values.ago !== void 0) {
      ago = Number(values.ago);
      if (!/^\d+$/.test(values.ago) || ago > 1440) fail("--ago must be a whole number of minutes between 0 and 1440.");
    }
    const running = readTimer(config.root);
    if (running) {
      const t2 = elapsedFields(running.start);
      fail(
        `a timer is already running since ${t2.start} on ${t2.date} (${formatShort(t2.minutes)} so far). Nothing was changed. Close it with "stop". Discard it with "cancel --confirm" only if the person expressly asked you to.`
      );
    }
    const start = Date.now() - ago * 6e4;
    writeTimer(config.root, { start });
    const t = elapsedFields(start);
    return console.log(`Timer started at ${t.start} on ${t.date}${ago ? ` (${formatShort(ago)} ago)` : ""}.`);
  }
  if (command === "stop") {
    const timer = readTimer(config.root);
    if (!timer) {
      fail('no timer is running. Start one with "start" if the person asked you to, or use "add" with --minutes.');
    }
    const entry = {
      ...elapsedFields(timer.start),
      title: values.title ?? "",
      description: values.description ?? "",
      reference: values.reference ?? "",
      category: values.category ?? config.categories[0],
      with_agent: values.manual ? "no" : "yes",
      status: "proposed"
    };
    try {
      const saved = appendEntry(config.file, entry, config.categories);
      clearTimer(config.root);
      console.log(
        `Timer closed. Proposal recorded in ${config.file}: ${saved.minutes} min (${saved.start}-${saved.end}), "${saved.title}". Pending confirmation.`
      );
    } catch (e) {
      fail(`${e.message}
The timer is still running: fix the data and repeat the command.`);
    }
    return;
  }
  if (command === "add") {
    let minutes = values.minutes !== void 0 ? Number(values.minutes) : NaN;
    const start = values.start ?? "";
    const end = values.end ?? "";
    if (Number.isNaN(minutes) && start && end) {
      minutes = toMin(end) - toMin(start);
      if (minutes <= 0) minutes += 1440;
    }
    if (Number.isNaN(minutes)) fail("provide --minutes (or --start and --end).");
    const entry = {
      date: values.date ?? today(),
      minutes,
      start,
      end,
      title: values.title ?? "",
      description: values.description ?? "",
      reference: values.reference ?? "",
      category: values.category ?? config.categories[0],
      with_agent: values.manual ? "no" : "yes",
      status: "proposed"
    };
    try {
      const saved = appendEntry(config.file, entry, config.categories);
      console.log(`Proposal recorded in ${config.file}: ${saved.minutes} min, "${saved.title}". Pending confirmation.`);
    } catch (e) {
      fail(e.message);
    }
    return;
  }
  fail(`unknown command "${command}".

${HELP}`);
}
try {
  main();
} catch (e) {
  fail(e.message);
}
