import { API, WEB_APP } from "./config.js";

const TIMEOUT = 28_000; // Chrome stops the background script at 30 seconds.
const MAX_TEXT = 80_000; // Limits of the API.
const MAX_TITLE = 200;
const MAX_IMAGE = 2_000;

/** Time at which a sign-in ends. The API checks the sign-in itself; this is only for the message. */
function endsAt(token) {
  try {
    const body = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(body)).exp * 1000 || Infinity;
  } catch {
    return 0;
  }
}

/** Keep the sign-in of the web app, or drop ours when the web app is signed out. */
export async function setAccount({ token, username }) {
  if (typeof token === "string" && token)
    await chrome.storage.local.set({
      token,
      username: typeof username === "string" ? username.slice(0, 50) : "",
    });
  else await chrome.storage.local.remove(["token", "username"]);
}

const readSignIn = () => ({
  token: localStorage.getItem("token"),
  username: localStorage.getItem("username"),
});

/** An open web app tab knows about a sign-out or a new account before we do. */
async function askOpenTabs() {
  const tabs = await chrome.tabs.query({
    url: `${WEB_APP}/*`,
    discarded: false,
  });
  for (const tab of tabs.slice(0, 3)) {
    const answer = await Promise.race([
      chrome.scripting
        .executeScript({ target: { tabId: tab.id }, func: readSignIn })
        .catch(() => null),
      new Promise((resolve) => setTimeout(resolve, 1000, null)), // A sleeping tab.
    ]);
    if (answer?.[0]?.result) return setAccount(answer[0].result);
  }
}

async function getAccount() {
  await askOpenTabs().catch(() => {});
  const { token, username } = await chrome.storage.local.get([
    "token",
    "username",
  ]);
  if (!token) return { expired: false };
  if (endsAt(token) <= Date.now()) {
    await setAccount({});
    return { expired: true };
  }
  return { token, username };
}

const signedOut = (expired) => ({
  state: "signed_out",
  message: expired
    ? "Your sign-in has ended. Sign in again, then save this page."
    : "Sign in to Second Brain, then save this page.",
});
const failed = (message, username) => ({ state: "error", message, username });

async function send(body) {
  const { token, username, expired } = await getAccount();
  if (!token) return signedOut(expired);

  let response;
  try {
    response = await fetch(`${API}/content`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: token },
      body: JSON.stringify(body),
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(TIMEOUT),
    });
  } catch (error) {
    return failed(
      error?.name === "TimeoutError"
        ? "This is taking longer than usual. Check your library before you try again."
        : "Could not reach Second Brain. Check your connection and try again.",
      username,
    );
  }
  const answer = await response.json().catch(() => ({}));
  if (response.status === 401 || response.status === 403) {
    await setAccount({});
    return signedOut(true);
  }
  if (!response.ok)
    return failed(
      (response.status < 500 && answer.message) ||
        "Second Brain could not save this. Try again in a moment.",
      username,
    );
  return {
    state: answer.alreadySaved ? "already" : "saved",
    message: answer.message || "Saved",
    // A new bookmark can have a temporary title until the API has read the page.
    title: answer.alreadySaved ? answer.content?.title : body.title,
    username,
  };
}

const isWebPage = (link) => /^https?:\/\//i.test(link || "");

export async function saveLink(link) {
  if (!isWebPage(link)) return failed("Only web links can be saved.");
  return send({ link });
}

export async function savePage(tab) {
  // Chrome hides the address when the button is clicked while a page is still opening, and
  // shows it only after a new click, so a "Try again" in the popup cannot work here.
  if (!isWebPage(tab?.url))
    return {
      ...failed(
        !tab?.url && tab?.status === "loading"
          ? "This page is still loading. Wait a moment, then click the Second Brain button again."
          : "This page cannot be saved. Open a web page and try again.",
      ),
      retry: false,
    };
  // Some pages, such as a PDF or the Chrome Web Store, cannot be read. Their link still can be saved.
  const page = await chrome.scripting
    .executeScript({ target: { tabId: tab.id }, files: ["readPage.js"] })
    .then(([frame]) => frame?.result)
    .catch(() => null);
  const title = (page ? page.title : tab.title)?.trim().slice(0, MAX_TITLE);
  const result = await send({
    link: page?.link || tab.url,
    title: title || undefined,
    thumbnail:
      isWebPage(page?.thumbnail) && page.thumbnail.length <= MAX_IMAGE
        ? page.thumbnail
        : undefined,
    ...(page?.text && {
      sourceText: page.text.slice(0, MAX_TEXT),
      contentSource: "page",
    }),
  });
  return { ...result, source: page?.source || null };
}
