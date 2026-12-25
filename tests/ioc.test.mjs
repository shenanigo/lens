// Run with: node --test tests/ioc.test.mjs
// Loads the extraction code straight from ioc/index.html, so there is no second copy to keep in sync.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../ioc/index.html", import.meta.url), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const logic = script.split("/* ---------- render ---------- */")[0];
assert.notEqual(logic, script, "render marker not found in ioc/index.html");

function extract(text, { allow = "", filters = ["known", "private", "docs", "empty"] } = {}) {
  const document = {
    getElementById: () => ({ value: allow }),
    querySelectorAll: () => filters.map(value => ({ value })),
  };
  const context = vm.createContext({ document, URL, render() {} });
  vm.runInContext(logic, context);
  context.input = text;
  return JSON.parse(vm.runInContext("extract(input); JSON.stringify(ITEMS)", context));
}

// Indicators that survive the noise filters, as "type value"
const live = (text, options) =>
  extract(text, options).filter(i => !i.suppressed).map(i => `${i.type} ${i.value}`).sort();

test("refangs URLs and keeps their host", () => {
  assert.deepEqual(live("hxxps[://]bad-site[.]xyz/a.php"),
    ["domain bad-site.xyz", "url https://bad-site.xyz/a.php"]);
});

test("refangs IPs and email addresses", () => {
  assert.deepEqual(live("C2 at 45[.]83[.]12[.]7, sender evil[@]bad-site[.]xyz"),
    ["domain bad-site.xyz", "email evil@bad-site.xyz", "ipv4 45.83.12.7"]);
});

test("tells hash types apart", () => {
  const md5 = "a".repeat(32), sha1 = "b".repeat(40), sha256 = "c".repeat(64);
  assert.deepEqual(live(`${md5} ${sha1} ${sha256}`),
    [`md5 ${md5}`, `sha1 ${sha1}`, `sha256 ${sha256}`]);
});

test("upper-cases CVE IDs", () => {
  assert.deepEqual(live("exploits cve-2021-22204"), ["cve CVE-2021-22204"]);
});

test("ignores file names, version numbers and invalid IPs", () => {
  assert.deepEqual(live("schtasks.exe report.txt version 1.2.3.4.5 address 999.1.1.1"), []);
});

test("suppresses private and documentation IPs", () => {
  const items = extract("10.0.0.1 192.168.1.1 203.0.113.5");
  assert.equal(items.length, 3);
  assert.ok(items.every(i => i.suppressed));
});

test("suppresses known-good and allowlisted domains", () => {
  assert.deepEqual(live("login.microsoft.com intranet.corp-test.ch", { allow: "corp-test.ch" }), []);
});

test("suppresses the hash of an empty file", () => {
  assert.deepEqual(live("d41d8cd98f00b204e9800998ecf8427e"), []);
});

test("lists a repeated indicator once", () => {
  assert.deepEqual(live("8.8.8.8 8[.]8[.]8[.]8 8.8.8.8"), ["ipv4 8.8.8.8"]);
});

test("finds an IP at the end of a sentence", () => {
  assert.deepEqual(live("Traffic went to 45.83.12.7."), ["ipv4 45.83.12.7"]);
});

test("finds domains and IPv6 addresses at the end of a sentence", () => {
  assert.deepEqual(live("It resolved bad-site.xyz."), ["domain bad-site.xyz"]);
  assert.deepEqual(live("Seen from 2a01:4f8:1c0c:8001::1."), ["ipv6 2a01:4f8:1c0c:8001::1"]);
});

test("does not keep sentence punctuation in URLs", () => {
  assert.deepEqual(live("Payload from https://bad-site.xyz/a.php."),
    ["domain bad-site.xyz", "url https://bad-site.xyz/a.php"]);
});

test("reads compressed IPv6 and ignores times and MAC addresses", () => {
  assert.deepEqual(live("peer 2001:4860:4860::8888 seen"), ["ipv6 2001:4860:4860::8888"]);
  assert.deepEqual(live("at 12:34:56 from 00:1a:2b:3c:4d:5e"), []);
});

function query(fn, items) {
  const context = vm.createContext({ document: {}, URL, render() {} });
  vm.runInContext(logic, context);
  context.items = items;
  return vm.runInContext(`${fn}(items)`, context);
}
const ioc = (type, value) => ({ type, value });

test("SPL export covers domains with subdomains, IPs, URLs and hashes", () => {
  const spl = query("buildSpl", [ioc("domain", "bad-site.xyz"), ioc("ipv4", "45.83.12.7"),
    ioc("url", "https://bad-site.xyz/a.php"), ioc("sha256", "c".repeat(64))]);
  assert.match(spl, /QueryName IN \("bad-site\.xyz", "\*\.bad-site\.xyz"\)/);
  assert.match(spl, /DestinationIp IN \("45\.83\.12\.7"\)/);
  assert.match(spl, /index=proxy url IN/);
  assert.match(spl, /Hashes IN \("\*SHA256=c{64}\*"\)/);
});

test("KQL export searches file events for hashes and only declares what it uses", () => {
  const kql = query("buildKql", [ioc("md5", "a".repeat(32))]);
  assert.match(kql, /DeviceFileEvents/);
  assert.match(kql, /MD5 in~ \(MaliciousMd5\)/);
  assert.doesNotMatch(kql, /DeviceNetworkEvents|MaliciousDomains/);
});

test("both exports escape quotes and return nothing for CVEs alone", () => {
  for (const fn of ["buildKql", "buildSpl"]) {
    assert.equal(query(fn, [ioc("cve", "CVE-2021-22204")]), "");
    assert.ok(query(fn, [ioc("url", 'https://x.xyz/"a')]).includes('/\\"a'));
  }
});
