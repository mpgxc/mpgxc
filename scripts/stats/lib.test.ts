import assert from "node:assert/strict";
import { test } from "node:test";
import { aggregateDay, renderSvg } from "./lib.ts";

test("counts every id of this machine, skips others, drops gaps over 15 min", () => {
  const day = aggregateDay(
    [
      { time: 0, language: "TypeScript", project: "api", category: "coding", machine_name_id: "pc", human_line_changes: 3 },
      { time: 600, language: "TypeScript", project: "api", category: "AI Coding", machine_name_id: "pc", ai_line_changes: 10, ai_session: "s1", ai_input_tokens: 100 },
      { time: 300, language: "Go", project: "other", machine_name_id: "laptop", ai_line_changes: 99 },
      { time: 900, language: "Rust", project: "kvm", category: "coding", machine_name_id: "pc-2", ai_session: "s1" },
      // 20 min after the previous one: a break, adds no time.
      { time: 2100, language: "Rust", project: "kvm", machine_name_id: "pc", human_line_changes: -4 },
    ],
    new Set(["pc", "pc-2"]),
  );
  assert.equal(day.seconds, 900);
  assert.equal(day.aiSeconds, 300);
  assert.deepEqual(day.languages, { TypeScript: 900 });
  assert.equal(day.aiLines, 10);
  assert.equal(day.humanLines, 7);
  assert.equal(day.inputTokens, 100);
  assert.equal(day.aiSessions, 1);
});

test("renders an empty store and escapes names", () => {
  assert.match(renderSvg({ machine: "pc", days: {} }), /desde — · .*0h 00m/);
  const svg = renderSvg({
    machine: "pc",
    days: { "2026-12-14": { ...aggregateDay([], new Set()), seconds: 3600, languages: { "<C++>": 3600 } } },
  });
  assert.match(svg, /&#60;C\+\+&#62;/);
  assert.doesNotMatch(svg, /<C\+\+>/);
});
