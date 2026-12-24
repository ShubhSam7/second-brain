import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Globe,
  LayoutGrid,
  List,
  LoaderCircle,
  Menu,
  Plus,
  RefreshCw,
  Share2,
  Sparkles,
  X,
} from "lucide-react";
import Card from "../components/Card";
import CreateContentModel from "../components/CreateContentModel";
import ShareDialog from "../components/ShareDialog";
import SideBar from "../components/SideBar";
import { SearchBar } from "../components/SearchBar";
import { useContent, useProcessingUpdates } from "../hooks/useContent";
import { useSharing } from "../hooks/useSharing";
import { getCurrentUser, getTags, retryContent } from "../lib/api";
import type {
  CategoryType,
  Content,
  ContentFilters,
  ContentSaveResponse,
  ContentType,
  TagCount,
} from "../lib/types";

const titles: Record<string, string> = {
  all: "All content",
  article: "Articles",
  youtube: "YouTube",
  spotify: "Spotify",
  twitter: "Twitter",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  github: "GitHub",
  other: "Other links",
};
const periods = [
  { days: 0, label: "Any time" },
  { days: 7, label: "Past week" },
  { days: 30, label: "Past month" },
  { days: 365, label: "Past year" },
];

const noticeFor = (result: ContentSaveResponse, edited: boolean) =>
  edited
    ? result.message
    : result.alreadySaved
      ? `Already in your library: “${result.content.title}”`
      : "Saved. We’re reading the page now; the summary will follow.";

