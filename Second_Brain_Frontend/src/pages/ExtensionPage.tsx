import { Download } from "lucide-react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";

const install = [
  {
    title: "Download and unzip",
    text: "Download the file, then unzip it (on Windows: right-click, “Extract All”). Keep the folder somewhere permanent. The browser needs it every time it starts.",
  },
  {
    title: "Open your extensions page",
    text: "Type the address for your browser into the address bar and press Enter.",
    codes: ["chrome://extensions", "edge://extensions", "brave://extensions"],
  },
  {
    title: "Turn on Developer mode",
    text: "It is a switch on the extensions page. It lets you add an extension that did not come from the store.",
  },
  {
    title: "Load the folder",
    text: "Click “Load unpacked” and choose the folder that has the file manifest.json directly inside it.",
  },
  {
    title: "Pin it and sign in",
    text: "Pin Second Brain to your toolbar (look under the puzzle-piece icon), then sign in to Second Brain on this website in the same browser.",
  },
];

const ways = [
  {
    title: "One click",
    text: "Click the Second Brain button in the toolbar to save the page you are on.",
  },
  {
    title: "Keyboard",
    text: "Press Alt+Shift+S (Option+Shift+S on a Mac).",
  },
  {
    title: "Right-click",
    text: "Right-click a page or a link and choose the Second Brain option.",
  },
  {
    title: "Just a passage",
    text: "Select at least 20 characters first to save that text with the link.",
  },
];

export default function ExtensionPage() {
  return (
    <div className="landing-page">
      <Navbar />
      <main className="section-container ext-page">
        <header className="ext-hero">
          <span className="eyebrow">
            <span className="status-dot" /> BROWSER EXTENSION
          </span>
          <h1>Save it without leaving the page.</h1>
          <p>
            Send the page you are reading straight to your library. For Chrome,
            Edge and Brave (version 120 or newer) on a computer.
          </p>
          <a
            className="action-primary"
            href="/second-brain-extension.zip"
            download
          >
            <Download size={17} /> Download the extension
          </a>
        </header>

        <section aria-labelledby="ext-install">
          <h2 id="ext-install">Install it</h2>
          <ol className="ext-steps">
            {install.map(({ title, text, codes }) => (
              <li key={title}>
                <h3>{title}</h3>
                <p>{text}</p>
                {codes && (
                  <div className="ext-codes">
                    {codes.map((code) => (
                      <code key={code}>{code}</code>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="ext-use">
          <h2 id="ext-use">Use it</h2>
          <div className="ext-ways">
            {ways.map(({ title, text }) => (
              <div key={title}>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="ext-notes" aria-labelledby="ext-notes">
          <h2 id="ext-notes">Good to know</h2>
          <ul>
            <li>It reads a page only when you choose to save it.</li>
            <li>
              Saved post text is sent to AI services to write the summary. If you
              share your library, visitors can see titles and summaries.
            </li>
            <li>
              It does not update itself. To update, download it again, replace
              the files in your folder and click the reload arrow on the
              extension’s card.
            </li>
            <li>It does not run in private windows.</li>
          </ul>
        </section>
      </main>
      <Footer />
    </div>
  );
}
