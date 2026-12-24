import { useId, useState } from "react";
import { Globe, LoaderCircle, Share2, X } from "lucide-react";
import { errorMessage } from "../lib/api";
import Dialog from "./Dialog";

/** Ask first: a public link shows every bookmark, not just one. */
export default function ShareDialog({
  onClose,
  onConfirm,
}: {
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      await onConfirm();
      onClose();
    } catch (err: unknown) {
      setError(
        errorMessage(err, "We couldn’t create the link. Please try again."),
      );
      setBusy(false);
    }
  };
  return (
    <Dialog titleId={titleId} onClose={onClose} busy={busy}>
      <div className="dialog-heading">
        <span className="dialog-icon">
          <Globe size={22} strokeWidth={1.5} />
        </span>
        <button
          className="icon-button"
          aria-label="Cancel sharing"
          onClick={onClose}
          disabled={busy}
        >
          <X size={19} />
        </button>
      </div>
      <h2 id={titleId}>Share your whole library?</h2>
      <p className="dialog-description">
        Anyone with the link can see every bookmark you have saved, and every
        one you save later: titles, links, summaries, and your username.
        Summaries can include text from posts you saved. Your tags stay private.
        You can stop sharing at any time.
      </p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button className="app-secondary" onClick={onClose} disabled={busy}>
          Keep it private
        </button>
        <button className="action-primary" onClick={confirm} disabled={busy}>
          {busy ? (
            <LoaderCircle size={16} className="animate-spin" />
          ) : (
            <Share2 size={15} />
          )}
          {busy ? "Creating link…" : "Make it public"}
        </button>
      </div>
    </Dialog>
  );
}
