import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { JSDOM } from "jsdom";

const file = (path) => readFile(new URL(path, import.meta.url), "utf8");
const script = await file("../src/readPage.js");

async function read(page, url, { select, change } = {}) {
  const html = page.endsWith(".html") ? await file(`pages/${page}`) : page;
  const { window } = new JSDOM(html, { url, runScripts: "outside-only" });
  change?.(window.document);
  if (select)
    window
      .getSelection()
      .selectAllChildren(window.document.querySelector(select));
  return { ...window.eval(script) };
}

const X = "https://x.com/ana_example/status/2000";
const INSTAGRAM = "https://www.instagram.com/p/NewPost456/";
const LINKEDIN =
  "https://www.linkedin.com/posts/example-studio_a-quieter-office-activity-7541614198351364096-X4e6";
const REDDIT =
  "https://www.reddit.com/r/hiking/comments/abc123/which_map_app_works_offline/";
const YOUTUBE = "https://www.youtube.com/watch?v=NEWvideo_01";

test("X: the open post with its quote, not the posts around it", async () => {
  const page = await read("x.html", X);
  assert.equal(
    page.text,
    "Plant garlic in October🧄\n\nIt needs the cold to split into cloves.\n\nQuoted post: Which bulbs go in before winter?\n\nPosted by @ana_example",
  );
  assert.equal(page.source, "post");
  assert.equal(
    page.thumbnail,
    "https://pbs.twimg.com/media/garlic?format=jpg&name=small",
  );
  assert.equal(page.title, undefined, "the API names it from the text");
});

test("X: a post that is not on the page gives no text of another post", async () => {
  const page = await read("x.html", "https://x.com/ana_example/status/200");
  assert.equal(page.text, undefined);
  assert.equal(page.title, undefined);
});

test("Instagram: the page details, when they are about this post", async () => {
  const page = await read(
    "instagram.html",
    "https://www.instagram.com/bakery/reel/OldPost123/",
  );
  assert.equal(
    page.text,
    'Fold the dough three times. Then say "rest" and wait.\n\nPosted by @bakery',
  );
  assert.equal(page.thumbnail, "https://scontent.cdninstagram.com/old.jpg");
});

test("Instagram: the caption on screen, when the page details are from an earlier post", async () => {
  const page = await read("instagram.html", INSTAGRAM);
  assert.equal(
    page.text,
    "Salt the water first 🍝\n\n@flour makes the pasta by hand.\n\nPosted by @pasta.place",
  );
  assert.equal(page.thumbnail, undefined, "not the earlier post's image");
});

test("Instagram: a comment is never taken for a missing caption", async () => {
  const page = await read("instagram.html", INSTAGRAM, {
    change: (document) => document.querySelector("main > div > div").remove(),
  });
  assert.equal(page.text, undefined);
});

test("LinkedIn: public page", async () => {
  const page = await read("linkedin-public.html", LINKEDIN);
  assert.equal(
    page.text,
    "We moved every meeting to the morning.\n\nAfter a month, people finished more and wrote fewer messages.\n\nPosted by Example Studio",
  );
  assert.equal(page.thumbnail, "https://media.licdn.com/dms/image/example.jpg");
});

test("LinkedIn: signed-in page", async () => {
  const page = await read(
    "linkedin-signed-in.html",
    "https://www.linkedin.com/feed/update/urn:li:activity:7541614198351364096/",
  );
  assert.equal(
    page.text,
    "Three things I learned from my first year of teaching.\n\nAsk early.\n\nPosted by Bea Example",
  );
});

test("Reddit: title and post, without comments", async () => {
  const page = await read("reddit.html", REDDIT);
  assert.equal(page.title, "Which map app works offline?");
  assert.equal(
    page.text,
    "Which map app works offline?\n\nI walk where there is no signal.\nPaper maps are heavy.\n\nWhat do you use?\n\nPosted by u/trail_fan in r/hiking",
  );
});

test("YouTube: the current video, not the one before it", async () => {
  const page = await read("youtube.html", YOUTUBE);
  assert.equal(page.title, "How bridges stay up");
  assert.equal(
    page.text,
    "How bridges stay up\n\nArches, cables and beams, explained with paper models.\n\n00:00 Intro\n01:10 Arches\n\nPosted by Builders",
  );
  assert.equal(
    page.thumbnail,
    "https://i.ytimg.com/vi/NEWvideo_01/hqdefault.jpg",
  );
});

test("YouTube: while the next video loads, no text of the old one", async () => {
  const page = await read(
    "youtube.html",
    "https://www.youtube.com/watch?v=NEXTvideo_1",
  );
  assert.equal(page.text, undefined);
  assert.equal(
    page.thumbnail,
    "https://i.ytimg.com/vi/NEXTvideo_1/hqdefault.jpg",
  );
});

test("selected text wins over the post", async () => {
  const page = await read("reddit.html", REDDIT, {
    select: "shreddit-comment",
  });
  assert.equal(page.text, "A comment that is not part of the post.");
  assert.equal(page.source, "selection");
  const short = await read("reddit.html", REDDIT, {
    select: "b",
    change: (document) => (document.body.innerHTML += "<b>two words</b>"),
  });
  assert.equal(short.source, "post", "a few selected words are not enough");
});

test("an ordinary page sends its details and no text", async () => {
  const html = `<title>(1) News</title><meta property="og:title" content="A long walk"><meta property="og:image" content="/walk.jpg"><p>Some page text that the server reads by itself.</p>`;
  const page = await read(html, "https://example.com/walk");
  assert.deepEqual(page, {
    link: "https://example.com/walk",
    title: "A long walk",
    thumbnail: "https://example.com/walk.jpg",
    text: undefined,
    source: null,
  });
  const stale = await read(
    `${html}<meta property="og:url" content="https://example.com/other">`,
    "https://example.com/walk",
  );
  assert.equal(stale.title, "News");
  assert.equal(stale.thumbnail, undefined);
});

test("a changed or empty site page still gives the link", async () => {
  for (const url of [X, INSTAGRAM, LINKEDIN, REDDIT, YOUTUBE]) {
    const page = await read("<title>Prove your humanity</title>", url);
    assert.equal(page.link, url);
    assert.equal(page.text, undefined);
    assert.equal(page.title, undefined, "the API finds the title");
  }
  const feed = await read("<title>(9+) Home / X</title>", "https://x.com/home");
  assert.equal(feed.title, "Home / X");
});
