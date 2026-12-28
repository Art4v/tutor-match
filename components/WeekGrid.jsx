"use client";
import { Fragment, useEffect, useRef, useState } from "react";
import { STEP, formatMinutes } from "@/lib/bookingTime";
import { Icon } from "@/components/Icon";

// ============================================================================
// The week grid (0090), shared by a student's booking page, the tutor's hours
// editor and the tutor's calendar. It looks like the profile's AvailabilityGrid:
// one rounded bubble per hour. Each bubble is two 30-minute halves, so a
// half-hour booking fills half of it.
// ----------------------------------------------------------------------------
// columns  [{ key, label, sub? }]
// cell     (col, min) => "open" | "closed" | "busy", one per 30-minute row
// blocks   [{ key, col, s, e, label, tone, onClick }] drawn over the cells
// selections [{ c1, c2, s, e }] the highlighted ranges
// onSelect ({ c1, c2, s, e, from }) once a range is chosen; `from` is the state
//          of the cell it began on. Omit it for a read-only grid.
// span     true lets a drag cover several days (the hours editor). Otherwise a
//          range stays in one day and stops at the first cell that isn't open.
// fill     from lg, share the parent's height between the rows instead of using
//          a fixed row height (the one-screen setup page).
//
// Mouse: drag. Touch and keyboard: choose the first cell, then the last, since
// a touch drag has to stay a scroll. One press on a highlighted cell is a
// complete choice of that cell, so the caller can take the range away.
// ============================================================================

const RADIUS = 8;
// Round only the corners on the bubble's own edge, so a half fill stays flat inside.
const corners = (top, bottom) => `${top ? `${RADIUS}px ${RADIUS}px` : "0 0"} ${bottom ? `${RADIUS}px ${RADIUS}px` : "0 0"}`;
const FILL = { open: "var(--accent-soft)", busy: "var(--accent-line)", closed: "transparent" };

const within = (ranges, c, m) => ranges.some((r) => c >= r.c1 && c <= r.c2 && m >= r.s && m < r.e);

/** One entry of the colour key under a grid. */
export function GridKey({ fill, dashed, icon, children }) {
  return (
    <span className="flex items-center gap-1.5">
      <span
        className="inline-flex items-center justify-center rounded"
        style={{ width: 18, height: 18, background: fill, color: "var(--accent)", border: dashed ? "1px dashed var(--accent)" : "1px solid transparent" }}
      >
        {icon && <Icon name={icon} size={11} strokeWidth={2.5} />}
      </span>
      {children}
    </span>
  );
}

