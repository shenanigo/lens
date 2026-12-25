// Run with: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../time/index.html", import.meta.url), "utf8");
const logic = html.match(/<script>([\s\S]*?)\/\* ---------- render ---------- \*\//)[1];
const context = vm.createContext({});
vm.runInContext(logic, context);
const run = (code, input) => { context.input = input; return JSON.parse(vm.runInContext(`JSON.stringify(${code})`, context)); };
const time = s => { const t = run("parseTime(input)", s); return t === null ? null : new Date(t).toISOString(); };

test("reads common time formats as UTC", () => {
  const expected = "2026-12-09T08:14:02.000Z";
  for (const s of ["2026-12-09T08:14:02Z", "2026-12-09 08:14:02", "2026-12-09T09:14:02+01:00", "09.12.2026 08:14:02",
    "09/Dec/2026:09:14:02 +0100", "Dec 9, 2026 8:14:02 AM", "1796804042", "1796804042000"])
    assert.equal(time(s), expected, s);
});

test("refuses ambiguous or impossible times", () => {
  for (const s of ["12/09/2026 08:14", "2026-02-30 10:00:00", "2026-12-09 25:00", "WS-014", ""])
    assert.equal(time(s), null, s);
});

test("parses quoted CSV with separators and line breaks inside cells", () => {
  assert.deepEqual(run("parseRecords(input)", 'a;b\n"x;1";"say ""hi""\nthere"\n'),
    [{ a: "x;1", b: 'say "hi"\nthere' }]);
});

test("reads JSON arrays and JSON lines", () => {
  assert.deepEqual(run("parseRecords(input)", '[{"a":1,"b":{"c":2}}]'), [{ a: "1", b: '{"c":2}' }]);
  assert.equal(run("parseRecords(input)", '{"a":1}\n{"a":2}\n').length, 2);
});

test("finds the time column, including split IIS date and time", () => {
  assert.equal(run("detectTime(input)", [{ Created: "2020-01-01", Timestamp: "2026-12-09T08:14:02Z" }]), "Timestamp");
  assert.equal(run("detectTime(input)", [{ date: "2026-12-09", time: "08:14:02", uri: "/" }]), "date+time");
});

test("merges in time order and supports excluding words", () => {
  const events = run(`filterEvents(toEvents(input, "t", "x"), { q: "-noise" }).map(e => e.fields.v)`,
    [{ t: "2026-12-09 10:00", v: "second" }, { t: "2026-12-09 09:00", v: "first" }, { t: "2026-12-09 08:00", v: "noise" }]);
  assert.deepEqual(events, ["first", "second"]);
});

test("exports cannot run as spreadsheet formulas or break a table", () => {
  const e = [{ time: 0, source: "s", marked: false, text: "=cmd|x <b>" }];
  assert.ok(run("toCsv(input)", e).includes(`"'=cmd|x <b>"`));
  assert.ok(run("toMarkdown(input)", e).includes("=cmd\\|x &lt;b>"));
});
