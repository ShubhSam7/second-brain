import { useId, useState } from "react";
import { Eye, EyeOff, LoaderCircle, UserRound, X } from "lucide-react";
import { changePassword, errorMessage } from "../lib/api";
import Dialog from "./Dialog";

export default function ProfileDialog({
  username,
  onClose,
}: {
  username: string;
  onClose: () => void;
}) {
  const id = useId();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [changed, setChanged] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setChanged(false);
    if (password !== confirmation) {
      setError("Your new passwords don’t match. Please try again.");
      return;
    }
    setBusy(true);
    try {
      await changePassword(current, password);
      setCurrent("");
      setPassword("");
      setConfirmation("");
      setChanged(true);
    } catch (err: unknown) {
      setError(
        errorMessage(err, "We couldn’t change your password. Please try again."),
      );
    } finally {
      setBusy(false);
    }
  };

  const field = (
    name: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    autoComplete: string,
  ) => (
    <>
      <label className="field-label" htmlFor={`${id}-${name}`}>
        {label}
      </label>
      <input
        id={`${id}-${name}`}
        className="dialog-input"
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        minLength={autoComplete === "new-password" ? 6 : undefined}
        maxLength={100}
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={busy}
      />
    </>
  );

  return (
    <Dialog titleId={`${id}-title`} onClose={onClose} busy={busy}>
      <div className="dialog-heading">
        <span className="dialog-icon">
          <UserRound size={22} strokeWidth={1.5} />
        </span>
        <button
          className="icon-button"
          aria-label="Close profile"
          onClick={onClose}
          disabled={busy}
        >
          <X size={19} />
        </button>
      </div>
      <h2 id={`${id}-title`}>Your profile</h2>
      <p className="dialog-description">
        Signed in as <strong>{username}</strong>. Change your password below.
        New passwords need at least 6 characters.
      </p>
      <form onSubmit={submit}>
        {/* Lets password managers update the right account. */}
        <input type="hidden" autoComplete="username" value={username} readOnly />
        {field("current", "Current password", current, setCurrent, "current-password")}
        {field("new", "New password", password, setPassword, "new-password")}
        {field("confirm", "Confirm new password", confirmation, setConfirmation, "new-password")}
        <button
          type="button"
          className="password-toggle"
          aria-pressed={visible}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff size={14} /> : <Eye size={14} />}
          {visible ? "Hide passwords" : "Show passwords"}
        </button>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {changed && (
          <p className="form-success" role="status">
            Password changed. Use the new one next time you sign in.
          </p>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="app-secondary"
            onClick={onClose}
            disabled={busy}
          >
            Close
          </button>
          <button type="submit" className="action-primary" disabled={busy}>
            {busy && <LoaderCircle size={16} className="animate-spin" />}
            {busy ? "Saving…" : "Change password"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
