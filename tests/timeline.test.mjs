// Run with: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../time/index.html", import.meta.url), "utf8");
const logic = html.match(/<script>([\s\S]*?)\/\* ---------- render ---------- \*\//)[1];
const context = vm.createContext({ TextDecoder });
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

// A minimal one-record EVTX built by hand: template, substitutions, attribute, FILETIME
function sampleEvtx({ command = "cmd.exe /c whoami", size } = {}) {
  const file = Buffer.alloc(4096 + 65536), chunk = 4096, record = chunk + 512;
  file.write("ElfFile\0", 0); file.write("ElfChnk\0", chunk);
  let pos = record + 24;
  const u8 = v => { file.writeUInt8(v, pos); pos += 1; };
  const u16 = v => { file.writeUInt16LE(v, pos); pos += 2; };
  const u32 = v => { file.writeUInt32LE(v, pos); pos += 4; };
  const utf = s => { file.write(s, pos, "utf16le"); pos += s.length * 2; };
  const name = s => { u32(pos + 4 - chunk); u32(0); u16(0); u16(s.length); utf(s); u16(0); };
  const open = (tag, attr) => { u8(attr ? 0x41 : 0x01); u16(0xffff); u32(0); name(tag); if (attr) u32(0); };
  const sub = (index, type) => { u8(0x0d); u16(index); u8(type); };
  const element = (tag, index, type) => { open(tag); u8(2); sub(index, type); u8(4); };

  u32(0x0001010f); u8(0x0c); u8(1); u32(1); u32(pos + 4 - chunk);
  u32(0); pos += 16; const lengthAt = pos; u32(0); const start = pos;
  u32(0x0001010f); open("Event"); u8(2);
  open("System"); u8(2);
  element("EventID", 0, 6);
  open("TimeCreated", true); u8(0x06); name("SystemTime"); sub(1, 0x11); u8(3);
  element("Computer", 2, 1);
  u8(4);
  open("EventData"); u8(2);
  open("Data", true); u8(0x06); name("Name"); u8(0x05); u8(1); u16(11); utf("CommandLine");
  u8(2); sub(3, 1); u8(4);
  u8(4); u8(4); u8(0);
  file.writeUInt32LE(pos - start, lengthAt);

  const filetime = Buffer.alloc(8);
  filetime.writeBigUInt64LE((BigInt(Date.parse("2026-12-09T08:14:02Z")) + 11644473600000n) * 10000n);
  const values = [[6, Buffer.from([0x50, 0x12])], [0x11, filetime], [1, Buffer.from("WS-014", "utf16le")], [1, Buffer.from(command, "utf16le")]];
  u32(values.length);
  for (const [type, data] of values) { u16(data.length); u8(type); u8(0); }
  for (const [, data] of values) { data.copy(file, pos); pos += data.length; }

  const length = pos + 4 - record;
  file.writeUInt32LE(0x2a2a, record); file.writeUInt32LE(size ?? length, record + 4);
  file.writeBigUInt64LE(7n, record + 8); file.writeUInt32LE(length, pos);
  file.writeUInt32LE(record + length - chunk, chunk + 48);
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
}
const sampleInput = input => { context.input = input; return JSON.parse(vm.runInContext("JSON.stringify(parseEvtx(input))", context)); };

test("reads an EVTX record into flat fields", () => {
  const { records, damaged } = sampleInput(sampleEvtx());
  assert.equal(damaged, 0);
  assert.deepEqual(records, [{ TimeCreated: "2026-12-09T08:14:02.0000000Z", EventID: "4688", Provider: "", Computer: "WS-014",
    Channel: "", RecordID: "7", CommandLine: "cmd.exe /c whoami" }]);
  assert.equal(run('toEvents(input,"TimeCreated","a.evtx",true)[0].text', records),
    "EventID 4688 · WS-014 · CommandLine=cmd.exe /c whoami");
});

test("counts damaged EVTX records and refuses other files", () => {
  assert.deepEqual(sampleInput(sampleEvtx({ size: 999999 })), { records: [], damaged: 1 });
  assert.throws(() => sampleInput(new ArrayBuffer(5000)), /not an EVTX file/);
});

test("reads a Splunk JSON export with a zone name", () => {
  const line = (n, raw) => JSON.stringify({ preview: false, offset: n, result: { host: "web1", _serial: String(n), date_hour: "16",
    _raw: raw, _time: "2016-08-24 10:37:13.000 MDT" } });
  const records = run("parseRecords(input)", line(0, "GET /") + "\n" + line(1, "POST /x") + "\n");
  assert.deepEqual(records[0], { host: "web1", _raw: "GET /", _time: "2016-08-24 10:37:13.000 MDT" });
  assert.equal(time(records[0]._time), "2016-08-24T16:37:13.000Z");
  assert.equal(run('toEvents(input,"_time","a")[1].text', records), "web1 · POST /x");
});
