import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { savePage, saveLink, setAccount } from "../src/save.js";

const token = (seconds) =>
  `h.${Buffer.from(JSON.stringify({ id: "1", exp: Math.floor(Date.now() / 1000) + seconds })).toString("base64url")}.s`;
const LIVE = token(3600);
const TAB = { id: 7, url: "https://example.com/a", title: "Tab title" };

let stored, webTabs, page, requests, answer;
beforeEach(() => {
  stored = {};
  webTabs = [];
  page = { link: TAB.url, title: "Page title", source: null };
  requests = [];
  answer = () =>
    Response.json(
      {
        success: true,
        alreadySaved: false,
        message: "Saved",
        content: { title: "Page title" },
      },
      { status: 201 },
    );
});
globalThis.chrome = {
  storage: {
    local: {
      get: async () => ({ ...stored }),
      set: async (values) => void Object.assign(stored, values),
      remove: async (keys) => keys.forEach((key) => delete stored[key]),
    },
  },
  tabs: { query: async () => webTabs },
  scripting: {
    executeScript: async ({ files, target }) => {
      if (files) {
        if (!page) throw new Error("Cannot access contents of the page");
        return [{ result: page }];
      }
      const tab = webTabs.find(({ id }) => id === target.tabId);
      if (tab.asleep) return new Promise(() => {});
      return [{ result: tab.signIn }];
    },
  },
};
globalThis.fetch = async (url, options) => {
  requests.push({
    url: String(url),
    ...options,
    body: JSON.parse(options.body),
  });
  return answer();
};

test("saves to the stored account and keeps the sign-in out of the address and the body", async () => {
  await setAccount({ token: LIVE, username: "ana" });
  page.text = "Some post text, long enough.";
  page.source = "post";
  const result = await savePage(TAB);
  assert.deepEqual(result, {
    state: "saved",
    message: "Saved",
    title: "Page title",
    username: "ana",
    source: "post",
  });
  const [request] = requests;
  assert.deepEqual(request.body, {
    link: TAB.url,
    title: "Page title",
    sourceText: "Some post text, long enough.",
    contentSource: "page",
  });
  assert.equal(request.headers.Authorization, LIVE);
  assert.ok(!request.url.includes(LIVE));
});

test("follows a sign-out and a changed account in an open web app tab", async () => {
  await setAccount({ token: LIVE, username: "ana" });
  webTabs = [{ id: 1, signIn: { token: LIVE, username: "ben" } }];
  assert.equal((await savePage(TAB)).username, "ben");
  webTabs = [{ id: 1, signIn: { token: null, username: null } }];
  assert.equal((await savePage(TAB)).state, "signed_out");
  assert.deepEqual(stored, {});
  assert.equal(requests.length, 1);
});

test("a sleeping web app tab does not block a save", async () => {
  await setAccount({ token: LIVE, username: "ana" });
  webTabs = [{ id: 1, asleep: true }];
  assert.equal((await saveLink("https://example.com/b")).state, "saved");
});

test("an ended sign-in asks for a new one without calling the API", async () => {
  await setAccount({ token: token(-10), username: "ana" });
  const result = await savePage(TAB);
  assert.equal(result.state, "signed_out");
  assert.match(result.message, /has ended/);
  assert.equal(requests.length, 0);
  assert.deepEqual(stored, {});
});

test("a sign-in the API refuses is dropped", async () => {
  await setAccount({ token: LIVE, username: "ana" });
  answer = () => Response.json({ message: "Invalid token" }, { status: 403 });
  assert.equal((await savePage(TAB)).state, "signed_out");
  assert.deepEqual(stored, {});
});

test("says when a page was already saved", async () => {
  await setAccount({ token: LIVE, username: "ana" });
  answer = () =>
    Response.json({
      alreadySaved: true,
      message: "Already saved",
      content: { title: "Old" },
    });
  const result = await savePage(TAB);
  assert.equal(result.state, "already");
  assert.equal(result.title, "Old");
});

test("explains limits, server faults and lost connections", async () => {
  await setAccount({ token: LIVE, username: "ana" });
  const message = async (next) => {
    answer = next;
    const result = await savePage(TAB);
    assert.equal(result.state, "error");
    return result.message;
  };
  assert.equal(
    await message(() =>
      Response.json(
        { message: "Too many saves. Wait a minute." },
        { status: 429 },
      ),
    ),
    "Too many saves. Wait a minute.",
  );
  assert.match(
    await message(
      () => new Response("<html>internal detail</html>", { status: 502 }),
    ),
    /^Second Brain could not save this/,
  );
  assert.match(
    await message(() => {
      throw new TypeError("Failed to fetch");
    }),
    /^Could not reach/,
  );
  assert.match(
    await message(() => {
      throw new DOMException("", "TimeoutError");
    }),
    /^This is taking longer/,
  );
  assert.equal(stored.token, LIVE, "these faults do not sign out");
});

test("a page that cannot be read is saved by its link and tab title", async () => {
  await setAccount({ token: LIVE, username: "ana" });
  page = null;
  assert.equal((await savePage(TAB)).state, "saved");
  assert.deepEqual(requests[0].body, { link: TAB.url, title: "Tab title" });
});

test("keeps to the limits of the API", async () => {
  await setAccount({ token: LIVE, username: "ana" });
  page = {
    link: TAB.url,
    title: "t".repeat(500),
    text: "x".repeat(90000),
    thumbnail: `data:image/png;base64,AAAA`,
  };
  await savePage(TAB);
  assert.equal(requests[0].body.title.length, 200);
  assert.equal(requests[0].body.sourceText.length, 80000);
  assert.equal(requests[0].body.thumbnail, undefined);
});

test("browser pages and other link types are refused", async () => {
  await setAccount({ token: LIVE, username: "ana" });
  assert.equal(
    (await savePage({ id: 1, url: "chrome://settings" })).state,
    "error",
  );
  assert.equal((await savePage({ id: 1 })).state, "error");
  assert.equal((await saveLink("mailto:a@example.com")).state, "error");
  assert.equal(requests.length, 0);
});

test("a click while the page is still opening asks for a new click", async () => {
  await setAccount({ token: LIVE, username: "ana" });
  const result = await savePage({ id: 1, status: "loading" });
  assert.match(result.message, /still loading/);
  assert.equal(result.retry, false);
  assert.equal(requests.length, 0);
});
