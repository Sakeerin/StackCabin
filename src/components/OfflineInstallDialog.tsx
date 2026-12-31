import { useEffect, useRef, useState } from "react";
import { Download, X } from "lucide-react";
import type { T } from "../lib/i18n";

type Choice = { id: string; label: string; size: string };

export function OfflineInstallDialog({
  folder,
  choices,
  t,
  onClose,
  onInstall,
}: {
  folder: string;
  choices: Choice[];
  t: T;
  onClose: () => void;
  onInstall: (ids: string[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selection, setSelection] = useState(() =>
    choices.map((item) => item.id),
  );
  // Polling may remove choices already installed elsewhere. Never silently add new ones.
  const ids = choices
    .map((item) => item.id)
    .filter((id) => selection.includes(id));
  const all = ids.length === choices.length;
  useEffect(() => {
    const current = dialog.current;
    current?.showModal();
    return () => current?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="modal offline-install"
      aria-labelledby="offline-install-title"
      onCancel={onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (ids.length) onInstall(ids);
        }}
      >
        <div className="modal-header">
          <h2 id="offline-install-title">{t("offlineReview")}</h2>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label={t("close")}
          >
            <X size={20} />
          </button>
        </div>
        <p className="offline-path">{folder}</p>
        <p className="muted">{t("offlineBatchHelp")}</p>
        <div className="offline-selection">
          <strong>
            {t("offlineSelected")} · {ids.length}/{choices.length}
          </strong>
          <button
            type="button"
            className="text-button"
            disabled={!choices.length}
            onClick={() =>
              setSelection(all ? [] : choices.map((item) => item.id))
            }
          >
            {all ? t("offlineSelectNone") : t("offlineSelectAll")}
          </button>
        </div>
        <div className="offline-choices">
          {choices.map(({ id, label, size }) => (
            <label key={id} className="checkbox-label">
              <input
                type="checkbox"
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
                {size}
              </span>
            </label>
          ))}
        </div>
        <div className="modal-footer">
          <button type="button" className="button secondary" onClick={onClose}>
            {t("cancel")}
          </button>
          <button className="button primary" disabled={!ids.length}>
            <Download size={16} />
            {t("offlineInstallSelected")} ({ids.length})
          </button>
        </div>
      </form>
    </dialog>
  );
}
