import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { PREVIEW_USER, startIsolatedApp } from "../scripts/isolatedApp.mjs";

let app, token, stranger;
const call = (path, options) => app.request(path, { token, ...options });
const save = (body, options) => call("/content", { body, ...options });
const rows = async (sql, values) => (await app.db.query(sql, values)).rows;
/** Wait for the background work of one bookmark. */
async function finished(id) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const { body } = await call(`/content?ids=${id}`);
    if (body.content[0]?.processingStatus !== "processing")
      return body.content[0];
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error("Processing did not finish");
}
before(async () => {
  app = await startIsolatedApp({ port: 43112, databasePort: 43113 });
  token = (await app.request("/signin", { body: PREVIEW_USER })).body.token;
  stranger = jwt.sign({ id: "fixture-other" }, process.env.JWT_SECRET);
});
after(() => app?.stop());

test("a link is saved at once, then reports that its page needs text", async () => {
  const { status, body } = await save({
    link: "https://site.example/post/1?utm_source=news&id=7",
    tags: ["#Garden", "garden", " Balcony "],
  });
  assert.equal(status, 201);
  assert.equal(body.content.processingStatus, "processing");
  assert.equal(body.content.link, "https://site.example/post/1?id=7");
  assert.deepEqual(body.content.tags, ["garden", "balcony"]);
  assert.equal("extractedContent" in body.content, false);
  const done = await finished(body.content.id);
  assert.equal(done.processingStatus, "needs_text");
  assert.equal(done.title, "site.example");
});

test("the same link returns the existing bookmark, also for two saves at once", async () => {
  const again = await save({
    link: "https://www.site.example/post/1/?id=7#top",
  });
  assert.equal(again.status, 200);
  assert.equal(again.body.alreadySaved, true);
  const both = await Promise.all([
    save({ link: "https://race.example/a" }),
    save({ link: "https://race.example/a?fbclid=1" }),
  ]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 201]);
  assert.equal(both[0].body.content.id, both[1].body.content.id);
  await finished(both[0].body.content.id);
  const other = await save(
    { link: "https://race.example/a" },
    { token: stranger },
  );
  assert.equal(other.status, 201);
});

test("older copies with tracking parameters or no domain are recognized and kept", async () => {
  for (const [id, domain] of [
    ["old-1", null],
    ["old-2", "twitter.com"],
  ])
    await app.db.query(
      'INSERT INTO "Content" (id,title,link,domain,"userId","extractedContent") VALUES ($1,$2,$3,$4,$5,$6)',
      [
        id,
        "Older",
        `https://twitter.com/someone/status/12345?s=20`,
        domain,
        "fixture-user",
        "text",
      ],
    );
  const { body } = await save({
    link: "https://x.com/someone/status/12345?t=abc",
  });
  assert.equal(body.alreadySaved, true);
  const kept = await rows(
    `SELECT id FROM "Content" WHERE link LIKE '%status/12345%'`,
  );
  assert.equal(kept.length, 2);
});

test("page text completes a saved link that could not be read", async () => {
  const link = "https://instagram.com/p/Fixture1/";
  const first = await save({ link });
  assert.equal(
    (await finished(first.body.content.id)).processingStatus,
    "needs_text",
  );
  const second = await save({
    link: "https://www.instagram.com/reel/Fixture1/?igsh=abc",
    title: "Balcony herbs",
    thumbnail: "https://images.example/herbs.jpg",
    contentSource: "page",
    sourceText: "Grow basil and mint on a sunny balcony with regular watering.",
  });
  assert.equal(second.body.alreadySaved, true);
  assert.equal(second.body.content.id, first.body.content.id);
  const done = await finished(first.body.content.id);
  assert.equal(done.title, "Balcony herbs");
  assert.equal(done.thumbnail, "https://images.example/herbs.jpg");
  assert.match(done.description, /^Grow basil/);
  // Now it has text, so another save must not start paid work again.
  const third = await save({
    link,
    sourceText: "Some other visible page text.",
  });
  assert.equal(third.body.message, "Already saved");
});

