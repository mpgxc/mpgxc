export type Heartbeat = {
  time: number;
  language?: string | null;
  project?: string | null;
  category?: string | null;
  machine_name_id?: string | null;
  ai_line_changes?: number | null;
  human_line_changes?: number | null;
  ai_session?: string | null;
  ai_input_tokens?: number | null;
  ai_output_tokens?: number | null;
};

export type Day = {
  seconds: number;
  aiSeconds: number;
  languages: Record<string, number>;
  categories: Record<string, number>;
  projects: Record<string, number>;
  aiLines: number;
  humanLines: number;
  inputTokens: number;
  outputTokens: number;
  aiSessions: number;
};

// `fetchedThrough`: last date already pulled; it is re-pulled next run because it may have been partial.
export type Store = { machine: string; fetchedThrough?: string; days: Record<string, Day> };

// Same rule as the WakaTime dashboard: a gap longer than this between heartbeats is a break.
const TIMEOUT_SECONDS = 15 * 60;

const add = (map: Record<string, number>, key: string, value: number) => {
  map[key] = (map[key] ?? 0) + value;
};

// WakaTime keeps one machine id per (hostname, ip/plugin) pair, so one PC has several ids.
export function aggregateDay(heartbeats: Heartbeat[], machineIds: Set<string>): Day {
  const mine = heartbeats.filter((h) => machineIds.has(h.machine_name_id ?? "")).sort((a, b) => a.time - b.time);
  const day: Day = {
    seconds: 0,
    aiSeconds: 0,
    languages: {},
    categories: {},
    projects: {},
    aiLines: 0,
    humanLines: 0,
    inputTokens: 0,
    outputTokens: 0,
    aiSessions: 0,
  };
  const sessions = new Set<string>();

  mine.forEach((h, i) => {
    // Net change per heartbeat can be negative (deletions); count lines touched instead.
    day.aiLines += Math.abs(h.ai_line_changes ?? 0);
    day.humanLines += Math.abs(h.human_line_changes ?? 0);
    day.inputTokens += h.ai_input_tokens ?? 0;
    day.outputTokens += h.ai_output_tokens ?? 0;
    if (h.ai_session) {
      sessions.add(h.ai_session);
    }

    const next = mine[i + 1];
    if (!next) {
      return;
    }
    const gap = next.time - h.time;
    if (gap > TIMEOUT_SECONDS) {
      return;
    }
    day.seconds += gap;
    if (h.category === "ai coding") {
      day.aiSeconds += gap;
    }
    add(day.languages, h.language || "Other", gap);
    add(day.categories, h.category || "unknown", gap);
    add(day.projects, h.project || "Unknown", gap);
  });

  day.aiSessions = sessions.size;
  return day;
}

export function totals(store: Store) {
  const dates = Object.keys(store.days).sort();
  const t = {
    since: dates[0],
    seconds: 0,
    aiSeconds: 0,
    languages: {} as Record<string, number>,
    aiLines: 0,
    humanLines: 0,
    inputTokens: 0,
    outputTokens: 0,
    aiSessions: 0,
  };
  for (const date of dates) {
    const d = store.days[date];
    t.seconds += d.seconds;
    t.aiSeconds += d.aiSeconds;
    t.aiLines += d.aiLines;
    t.humanLines += d.humanLines;
    t.inputTokens += d.inputTokens;
    t.outputTokens += d.outputTokens;
    t.aiSessions += d.aiSessions;
    for (const [k, v] of Object.entries(d.languages)) {
      add(t.languages, k, v);
    }
  }
  return t;
}

const COLORS: Record<string, string> = {
  TypeScript: "#3178c6",
  JavaScript: "#f1e05a",
  Python: "#3572a5",
  Rust: "#dea584",
  Go: "#00add8",
  Swift: "#f05138",
  YAML: "#cb171e",
  JSON: "#cbcb41",
  Markdown: "#8b949e",
  HTML: "#e34c26",
  CSS: "#663399",
  SQL: "#e38c00",
  Bash: "#89e051",
  Docker: "#384d54",
};

const BAR = 25;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n: number) => Math.round(n).toLocaleString("pt-BR");
// Under 100 h the minutes matter; above that they are noise.
const hours = (s: number) =>
  s < 360_000 ? `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m` : `${fmt(s / 3600)} h`;
