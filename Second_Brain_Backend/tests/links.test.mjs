import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { linkKey, stripTracking } from "../dist/services/links.js";

test("tracking parameters are removed and everything else is untouched", () => {
  for (const [input, expected] of [
    ["https://a.example/p?utm_source=x&id=5", "https://a.example/p?id=5"],
    ["https://a.example/p?q=a%20b+c&fbclid=1", "https://a.example/p?q=a%20b+c"],
    ["https://a.example/p?fbclid=1#part", "https://a.example/p#part"],
    ["https://a.example/p?s=20&t=5", "https://a.example/p?s=20&t=5"],
    ["https://x.com/a/status/1?s=20&t=5", "https://x.com/a/status/1"],
    [
      "https://youtu.be/abcdefghijk?si=1&t=90",
      "https://youtu.be/abcdefghijk?t=90",
    ],
    [
      "https://www.instagram.com/p/A1/?igsh=zz",
      "https://www.instagram.com/p/A1/",
    ],
  ])
    assert.equal(stripTracking(input), expected);
});

test("different copies of one address match", () => {
  for (const [a, b] of [
    ["http://www.a.example/p/", "https://a.example/p#top"],
    ["https://a.example/?b=2&a=1", "https://a.example?a=1&b=2"],
    [
      "https://twitter.com/a/status/1/photo/1",
      "https://mobile.twitter.com/b/status/1",
    ],
    [
      "https://youtu.be/abcdefghijk?t=9",
      "https://m.youtube.com/watch?v=abcdefghijk&list=L",
    ],
    [
      "https://www.youtube.com/shorts/abcdefghijk",
      "https://youtube.com/watch?v=abcdefghijk",
    ],
    ["https://instagram.com/reel/A1/", "https://www.instagram.com/user/p/A1/"],
    [
      "https://old.reddit.com/r/a/comments/1/b",
      "https://reddit.com/r/a/comments/1/b/",
    ],
  ])
    assert.equal(linkKey(a), linkKey(b), `${a} ${b}`);
});

test("different pages stay different", () => {
  for (const [a, b] of [
    ["https://a.example/p?id=1", "https://a.example/p?id=2"],
    ["https://a.example/P", "https://a.example/p"],
    ["https://a.example/#/one", "https://a.example/#/two"],
    ["https://a.example:8080/", "https://a.example/"],
    ["https://x.com/a/status/1", "https://x.com/a/status/2"],
    ["https://m.a.example/", "https://a.example/"],
    ["https://instagram.com/p/A1/", "https://instagram.com/p/a1/"],
  ])
    assert.notEqual(linkKey(a), linkKey(b), `${a} ${b}`);
});

test("the server refuses to start without a login secret", () => {
  const start = (JWT_SECRET) =>
    spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `await import(${JSON.stringify(new URL("../dist/config.js", import.meta.url).href)})`,
      ],
      // An empty value also stops dotenv from filling it in from a local file.
      { env: { PATH: process.env.PATH, JWT_SECRET }, encoding: "utf8" },
    );
  const missing = start("");
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /JWT_SECRET is not set/);
  assert.equal(start("a".repeat(40)).status, 0);
});