test("replacing text updates search and removes the old words", async () => {
  const created = await save({
    link: "https://instagram.com/p/Fixture2/",
    sourceText: "Tomato seedlings need light and regular feeding in spring.",
  });
  const id = created.body.content.id;
  // Searchable immediately, before the background work ends.
  const early = await call("/brain/search?q=tomato%20seedlings");
  assert.equal(early.body.results[0].id, id);
  assert.match((await finished(id)).description, /^From the text you added/);
  const edited = await call(`/content/${id}`, {
    method: "PATCH",
    body: {
      title: "Fixing a puncture",
      sourceText:
        "Repair a bicycle puncture with a spare tube and tire levers. Check for sharp objects.",
    },
  });
  assert.equal(edited.status, 200);
  await finished(id);
  const found = await call("/brain/search?q=puncture%20repair");
  assert.equal(found.body.results[0].id, id);
  assert.equal(found.body.semanticAvailable, false);
  const old = await call("/brain/search?q=tomato%20seedlings");
  assert.equal(old.body.results.length, 0);
});

test("title and tag edits keep the text, and tags can be filtered, counted and searched", async () => {
  const { body } = await save({
    link: "https://edit.example/a",
    sourceText: "A long note about sourdough starters and patience.",
  });
  const id = body.content.id;
  await finished(id);
  const edit = await call(`/content/${id}`, {
    method: "PATCH",
    body: { title: "Bread", tags: ["Baking"] },
  });
  assert.equal(edit.body.content.title, "Bread");
  assert.match(edit.body.content.description, /sourdough/);
  const list = await call("/content?tag=baking");
  assert.deepEqual(
    list.body.content.map((item) => item.id),
    [id],
  );
  assert.equal((await call("/brain/search?q=baking")).body.results[0].id, id);
  const tags = await call("/content/tags");
  assert.ok(tags.body.tags.some((t) => t.tag === "baking" && t.count === 1));
  const empty = await call(`/content/${id}`, { method: "PATCH", body: {} });
  assert.equal(empty.status, 400);
});

test("a title typed while the page is being read is kept", async () => {
  const { body } = await save({ link: "https://slow.example/a" });
  await call(`/content/${body.content.id}`, {
    method: "PATCH",
    body: { title: "My own title" },
  });
  assert.equal((await finished(body.content.id)).title, "My own title");
});

