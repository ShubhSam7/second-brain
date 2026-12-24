// Runs on the Second Brain web app only. Tells the extension who is signed in there.
(() => {
  const report = () => {
    // After an extension update, the copy of this script in an open tab is cut off.
    if (!chrome.runtime?.id) return;
    chrome.runtime
      .sendMessage({
        type: "account",
        token: localStorage.getItem("token"),
        username: localStorage.getItem("username"),
      })
      .catch(() => {});
  };
  report();
  window.addEventListener("second-brain:account", report);
  window.addEventListener("storage", report);
  window.addEventListener("focus", report);
  window.addEventListener("pagehide", report);
  document.addEventListener("visibilitychange", report);
})();
