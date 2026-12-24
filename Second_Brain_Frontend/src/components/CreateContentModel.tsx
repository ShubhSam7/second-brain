import { useId, useState } from "react";
import {
  ArrowRight,
  Link2,
  LoaderCircle,
  Pencil,
  Sparkles,
  X,
} from "lucide-react";
import { createContent, errorMessage, updateContent } from "../lib/api";
import type { Content, ContentSaveResponse } from "../lib/types";
import Dialog from "./Dialog";

interface CreateContentModelProps {
  onClose: () => void;
  onSuccess: (result: ContentSaveResponse) => void;
  existing?: Content | null;
}
const parseTags = (value: string) => [
  ...new Set(
    value
      .split(/[,\n]/)
      .map((tag) => tag.trim().replace(/^#+/, "").toLowerCase())
      .filter(Boolean),
  ),
];

/** Save a new link, or edit the title, tags and text of a saved one. */
export default function CreateContentModel({
  onClose,
  onSuccess,
  existing,
}: CreateContentModelProps) {
  const needsText = existing?.processingStatus === "needs_text";
  const [link, setLink] = useState(existing?.link || "");
  const [title, setTitle] = useState(existing?.title || "");
  const [tags, setTags] = useState(existing?.tags?.join(", ") || "");
  const [sourceText, setSourceText] = useState("");
  const [showDetails, setShowDetails] = useState(Boolean(existing));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const titleId = useId(),
    linkId = useId(),
    textId = useId(),
    tagsId = useId(),
    nameId = useId();
  const close = () => {
    if (!loading) onClose();
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!existing) {
      try {
        const url = new URL(link.trim());
        if (!["http:", "https:"].includes(url.protocol)) throw new Error();
      } catch {
        setError("Enter a complete link starting with https:// or http://.");
        return;
      }
    }
    const text = sourceText.trim();
    const name = title.trim();
    if (text && text.length < 20) {
      setError("Add at least 20 characters of post text or caption.");
      return;
    }
    if (existing && !name) {
      setError("Add a title so you can recognize this link.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const details = {
        tags: parseTags(tags),
        sourceText: text || undefined,
      };
      const result = existing
        ? await updateContent(existing.id, {
            ...details,
            title: name === existing.title ? undefined : name,
          })
        : await createContent({
            ...details,
            link: link.trim(),
            title: name || undefined,
          });
      onSuccess(result);
      onClose();
    } catch (err: unknown) {
      setError(
        errorMessage(
          err,
          "We couldn’t save this. What you typed is still here; please try again.",
        ),
      );
      setLoading(false);
    }
  };
  return (
    <Dialog titleId={titleId} onClose={close} busy={loading}>
      <div className="dialog-heading">
        <span className="dialog-icon">
          {existing ? (
            <Pencil size={21} strokeWidth={1.5} />
          ) : (
            <Link2 size={23} strokeWidth={1.5} />
          )}
        </span>
        <button
          className="icon-button"
          aria-label={existing ? "Close editing" : "Close add content"}
          onClick={close}
          disabled={loading}
        >
          <X size={19} />
        </button>
      </div>
      <span className="eyebrow">
        {existing ? "MAKE THIS LINK EASIER TO FIND" : "FOLLOW YOUR CURIOSITY"}
      </span>
      <h2 id={titleId}>
        {needsText
          ? "Add the post text."
          : existing
            ? "Edit this bookmark."
            : "Save a little inspiration."}
      </h2>
      <p className="dialog-description">
        {needsText
          ? "Your link is saved, but its page couldn’t be read. Paste the text or caption below to create a summary and search it."
          : existing
            ? "Change the title or tags. Add text only if you want to replace the summary."
            : "Save a link, or include its post text or caption for a more useful summary."}
      </p>
      <form onSubmit={submit} noValidate>
        <label className="field-label" htmlFor={linkId}>
          Content link
        </label>
        <input
          id={linkId}
          className="dialog-input"
          type="url"
          placeholder="https://something-that-inspired-you.com"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          readOnly={Boolean(existing)}
          disabled={loading}
        />
        {!showDetails && (
          <button
            type="button"
            className="capture-toggle"
            onClick={() => setShowDetails(true)}
          >
            Add title, tags or post text <span>Optional</span>
          </button>
        )}
        {showDetails && (
          <>
            <label className="field-label" htmlFor={nameId}>
              Title {!existing && <span>Optional</span>}
            </label>
            <input
              id={nameId}
              className="dialog-input"
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="A title you’ll remember"
              disabled={loading}
            />
            <label className="field-label" htmlFor={tagsId}>
              Tags <span>Separate with commas</span>
            </label>
            <input
              id={tagsId}
              className="dialog-input"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="recipes, weekend, to read"
              disabled={loading}
            />
            <label className="field-label" htmlFor={textId}>
              Post text, caption, or notes <span>Optional</span>
            </label>
            <textarea
              id={textId}
              className="dialog-input capture-text"
              rows={5}
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value)}
              placeholder="Paste the text you want to summarize and search…"
              maxLength={80000}
              disabled={loading}
            />
          </>
        )}
        <div className="dialog-hint">
          <Sparkles size={15} />
          <span>
            {sourceText.trim()
              ? "Only this text will be summarized. It is sent to our AI providers and stays linked to the original."
              : existing
                ? "Without new text, the current summary stays as it is."
                : "The link is saved right away. The title and summary follow when the page can be read."}
          </span>
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button
            className="app-secondary"
            type="button"
            onClick={close}
            disabled={loading}
          >
            Cancel
          </button>
          <button className="action-primary" type="submit" disabled={loading}>
            {loading ? (
              <LoaderCircle size={16} className="animate-spin" />
            ) : (
              <ArrowRight size={16} />
            )}
            {loading
              ? "Saving…"
              : existing
                ? "Save changes"
                : "Save to your brain"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