export default function DashBoard() {
  const [editor, setEditor] = useState<{ existing: Content | null } | null>(
    null,
  );
  const [confirmShare, setConfirmShare] = useState(false);
  const [activeFilter, setActiveFilter] = useState<
    ContentType | CategoryType | "all"
  >("all");
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchResults, setSearchResults] = useState<Content[] | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchVersion, setSearchVersion] = useState(0);
  const [notice, setNotice] = useState<{
    text: string;
    failed?: boolean;
  } | null>(null);
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [sort, setSort] =
    useState<NonNullable<ContentFilters["sort"]>>("recent");
  const [searchSort, setSearchSort] = useState("relevance");
  const [period, setPeriod] = useState(0);
  const from = useMemo(
    () =>
      period
        ? new Date(Date.now() - period * 86_400_000).toISOString()
        : undefined,
    [period],
  );
  const sharing = useSharing();
  const {
    content,
    total,
    hasMore,
    loading,
    loadingMore,
    error,
    reload,
    loadMore,
    updateItem,
    removeItem,
  } = useContent({
    ...(activeFilter === "article"
      ? { category: "article" as const }
      : activeFilter === "all"
        ? {}
        : { type: activeFilter as ContentType }),
    tag: activeTag ?? undefined,
    from,
    sort,
  });

  const refreshTags = useCallback(() => {
    getTags()
      .then(setTags)
      .catch(() => {
        /* The library works without the tag list. */
      });
  }, []);
  useEffect(refreshTags, [refreshTags]);

  const updateEverywhere = useCallback(
    (item: Content) => {
      updateItem(item);
      setSearchResults(
        (previous) =>
          previous?.map((old) =>
            old.id === item.id ? { ...old, ...item } : old,
          ) ?? null,
      );
    },
    [updateItem],
  );
  const shown = searchResults ?? content;
  useProcessingUpdates(shown, updateEverywhere);

  const displayed = useMemo(
    () =>
      searchResults && searchSort !== "relevance"
        ? [...searchResults].sort((a, b) =>
            searchSort === "title"
              ? a.title.localeCompare(b.title)
              : searchSort === "oldest"
                ? Date.parse(a.createdAt) - Date.parse(b.createdAt)
                : Date.parse(b.createdAt) - Date.parse(a.createdAt),
          )
        : shown,
    [shown, searchResults, searchSort],
  );
  const searching = searchResults !== null;
  const count = searching ? displayed.length : total;
  const filtered = activeFilter !== "all" || Boolean(activeTag) || period > 0;
  const title = searching
    ? "Search results"
    : activeTag
      ? `#${activeTag}`
      : titles[activeFilter] || activeFilter;

  const clearSearch = () => {
    setSearchResults(null);
    setSearchSort("relevance");
    setSearchLoading(false);
  };
  const resetSearch = () => {
    clearSearch();
    setSearchVersion((version) => version + 1);
  };
  const showLibrary = (
    filter: ContentType | CategoryType | "all",
    tag: string | null = null,
  ) => {
    setActiveFilter(filter);
    setActiveTag(tag);
    resetSearch();
  };
  const openNewContent = () => setEditor({ existing: null });

  const startSharing = async () => {
    const link = await sharing.start();
    try {
      await navigator.clipboard.writeText(link);
      setNotice({
        text: "Your library is public. The link is copied to your clipboard.",
      });
    } catch {
      setNotice({
        text: "Your library is public. Copy the link from the field below.",
      });
    }
  };
  const [stopping, setStopping] = useState(false);
  const handleShare = async () => {
    setNotice(null);
    if (sharing.state === "error") return sharing.check();
    if (!sharing.link) return setConfirmShare(true);
    setStopping(true);
    try {
      await sharing.stop();
      setNotice({
        text: "Your library is private again. The old link no longer works.",
      });
    } catch {
      setNotice({
        text: "Your library is still public. We couldn’t remove the link; please try again.",
        failed: true,
      });
    } finally {
      setStopping(false);
    }
  };
  const handleDelete = async (id: string) => {
    await removeItem(id);
    setSearchResults(
      (previous) => previous?.filter((item) => item.id !== id) ?? null,
    );
    refreshTags();
  };
  return (
    <div className="dashboard-page">
      {sidebarOpen && (
        <button
          className="sidebar-backdrop"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <SideBar
        activeFilter={activeTag ? undefined : activeFilter}
        onFilterChange={showLibrary}
        tags={tags}
        activeTag={activeTag}
        onTagChange={(tag) => showLibrary("all", tag)}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />
      <main className="app-main">
        <header className="app-topbar">
          <div>
            <button
              className="sidebar-toggle"
              aria-label="Open navigation"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={20} />
            </button>
            <span>My workspace</span>
            <ChevronRight size={13} />
            <strong>{title}</strong>
          </div>
          <span className="app-topbar-note">
            <span className="status-dot" /> A little space for your big ideas
          </span>
        </header>
        <div className="dashboard-content">
          <div className="dashboard-heading">
            <div>
              <span className="eyebrow">
                YOUR PERSONAL CORNER OF THE INTERNET
              </span>
              <h1>
                {activeFilter === "all" && !activeTag && !searching ? (
                  <>
                    A little more connected<span>.</span>
                  </>
                ) : (
                  title
                )}
              </h1>
              <p>
                {activeFilter === "all" && !activeTag
                  ? `Welcome back${getCurrentUser() ? `, ${getCurrentUser()}` : ""}. Make room for what inspires you.`
                  : "The things that caught your eye. All in one place."}
              </p>
            </div>
            <div className="dashboard-actions">
              <button
                className="app-secondary"
                onClick={handleShare}
                disabled={stopping || sharing.state === "loading"}
              >
                {stopping || sharing.state === "loading" ? (
                  <LoaderCircle size={16} className="animate-spin" />
                ) : (
                  <Share2 size={16} />
                )}
                {sharing.state === "error"
                  ? "Check sharing again"
                  : sharing.link
                    ? "Stop sharing"
                    : "Share brain"}
              </button>
              <button className="action-primary" onClick={openNewContent}>
                <Plus size={17} /> Add content
              </button>
            </div>
          </div>
          {notice && (
            <div
              className={`app-notice ${notice.failed ? "is-error" : ""}`}
              role={notice.failed ? "alert" : "status"}
            >
              {notice.failed ? <CircleAlert size={16} /> : <Check size={16} />}
              <span>{notice.text}</span>
              <button
                aria-label="Dismiss message"
                onClick={() => setNotice(null)}
              >
                <X size={15} />
              </button>
            </div>
          )}
          {sharing.state === "error" && (
            <div className="app-notice is-error" role="alert">
              <CircleAlert size={16} />
              <span>
                We couldn’t check whether your library is public. Use “Check
                sharing again” to find out.
              </span>
            </div>
          )}
          {sharing.link && (
            <div className="share-link-field">
              <span className="public-badge">
                <Globe size={13} /> Public
              </span>
              <label htmlFor="share-link">
                Anyone with this link can see your library
              </label>
              <input
                id="share-link"
                readOnly
                value={sharing.link}
                onFocus={(event) => event.target.select()}
              />
            </div>
          )}
          <SearchBar
            key={searchVersion}
            onResults={(results) => {
              setSearchResults(results);
              setSearchSort("relevance");
            }}
            onClear={clearSearch}
            onSearchStart={() => setSearchLoading(true)}
            onSearchEnd={() => setSearchLoading(false)}
          />
          <div className="library-toolbar">
            <div>
              <h2>{title}</h2>
              <span className="content-count">{count}</span>
              {(searching || activeTag) && (
                <button
                  className="clear-results"
                  onClick={() => showLibrary("all")}
                >
                  <ArrowLeft size={13} /> All content
                </button>
              )}
            </div>
            <div className="library-controls">
              {!searching && (
                <label className="sort-label">
                  <span className="sr-only">Show items saved in</span>
                  <select
                    value={period}
                    onChange={(event) => setPeriod(Number(event.target.value))}
                  >
                    {periods.map(({ days, label }) => (
                      <option key={days} value={days}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="sort-label">
                <span className="sr-only">Sort content</span>
                <select
                  value={searching ? searchSort : sort}
                  onChange={(event) =>
                    searching
                      ? setSearchSort(event.target.value)
                      : setSort(event.target.value as typeof sort)
                  }
                >
                  {searching && (
                    <option value="relevance">Most relevant</option>
                  )}
                  <option value="recent">Recently added</option>
                  <option value="oldest">Oldest first</option>
                  <option value="title">Title A–Z</option>
                </select>
              </label>
              <div className="layout-switch">
                <button
                  aria-label="Grid view"
                  aria-pressed={layout === "grid"}
                  className={layout === "grid" ? "active" : ""}
                  onClick={() => setLayout("grid")}
                >
                  <LayoutGrid size={16} />
                </button>
                <button
                  aria-label="List view"
                  aria-pressed={layout === "list"}
                  className={layout === "list" ? "active" : ""}
                  onClick={() => setLayout("list")}
                >
                  <List size={17} />
                </button>
              </div>
            </div>
          </div>
          {loading || searchLoading ? (
            <div className="content-state" role="status">
              <LoaderCircle size={27} className="animate-spin" />
              <h3>Making room for your ideas…</h3>
              <p>Your library will be here in a moment.</p>
            </div>
          ) : error && !searching && !content.length ? (
            <div className="content-state" role="alert">
              <RefreshCw size={26} />
              <h3>Your library couldn’t load.</h3>
              <p>{error}. Let’s give that another try.</p>
              <button className="app-secondary" onClick={reload}>
                <RefreshCw size={15} /> Try again
              </button>
            </div>
          ) : displayed.length === 0 ? (
            <div className="content-state">
              <span className="empty-state-icon">
                <BookOpen size={29} strokeWidth={1.3} />
              </span>
              <span className="eyebrow">
                A LITTLE SPACE. ENDLESS POSSIBILITIES.
              </span>
              <h3>
                {searching
                  ? "That idea is still out there."
                  : filtered
                    ? "Nothing here yet."
                    : "Good ideas start somewhere."}
              </h3>
              <p>
                {searching
                  ? "Try a different phrase or explore your library."
                  : filtered
                    ? "No saved links match this view. Try another one, or a longer period."
                    : "Save your first link. An article, a video, anything that sparks a little curiosity."}
              </p>
              <button
                className="action-primary"
                onClick={() => {
                  if (!searching && !filtered) return openNewContent();
                  if (!searching) setPeriod(0);
                  showLibrary("all");
                }}
              >
                {searching || filtered ? (
                  <ArrowLeft size={16} />
                ) : (
                  <Plus size={16} />
                )}
                {searching || filtered
                  ? "Back to your library"
                  : "Save your first idea"}
              </button>
            </div>
          ) : (
            <>
              <div
                className={`content-grid ${layout === "list" ? "content-list" : ""}`}
              >
                {displayed.map((item) => (
                  <Card
                    key={item.id}
                    {...item}
                    onDelete={handleDelete}
                    onEdit={() => setEditor({ existing: item })}
                    onRetry={async (id) =>
                      updateEverywhere((await retryContent(id)).content)
                    }
                    onTag={(tag) => showLibrary("all", tag)}
                  />
                ))}
              </div>
              {!searching && (hasMore || error) && (
                <div className="load-more">
                  {error && (
                    <p className="form-error" role="alert">
                      The next items couldn’t load. {error}
                    </p>
                  )}
                  <button
                    className="app-secondary"
                    onClick={loadMore}
                    disabled={loadingMore}
                  >
                    {loadingMore ? (
                      <LoaderCircle size={15} className="animate-spin" />
                    ) : (
                      <ChevronDown size={15} />
                    )}
                    {loadingMore ? "Loading…" : "Show more"}
                  </button>
                  <span role="status">
                    Showing {content.length} of {total}
                  </span>
                </div>
              )}
            </>
          )}
          <footer className="dashboard-footer">
            <Sparkles size={13} />
            <span>A calmer home for a curious mind.</span>
            <span>
              {count} {searching ? "matching" : "saved"}{" "}
              {count === 1 ? "idea" : "ideas"}
            </span>
          </footer>
        </div>
      </main>
      {editor && (
        <CreateContentModel
          key={editor.existing?.id || "new"}
          existing={editor.existing}
          onClose={() => setEditor(null)}
          onSuccess={(result) => {
            setNotice({ text: noticeFor(result, Boolean(editor.existing)) });
            refreshTags();
            if (editor.existing) return updateEverywhere(result.content);
            showLibrary("all");
            void reload();
          }}
        />
      )}
      {confirmShare && (
        <ShareDialog
          onClose={() => setConfirmShare(false)}
          onConfirm={startSharing}
        />
      )}
    </div>
  );
}
