import { test } from "node:test";
import assert from "node:assert/strict";
import { allDicts, getLanguage, setLanguage, gt, onLanguageChange, withFallback, isolate, fmt, langMeta } from "../src/guitext.ts";
import { normalizeDigits } from "../src/model/digits.ts";
import { parseRupees } from "../src/domain/money.ts";
import { parseCoordinate } from "../src/domain/places.ts";
import { money, formatDateTime } from "../src/utils/format.ts";

function keys(o: object, prefix = ""): string[] {
  return Object.entries(o).flatMap(([k, v]) =>
    typeof v === "string" ? [prefix + k] : keys(v as object, `${prefix}${k}.`));
}
function values(o: object): string[] {
  return Object.values(o).flatMap((v) => (typeof v === "string" ? [v] : values(v as object)));
}

test("roman has exactly the same keys as english", () => {
  assert.deepEqual(keys(allDicts.roman).sort(), keys(allDicts.en).sort());
});

test("no empty strings in any language", () => {
  for (const d of Object.values(allDicts)) for (const v of values(d)) assert.ok(v.trim().length > 0);
});

test("setLanguage switches dictionary and notifies once per change", () => {
  let calls = 0;
  onLanguageChange(() => calls++);
  assert.equal(getLanguage(), "en");
  setLanguage("roman");
  assert.equal(gt().nav.home, allDicts.roman.nav.home);
  setLanguage("roman");
  assert.equal(calls, 1);
  setLanguage("en");
  assert.equal(gt().nav.home, "Home");
  assert.equal(calls, 2);
});

test("urdu has exactly the same keys as english, written in Urdu script", () => {
  assert.deepEqual(keys(allDicts.ur).sort(), keys(allDicts.en).sort());
  assert.match(allDicts.ur.nav.home, /[\u0600-\u06ff]/);
});

test("the reference translations are used word for word", () => {
  const rows = (d: typeof allDicts.en) => [
    d.programme.title, d.programme.presets.taleem, d.programme.presets.breakfast, d.programme.presets.lunch,
  ];
  assert.deepEqual(rows(allDicts.en), ["Daily Programme", "Morning Taleem", "Breakfast", "Lunch"]);
  assert.deepEqual(rows(allDicts.roman), ["Rozana Kaam", "Subah Ki Taleem", "Nashta", "Dopahar Ka Khana"]);
  assert.deepEqual(rows(allDicts.ur), ["روزانہ کام", "صبح کی تعلیم", "ناشتہ", "دوپہر کا کھانا"]);
  const all = (d: typeof allDicts.en) => values(d).join("\n");
  for (const word of ["Aaram", "Mulaqaat", "Zimmedar", "Aarzi Ameer", "Kharcha", "Member Shamil Karein", "Save Karein", "Cancel Karein"]) {
    assert.ok(all(allDicts.roman).includes(word), word);
  }
  for (const word of ["آرام", "ملاقات", "ذمہ دار", "عارضی امیر", "خرچہ", "ممبر شامل کریں", "محفوظ کریں", "منسوخ کریں"]) {
    assert.ok(all(allDicts.ur).includes(word), word);
  }
});

test("a missing or empty translation falls back to English", () => {
  assert.deepEqual(withFallback({ a: "A", b: { c: "C", d: "D" } }, { a: "", b: { c: "x" } }), { a: "A", b: { c: "x", d: "D" } });
});

test("direction, language tag and bidi isolation follow the language", () => {
  setLanguage("ur");
  assert.deepEqual([langMeta().tag, langMeta().dir], ["ur", "rtl"]);
  assert.equal(isolate("+91 90000"), "\u2068+91 90000\u2069");
  assert.ok(fmt("{n}!", { n: "Ali" }).includes("\u2068Ali\u2069"));
  assert.match(money(12345), /123\.45/); // Western digits in every language
  assert.match(formatDateTime(Date.UTC(2030, 0, 15, 12)), /2030/);
  setLanguage("roman");
  assert.deepEqual([langMeta().tag, langMeta().dir, isolate("x")], ["ur-Latn", "ltr", "x"]);
  setLanguage("en");
});

test("Eastern digits and separators are normalised before parsing", () => {
  assert.equal(normalizeDigits("\u06f1\u06f2\u066b\u06f5"), "12.5");
  assert.equal(normalizeDigits("\u0661\u066c\u0660\u0660\u0660"), "1,000");
  assert.equal(parseRupees("\u06f1\u06f2\u066b\u06f5"), 1250);
  assert.equal(parseCoordinate("\u0661\u0662\u066b\u0665"), 12.5);
});