test("interrupted work is offered for a retry, which is refused once it is ready", async () => {
  await app.db.query(
    `INSERT INTO "Content" (id,title,link,domain,"userId","processingStatus","processingStartedAt","extractedContent","contentSource")
     VALUES ('stuck','stuck.example','https://stuck.example/a','stuck.example','fixture-user','processing',now() - interval '10 minutes','Text that was captured from the page earlier.','page')`,
  );
  const listed = await call("/content?ids=stuck");
  assert.equal(listed.body.content[0].processingStatus, "failed");
  const [first, second] = await Promise.all([
    call("/content/stuck/retry", { method: "POST" }),
    call("/content/stuck/retry", { method: "POST" }),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [200, 409]);
  const done = await finished("stuck");
  assert.equal(done.processingStatus, "unindexed");
  assert.match(done.description, /captured from the page/);
  await app.db.query(
    `UPDATE "Content" SET "processingStatus"='ready' WHERE id='stuck'`,
  );
  const ready = await call("/content/stuck/retry", { method: "POST" });
  assert.equal(ready.status, 409);
});

test("paging returns every item once, in each order, and dates can be filtered", async () => {
  for (let index = 0; index < 25; index++)
    await app.db.query(
      `INSERT INTO "Content" (id,title,link,type,"userId","createdAt") VALUES ($1,$2,$3,'vimeo','fixture-user',$4)`,
      [
        `page-${index}`,
        `Item ${String(index).padStart(2, "0")}`,
        `https://vimeo.com/${index}`,
        index < 20 ? "2020-01-01" : new Date().toISOString(),
      ],
    );
  for (const sort of ["recent", "oldest", "title"]) {
    const seen = [];
    for (let offset = 0; ; offset += 10) {
      const { body } = await call(
        `/content?type=vimeo&limit=10&offset=${offset}&sort=${sort}`,
      );
      seen.push(...body.content.map((item) => item.id));
      assert.equal(body.pagination.total, 25);
      if (!body.pagination.hasMore) break;
    }
    assert.equal(new Set(seen).size, 25);
    if (sort === "title") assert.equal(seen[0], "page-0");
  }
  const recent = await call(
    "/content?type=vimeo&from=2021-01-01T00:00:00.000Z",
  );
  assert.equal(recent.body.pagination.total, 5);
  assert.equal((await call("/content?limit=9999")).body.pagination.limit, 100);
});

test("sharing is off until requested, visible on reload, and never exposes tags", async () => {
  assert.equal((await call("/brain/share")).body.hash, null);
  const on = await call("/brain/share", { body: { share: true } });
  assert.match(on.body.hash, /^[\w-]{22}$/);
  assert.equal((await call("/brain/share")).body.hash, on.body.hash);
  const shared = await app.request(`/brain/${on.body.hash}`);
  assert.equal(shared.status, 200);
  assert.equal("tags" in shared.body.content[0], false);
  assert.equal("userId" in shared.body.content[0], false);
  await call("/brain/share", { body: { share: false } });
  assert.equal((await call("/brain/share")).body.hash, null);
  assert.equal((await app.request(`/brain/${on.body.hash}`)).status, 404);
  assert.equal((await app.request("/brain/share")).status, 401);
});

test("one user cannot read, change or retry another user's bookmark", async () => {
  const as = { token: stranger };
  assert.equal((await call("/content?ids=stuck", as)).body.content.length, 0);
  assert.equal(
    (await call("/brain/search?q=puncture", as)).body.results.length,
    0,
  );
  for (const options of [
    { method: "PATCH", body: { title: "Taken" } },
    { method: "DELETE", body: { contentId: "stuck" }, path: "/content" },
  ])
    assert.equal(
      (await call(options.path || "/content/stuck", { ...options, ...as }))
        .status,
      404,
    );
  assert.equal(
    (await call("/content/stuck/retry", { method: "POST", ...as })).status,
    404,
  );
});

test("a signed-in user can change their password", async () => {
  const change = (currentPassword, newPassword, options) =>
    call("/password", {
      method: "PUT",
      body: { currentPassword, newPassword },
      ...options,
    });
  const signin = async (password) =>
    (
      await app.request("/signin", {
        body: { username: PREVIEW_USER.username, password },
      })
    ).status;
  const old = PREVIEW_USER.password;
  assert.equal((await change(old, "fresh-password", { token: "" })).status, 401);
  const wrong = await change("not-the-password", "fresh-password");
  assert.equal(wrong.status, 400);
  assert.match(wrong.body.message, /current password/);
  assert.equal((await change(old, "short")).status, 400);
  assert.equal((await change(old, old)).status, 400);
  assert.equal(await signin(old), 200);
  assert.equal((await change(old, "fresh-password")).status, 200);
  assert.equal(await signin(old), 401);
  assert.equal(await signin("fresh-password"), 200);
  // Put it back for the tests that follow.
  assert.equal((await change("fresh-password", old)).status, 200);
});

test("sign-in and save attempts are limited, and duplicates do not count", async () => {
  const guess = { username: "other-user", password: "wrong-password" };
  for (let attempt = 0; attempt < 10; attempt++)
    assert.equal((await app.request("/signin", { body: guess })).status, 401);
  const blocked = await app.request("/signin", { body: guess });
  assert.equal(blocked.status, 429);
  assert.match(blocked.body.message, /try again in \d+ minutes/);
  // Another account from the same address still works.
  assert.equal(
    (await app.request("/signin", { body: PREVIEW_USER })).status,
    200,
  );
  await app.db.query(`UPDATE "RateLimit" SET count = 1000`);
  assert.equal((await save({ link: "https://limit.example/a" })).status, 429);
  assert.equal((await save({ link: "https://race.example/a" })).status, 200);
  await app.db.query(`UPDATE "RateLimit" SET "resetAt" = now()`);
  assert.equal((await save({ link: "https://limit.example/a" })).status, 201);
});

test("errors never contain internal details", async () => {
  const broken = await fetch(`${app.base}/signin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{not json",
  });
  assert.equal(broken.status, 400);
  assert.deepEqual(Object.keys(await broken.json()), ["success", "message"]);
  await app.db.exec('ALTER TABLE "Link" RENAME TO "LinkAway"');
  const failure = await call("/brain/share");
  await app.db.exec('ALTER TABLE "LinkAway" RENAME TO "Link"');
  assert.equal(failure.status, 500);
  assert.deepEqual(Object.keys(failure.body), ["success", "message"]);
  assert.doesNotMatch(failure.body.message, /prisma|table|Link/);
});