export function WeekGrid({ columns, startMin, endMin, cell, blocks = [], selections = [], onSelect, span = false, fill = false }) {
  const [drag, setDrag] = useState(null); // { col, min, col2, min2, mouse }
  const dragRef = useRef(null);
  dragRef.current = drag;
  const pointer = useRef(null); // last pointer type; click events don't carry it in every browser

  // A half-finished tap selection must not carry over to another week.
  const firstKey = columns[0]?.key;
  useEffect(() => setDrag(null), [firstKey]);

  const rows = [];
  for (let h = Math.floor(startMin / 60) * 60; h < endMin; h += 60) rows.push(h);

  const usable = (c, m) => span || cell(c, m) === "open";

  const rangeOf = (d) => {
    if (!d) return null;
    if (span) {
      return {
        c1: Math.min(d.col, d.col2), c2: Math.max(d.col, d.col2),
        s: Math.min(d.min, d.min2), e: Math.max(d.min, d.min2) + STEP,
      };
    }
    const dir = d.min2 >= d.min ? STEP : -STEP;
    let last = d.min;
    while (last !== d.min2 && usable(d.col, last + dir)) last += dir;
    return { c1: d.col, c2: d.col, s: Math.min(d.min, last), e: Math.max(d.min, last) + STEP };
  };

  const commit = (d) => {
    setDrag(null);
    onSelect({ ...rangeOf(d), from: cell(d.col, d.min) });
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;

  // A mouse drag can end anywhere, including outside the grid.
  useEffect(() => {
    if (!onSelect) return;
    const up = () => {
      if (dragRef.current?.mouse) commitRef.current(dragRef.current);
    };
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, [onSelect]);

  const onDown = (e, col, min) => {
    pointer.current = e.pointerType;
    if (e.pointerType !== "mouse" || e.button !== 0 || !usable(col, min)) return;
    e.preventDefault();
    setDrag({ col, min, col2: col, min2: min, mouse: true });
  };
  const onEnter = (col, min) => {
    if (dragRef.current?.mouse) setDrag((d) => d && { ...d, col2: col, min2: min });
  };
  const onClick = (e, col, min) => {
    // A mouse click already finished on pointerup; detail is 0 for a keyboard press.
    if (pointer.current === "mouse" && e.detail !== 0) return;
    if (!usable(col, min)) return;
    if (drag && !drag.mouse && (span || drag.col === col)) commit({ ...drag, col2: col, min2: min });
    else if (within(selections, col, min)) commit({ col, min, col2: col, min2: min });
    else setDrag({ col, min, col2: col, min2: min, mouse: false });
  };

  const active = drag ? [...selections, rangeOf(drag)] : selections;
  const isActive = (c, m) => within(active, c, m);

  const half = (c, col, m) => {
    const state = cell(col, m);
    const on = isActive(col, m);
    const top = m % 60 === 0;
    const style = {
      flex: "1 1 0",
      minHeight: 0,
      display: "block",
      width: "100%",
      background: on ? "var(--accent)" : FILL[state],
      borderRadius: corners(top, !top),
      cursor: onSelect && usable(col, m) ? "pointer" : "default",
    };
    if (!onSelect) return <div key={m} style={style} />;
    return (
      <button
        key={m}
        type="button"
        className="focus-visible:relative focus-visible:z-10"
        tabIndex={usable(col, m) ? 0 : -1}
        disabled={!usable(col, m)}
        aria-label={`${c.label}${c.sub ? ` ${c.sub}` : ""}, ${formatMinutes(m)}, ${on ? "selected" : state === "open" ? "available" : "unavailable"}`}
        aria-pressed={on}
        onPointerDown={(e) => onDown(e, col, m)}
        onPointerEnter={() => onEnter(col, m)}
        onClick={(e) => onClick(e, col, m)}
        style={style}
      />
    );
  };

  // A lesson is drawn as one piece per hour. The first piece carries the name and
  // the keyboard focus; the others are only more of the same click target.
  const piece = (b, h) => {
    const s = Math.max(b.s, h);
    const e = Math.min(b.e, h + 60);
    const first = s === b.s || h === rows[0];
    const held = b.tone === "held";
    return (
      <button
        key={b.key}
        type="button"
        onClick={b.onClick}
        title={b.label}
        tabIndex={first ? 0 : -1}
        aria-hidden={first ? undefined : true}
        className="absolute inset-x-0 z-[1] truncate text-left px-1 sm:px-2 text-[11px] sm:text-[12px] font-medium focus-visible:z-10"
        style={{
          top: `${((s - h) / 60) * 100}%`,
          height: `${((e - s) / 60) * 100}%`,
          background: held ? "var(--paper)" : "var(--accent)",
          color: held ? "var(--accent)" : "#fff",
          border: held ? "1px dashed var(--accent)" : undefined,
          borderRadius: corners(s === h, e === h + 60),
        }}
      >
        {first && b.label}
      </button>
    );
  };

  // The tick or cross appears only when the whole hour is in one state.
  const mark = (col, h) => {
    if (isActive(col, h) || isActive(col, h + STEP)) return null;
    const state = cell(col, h);
    if (state === "closed" || state !== cell(col, h + STEP)) return null;
    return state === "open" ? "check" : "x";
  };

  return (
    <div
      className={`grid select-none gap-x-1 sm:gap-x-2 gap-y-1.5 sm:gap-y-2 ${fill ? "lg:h-full lg:gap-y-1 lg:[grid-template-rows:var(--rows)]" : ""}`}
      style={{ gridTemplateColumns: `44px repeat(${columns.length}, minmax(0, 1fr))`, "--rows": `auto repeat(${rows.length}, minmax(16px, 1fr))` }}
    >
      <span />
      {columns.map((c) => (
        <div key={c.key} className="text-center text-[12px] sm:text-[13px] font-medium" style={{ color: "var(--ink-muted)" }}>
          {c.label}
          {c.sub && <div className="text-[11px] sm:text-[12px] font-normal" style={{ color: "var(--sage)" }}>{c.sub}</div>}
        </div>
      ))}
      {rows.map((h) => (
        <Fragment key={h}>
          <div className="flex items-center justify-end pr-1 text-[11.5px] sm:text-[12.5px] leading-none tabular-nums" style={{ color: "var(--sage)" }}>
            {formatMinutes(h).replace(":00", "")}
          </div>
          {columns.map((c, col) => {
            const lessons = blocks.filter((b) => b.col === col && b.e > h && b.s < h + 60);
            const icon = lessons.length ? null : mark(col, h);
            return (
              <div key={c.key} className={`relative flex flex-col h-10 ${fill ? "lg:h-auto" : ""}`} style={{ background: "var(--bg-soft)", borderRadius: RADIUS }}>
                {half(c, col, h)}
                {half(c, col, h + STEP)}
                {lessons.map((b) => piece(b, h))}
                {icon && (
                  <span className="pointer-events-none absolute inset-0 flex items-center justify-center" style={{ color: "var(--accent)" }}>
                    <Icon name={icon} size={13} strokeWidth={2.5} />
                  </span>
                )}
              </div>
            );
          })}
        </Fragment>
      ))}
    </div>
  );
}
