import { useState } from "react";
import { Eye, EyeOff, Plus, Trash2 } from "lucide-react";
import {
  environmentRows,
  type EnvironmentDraft,
  type EnvironmentReview,
  type VariableRow,
} from "../lib/environment";
import type { T } from "../lib/i18n";

function Entry({
  row,
  index,
  issue,
  t,
  onChange,
  onRemove,
}: {
  row: VariableRow;
  index: number;
  issue: EnvironmentReview["issue"];
  t: T;
  onChange: (row: VariableRow) => void;
  onRemove: () => void;
}) {
  const [visible, setVisible] = useState(!row.value);
  const name = `${t("envName")} ${index + 1}`;
  const value = `${t("envValue")} ${index + 1}`;
  const reveal = `${t(visible ? "envHide" : "envShow")} ${index + 1}`;
  const invalidValue = issue?.message === "envValueError";
  return (
    <div className="env-row">
      <input
        className="code-input"
        autoFocus={!row.name}
        aria-label={name}
        aria-invalid={!!issue && !invalidValue}
        aria-describedby={issue && !invalidValue ? "env-error" : undefined}
        placeholder="APP_ENV"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={row.name}
        onChange={(e) => onChange({ ...row, name: e.target.value })}
      />
      {visible ? (
        <textarea
          className="code-input"
          aria-label={value}
          aria-invalid={invalidValue}
          aria-describedby={invalidValue ? "env-error" : undefined}
          placeholder={t("envValue")}
          autoComplete="off"
          spellCheck={false}
          rows={Math.min(4, row.value.split("\n").length)}
          value={row.value}
          onChange={(e) => onChange({ ...row, value: e.target.value })}
        />
      ) : (
        <button
          type="button"
          className="env-masked"
          aria-label={value}
          onClick={() => setVisible(true)}
        >
          ••••••••
        </button>
      )}
      <button
        type="button"
        className="icon-button"
        title={reveal}
        aria-label={reveal}
        onClick={() => setVisible(!visible)}
      >
        {visible ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
      <button
        type="button"
        className="icon-button"
        title={t("envRemove")}
        aria-label={`${t("envRemove")} ${index + 1}`}
        onClick={onRemove}
      >
        <Trash2 size={15} />
      </button>
    </div>
  );
}

export function EnvironmentEditor({
  draft,
  review,
  disabled,
  onChange,
  t,
}: {
  draft: EnvironmentDraft;
  review: EnvironmentReview;
  disabled: boolean;
  onChange: (draft: EnvironmentDraft) => void;
  t: T;
}) {
  const json = typeof draft === "string";
  return (
    <fieldset
      className="field env-editor"
      disabled={disabled}
      aria-labelledby="env-title"
    >
      <div className="env-header">
        <strong id="env-title">{t("environment")}</strong>
        <button
          type="button"
          className="text-button"
          disabled={!review.values}
          onClick={() => {
            if (review.values)
              onChange(
                json
                  ? environmentRows(review.values)
                  : JSON.stringify(review.values, null, 2),
              );
          }}
        >
          {t(json ? "envFields" : "envJson")}
        </button>
      </div>
      <p className="muted small">{t("envHelp")}</p>
      {typeof draft === "string" ? (
        <textarea
          className="code-input"
          rows={6}
          aria-label={t("envJson")}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!!review.issue}
          aria-describedby={review.issue ? "env-error" : undefined}
          value={draft}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <>
          {draft.length > 0 && (
            <div className="env-row env-columns" aria-hidden="true">
              <span>{t("envName")}</span>
              <span>{t("envValue")}</span>
            </div>
          )}
          {draft.map((row, index) => (
            <Entry
              key={row.id}
              row={row}
              index={index}
              t={t}
              issue={review.issue?.row === index ? review.issue : null}
              onChange={(next) =>
                onChange(
                  draft.map((item) => (item.id === row.id ? next : item)),
                )
              }
              onRemove={() =>
                onChange(draft.filter((item) => item.id !== row.id))
              }
            />
          ))}
          <button
            type="button"
            className="text-button env-add"
            onClick={() =>
              onChange([
                ...draft,
                { id: crypto.randomUUID(), name: "", value: "" },
              ])
            }
          >
            <Plus size={15} />
            {t("envAdd")}
          </button>
        </>
      )}
      {review.issue && (
        <p role="alert" id="env-error" className="error-text">
          {review.issue.row !== undefined &&
            !json &&
            `${t("envRow")} ${review.issue.row + 1} · `}
          {t(review.issue.message)}
        </p>
      )}
    </fieldset>
  );
}
