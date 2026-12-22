import React, { useEffect, useRef, useState } from "react";
import { Clock, Globe, MoreHorizontal, Pause, Play, RefreshCw, Rows2, Rows3 } from "lucide-react";
import type { NavPage } from "../services/types";
import { fmtCountdown, fmtUtc, isUtcMode, setUtcMode, tzLabel } from "../services/utils";
import { PageHelpText } from "./PageHelp";

/**
 * Everything the header can do that is not the page itself: collection, refresh,
 * row spacing, time zone and help. One button, so the header stays as the design
 * draws it (title, client, search, export) without losing a control.
 */
export function HeaderMenu({ page, canCollect, collecting, loading, onCollect, onRefresh, lastRefresh,
  countdown, paused, onTogglePause, compact, onToggleCompact }: {
  page: NavPage;
  canCollect: boolean; collecting: boolean; loading: boolean;
  onCollect: () => void; onRefresh: () => void; lastRefresh: Date;
  countdown: number; paused: boolean; onTogglePause: () => void;
  compact: boolean; onToggleCompact: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const utc = isUtcMode();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!wrapRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btnRef.current?.focus(); } };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <div className="hdr-more" ref={wrapRef}>
      <button ref={btnRef} type="button" className="hdr-more-btn" aria-label="More options" title="More options"
        aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <MoreHorizontal size={16} aria-hidden="true"/>
      </button>
      {open && (
        <div className="hdr-more-pop" role="dialog" aria-label="More options">
          {/* POST /api/collector/run is RequireAnalyst: Analysts may run it too. */}
          {canCollect && (
            <button type="button" onClick={() => { setOpen(false); onCollect(); }} disabled={collecting || loading}>
              <RefreshCw size={14} aria-hidden="true"/>{collecting ? "Collecting…" : "Run collection now"}
            </button>
          )}
          <button type="button" onClick={() => { setOpen(false); onRefresh(); }} disabled={collecting || loading}>
            <RefreshCw size={14} aria-hidden="true"/>Refresh data
          </button>
          <button type="button" onClick={onTogglePause}>
            {paused ? <Play size={14} aria-hidden="true"/> : <Pause size={14} aria-hidden="true"/>}
            {paused ? "Resume auto-refresh" : "Pause auto-refresh"}
          </button>
          <hr/>
          <button type="button" onClick={onToggleCompact}>
            {compact ? <Rows2 size={14} aria-hidden="true"/> : <Rows3 size={14} aria-hidden="true"/>}
            {compact ? "Comfortable rows" : "Compact rows"}
          </button>
          <button type="button" onClick={() => setUtcMode(!utc)}>
            {utc ? <Clock size={14} aria-hidden="true"/> : <Globe size={14} aria-hidden="true"/>}
            {utc ? "Show local time" : "Show UTC time"}
          </button>
          <p className="hdr-more-note" title={fmtUtc(lastRefresh.toISOString())}>
            Updated {lastRefresh.toLocaleTimeString("en-GB", utc ? { timeZone: "UTC" } : undefined)} {tzLabel()}
            {" · "}{paused ? "auto-refresh paused" : `next refresh ${fmtCountdown(countdown)}`}
          </p>
          <PageHelpText page={page}/>
        </div>
      )}
    </div>
  );
}
