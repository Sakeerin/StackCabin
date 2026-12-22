import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, Pause, Play, Search } from "lucide-react";
import type { T } from "../lib/i18n";
import type { AppEvent } from "../lib/types";

const LogLine = memo(function LogLine({ event }: { event: AppEvent }) {
  return (
    <div className={event.kind === "error" ? "log-error" : ""}>
      <time dateTime={event.timestamp}>
        {new Date(event.timestamp).toLocaleTimeString()}
      </time>
      <pre>{event.message}</pre>
    </div>
  );
});

export function ProjectLogs({
  events,
  projectId,
  t,
}: {
  events: AppEvent[];
  projectId: string;
  t: T;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [frozen, setFrozen] = useState<AppEvent[] | null>(null);
  const [following, setFollowing] = useState(true);
  const viewport = useRef<HTMLDivElement>(null);
  const live = useMemo(
    () => events.filter((event) => event.subject === projectId),
    [events, projectId],
  );
  const lines = frozen ?? live;
  const query = search.trim().toLowerCase();
  const visible = useMemo(
    () =>
      lines.filter(
        (event) =>
          (filter === "all" || (event.stream ?? event.kind) === filter) &&
          (!query || event.message.toLowerCase().includes(query)),
      ),
    [lines, query, filter],
  );
  const hasNew =
    frozen !== null &&
    (live.at(-1)?.sequence ?? 0) > (frozen.at(-1)?.sequence ?? 0);
  const last = visible.at(-1)?.sequence;

  useLayoutEffect(() => {
    const box = viewport.current;
    if (box && following && !frozen) box.scrollTop = box.scrollHeight;
  }, [following, frozen, last, filter, query]);

  return (
    <section className="log-view" aria-label={t("logs")}>
      <div className="log-toolbar">
        <label className="log-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            aria-label={t("searchLogs")}
            placeholder={t("searchLogs")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <select
          aria-label={t("logFilter")}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          <option value="all">{t("allLogs")}</option>
          <option value="error">{t("logErrors")}</option>
          <option value="state">{t("logState")}</option>
          <option value="stdout">stdout</option>
          <option value="stderr">stderr</option>
        </select>
        <button
          onClick={() => {
            if (frozen) setFollowing(true);
            setFrozen(frozen ? null : live);
          }}
        >
          {frozen ? <Play size={14} /> : <Pause size={14} />}
          {frozen ? t("resumeLogs") : t("pauseLogs")}
        </button>
      </div>
      <div className="log-summary">
        <span>
          {t("logEntries")} · {visible.length} / {lines.length}
        </span>
        {frozen ? (
          <span role="status">{hasNew ? t("newLogs") : t("logsPaused")}</span>
        ) : !following && visible.length > 0 ? (
          <button onClick={() => setFollowing(true)}>
            <ArrowDownToLine size={14} /> {t("latestLogs")}
          </button>
        ) : null}
      </div>
      <div
        ref={viewport}
        className="log-lines"
        tabIndex={0}
        onScroll={({ currentTarget: box }) =>
          setFollowing(box.scrollHeight - box.scrollTop - box.clientHeight < 8)
        }
      >
        {visible.length ? (
          visible.map((event) => <LogLine key={event.sequence} event={event} />)
        ) : lines.length ? (
          <div className="log-empty">
            <span>{t("noLogMatches")}</span>
            <button
              onClick={() => {
                setSearch("");
                setFilter("all");
              }}
            >
              {t("resetLogFilters")}
            </button>
          </div>
        ) : (
          <p>{t("noLogs")}</p>
        )}
      </div>
    </section>
  );
}
