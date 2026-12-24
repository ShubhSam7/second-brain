# Second Brain browser extension

Saves the open page to the Second Brain account that is signed in on the website in the same browser. Works in Chrome, Edge and Brave (version 120 or newer).

## Install

1. Open `chrome://extensions` (`edge://extensions`, `brave://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose the folder `extension/src`.
4. Pin the Second Brain button to the toolbar, then sign in on the Second Brain website.

After a code change, click the reload arrow on the extension's card.

The API of this repository must be deployed first. With an older API, saving is slower, post text is marked as pasted text, and the same page can be saved twice.

## Use

- Toolbar button or **Alt+Shift+S** (Option+Shift+S on a Mac): saves the open page.
- Right-click a page or a link: saves it and shows a short note on the page.
- Select 20 characters or more first to save that text instead of the text the extension finds.

## What it reads

Nothing until you save. Then the address, title and preview image of the page, plus:

| Site                | Text                                                |
| ------------------- | --------------------------------------------------- |
| X, LinkedIn, Reddit | The open post                                       |
| Instagram           | The caption                                         |
| YouTube             | The title and the part of the description on screen |
| Any other page      | Only selected text. The server reads the page.      |

If a site changes its page and the text cannot be found, the link is still saved. Select the text and save again to add it. The readers are in `src/readPage.js`; each has a sample page in `tests/pages`.

The text goes to the Second Brain API and from there to its AI services. In a shared library, visitors see titles and summaries.

## Permissions

- `activeTab`, `scripting`: read the open page, only after you click, press the shortcut or use the menu.
- `contextMenus`: the right-click entries.
- `storage`: keeps the website sign-in in this browser. Websites cannot read it.
- Access to the Second Brain website and API only. No access to other sites or browsing history.

The extension does not run in private windows.

## Develop

```sh
npm install
npm test
npm run build:local   # dist/: a copy for http://127.0.0.1:5174 and the API on port 43102
```

Run `npm run preview:search` in `Second_Brain_Backend` for that local site and a separate test database.

The live addresses are in `src/config.js` and `src/manifest.json`. Change both together.
