// Unit checks for the validator and the retry loop. Run: npm test
import assert from "node:assert/strict";
import { PAGE_CARD_SCHEMA } from "../lib/schema.js";
import { parseAndValidate } from "../lib/validate.js";
import { getPageCard } from "../lib/runner.js";
import { mockChat } from "./mock.mjs";

const good = { title: "Hello", tldr: "A summary of enough length here.", category: "news", sentiment: "neutral",
  key_points: ["aaaaa", "bbbbb", "ccccc"], reading_time_minutes: 2, follow_up_questions: ["Why is it?", "How so?"] };
assert.equal(parseAndValidate(PAGE_CARD_SCHEMA, JSON.stringify(good)).ok, true);
assert.equal(parseAndValidate(PAGE_CARD_SCHEMA, "```json\n" + JSON.stringify(good) + "\n```").ok, true);
assert.match(parseAndValidate(PAGE_CARD_SCHEMA, "{oops").errors[0], /not valid JSON/);
const bad = parseAndValidate(PAGE_CARD_SCHEMA, JSON.stringify({ ...good, category: "blog", reading_time_minutes: 2.5, extra: 1, key_points: ["x"] }));
assert.equal(bad.ok, false);
for (const re of [/category.*not one of/, /reading_time_minutes: expected integer/, /extra: unexpected/, /key_points: needs at least 3/])
  assert.ok(bad.errors.some((e) => re.test(e)), `missing error ${re}`);

let streamed = "";
const r = await getPageCard({ settings: {}, page: { text: "Some news text" }, chat: mockChat, onToken: (t) => (streamed += t) });
assert.equal(r.ok, true);
assert.equal(r.attempts.length, 2);
assert.equal(r.firstTryValid, false);
assert.match(r.attempts[0].errors[0], /key_points/);
assert.ok(streamed.length > 0);
// Demo switch: attempt 1 gets the break instruction, attempt 2 must not.
const seen = [];
const spy = async (o) => { seen.push(o.messages.at(-1).content); return mockChat({ ...o, messages: o.messages.slice(0, 2).concat(seen.length > 1 ? [{}] : []) }); };
await getPageCard({ settings: {}, page: { text: "Some news text" }, chat: spy, demoForceRetry: true });
assert.match(seen[0], /DEMO OVERRIDE/);
assert.doesNotMatch(seen[1], /DEMO OVERRIDE/);
console.log("selftest: all checks passed");
