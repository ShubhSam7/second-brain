// Runs in the open page when the user saves it, and only then.
// The value of the last expression goes back to the extension.
(() => {
  const MIN_TEXT = 20; // The API needs at least this much text.
  const BLOCKS = /^(?:P|DIV|LI|UL|OL|H[1-6]|BLOCKQUOTE|PRE|TR)$/;

  const visible = (element) =>
    !element.closest("[hidden]") &&
    (!element.checkVisibility || element.checkVisibility());

  /** Text of an element with its line breaks. Sites that use pre-wrap keep their own. */
  function textOf(element, { keepLines = true } = {}) {
    if (!element) return "";
    let text = "";
    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        text += keepLines ? node.data : node.data.replace(/\s+/g, " ");
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (/^(?:SCRIPT|STYLE|BUTTON|SVG|TEMPLATE)$/i.test(node.tagName))
          return;
        if (node.tagName === "BR") text += "\n";
        // X draws emoji as small images.
        else if (node.tagName === "IMG" && node.alt.length <= 8)
          text += node.alt;
        else {
          const block = BLOCKS.test(node.tagName);
          if (block) text += "\n";
          node.childNodes.forEach(walk);
          if (block) text += "\n";
        }
      }
    };
    walk(element);
    return text
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/ ?\n ?/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  const line = (element) => textOf(element).replace(/\s+/g, " ");
  const meta = (name) =>
    document
      .querySelector(`meta[property="${name}"], meta[name="${name}"]`)
      ?.content?.trim() || "";

  /**
   * Sites that change page without a full load can leave the previous page's
   * details behind, so details count only when they name the current address.
   */
  const pageAddresses = [
    meta("og:url"),
    document.querySelector('link[rel="canonical"]')?.href,
  ].filter(Boolean);
  const detailsMatch = (part) =>
    pageAddresses.length > 0 &&
    pageAddresses.every((address) => address.includes(part));

  function xPost() {
    const id = location.pathname.match(/\/status\/(\d+)/)?.[1];
    if (!id) return null;
    const post = [
      ...document.querySelectorAll('article[data-testid="tweet"]'),
    ].find((article) =>
      [...article.querySelectorAll("a[href] time")].some((time) =>
        new RegExp(`/status/${id}(?!\\d)`).test(
          time.closest("a").getAttribute("href"),
        ),
      ),
    );
    if (!post) return { id };
    // The second text, if there is one, is the quoted post.
    const [text, quoted] = [
      ...post.querySelectorAll('[data-testid="tweetText"]'),
    ].map((element) => textOf(element));
    const handle = post
      .querySelector('[data-testid="User-Name"] a[href]')
      ?.getAttribute("href")
      ?.slice(1);
    return {
      id,
      author: handle && `@${handle}`,
      text: [text, quoted && `Quoted post: ${quoted}`]
        .filter(Boolean)
        .join("\n\n"),
      image: post.querySelector('[data-testid="tweetPhoto"] img')?.src,
    };
  }

  function instagramPost() {
    const id = location.pathname.match(/\/(?:p|reels?|tv)\/([\w-]+)/)?.[1];
    if (!id) return null;
    if (detailsMatch(id)) {
      const [, author, text] =
        meta("og:description").match(/- ([\w.]+) on [^:"]+: "([\s\S]*)"\.?$/) ||
        [];
      if (text) return { id, author: `@${author}`, text };
    }
    // Opened from a profile, a post is a dialog over the page.
    const scope =
      document.querySelector('[role="dialog"] article') ||
      document.querySelector("main");
    const time = scope?.querySelector("time");
    // The time of a comment is a link to that comment: this post has no caption.
    if (!time || time.closest('a[href*="/c/"]')) return { id };
    let header = time;
    for (let depth = 0; depth < 6 && header; depth++) {
      const caption = header.nextElementSibling;
      const text = textOf(caption);
      if (text) {
        const author = header
          .querySelector('a[href^="/"]')
          ?.getAttribute("href")
          .replaceAll("/", "");
        // Without the author beside it, this is some other part of the page.
        return author ? { id, author: `@${author}`, text } : { id };
      }
      header = header.parentElement;
    }
    return { id };
  }

  function linkedInPost() {
    const id = location.href.match(
      /(?:activity|ugcPost|share)(?:[-:]|%3A)(\d{10,})/i,
    )?.[1];
    if (!id) return null;
    const post = document.querySelector(
      `[data-activity-urn$=":${id}"], [data-attributed-urn$=":${id}"], [data-urn$=":${id}"]`,
    );
    const text = textOf(
      post?.querySelector(
        '[data-test-id="main-feed-activity-card__commentary"], .update-components-text',
      ),
    ).replace(/\s*…\s*(?:see )?more$/i, "");
    const names = post
      ? [
          ...post.querySelectorAll(
            '[data-test-id="main-feed-activity-card__entity-lockup"] a, .update-components-actor__title [aria-hidden="true"]',
          ),
        ].map(line)
      : [];
    return { id, author: names.find(Boolean), text };
  }

  function redditPost() {
    const id = location.pathname.match(/\/comments\/([a-z0-9]+)/i)?.[1];
    if (!id) return null;
    const post = document.querySelector(`shreddit-post[id="t3_${id}"]`);
    if (!post) return { id };
    const title = post.getAttribute("post-title");
    const author = post.getAttribute("author");
    const body = textOf(post.querySelector('[property="schema:articleBody"]'), {
      keepLines: false,
    });
    return {
      id,
      title,
      author: [
        author && `u/${author}`,
        post.getAttribute("subreddit-prefixed-name"),
      ]
        .filter(Boolean)
        .join(" in "),
      text: [title, body].filter(Boolean).join("\n\n"),
      image:
        post.getAttribute("post-type") === "image"
          ? post.getAttribute("content-href")
          : undefined,
    };
  }

  function youTubeVideo() {
    const id =
      new URLSearchParams(location.search).get("v") ||
      location.pathname.match(/^\/(?:shorts|live)\/([\w-]+)/)?.[1];
    if (!id) return null;
    const image = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    const watch = document.querySelector("ytd-watch-flexy");
    if (watch?.getAttribute("video-id") !== id) return { id, image };
    const details = watch.querySelector("ytd-watch-metadata");
    const title = line(details?.querySelector("h1"));
    const description = [
      ...(details?.querySelectorAll(
        "#description-inline-expander yt-attributed-string",
      ) || []),
    ]
      .filter(visible)
      .map((element) => textOf(element))
      .sort((a, b) => b.length - a.length)[0];
    return {
      id,
      image,
      title,
      author: line(details?.querySelector("ytd-channel-name a")),
      text: description && `${title}\n\n${description}`,
    };
  }

  const SITES = [
    [/(?:^|\.)(?:x|twitter)\.com$/, xPost],
    [/(?:^|\.)instagram\.com$/, instagramPost],
    [/(?:^|\.)linkedin\.com$/, linkedInPost],
    [/(?:^|\.)reddit\.com$/, redditPost],
    [/(?:^|\.)youtube\.com$/, youTubeVideo],
  ];

  function readPost() {
    const reader = SITES.find(([host]) => host.test(location.hostname))?.[1];
    try {
      return reader?.() || null;
    } catch {
      return null; // A site changed its page. The link can still be saved.
    }
  }

  const post = readPost();
  const path = location.pathname.replace(/\/+$/, "");
  const matches = post
    ? detailsMatch(post.id)
    : pageAddresses.every(
        (address) =>
          URL.canParse(address, location.href) &&
          new URL(address, location.href).pathname.replace(/\/+$/, "") === path,
      );

  const selected = String(window.getSelection() || "").trim();
  let text = "";
  let source = null;
  if (selected.length >= MIN_TEXT) {
    text = selected;
    source = "selection";
  } else if (post) {
    const body = post.text || (matches ? meta("og:description") : "");
    if (body) text = post.author ? `${body}\n\nPosted by ${post.author}` : body;
    if (text.length < MIN_TEXT) text = "";
    if (text) source = "post";
  }

  // The tab title of a post page often names the site, the feed or a bot check, so the
  // API makes the title of a post. On other pages the tab title is the right one.
  const title =
    post?.title ||
    (source !== "post" && matches && meta("og:title")) ||
    (post ? "" : document.title.replace(/^\(\d+\+?\)\s*/, "").trim());

  let thumbnail = post?.image || (matches ? meta("og:image") : "");
  try {
    thumbnail = thumbnail && new URL(thumbnail, location.href).href;
  } catch {
    thumbnail = "";
  }

  return {
    link: location.href,
    title: title || undefined,
    thumbnail: thumbnail || undefined,
    text: text || undefined,
    source,
  };
})();
