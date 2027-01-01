import { useEffect, useRef, useState } from "react";
import { Download, Trash2, X } from "lucide-react";
import type { T } from "../lib/i18n";
import { formatBytes } from "../lib/format";

type Choice = { id: string; label: string; bytes: number };

export function RuntimeArchiveDialog({
  mode,
  folder,
  choices,
  t,
  onClose,
  onSubmit,
}: {
  mode: "install" | "clear";
  folder?: string;
  choices: Choice[];
  t: T;
  onClose: () => void;
  onSubmit: (ids: string[]) => void;
}) {
  const clearing = mode === "clear";
  const dialog = useRef<HTMLDialogElement>(null);
  const [selection, setSelection] = useState(() =>
    clearing ? [] : choices.map((item) => item.id),
  );
  // Polling may remove choices already installed elsewhere. Never silently add new ones.
  const ids = choices
    .map((item) => item.id)
    .filter((id) => selection.includes(id));
  const all = ids.length === choices.length;
  const total = choices.reduce((sum, item) => sum + item.bytes, 0);
  const selected = choices.reduce(
    (sum, item) => sum + (ids.includes(item.id) ? item.bytes : 0),
    0,
  );
  useEffect(() => {
    const current = dialog.current;
    current?.showModal();
    return () => current?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={`modal ${clearing ? "runtime-cache" : "offline-install"}`}
      aria-labelledby="archive-title"
      onCancel={onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (ids.length) onSubmit(ids);
        }}
      >
        <div className="modal-header">
          <h2 id="archive-title">
            {t(clearing ? "cacheReview" : "offlineReview")}
          </h2>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label={t("close")}
          >
            <X size={20} />
          </button>
        </div>
        {folder && <p className="offline-path">{folder}</p>}
        <p className="muted">
          {t(
            clearing
              ? choices.length
                ? "cacheHelp"
                : "cacheEmpty"
              : "offlineBatchHelp",
          )}
        </p>
        {choices.length > 0 && (
          <>
            <div className="offline-selection">
              <strong>
                {t("offlineSelected")} · {ids.length}/{choices.length}
                {clearing &&
                  ` · ${selected ? formatBytes(selected) : "0 B"} / ${total ? formatBytes(total) : "0 B"}`}
              </strong>
              <button
                type="button"
                className="text-button"
                onClick={() =>
                  setSelection(all ? [] : choices.map((item) => item.id))
                }
              >
                {all ? t("offlineSelectNone") : t("offlineSelectAll")}
              </button>
            </div>
            <div className="offline-choices">
              {choices.map(({ id, label, bytes }) => (
                <label key={id} className="checkbox-label">
                  <input
                    type="checkbox"
                    data-archive={id}
                    checked={ids.includes(id)}
                    onChange={(event) =>
                      setSelection(
                        event.target.checked
                          ? [...ids, id]
                          : ids.filter((value) => value !== id),
                      )
                    }
                  />
                  {label}
                  <span className="muted" aria-hidden="true">
                    {clearing && !bytes ? "0 B" : formatBytes(bytes)}
                  </span>
                </label>
              ))}
            </div>
          </>
        )}
        <div className="modal-footer">
          <button type="button" className="button secondary" onClick={onClose}>
            {t(choices.length ? "cancel" : "close")}
          </button>
          {choices.length > 0 && (
            <button
              type="submit"
              className={`button ${clearing ? "danger" : "primary"}`}
              disabled={!ids.length}
            >
              {clearing ? <Trash2 size={16} /> : <Download size={16} />}
              {t(clearing ? "cacheDelete" : "offlineInstallSelected")} (
              {ids.length})
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}