const compact = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} M` : fmt(n);
const pct = (part: number, whole: number) => (whole ? (part / whole) * 100 : 0);

function bar(fraction: number, color: string) {
  const filled = Math.max(0, Math.min(BAR, Math.round(fraction * BAR)));
  return `<tspan fill="${color}">${"█".repeat(filled)}</tspan><tspan fill="#30363d">${"░".repeat(BAR - filled)}</tspan>`;
}

function row(y: number, label: string, value: string, fraction: number, color: string, right: string) {
  return (
    `<text x="24" y="${y}" fill="#e6edf3">${esc(label.slice(0, 12))}</text>` +
    `<text x="190" y="${y}" fill="#e6edf3" text-anchor="end">${value}</text>` +
    `<text x="210" y="${y}">${bar(fraction, color)}</text>` +
    `<text x="495" y="${y}" fill="#e6edf3" text-anchor="end">${right}</text>`
  );
}

export function renderSvg(store: Store): string {
  const t = totals(store);
  const top = Object.entries(t.languages)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  const max = top[0]?.[1] ?? 0;
  const lines = t.aiLines + t.humanLines;
  const since = t.since
    ? new Date(`${t.since}T12:00:00Z`).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" })
    : "—";

  const body: string[] = [];
  let y = 130;
  for (const [name, secs] of top) {
    body.push(row(y, name, hours(secs), max ? secs / max : 0, COLORS[name] ?? "#8b949e", `${pct(secs, t.seconds).toFixed(1)} %`));
    y += 22;
  }
  y += 16;
  body.push(`<text x="24" y="${y}" fill="#7d8590">── IA vs humano ───────────────────────────────────────────</text>`);
  y += 28;
  body.push(row(y, "linhas IA", fmt(t.aiLines), pct(t.aiLines, lines) / 100, "#c080ff", `${pct(t.aiLines, lines).toFixed(0)} %`));
  y += 22;
  body.push(row(y, "linhas eu", fmt(t.humanLines), pct(t.humanLines, lines) / 100, "#28c840", `${pct(t.humanLines, lines).toFixed(0)} %`));
  y += 28;
  body.push(
    `<text x="24" y="${y}" fill="#7d8590">tempo</text><text x="130" y="${y}" fill="#7d8590"><tspan fill="#e6edf3">${hours(t.aiSeconds)}</tspan> com IA · <tspan fill="#e6edf3">${hours(t.seconds - t.aiSeconds)}</tspan> manual</text>`,
  );
  y += 22;
  body.push(
    `<text x="24" y="${y}" fill="#7d8590">tokens</text><text x="130" y="${y}" fill="#7d8590"><tspan fill="#e6edf3">${compact(t.inputTokens)}</tspan> entrada · <tspan fill="#e6edf3">${compact(t.outputTokens)}</tspan> saída · <tspan fill="#e6edf3">${fmt(t.aiSessions)}</tspan> sessões</text>`,
  );
  y += 28;
  body.push(`<text x="24" y="${y}"><tspan fill="#28c840">$</tspan><tspan fill="#e6edf3" dx="8">▋</tspan></text>`);
  const height = y + 16;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 ${height}" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="14">
<rect x="1" y="1" width="878" height="${height - 2}" rx="10" fill="#0d1117" stroke="#30363d"/>
<path d="M1 34 V11 a10 10 0 0 1 10-10 H869 a10 10 0 0 1 10 10 V34 Z" fill="#161b22"/>
<circle cx="22" cy="18" r="6" fill="#ff5f57"/><circle cx="42" cy="18" r="6" fill="#febc2e"/><circle cx="62" cy="18" r="6" fill="#28c840"/>
<text x="440" y="23" fill="#7d8590" font-size="12" text-anchor="middle">mpgxc@${esc(store.machine)} — wakatime</text>
<text x="24" y="66"><tspan fill="#28c840">$</tspan><tspan fill="#e6edf3" dx="8">wakatime --machine ${esc(store.machine)} --all-time</tspan></text>
<text x="24" y="94" fill="#7d8590">desde ${since} · <tspan fill="#c080ff" font-weight="700">${hours(t.seconds)}</tspan> codando</text>
${body.join("\n")}
</svg>
`;
}
