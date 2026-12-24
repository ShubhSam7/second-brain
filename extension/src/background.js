import { WEB_APP } from "./config.js";
import { saveLink, savePage, setAccount } from "./save.js";

// Pages, and scripts in pages, must not be able to read the stored sign-in.
chrome.storage.local
  .setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })
  .catch(() => {});

const running = new Map();
/** A second click while the first save is on its way gets the same answer. */
function once(link, save) {
  if (!running.has(link))
    running.set(
      link,
      save().finally(() => running.delete(link)),
    );
  return running.get(link);
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  if (message?.type === "account") {
    if (sender.origin === WEB_APP && sender.frameId === 0) setAccount(message);
    return;
  }
  // Only the popup may ask for a save. A page's scripts have a tab; the popup has none.
  if (message?.type === "save" && !sender.tab) {
    once(message.tab?.url, () => savePage(message.tab)).then(reply, () =>
      reply({ state: "error", message: "Something went wrong. Try again." }),
    );
    return true;
  }
});

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "page",
      title: "Save this page to Second Brain",
      contexts: ["page", "selection", "image", "video"],
      documentUrlPatterns: ["http://*/*", "https://*/*"],
    });
    chrome.contextMenus.create({
      id: "link",
      title: "Save this link to Second Brain",
      contexts: ["link"],
      targetUrlPatterns: ["http://*/*", "https://*/*"],
    });
  });
  if (reason === "install") chrome.tabs.create({ url: "welcome.html" });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const link = info.menuItemId === "link" ? info.linkUrl : tab?.url;
  const result = await once(link, () =>
    info.menuItemId === "link" ? saveLink(link) : savePage(tab),
  ).catch(() => ({
    state: "error",
    message: "Something went wrong. Try again.",
  }));
  if (result.state === "signed_out")
    await chrome.tabs.create({ url: `${WEB_APP}/signin` });
  else await tell(tab, result);
});

/** The right-click menu has no window of its own, so show the result on the page. */
async function tell(tab, { state, message, username }) {
  const good = state !== "error";
  await chrome.action.setBadgeBackgroundColor({
    color: good ? "#5f7449" : "#b3402a",
  });
  await chrome.action.setBadgeText({ text: good ? "✓" : "!", tabId: tab?.id });
  setTimeout(
    () =>
      chrome.action.setBadgeText({ text: "", tabId: tab?.id }).catch(() => {}),
    5000,
  );
  if (!tab?.id) return;
  await chrome.scripting
    .executeScript({
      target: { tabId: tab.id },
      func: showToast,
      args: [message, good && username ? `Account: ${username}` : "", good],
    })
    .catch(() => {}); // The badge still shows the result.
}

function showToast(message, detail, good) {
  document.getElementById("second-brain-toast")?.remove();
  const host = document.createElement("div");
  host.id = "second-brain-toast";
  host.style.cssText =
    "all:initial;position:fixed;z-index:2147483647;right:20px;bottom:20px;max-width:calc(100vw - 40px)";
  const root = host.attachShadow({ mode: "closed" });
  const box = document.createElement("div");
  box.setAttribute("role", good ? "status" : "alert");
  box.style.cssText = `font:14px/1.4 system-ui,sans-serif;color:#292c27;background:#faf9f6;border:1px solid #e7e7df;border-left:4px solid ${good ? "#5f7449" : "#b3402a"};border-radius:10px;padding:12px 16px;box-shadow:0 8px 28px #0003;max-width:320px`;
  const title = document.createElement("strong");
  title.textContent = message;
  box.append(title);
  if (detail) {
    const line = document.createElement("div");
    line.textContent = detail;
    line.style.color = "#696c64";
    box.append(line);
  }
  document.documentElement.append(host);
  root.append(box);
  setTimeout(() => host.remove(), good ? 4000 : 8000);
}
