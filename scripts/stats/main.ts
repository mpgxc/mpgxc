import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { aggregateDay, renderSvg, type Heartbeat, type Store } from "./lib.ts";

const API = "https://wakatime.com/api/v1";
const MACHINE = process.env.WAKATIME_MACHINE ?? "mpgxc-2.local";
// Free plan only serves the last 14 days of heartbeats.
const MAX_BACKFILL_DAYS = 14;
const DATA = "stats/data.json";
const CARD = "stats/card.svg";

const token = process.env.WAKATIME_TOKEN;
const apiKey = process.env.WAKATIME_API_KEY;
if (!token && !apiKey) {
  throw new Error("Set WAKATIME_TOKEN (OAuth, scopes read_heartbeats,read_stats) or WAKATIME_API_KEY");
}
const auth = token ? `Bearer ${token}` : `Basic ${Buffer.from(apiKey!).toString("base64")}`;

// undefined = 402, i.e. the date is older than the plan's history.
async function get<T>(path: string): Promise<T | undefined> {
  const res = await fetch(API + path, { headers: { Authorization: auth } });
  if (res.status === 402) {
    return undefined;
  }
  if (!res.ok) {
    throw new Error(`GET ${path} → ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

// Dates are calendar days in the process TZ (the workflow sets TZ), matching WakaTime's `date` param.
const isoDate = (d: Date) => d.toLocaleDateString("sv-SE");
const shift = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + days);
  return isoDate(d);
};

const machines = await get<{ data: { id: string; name?: string; value?: string }[] }>("/users/current/machine_names");
const machine = machines?.data.find((m) => m.name === MACHINE || m.value === MACHINE);
if (!machine) {
  throw new Error(`Machine ${MACHINE} not found in /users/current/machine_names`);
}
console.log(`machines: ${machines!.data.map((m) => `${m.name ?? m.value}=${m.id}`).join(", ")}`);

const store: Store = existsSync(DATA) ? JSON.parse(readFileSync(DATA, "utf8")) : { machine: MACHINE, days: {} };
const today = isoDate(new Date());
const oldest = shift(today, -(MAX_BACKFILL_DAYS - 1));
let date = store.fetchedThrough && store.fetchedThrough > oldest ? store.fetchedThrough : oldest;

for (; date <= today; date = shift(date, 1)) {
  const res = await get<{ data: Heartbeat[] }>(`/users/current/heartbeats?date=${date}`);
  if (!res) {
    console.warn(`${date}: outside plan history, skipped`);
    continue;
  }
  const day = aggregateDay(res.data, machine.id);
  if (day.seconds || day.aiLines || day.humanLines) {
    store.days[date] = day;
  }
  const mine = res.data.filter((h) => h.machine_name_id === machine.id).length;
  console.log(`${date}: ${Math.round(day.seconds / 60)} min · ${mine}/${res.data.length} heartbeats`);
}
store.fetchedThrough = today;

mkdirSync("stats", { recursive: true });
writeFileSync(DATA, `${JSON.stringify(store, null, 2)}\n`);
writeFileSync(CARD, renderSvg(store));
