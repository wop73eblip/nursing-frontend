import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";

// ── 自製日曆元件(取代瀏覽器內建 <input type="date">)
// 為什麼自己做:內建日曆的「週日/週一開頭」由電腦語言設定決定,網頁無法指定;
// 這個元件固定週一開頭,範圍外(min/max)反灰不可點,週末另色,標示今天,附「今天」「清除」。
// 值的格式與內建相同:"YYYY-MM-DD"(空字串 = 未選)。

const WEEK_HEAD = ["一", "二", "三", "四", "五", "六", "日"];
const DOW_ZH = ["日", "一", "二", "三", "四", "五", "六"];

const pad = (n: number) => String(n).padStart(2, "0");
const fmt = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const todayStr = () => { const t = new Date(); return fmt(t.getFullYear(), t.getMonth(), t.getDate()); };
const isValid = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const parse = (s: string) => { const [y, m, d] = s.split("-").map(Number); return { y, m: m - 1, d }; };

export interface DatePickerProps {
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  className?: string;
  style?: CSSProperties;
  placeholder?: string;
  title?: string;
  clearable?: boolean;      // 顯示「清除」(預設 true)
  autoOpen?: boolean;       // 掛載後自動打開
  showWeekday?: boolean;    // 顯示值時附星期(預設 true)
  "aria-label"?: string;
}

