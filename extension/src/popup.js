import { WEB_APP } from "./config.js";

const popup = document.querySelector(".popup");
const heading = popup.querySelector(".state");
const title = popup.querySelector(".title");
const account = popup.querySelector(".account");
const button = popup.querySelector("button");
const sent = popup.querySelector(".sent");

const SENT = {
  post: "The text of this post was saved too.",
  selection: "The text you selected was saved too.",
};

const show = (element, text) => {
  element.textContent = text || "";
  element.hidden = !text;
};
const open = (path) => async () => {
  await chrome.tabs.create({ url: `${WEB_APP}${path}` });
  window.close();
};

async function save() {
  popup.dataset.state = "saving";
  heading.textContent = "Saving…";
  [title, account, button, sent].forEach((element) => show(element));

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const result = await chrome.runtime
    .sendMessage({
      type: "save",
      tab: {
        id: tab?.id,
        url: tab?.url,
        title: tab?.title,
        status: tab?.status,
      },
    })
    .catch(() => null);
  const { state, message, username, source } = result || {
    state: "error",
    message: "Something went wrong. Try again.",
  };

  popup.dataset.state = state;
  const saved = state === "saved" || state === "already";
  heading.textContent = saved
    ? message
    : state === "signed_out"
      ? "You are not signed in"
      : "Not saved";
  show(title, saved ? result.title : message);
  show(account, username && `Account: ${username}`);
  show(sent, saved && SENT[source]);
  if (saved) {
    show(button, "Open library");
    button.onclick = open("/dashboard");
  } else if (state === "signed_out") {
    show(button, "Sign in");
    button.onclick = open("/signin");
  } else if (result?.retry !== false) {
    show(button, "Try again");
    button.onclick = save;
  }
}

save();