export default function DatePicker({
  value, onChange, min, max, className, style, placeholder = "年 / 月 / 日",
  title, clearable = true, autoOpen = false, showWeekday = true, ...rest
}: DatePickerProps) {
  const anchorRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number }>({ top: 0, left: 0, width: 280 });
  const minV = isValid(min) ? min! : undefined;
  const maxV = isValid(max) ? max! : undefined;

  // 打開時要顯示哪個月:有值 → 值的月份;沒值 → 今天(若今天不在範圍內,改用範圍起點/終點)
  const initialView = useCallback(() => {
    let base = isValid(value) ? value : todayStr();
    if (!isValid(value)) {
      if (minV && base < minV) base = minV;
      if (maxV && base > maxV) base = maxV;
    }
    const { y, m } = parse(base);
    return { y, m };
  }, [value, minV, maxV]);
  const [view, setView] = useState(initialView);

  const place = useCallback(() => {
    const a = anchorRef.current;
    if (!a) return;
    const r = a.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    const width = Math.min(280, vw - 16);
    const popH = popRef.current?.offsetHeight || 330;
    let top = r.bottom + 4;
    if (top + popH > vh - 8 && r.top - popH - 4 > 8) top = r.top - popH - 4;   // 下方放不下 → 放上方
    let left = r.left;
    if (left + width > vw - 8) left = vw - 8 - width;
    if (left < 8) left = 8;
    setPos({ top, left, width });
  }, []);

  const openPicker = () => { setView(initialView()); setOpen(true); };

  useEffect(() => { if (autoOpen) openPicker(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  useLayoutEffect(() => { if (open) place(); }, [open, view, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (anchorRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onMove = () => place();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open, place]);

  const outOfRange = (s: string) => (minV !== undefined && s < minV) || (maxV !== undefined && s > maxV);
  const pick = (s: string) => { if (outOfRange(s)) return; onChange(s); setOpen(false); };
  const shiftMonth = (delta: number) => setView(v => {
    const d = new Date(v.y, v.m + delta, 1);
    return { y: d.getFullYear(), m: d.getMonth() };
  });

  // 42 格(6 週),週一開頭
  const first = new Date(view.y, view.m, 1);
  const lead = (first.getDay() + 6) % 7;
  const cells: { s: string; d: number; inMonth: boolean; dow: number }[] = [];
  for (let i = 0; i < 42; i++) {
    const dt = new Date(view.y, view.m, 1 - lead + i);
    cells.push({ s: fmt(dt.getFullYear(), dt.getMonth(), dt.getDate()), d: dt.getDate(), inMonth: dt.getMonth() === view.m, dow: dt.getDay() });
  }
  const today = todayStr();
  const todayDisabled = outOfRange(today);

  const display = isValid(value)
    ? (showWeekday ? `${value}(${DOW_ZH[new Date(parse(value).y, parse(value).m, parse(value).d).getDay()]})` : value)
    : "";

  const navBtn: CSSProperties = { border: "none", background: "transparent", cursor: "pointer", fontSize: 16, color: "#374151", padding: "2px 8px", borderRadius: 6, lineHeight: 1.2 };

  return (
    <>
      <button
        type="button"
        ref={anchorRef}
        className={className}
        title={title}
        aria-label={rest["aria-label"] || title || "選擇日期"}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openPicker())}
        style={{
          display: "inline-flex", alignItems: "center", justifyContent: "space-between", gap: 6,
          textAlign: "left", cursor: "pointer", background: "#fff", fontFamily: "inherit",
          ...(className ? {} : { border: "1px solid #d1d5db", borderRadius: 6, padding: "5px 8px", fontSize: 13, color: "#111827" }),
          ...style,
        }}
      >
        <span style={{ color: display ? "inherit" : "#9ca3af", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {display || placeholder}
        </span>
        <span aria-hidden style={{ fontSize: "0.9em", opacity: 0.55, flexShrink: 0 }}>📅</span>
      </button>
      {open && createPortal(
        <div
          ref={popRef}
          role="dialog"
          aria-label="日曆"
          style={{
            position: "fixed", top: pos.top, left: pos.left, width: pos.width, zIndex: 10000,
            background: "#fff", border: "1px solid #e5e7eb", borderRadius: 10,
            boxShadow: "0 10px 30px rgba(0,0,0,.15)", padding: 10, fontFamily: "inherit", boxSizing: "border-box",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
            <div>
              <button type="button" style={navBtn} onClick={() => shiftMonth(-12)} aria-label="上一年">«</button>
              <button type="button" style={navBtn} onClick={() => shiftMonth(-1)} aria-label="上個月">‹</button>
            </div>
            <div style={{ fontWeight: 600, fontSize: 14, color: "#111827" }}>{view.y} 年 {view.m + 1} 月</div>
            <div>
              <button type="button" style={navBtn} onClick={() => shiftMonth(1)} aria-label="下個月">›</button>
              <button type="button" style={navBtn} onClick={() => shiftMonth(12)} aria-label="下一年">»</button>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2 }}>
            {WEEK_HEAD.map((w, i) => (
              <div key={w} style={{ textAlign: "center", fontSize: 11, fontWeight: 600, padding: "4px 0", color: i >= 5 ? "#dc2626" : "#6b7280" }}>{w}</div>
            ))}
            {cells.map(c => {
              const dis = outOfRange(c.s);
              const sel = c.s === value;
              const isToday = c.s === today;
              const we = c.dow === 0 || c.dow === 6;
              return (
                <button
                  key={c.s}
                  type="button"
                  disabled={dis}
                  data-date={c.s}
                  aria-label={c.s}
                  aria-pressed={sel}
                  onClick={() => pick(c.s)}
                  title={dis ? "不在可選範圍內" : undefined}
                  style={{
                    height: 32, border: isToday && !sel ? "1.5px solid #2563eb" : "1.5px solid transparent",
                    borderRadius: 6, fontSize: 13, fontFamily: "inherit",
                    cursor: dis ? "not-allowed" : "pointer",
                    background: sel ? "#2563eb" : dis ? "#f3f4f6" : "transparent",
                    color: sel ? "#fff" : dis ? "#cbd5e1" : !c.inMonth ? "#9ca3af" : we ? "#dc2626" : "#111827",
                    fontWeight: sel || isToday ? 700 : 400,
                    textDecoration: dis ? "line-through" : "none",
                  }}
                >
                  {c.d}
                </button>
              );
            })}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8, borderTop: "1px solid #f3f4f6", paddingTop: 8 }}>
            {clearable && value ? (
              <button type="button" onClick={() => { onChange(""); setOpen(false); }}
                style={{ border: "none", background: "transparent", color: "#dc2626", cursor: "pointer", fontSize: 12, padding: "4px 6px" }}>
                清除
              </button>
            ) : <span />}
            {(minV || maxV) && (
              <span style={{ fontSize: 10, color: "#9ca3af" }}>
                可選 {minV ? minV.slice(5).replace("-", "/") : "…"} ~ {maxV ? maxV.slice(5).replace("-", "/") : "…"}
              </span>
            )}
            <button type="button" disabled={todayDisabled} onClick={() => pick(today)}
              title={todayDisabled ? "今天不在可選範圍內" : undefined}
              style={{ border: "none", background: "transparent", color: todayDisabled ? "#cbd5e1" : "#2563eb", cursor: todayDisabled ? "not-allowed" : "pointer", fontSize: 12, padding: "4px 6px", fontWeight: 600 }}>
              今天
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
