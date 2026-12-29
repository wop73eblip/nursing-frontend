import { useState, useEffect, useLayoutEffect, useRef, Fragment } from "react";
import DatePicker from "../components/DatePicker";
import dayjs from "dayjs";
import api from "../api";
import { getAuth, clearAuth } from "../auth";

// ─── 常數
const DEFAULT_WORK: ShiftDef[] = [
  { code: "D",  label: "白班",   type: "work" },
  { code: "E",  label: "小夜",   type: "work" },
  { code: "N",  label: "大夜",   type: "work" },
  { code: "會", label: "開會",   type: "work" },
  { code: "公", label: "公假",   type: "work" },
  { code: "書記", label: "書記班", type: "work", admin_only: true },
];
const DEFAULT_REST: ShiftDef[] = [
  { code: "OFF", label: "休假", type: "rest" },
  { code: "半",  label: "半職", type: "rest" },
];
const DEFAULT_OFF: ShiftDef[] = [
  { code: "V",   label: "特休", type: "off" },
  { code: "喪",  label: "喪假", type: "off" },
  { code: "員",  label: "員旅", type: "off" },
  { code: "延休", label: "延休", type: "off", admin_only: true },
  { code: "補休", label: "補休", type: "off", admin_only: true },
  { code: "調移", label: "調移", type: "off", admin_only: true },
];
const ROLE_ABBR:   Record<string,string> = { nurse:"護", dual:"兼", admin:"管", superadmin:"超" };

// ─── Types
type Tab = "schedule"|"users"|"cycle"|"rules"|"rules_overview"|"shifts_cfg"|"generate"|"logs";

interface ShiftDef { code: string; label: string; type: "work"|"rest"|"off"; admin_only?: boolean; }
interface User {
  uid: string; name: string; role: string; level: string;
  attr: string; halftime: boolean; admin_staff: boolean;
  is_trainee: boolean; mentor_uid: string; note: string; sort_order: number;
  terminated_at?: string | null;   // 最後上班日(ISO YYYY-MM-DD),null=在職
  level_effective_from?: string | null; // 資深 level 生效日(YYYY-MM-DD):空=整期生效;有值=該日期前視為 member
}
interface ShiftRow { nurse_uid: string; date: string; shift: string; confirmed?: boolean; updated_by?: string; }

// 行政人員勾選時，輪班屬性/角色/層級等下拉呈現灰色不可選
const disabledSelStyle: React.CSSProperties = { background:"#f3f4f6", color:"#9ca3af", cursor:"not-allowed" };

function isOff(code: string, offShifts: ShiftDef[]) { return offShifts.some(s => s.code === code); }
function attrShort(attr: string): string {
  if (!attr) return "";
  if (attr.startsWith("固定")) return attr.slice(2);
  if (attr.startsWith("輪班")) return attr.slice(2);
  const m = attr.match(/([DENden]+)$/);
  if (m) return m[1].toUpperCase();
  return attr;
}

// Number input that allows backspace without jumping to 0
function NumInput({ value, min, max, onChange, className, style }: {
  value: number; min?: number; max?: number;
  onChange: (n: number) => void;
  className?: string; style?: React.CSSProperties;
}) {
  const [raw, setRaw] = useState(String(value));
  useEffect(() => { setRaw(String(value)); }, [value]);
  return (
    <input
      type="text" inputMode="numeric" pattern="[0-9]*"
      className={className} style={style}
      value={raw}
      onChange={e => {
        const v = e.target.value.replace(/[^0-9]/g, "");
        setRaw(v);
        if (v === "") return;
        const n = parseInt(v, 10);
        if (!isNaN(n)) onChange(Math.min(max ?? 9999, Math.max(min ?? 0, n)));
      }}
      onBlur={() => {
        const n = parseInt(raw, 10);
        const clamped = isNaN(n) ? (min ?? 0) : Math.min(max ?? 9999, Math.max(min ?? 0, n));
        onChange(clamped);
        setRaw(String(clamped));
      }}
    />
  );
}
function shiftColor(code: string, offShifts: ShiftDef[]) { return isOff(code, offShifts) ? "#dc2626" : "#111827"; }

// ─── 班別 Modal
function ShiftModal({
  date, nurseName, current, workShifts, restShifts, offShifts, onSelect, onClose,
  avoidOptions, avoid, onAvoid,
}: {
  date: string; nurseName: string; current: string;
  workShifts: ShiftDef[]; restShifts: ShiftDef[]; offShifts: ShiftDef[];
  onSelect: (s: string | null) => void; onClose: () => void;
  avoidOptions?: string[]; avoid?: string[]; onAvoid?: (codes: string[]) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // 「不要某班」:可複選,至少留一種能排
  const [avSel, setAvSel] = useState<string[]>(avoid || []);
  const avAll = !!avoidOptions && avoidOptions.length > 0 && avoidOptions.every(c => avSel.includes(c));
  const avChanged = (avoid || []).slice().sort().join(",") !== avSel.slice().sort().join(",");
  useEffect(() => {
    const fn = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    document.addEventListener("mousedown", fn);
    return () => document.removeEventListener("mousedown", fn);
  }, [onClose]);
  const btn: React.CSSProperties = {
    padding: "5px 11px", borderRadius: 7, fontSize: 13, fontWeight: 600,
    cursor: "pointer", fontFamily: "inherit",
  };
  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.4)", zIndex:9999, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
      <div ref={ref} style={{ background:"#fff", borderRadius:14, padding:"16px 16px 12px", width:"100%", maxWidth:320, boxShadow:"0 20px 60px rgba(0,0,0,.25)", userSelect:"none" }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:4 }}>
          <span style={{ fontSize:14, fontWeight:700 }}>{nurseName}</span>
          <button onClick={onClose} style={{ background:"none", border:"none", cursor:"pointer", color:"#9ca3af", fontSize:20, lineHeight:1, padding:2 }}>×</button>
        </div>
        <div style={{ fontSize:12, color:"#9ca3af", marginBottom:14 }}>{date}</div>
        <div style={{ fontSize:11, fontWeight:700, color:"#374151", marginBottom:6 }}>上班</div>
        <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginBottom:12 }}>
          {workShifts.map(s => (
            <button key={s.code} onClick={() => onSelect(s.code)} style={{ ...btn, color:"#111827",
              border: current===s.code ? "2px solid #2563eb" : "1.5px solid #e5e7eb",
              background: current===s.code ? "#eff6ff" : "#f9fafb" }}
              title={s.label}>{s.code}</button>
          ))}
        </div>
        <div style={{ fontSize:11, fontWeight:700, color:"#dc2626", marginBottom:6 }}>應休</div>
        <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginBottom:12 }}>
          {restShifts.map(s => (
            <button key={s.code} onClick={() => onSelect(s.code)} style={{ ...btn, color:"#dc2626",
              border: current===s.code ? "2px solid #dc2626" : "1.5px solid #fecaca",
              background: current===s.code ? "#fef2f2" : "#fff5f5" }}
              title={s.label}>{s.code}</button>
          ))}
        </div>
        <div style={{ fontSize:11, fontWeight:700, color:"#d97706", marginBottom:6 }}>放假 / 調整</div>
        <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
          {offShifts.map(s => (
            <button key={s.code} onClick={() => onSelect(s.code)} style={{ ...btn, color:"#d97706",
              border: current===s.code ? "2px solid #d97706" : "1.5px solid #fde68a",
              background: current===s.code ? "#fffbeb" : "#fffdf5" }}
              title={s.label}>{s.code}</button>
          ))}
        </div>
        {onAvoid && avoidOptions && avoidOptions.length > 0 && (
          <div data-avoid-section style={{ marginTop:12, paddingTop:10, borderTop:"1px dashed #ddd6fe" }}>
            <div style={{ fontSize:11, fontWeight:700, color:"#7c3aed", marginBottom:6 }}>
              不要(可複選,一定遵守;跟上面的班擇一)
            </div>
            <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
              {avoidOptions.map(c => {
                const on = avSel.includes(c);
                return (
                  <button key={c} data-avoid-code={c}
                    onClick={() => setAvSel(prev => on ? prev.filter(x => x !== c) : [...prev, c])}
                    style={{ ...btn, color:"#7c3aed", border: on ? "2px solid #7c3aed" : "1.5px dashed #c4b5fd",
                      background: on ? "#ede9fe" : "#faf5ff" }}>
                    不要{c}
                  </button>
                );
              })}
            </div>
            {avAll && <div style={{ fontSize:11, color:"#dc2626", marginTop:6 }}>不能全部都不要,至少要留一種能排</div>}
            <div style={{ display:"flex", gap:6, marginTop:8 }}>
              <button data-avoid-apply disabled={avAll || !avChanged}
                onClick={() => onAvoid(avSel)}
                style={{ ...btn, flex:1, color:"#fff", border:"none",
                  background: (avAll || !avChanged) ? "#c4b5fd" : "#7c3aed",
                  cursor: (avAll || !avChanged) ? "not-allowed" : "pointer" }}>
                {avSel.length === 0 ? "清除「不要」" : `套用:不要${avSel.join("、")}`}
              </button>
            </div>
            {current && avSel.length > 0 && avChanged && (
              <div style={{ fontSize:11, color:"#9ca3af", marginTop:4 }}>套用後會清掉這格的「{current}」</div>
            )}
          </div>
        )}
        {current && (<>
          <div style={{ borderTop:"1px solid #f3f4f6", margin:"10px 0 6px" }} />
          <button onClick={() => onSelect(null)} style={{ width:"100%", padding:7, background:"none", border:"none", color:"#9ca3af", fontSize:12, cursor:"pointer", fontFamily:"inherit" }}>✕ 清除班別</button>
        </>)}
      </div>
    </div>
  );
}

// ─── 通用 Dialog
function Dialog({ title, body, actions }: {
  title: string;
  body: React.ReactNode;
  actions: { label: string; primary?: boolean; danger?: boolean; onClick: () => void }[];
}) {
  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.45)", zIndex:10000, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
      <div style={{ background:"#fff", borderRadius:14, padding:"22px 20px 18px", width:"100%", maxWidth:360, boxShadow:"0 20px 60px rgba(0,0,0,.25)" }}>
        <div style={{ fontSize:15, fontWeight:700, marginBottom:10 }}>{title}</div>
        <div style={{ fontSize:13, color:"#6b7280", lineHeight:1.7, marginBottom:18 }}>{body}</div>
        <div style={{ display:"flex", gap:8, justifyContent:"flex-end" }}>
          {actions.map((a, i) => (
            <button key={i} onClick={a.onClick} style={{
              padding:"9px 18px", borderRadius:9, border:"none", fontSize:13, fontWeight:600,
              cursor:"pointer", fontFamily:"inherit",
              background: a.danger ? "#dc2626" : a.primary ? "#2563eb" : "#f3f4f6",
              color: (a.primary || a.danger) ? "#fff" : "#374151",
            }}>{a.label}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── 滑動選取彈出視窗
function SwipeRangePopup({
  nurseName, dates, workShifts, restShifts, offShifts, onSelect, onClose,
}: {
  nurseName: string;
  dates: string[];
  workShifts: ShiftDef[];
  restShifts: ShiftDef[];
  offShifts: ShiftDef[];
  onSelect: (shift: string | null) => void;
  onClose: () => void;
}) {
  const first = dates[0], last = dates[dates.length - 1];
  const label = first === last
    ? first
    : `${first} ～ ${last}（${dates.length} 天）`;

  const btnBase: React.CSSProperties = {
    padding: "5px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600,
    cursor: "pointer", fontFamily: "inherit", border: "1.5px solid #e5e7eb",
    background: "#f9fafb", color: "#111827",
  };

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)",
      zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: 16,
    }} onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{
        background: "#fff", borderRadius: 14, padding: "16px 16px 14px",
        width: "100%", maxWidth: 320, boxShadow: "0 16px 48px rgba(0,0,0,.22)",
        userSelect: "none",
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: "#374151" }}>批次填入</span>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", color: "#9ca3af", fontSize: 18, lineHeight: 1, padding: 2 }}>×</button>
        </div>
        <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 12 }}>{nurseName}　{label}</div>
        <div style={{ fontSize: 11, color: "#374151", fontWeight: 700, marginBottom: 6 }}>上班</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
          {workShifts.map(s => (
            <button key={s.code} onClick={() => onSelect(s.code)} style={btnBase}>{s.code}</button>
          ))}
        </div>
        <div style={{ fontSize: 11, color: "#dc2626", fontWeight: 700, marginBottom: 6 }}>應休</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
          {restShifts.map(s => (
            <button key={s.code} onClick={() => onSelect(s.code)} style={{ ...btnBase, color: "#dc2626", borderColor: "#fecaca", background: "#fff5f5" }}>{s.code}</button>
          ))}
        </div>
        <div style={{ fontSize: 11, color: "#d97706", fontWeight: 700, marginBottom: 6 }}>放假 / 調整</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
          {offShifts.map(s => (
            <button key={s.code} onClick={() => onSelect(s.code)} style={{ ...btnBase, color: "#d97706", borderColor: "#fde68a", background: "#fffdf5" }}>{s.code}</button>
          ))}
        </div>
        <div style={{ borderTop: "1px solid #f3f4f6", paddingTop: 8 }}>
          <button onClick={() => onSelect(null)} style={{
            width: "100%", padding: "6px", background: "none", border: "none",
            color: "#dc2626", fontSize: 12, cursor: "pointer", fontFamily: "inherit",
          }}>✕ 清除選取日期的班別</button>
        </div>
      </div>
    </div>
  );
}

// ─── 規則變更日誌顯示用的中文標籤對照(與 PENALTY_META / rulesForm 同步維護)
// 給操作紀錄那欄把 scheduling.daily_d / penalties.DIRECT_SWITCH_HARD_CAP 這類 raw key
// 翻成「D 白班(人)」「沒休就換硬上限(H21)」人類看得懂的字。
const TOP_LEVEL_LABELS: Record<string, string> = {
  scheduling: "排班規則",
  penalties: "進階調參",
  shift_restrictions: "班別限制",
  forbidden_pairs: "王不見王",
  forbidden_date_pairs: "日期互斥",
  shifts: "班別設定",
  extra_off_this_cycle: "多餘 OFF 分配",
  no_extra_off_this_cycle: "多餘 OFF 不能多給",
  prev_cycle_counts: "上週期 DEN 計數",
  ratio: "輪班比例",
  ratio_overrides: "個別護理師比例覆蓋",
  modules: "首頁模組",
  login: "登入畫面設定",
  terminated_users: "離職名單",
  special_dates: "特殊日期人數覆蓋",
};
const SCHEDULING_LABELS: Record<string, string> = {
  max_off_days: "預班上限(天)",
  daily_d: "D 白班(人)",
  daily_e: "E 小夜(人)",
  daily_n: "N 大夜(人)",
  special_dates: "特殊日期人數覆蓋",
  max_consecutive_work: "連續上班天數上限",
  include_la_in_consec: "連續計算含 LA",
  lock_first_day: "第一天鎖定",
  restrict_first_weekend: "限制首個週末連休",
  weekly_max_off_auto: "自動休每週上限",
  weekly_max_off_total: "連續 OFF 總上限",
  one_in_seven: "一例一休(每週≥2天)",
  concentrate_shortfall: "不足8天休盡量一例一休(H22)",
  preoff_no_n: "預約 OFF 前一天盡量不排 N",
  allow_fixed_deviation: "允許固定班偏離",
  off_priority: "應休優先(公平休假)",
};
const PENALTY_LABELS: Record<string, string> = {
  EXCESS_SWITCH_PENALTY: "多餘換班(S1)",
  DIRECT_SWITCH_PENALTY: "沒休就換(S1)",
  DIRECT_SWITCH_HARD_CAP: "沒休就換硬上限(H21)",
  DIRECT_SWITCH_TOTAL_CAP: "沒休就換總數硬上限(H28)",
  REVERSE_SWITCH_PENALTY: "反向班換班(S1)",
  DIST_PENALTY: "班次比例偏差(S4)",
  RATIO_CAP_DAYS: "單週期比例硬上限(H13)",
  RATIO_CAP_DAYS_DUAL: "雙週期加總比例目標(H14)",
  H14_SOFT_PENALTY: "H14 雙週超額每單位罰",
  SLACK_MAX_PER_NURSE: "每人少休上限(R2)",
  SEG_HARD_CAP_2: "段數上限 輪班2種(H20)",
  SEG_HARD_CAP_3: "段數上限 輪班DEN(H20)",
  SKILL_SPREAD_PENALTY: "應休縮減差距(S5)",
  PREOFF_N_PENALTY: "預約 OFF 前一天排 N",
  ISOLATED_WORK_PENALTY: "孤立上班日(S2)",
  HT_ISOLATED_MULT: "半職孤立日倍率(S2)",
  ISOLATED_MAX_TOTAL: "全體孤立日總數硬上限",
  ISO_MAX_PER_NURSE: "全職孤立日硬上限(H18)",
  ISO_MAX_PER_NURSE_HT: "半職孤立日硬上限(H18)",
  FIX_PENALTY: "固定班偏離(S3)",
  ULTRA_SHORT_BLOCK_PENALTY: "超短塊 1 天罰(S8)",
  SHORT_BLOCK_PENALTY: "短塊 2 天罰(S8)",
  MID_BLOCK_REWARD: "中塊 3-4 天獎勵(S9)",
  LONG_BLOCK_PENALTY: "長塊 ≥5 天罰(S10)",
  SEGMENT_PENALTY: "班種段數集中(S11)",
  NO_LONG_OFF_PENALTY: "無長連休罰(S12)",
  TWO_OFF_EXTRA_REWARD: "連2休獎勵(H17)",
  OVER_OFF_PENALTY_HALF: "半職超休罰(R2)",
  OVER_OFF_PENALTY_FULL: "全職超休罰(R2)",
  SLACK_PENALTY_HALF: "半職縮減應休罰(R2)",
  SLACK_PENALTY_FULL: "全職縮減應休罰(R2)",
  MENTOR_FOLLOW_PENALTY: "新人跟隨導師(S6)",
  SMOOTH_SWITCH_MULT: "smooth 換班倍率",
  FAIR_DIST_MULT: "fair 比例倍率",
  MAIN_SOLVE_SECONDS: "求解時限(秒)",
  MAIN_SOLVE_SECONDS_BALANCED: "balanced 求解秒數",
  MAIN_SOLVE_SECONDS_SMOOTH: "smooth 求解秒數",
  MAIN_SOLVE_SECONDS_FAIR: "fair 求解秒數",
  MAIN_SOLVE_WORKERS: "求解 CPU 數",
  LOCAL_RESOLVE_ENABLED: "局部 re-solve 開關",
  LOCAL_RESOLVE_SECONDS: "局部 re-solve 時限",
  LOCAL_RESOLVE_HOTSPOTS: "熱點護理師人數",
  LOCAL_RESOLVE_MIN_GAP: "觸發 gap 閾值(%)",
};

// 把 before/after 值轉成讀得順的字(null/undefined→∅,bool→開/關,其餘 JSON)
function fmtRuleVal(v: any): string {
  if (v === null || v === undefined) return "∅";
  if (v === true) return "開";
  if (v === false) return "關";
  if (typeof v === "number" || typeof v === "string") return String(v);
  if (Array.isArray(v)) return `[${v.length} 項]`;
  if (typeof v === "object") return `{${Object.keys(v).length} 欄}`;
  return JSON.stringify(v);
}

// 把 top-level key + sub key 翻成中文標籤
function labelForRuleChange(topKey: string, subKey?: string): string {
  const topLabel = TOP_LEVEL_LABELS[topKey] || topKey;
  if (!subKey) return topLabel;
  if (topKey === "penalties") return PENALTY_LABELS[subKey] || subKey;
  if (topKey === "scheduling") return SCHEDULING_LABELS[subKey] || subKey;
  return `${topLabel}.${subKey}`;
}

// ─── 主頁面
export default function AdminPage() {
  const user = getAuth()!;
  const isSuperAdmin = user.role === "superadmin";
  const isDual = user.role === "dual";

  // 手機判定(≤768):給人力試算卡+個別比例覆蓋等排版用,resize 時自動更新
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== "undefined" && window.matchMedia("(max-width:768px)").matches
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width:768px)");
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const [tab, setTab] = useState<Tab>("schedule");
  const [pendingTab, setPendingTab] = useState<Tab | null>(null);
  const [ym, setYm] = useState(dayjs().format("YYYY-MM"));

  // 全域資料
  const [users, setUsers] = useState<User[]>([]);
  const [schedule, setSchedule] = useState<ShiftRow[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  // 操作紀錄 篩選:時間/操作者/護理師
  const [logFilterDate, setLogFilterDate] = useState<string>("");       // YYYY-MM-DD
  const [logFilterOperator, setLogFilterOperator] = useState<string>(""); // uid
  const [logFilterNurse, setLogFilterNurse] = useState<string>("");     // uid
  const [logFilterPopover, setLogFilterPopover] = useState<null | "date" | "operator" | "nurse">(null);
  const [, setAllRules] = useState<any>({});

  // 班別設定（從 rules 讀出，預設為 DEFAULT）
  const [workShifts, setWorkShifts] = useState<ShiftDef[]>(DEFAULT_WORK);
  const [restShifts, setRestShifts] = useState<ShiftDef[]>(DEFAULT_REST);
  const [offShifts,  setOffShifts]  = useState<ShiftDef[]>(DEFAULT_OFF);
  const allOffShifts = [...restShifts, ...offShifts];

  // 班表 tab
  const [popup, setPopup] = useState<{ date: string; nurseUid: string; nurseName: string } | null>(null);
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const [confirmingAll, setConfirmingAll] = useState(false);
  const [confirmEdit, setConfirmEdit] = useState<{ nurseUid: string; date: string; nurseName: string } | null>(null);
  const [revertMenuOpen, setRevertMenuOpen] = useState(false);
  const [revertConfirm, setRevertConfirm] = useState<"clearUnconfirmed" | "clearCycle" | "clearGenerated" | "purgeOld" | null>(null);
  const [reverting, setReverting] = useState(false);
  const [revertResult, setRevertResult] = useState<string>("");

  // 批次填寫
  const [shiftAnchor, setShiftAnchor] = useState<{ nurseUid: string; date: string; shift: string } | null>(null);
  const [ctrlSelected, setCtrlSelected] = useState<Set<string>>(new Set()); // "uid_date"
  const [shiftRange, setShiftRange] = useState<Set<string>>(new Set()); // "uid_date" for shift-range highlight
  const [multiSelectMode, setMultiSelectMode] = useState(false);       // 多選模式(桌面/手機通用):點=toggle、拖曳=加選
  // 上週期模式:點班屬格 → 彈窗編輯上週期 D/E/N 計數(供 H7 雙週期硬上限用)
  const [prevCycleMode, setPrevCycleMode] = useState(false);           // session-only,不持久化
  const [prevCycleCounts, setPrevCycleCounts] = useState<Record<string, {D:number;E:number;N:number}>>({});
  const [prevCyclePopup, setPrevCyclePopup] = useState<{ uid: string; name: string } | null>(null);
  const [batchFillPopup, setBatchFillPopup] = useState<{ cells: {uid:string;date:string}[] } | null>(null);
  // 班別限制:某護理師某段日期若排上班「只能」是指定班別(例:莉莉 12/14-1/3 只能排 D 帶新人)
  // 存到 rules.shift_restrictions,solver 讀取加硬約束。休假類(OFF/V/員)不受限。
  interface ShiftRestriction { nurse_uid: string; start_date: string; end_date: string; allowed_shifts: string[]; }
  const [shiftRestrictions, setShiftRestrictions] = useState<ShiftRestriction[]>([]);
  const [restrictModalOpen, setRestrictModalOpen] = useState(false);
  const [restrictDraft, setRestrictDraft] = useState<ShiftRestriction[]>([]);
  // 王不見王:兩位護理師不能同一天同一班(或同一天)
  interface ForbiddenPair { a_uid: string; b_uid: string; mode: "same_shift"|"same_day"; start_date?: string; end_date?: string; }
  const [forbiddenPairs, setForbiddenPairs] = useState<ForbiddenPair[]>([]);
  // 本期多餘 OFF 優先分配(當月限定,排完後可清空)
  const [extraOffThisCycle, setExtraOffThisCycle] = useState<string[]>([]);
  // 「多餘 OFF 絕對不能多給」名單(本期限定,管理者填)
  const [noExtraOff, setNoExtraOff] = useState<string[]>([]);
  // 「某天不要某班」(管理員填,硬規則):{uid: {date: ["OFF","D","E","N"]}};存在 rules,匯入班表後仍保留
  const [avoidShifts, setAvoidShifts] = useState<Record<string, Record<string, string[]>>>({});
  // per-uid 想多休天數(問卷填的 N,範圍 1~3),從後端 extra_off_days_by_uid 載入
  const [extraOffDaysByUid, setExtraOffDaysByUid] = useState<Record<string, number>>({});
  // 離職記錄 dialog
  const [termDialog, setTermDialog] = useState<{ uid: string; date: string } | null>(null);
  // 離職 cascade 確認(含已確認班別清空)
  const [termConfirm, setTermConfirm] = useState<{ uid: string; name: string; date: string; confirmedCount: number } | null>(null);
  // 離職「延遲儲存」:uid -> 新 terminated_at (null 表示要清除)。改日期/✕ 清除不會立刻送 DB,要按「儲存人員去留」才送
  const [termStaged, setTermStaged] = useState<Record<string, string | null>>({});
  const [savingTerm, setSavingTerm] = useState(false);
  // 預班健檢結果
  const [healthResult, setHealthResult] = useState<{ critical: string[]; warning: string[]; info: string[] } | null>(null);
  // 本期多休名單:在排班規則 tab 時每 10 秒輪詢同步護理師那端的勾選
  useEffect(() => {
    if (tab !== "rules") return;
    const poll = async () => {
      try {
        const { data } = await api.get("/rules");
        const r = data.rules ?? {};
        if (Array.isArray(r.extra_off_this_cycle)) {
          setExtraOffThisCycle(prev => {
            const next: string[] = r.extra_off_this_cycle;
            if (prev.length === next.length && prev.every((v, i) => v === next[i])) return prev;
            return next;
          });
        }
      } catch {}
    };
    const id = setInterval(poll, 10000);
    return () => clearInterval(id);
  }, [tab]);
  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [pairDraft, setPairDraft] = useState<ForbiddenPair[]>([]);
  // Feature #5 日期互斥:兩組日期的 OFF 總和 ≤ 兩組相加/2
  interface ForbiddenDatePair { dates_a: string[]; dates_b: string[]; nurse_uids?: string[]; label?: string; }
  const [forbiddenDatePairs, setForbiddenDatePairs] = useState<ForbiddenDatePair[]>([]);
  const [datePairModalOpen, setDatePairModalOpen] = useState(false);
  const [datePairDraft, setDatePairDraft] = useState<ForbiddenDatePair[]>([]);
  const multiDragRef = useRef<{ active: boolean; started: boolean; removeMode: boolean } | null>(null);
  const lastTouchTsRef = useRef<number>(0);   // touch 結束時間戳,阻止 touch 後再觸發 click 重複 toggle
  const [batchPopup, setBatchPopup] = useState<{ nurseUid: string; nurseName: string; dates: string[] } | null>(null);
  const [dragFill, setDragFill] = useState<{ nurseUid: string; dates: Set<string>; shift: string } | null>(null);
  const dragFillRef = useRef<{ nurseUid: string; dates: Set<string>; shift: string } | null>(null);
  const batchSaveRef = useRef(batchSave);
  const touchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartPos = useRef<{x: number; y: number}>({x: 0, y: 0});
  const touchSrcRef   = useRef<{nurseUid: string; date: string; shift: string} | null>(null);
  // Refs 避免 stale closure（StrictMode / 事件監聽器共用）
  const ctrlSelectedRef = useRef<Set<string>>(new Set());
  const shiftRangeRef = useRef<Set<string>>(new Set());
  const scheduleRef = useRef<ShiftRow[]>([]);
  const shiftAnchorRef = useRef<{ nurseUid: string; date: string; shift: string } | null>(null);
  // Ctrl+click 時追蹤最後一個被點到的「有班別格子」作為來源
  const ctrlSrcShift = useRef<{ nurseUid: string; shift: string } | null>(null);
  // 滑動選取
  const swipeRef = useRef<{ nurseUid: string; startDate: string; dates: Set<string>; active: boolean } | null>(null);
  const allDaysRef = useRef<string[]>([]);
  const [swipeDates, setSwipeDates] = useState<Set<string>>(new Set());
  const [swipePopup, setSwipePopup] = useState<{ nurseUid: string; nurseName: string; dates: string[] } | null>(null);
  const autoScrollFrameRef = useRef<number | null>(null);
  const tableWrapRef = useRef<HTMLDivElement | null>(null);
  const apTabsRef = useRef<HTMLDivElement | null>(null);         // 頁籤列（量測浮動表頭起始 Y）
  const apTheadRowRef = useRef<HTMLTableRowElement | null>(null); // 表頭日期列（量測欄寬）
  const apStickyScrollRef = useRef<HTMLDivElement | null>(null);  // 浮動表頭橫向捲動容器
  const apStickyTheadRef = useRef<HTMLTableRowElement | null>(null); // 浮動表頭的 tr(用來 setProperty 覆蓋 mobile CSS !important)
  const [apShowStickyHdr, setApShowStickyHdr] = useState(false);
  const [apColWidths, setApColWidths] = useState<number[]>([]);
  const [apStickyBox, setApStickyBox] = useState<{ left: number; width: number; top: number }>({ left: 0, width: 0, top: 96 });
  const nurseUsersRef = useRef<User[]>([]);

  // 桌機滑鼠拖曳捲動班表（按住拖曳：左右捲表格容器、上下捲整個頁面；拖曳時不觸發格子點選）
  // 橫向用 pageX 捲 wrap.scrollLeft；縱向用 clientY（視窗相對，避免頁面捲動造成座標回饋）捲 window。
  const dragScrollRef = useRef({ down: false, startX: 0, startScroll: 0, startY: 0, startScrollTop: 0, moved: false });
  const suppressClickRef = useRef(false);
  useEffect(() => {
    if (tab !== "schedule") return;
    const wrap = tableWrapRef.current;
    if (!wrap) return;
    const onDown = (e: MouseEvent) => {
      if (e.button !== 0) return;                 // 只處理左鍵
      suppressClickRef.current = false;
      dragScrollRef.current = {
        down: true, moved: false,
        startX: e.pageX, startScroll: wrap.scrollLeft,
        startY: e.clientY, startScrollTop: window.scrollY,
      };
    };
    const onMove = (e: MouseEvent) => {
      const s = dragScrollRef.current;
      if (!s.down) return;
      const dx = e.pageX - s.startX;
      const dy = e.clientY - s.startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) { s.moved = true; wrap.style.cursor = "grabbing"; }
      if (s.moved) {
        wrap.scrollLeft = s.startScroll - dx;                       // 左右捲表格
        window.scrollTo(window.scrollX, s.startScrollTop - dy);     // 上下捲頁面
        e.preventDefault();
      }
    };
    const onUp = () => {
      const s = dragScrollRef.current;
      if (s.down && s.moved) suppressClickRef.current = true;   // 剛拖曳過 → 吞掉接下來的 click
      s.down = false;
      wrap.style.cursor = "grab";
    };
    const onClickCapture = (e: MouseEvent) => {
      if (suppressClickRef.current) { e.stopPropagation(); e.preventDefault(); suppressClickRef.current = false; }
    };
    wrap.addEventListener("mousedown", onDown);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    wrap.addEventListener("click", onClickCapture, true);       // capture 階段先攔
    wrap.style.cursor = "grab";
    return () => {
      wrap.removeEventListener("mousedown", onDown);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      wrap.removeEventListener("click", onClickCapture, true);
      wrap.style.cursor = "";
    };
  }, [tab]);
  useEffect(() => { ctrlSelectedRef.current = ctrlSelected; }, [ctrlSelected]);
  useEffect(() => { shiftRangeRef.current = shiftRange; }, [shiftRange]);
  useEffect(() => { scheduleRef.current = schedule; }, [schedule]);
  useEffect(() => { shiftAnchorRef.current = shiftAnchor; }, [shiftAnchor]);
  useEffect(() => { batchSaveRef.current = batchSave; });

  // 帳號管理
  const [newUser, setNewUser] = useState({ uid:"", password:"", name:"", role:"nurse", level:"member", attr:"輪班DEN", halftime:false, admin_staff:false, is_trainee:false, mentor_uid:"", note:"" });
  const [creating, setCreating] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [editUser, setEditUser] = useState<User | null>(null);
  const [editForm, setEditForm] = useState<Partial<User & { new_password: string; showEditPwd?: boolean }>>({});
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
  const [clearLogsConfirm, setClearLogsConfirm] = useState<{hours:number; label:string; all?:boolean} | null>(null);
  // 拖曳排序
  const userItemRefs  = useRef<(HTMLDivElement | null)[]>([]);
  const shiftWorkRefs = useRef<(HTMLDivElement | null)[]>([]);
  const shiftRestRefs = useRef<(HTMLDivElement | null)[]>([]);
  const shiftOffRefs  = useRef<(HTMLDivElement | null)[]>([]);
  const [userDragEnabled,  setUserDragEnabled]  = useState(false);
  const [shiftDragEnabled, setShiftDragEnabled] = useState(false);
  // 帳號卡片本地編輯緩衝（uid → partial User）
  const [userEdits, setUserEdits] = useState<Record<string, Partial<User>>>({});
  const [userDirty, setUserDirty] = useState<Set<string>>(new Set());
  const [userSaving, setUserSaving] = useState<Set<string>>(new Set());

  // 週期設定
  type CycleState = {
    start_date: string;
    end_date: string;
    period_days: number;
    deadline_date: string;
    deadline_time: string;
    holiday_days: number;
    holiday_dates: string[];   // 國定假日實際日期清單 YYYY-MM-DD,目前僅用於離職者在職期間國定假日分攤
    nurse_pred_blocked_dates: string[];  // 禁止護理師預班日期(ISO YYYY-MM-DD),護理師那天格子不開放填寫
  };
  const CYCLE_DEFAULT: CycleState = {
    start_date: "", end_date: "", period_days: 28,
    deadline_date: "", deadline_time: "23:59", holiday_days: 0,
    holiday_dates: [],
    nurse_pred_blocked_dates: [],
  };
  // 若 localStorage 有 cache 則首個 render 直接是最後一次的 cycle（不 flash）
  const _hasCachedCycle = (() => {
    try { return !!localStorage.getItem("adminCycle"); } catch { return false; }
  })();
  const [cycle, setCycle] = useState<CycleState>(() => {
    try {
      const cached = localStorage.getItem("adminCycle");
      if (cached) return { ...CYCLE_DEFAULT, ...JSON.parse(cached) };
    } catch {}
    return CYCLE_DEFAULT;
  });
  // 首次 fetchRules 是否已完成（用來區分「還沒抓」vs「抓完了但沒設 cycle」）
  const [rulesFetched, setRulesFetched] = useState(_hasCachedCycle);

  // 排班規則
  const [rulesForm, setRulesForm] = useState({
    max_off_days: 8,           // 每人可申請休假天數上限
    daily_d: 3, daily_e: 3, daily_n: 3, // 各班每日人數
    special_dates: [] as { date: string; d: number; e: number; n: number }[], // 特殊日期覆蓋
    max_consecutive_work: 5,   // 連續上班天數上限（跨週累計）
    include_la_in_consec: true,  // 連續計算時把 LA(V/員/喪等)也算入(預設開)
    lock_first_day: true,      // 第一天鎖定
    // ── 休假規則（新增）
    restrict_first_weekend: true,  // 規則5：首個週末不同時休
    weekly_max_off_auto: 3,        // 規則6：自動休每週上限
    weekly_max_off_total: 3,       // 規則7：含指定休每週上限
    one_in_seven: true,            // 規則8：一例一休（每週≥2天休）
    preoff_no_n: true,             // 預約 OFF 前一天盡量不排 N(軟規則)
    concentrate_shortfall: true,   // H22：不足 8 天休時盡量一例一休(actual_off<8 時強制每週 OFF≤2)
    allow_fixed_deviation: false,  // 固定班可偏離最多2格；未勾（預設）＝完全不可偏離
    off_priority: true,            // H18 應休優先：先滿足每人應休天數，才可有人超休
  });

  // 輪班比例
  const [ratioForm, setRatioForm] = useState({
    de_d: 1, de_e: 2,          // 輪班DE  D:E = 1:2
    en_e: 1, en_n: 1,          // 輪班EN
    dn_d: 1, dn_n: 2,          // 輪班DN  D:N = 1:2
    den_d: 1, den_e: 1, den_n: 1, // 輪班DEN
  });
  const [ratioCalc, setRatioCalc] = useState<null | { label: string; days: string; isOverride?: boolean }[]>(null);
  // 個別護理師比例覆蓋
  type RatioOverride = { nurse_uid: string; ratio: Record<string, number> };
  const [ratioOverrides, setRatioOverrides] = useState<RatioOverride[]>([]);
  // 已儲存快照（一鍵生成頁籤只顯示已寫入資料庫的值，避免誤以為已儲存）
  const [savedCycle, setSavedCycle] = useState<typeof cycle | null>(null);
  const [savedRules, setSavedRules] = useState<typeof rulesForm | null>(null);
  // 輪班比例快照(供 dirty 檢測:避免改了沒存就切頁面丟失)
  const [savedRatio, setSavedRatio] = useState<any>(null);
  const [savedRatioOverrides, setSavedRatioOverrides] = useState<any>(null);
  // 帳號管理：attr 變更提示
  const [attrChangeWarn, setAttrChangeWarn] = useState<{ uid: string; oldAttr: string; newAttr: string } | null>(null);
  const [deleteShiftTarget, setDeleteShiftTarget] = useState<{type:"work"|"rest"|"off"; idx:number; code:string} | null>(null);

  // 班別設定編輯暫存（含 admin_only 旗標）
  const [editWorkShifts, setEditWorkShifts] = useState<ShiftDef[]>(DEFAULT_WORK);
  const [editRestShifts, setEditRestShifts] = useState<ShiftDef[]>(DEFAULT_REST);
  const [editOffShifts,  setEditOffShifts]  = useState<ShiftDef[]>(DEFAULT_OFF);

  // Toast
  const [toast, setToast] = useState({ msg:"", ok:true });
  const toastRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Generate tab state（必須在頂層，不可放 IIFE 內）
  const [generating, setGenerating] = useState(false);
  // 生成開始時間(ms),用來估算剩餘時間(skeleton 進度條用)
  const [genStartMs, setGenStartMs] = useState<number>(0);
  // 上一版完成的時間戳,用來 reset 當前版倒數(讓三版都有獨立倒數)
  const [genLastCompleteMs, setGenLastCompleteMs] = useState<number>(0);
  // 每秒 tick 讓倒數動起來
  const [, setNowTick] = useState(0);
  useEffect(() => {
    if (!generating) return;
    const id = setInterval(() => setNowTick(n => n + 1), 1000);
    return () => clearInterval(id);
  }, [generating]);
  // 儲存排班規則中（防連點、顯示進度）
  const [savingRules, setSavingRules] = useState<null | "penalties" | "ratio" | "all">(null);
  // 國定假日新增用的 date picker 暫存值
  const [holidayDateInput, setHolidayDateInput] = useState<string>("");
  // 進階調參:懲罰值 & 求解器參數（後台 UI 可調,存 rules.penalties;優先序 DB > env > 硬編 default）
  const [penaltyForm, setPenaltyForm] = useState<Record<string, number>>({});
  // 進階調參 tip 展開狀態(手機沒有 hover,改用點 ℹ 開合);記錄哪些 key 展開
  // 排班規則子分頁 (basic=基本 / leave=休假與連班 / advanced=進階調參)
  const [rulesSubTab, setRulesSubTab] = useState<"basic" | "leave" | "advanced">("basic");
  // 進階調參 搜尋 + 分類 chip
  const [advSearch, setAdvSearch] = useState<string>("");
  const [advCat, setAdvCat] = useState<string>("all");
  // 哪些 row 展開顯示細節(代號/key/預設/說明/重置)
  const [advExpanded, setAdvExpanded] = useState<Set<string>>(new Set());
  // 「更多分類」是否展開顯示全部 17 類(預設只顯示常用 5 類 + 更多)
  const [advShowMoreCats, setAdvShowMoreCats] = useState<boolean>(false);
  // 懲罰值已儲存快照 — 做 dirty indicator 比對用
  const [savedPenalty, setSavedPenalty] = useState<Record<string, number>>({});
  // 一鍵生成的取消機制：abortRef 中止當下正在跑的 axios,cancelRef flag 讓迴圈到下個 profile 前就 break
  const genAbortRef = useRef<AbortController | null>(null);
  const genCanceledRef = useRef(false);
  // 號碼牌:目前在後端排隊/計算中的生成工作 id(取消時通知後端叫停)
  const genJobRef = useRef<string | null>(null);
  const [genResult, setGenResult] = useState<string>("");
  const [genDemand, setGenDemand] = useState<{ daily_d:number; daily_e:number; daily_n:number; special_dates_count:number; total_work_demand:number } | null>(null);
  const [confirmGenerate, setConfirmGenerate] = useState(false);
  const [hasGenerated, setHasGenerated] = useState(false);
  const GEN_PROFILES = [
    { key: "balanced", label: "平衡版", desc: "balanced · 預設 · 綜合平衡。全部懲罰值用原倍率（各項數值可於「進階調參」調整），適合大多數情況、想要各面向兼顧。" },
    { key: "smooth",   label: "順班優先版", desc: "smooth · 順班優先。切換相關懲罰加倍（倍率 SMOOTH_SWITCH_MULT 可於進階調參調整），連班更整齊、換班更少。" },
    { key: "fair",     label: "公平優先版", desc: "fair · 公平優先。比例／休假公平懲罰加倍（倍率 FAIR_DIST_MULT 可於進階調參調整），各班種分配更平均；固定班嚴格（固定D只排D、完全不可偏離，湊不出則此版失敗）。" },
  ] as const;
  type GenProfileKey = typeof GEN_PROFILES[number]["key"];
  type GenVersion = {
    schedules: Record<string, Record<string, string>>;
    cycle_dates: string[];
    message: string;
    warnings: string[];
    anomalies: string[];
    prefill_warnings: string[];
    metrics: { switches: number; excess_switches?: number; direct_switches?: number; isolated_days: number; max_ratio_dev: number; blocks?: number; objective_value?: number|null; best_bound?: number|null; solver_status?: string; solver_wall_time?: number; person_quality?: Record<string, number>; rescued?: boolean } | null;
    error?: string;
  };
  const [genVersions, setGenVersions] = useState<Partial<Record<GenProfileKey, GenVersion>>>({});
  // 暖啟動：記憶上次成功生成的三版結果，下次生成時作為 solver hint（各 profile 各自傳自己上次的解）
  const [lastGenSchedules, setLastGenSchedules] = useState<Partial<Record<GenProfileKey, Record<string, Record<string, string>>>>>({});
  // 隨機探索 checkbox(session-only,不持久化,refresh 後自動取消)
  const [randomExplore, setRandomExplore] = useState<Partial<Record<GenProfileKey, boolean>>>({});
  // 多種子並跑(session-only):每版兩個 seed 同時解、CPU 對半,留懲罰分較低者
  const [multiSeed, setMultiSeed] = useState(false);
  // 兩階段排班(transient,按鈕觸發):一鍵生成按鈕 → false(單階段),兩階段排班按鈕 → true(兩階段)
  // 後端 two_phase=1 時走 Phase1 stop-after-first-solution + Phase2 hint 暖啟動
  const [twoPhaseMode, setTwoPhaseMode] = useState<boolean>(false);
  // 每個 profile 上次成功的 seed(localStorage 快取,下次自動用)
  const [bestSeedByProfile, setBestSeedByProfile] = useState<Partial<Record<GenProfileKey, number>>>(() => {
    try { return JSON.parse(localStorage.getItem("bestSeedByProfile_v1") || "{}"); } catch { return {}; }
  });
  function persistBestSeed(next: Partial<Record<GenProfileKey, number>>) {
    try { localStorage.setItem("bestSeedByProfile_v1", JSON.stringify(next)); } catch {}
    setBestSeedByProfile(next);
  }
  // 深度輪替:記錄各 profile 在當前 rules_hash 下已失敗過的 seeds,下次生成從未 tried 的挑
  type SeedFailState = { rules_hash: string; triedSeeds: number[] };
  const [seedFailState, setSeedFailState] = useState<Partial<Record<GenProfileKey, SeedFailState>>>(() => {
    try { return JSON.parse(localStorage.getItem("seedFailState_v1") || "{}"); } catch { return {}; }
  });
  function persistSeedFail(next: Partial<Record<GenProfileKey, SeedFailState>>) {
    try { localStorage.setItem("seedFailState_v1", JSON.stringify(next)); } catch {}
    setSeedFailState(next);
  }
  // 每 profile 的 seed pool(順序 = 首選 → fallback,與 backend 一致)
  const SEED_POOLS: Record<GenProfileKey, number[]> = {
    balanced: [12345, 42, 7, 137, 0],
    smooth: [7, 42, 137, 0, 1000],
    fair: [1, 12345, 42, 137, 1000],
  };
  // 為某 profile 挑「下一個要試的 seed」:優先 cached best;若已試過或失敗過,挑 pool 中未 tried 的
  function pickSeedForProfile(profile: GenProfileKey, rules_hash: string): number {
    const pool = SEED_POOLS[profile] ?? [0];
    const fs = seedFailState[profile];
    // 規則變過或無記錄 → 從 cached best 或 pool[0] 開始
    if (!fs || fs.rules_hash !== rules_hash) {
      return bestSeedByProfile[profile] ?? pool[0];
    }
    // 有 rules_hash 相同的 tried 記錄 → 挑 pool 中未 tried 的第一個
    const untried = pool.filter(s => !fs.triedSeeds.includes(s));
    if (untried.length > 0) return untried[0];
    // 全都 tried 過 → reset,回到 cached best 或 pool[0](重新輪一遍)
    return bestSeedByProfile[profile] ?? pool[0];
  }
  // 歷史最佳解 hint(比 lastGenSchedules 好用:只更新更好的解、失敗/救援不更新、規則變動自動失效)
  type GenBest = { schedules: Record<string, Record<string, string>>; objective: number | null; rules_hash: string };
  const [bestGen, setBestGen] = useState<Partial<Record<GenProfileKey, GenBest>>>(() => {
    try { return JSON.parse(localStorage.getItem("bestGen_v1") || "{}"); } catch { return {}; }
  });
  function persistBestGen(b: Partial<Record<GenProfileKey, GenBest>>) {
    try { localStorage.setItem("bestGen_v1", JSON.stringify(b)); } catch {}
    setBestGen(b);
  }
  function computeRulesHash(): string {
    // 計入影響 solver 的參數:penalties + scheduling + ratio
    const s = JSON.stringify({ pen: penaltyForm, sch: rulesForm, rat: ratioForm });
    let h = 0;
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return String(h);
  }
  const [selectedProfile, setSelectedProfile] = useState<GenProfileKey | null>(null);
  const [warnOpen, setWarnOpen] = useState<Record<string, boolean>>({});   // 版本卡「警告」展開狀態
  const [pqOpen, setPqOpen] = useState<Record<string, boolean>>({});         // 版本卡「品質分數」展開狀態
  const [committing, setCommitting] = useState(false);
  const [commitResult, setCommitResult] = useState<string>("");

  const year = parseInt(ym.slice(0,4));
  const month = parseInt(ym.slice(5,7));

  // 週期相關計算
  const cycleIsSet = !!(cycle.start_date && cycle.end_date);
  const fullTimeOff = Math.min(8 + cycle.holiday_days, 13);
  const partTimeWork = Math.floor((160 - cycle.holiday_days * 8) / 2 / 8);      // 可上天數（無條件捨去）
  const partTimeOffExact = 28 - (160 - cycle.holiday_days * 8) / 2 / 8;         // 顯示用（可能有小數）
  const partTimeOff = 28 - partTimeWork;                                          // 計算用（整數）
  const DOW_ZH = ["週日","週一","週二","週三","週四","週五","週六"];
  const cycleTitleLabel = cycleIsSet
    ? (() => {
        const s = dayjs(cycle.start_date), e = dayjs(cycle.end_date);
        return `${s.year()}年　${s.format("M/DD")}（${DOW_ZH[s.day()]}）－ ${e.format("M/DD")}（${DOW_ZH[e.day()]}）`;
      })()
    : "";

  // 產生日期陣列
  function dateRange(from: string, to: string): string[] {
    const result: string[] = [];
    let d = dayjs(from);
    const end = dayjs(to);
    while (d.isBefore(end) || d.isSame(end, 'day')) {
      result.push(d.format("YYYY-MM-DD"));
      d = d.add(1, 'day');
    }
    return result;
  }

  // 後台班表顯示的日期：週期前7天（參考）+ 週期內
  const refDays: string[] = cycleIsSet
    ? dateRange(dayjs(cycle.start_date).subtract(7,'day').format("YYYY-MM-DD"),
                dayjs(cycle.start_date).subtract(1,'day').format("YYYY-MM-DD"))
    : [];
  const cycleDays: string[] = cycleIsSet
    ? dateRange(cycle.start_date, cycle.end_date)
    : Array.from({ length: dayjs(ym+"-01").daysInMonth() }, (_, i) =>
        ym + "-" + String(i+1).padStart(2,"0"));
  const allDays = [...refDays, ...cycleDays];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { allDaysRef.current = allDays; });

  // 只顯示護理師角色
  const nurseUsers = users.filter(u => ["nurse","dual"].includes(u.role));
  nurseUsersRef.current = nurseUsers;
  // 實際參與排班的護理師（排除行政人員 admin_staff，他們只預班、不被一鍵生成）
  const schedulableNurses = nurseUsers.filter(u => !u.admin_staff);

  // 多餘 OFF 殘留清理:名單或 days map 裡若有不存在 nurseUsers 的 UID(例:離職很久的帳號、刪過的測試帳號),
  // 自動從 state 和 DB 清掉,避免「顯示 N 人,chip 只有 M 個」的 UI/DB 不同步。
  // 只在兩邊都載入後跑;且差異確實存在才 POST。
  useEffect(() => {
    if (!nurseUsers.length) return;
    const validUids = new Set(nurseUsers.map(u => u.uid));
    const cleanedList = extraOffThisCycle.filter(uid => validUids.has(uid));
    const cleanedDays: Record<string, number> = {};
    for (const [uid, n] of Object.entries(extraOffDaysByUid)) {
      if (validUids.has(uid)) cleanedDays[uid] = n;
    }
    const listChanged = cleanedList.length !== extraOffThisCycle.length;
    const daysChanged = Object.keys(cleanedDays).length !== Object.keys(extraOffDaysByUid).length;
    if (!listChanged && !daysChanged) return;
    const removed = [
      ...extraOffThisCycle.filter(uid => !validUids.has(uid)),
      ...Object.keys(extraOffDaysByUid).filter(uid => !validUids.has(uid)),
    ];
    if (listChanged) setExtraOffThisCycle(cleanedList);
    if (daysChanged) setExtraOffDaysByUid(cleanedDays);
    api.post("/rules", { rules: { extra_off_this_cycle: cleanedList, extra_off_days_by_uid: cleanedDays } })
      .then(() => console.log(`[extra-off] 自動清理不存在的 UID:`, [...new Set(removed)]))
      .catch(e => console.warn("[extra-off] 自動清理失敗:", e));
  }, [nurseUsers, extraOffThisCycle, extraOffDaysByUid]);

  // ─── 離職者對照表 helper ───────────────────────────────────
  // eff_days → { min_OFF, max_OFF, workMin, workMax }
  // 完整在職週:強制 2 OFF(1 例 1 休);partial 6:強制 1 OFF(例假不可省)
  // holidayInService:在職期間遇到的國定假日天數,每天 +1 OFF 配額(跟 backend 一致)
  function termLookup(effDays: number, holidayInService: number = 0) {
    if (effDays <= 0) return { minOff: 0, maxOff: 0, workMin: 0, workMax: 0 };
    const fullWeeks = Math.floor(effDays / 7);
    const partial = effDays % 7;
    const base = fullWeeks * 2 + (partial === 6 ? 1 : 0);
    // backend:partial 1~5 slack=2、partial=6 slack=1、partial=0 slack=0
    const partialSlack = (partial > 0 && partial !== 6) ? 2 : (partial === 6 ? 1 : 0);
    const minOff = base + holidayInService;
    const maxOff = base + partialSlack + holidayInService;
    return {
      minOff, maxOff,
      workMin: effDays - maxOff,
      workMax: effDays - minOff,
    };
  }

  // 計算離職者在本週期的 eff_days(以 cycle.start/end 為範圍)
  function effDaysInCycle(terminatedAt: string | null | undefined): number {
    if (!terminatedAt || !cycle.start_date || !cycle.end_date) return 0;
    const term = new Date(terminatedAt + "T00:00:00");
    const start = new Date(cycle.start_date + "T00:00:00");
    const end = new Date(cycle.end_date + "T00:00:00");
    if (term < start) return 0;   // 本週期開始前已離職,不算
    if (term >= end) return 0;    // 整個週期都在職
    const diffMs = term.getTime() - start.getTime();
    return Math.floor(diffMs / 86400000) + 1;
  }

  // 計算該離職者在職期間(cycle.start_date ~ terminated_at)遇到的國定假日天數
  function holidaysInService(terminatedAt: string | null | undefined): number {
    if (!terminatedAt || !cycle.start_date) return 0;
    const term = new Date(terminatedAt + "T00:00:00");
    const start = new Date(cycle.start_date + "T00:00:00");
    return (cycle.holiday_dates || []).filter(h => {
      const hd = new Date(h + "T00:00:00");
      return hd >= start && hd <= term;
    }).length;
  }

  // 本週期有效離職者(排除「上週期以前已離職」與「下週期才離職」)
  const activeTerminated = nurseUsers.filter(u => {
    const eff = effDaysInCycle(u.terminated_at);
    return eff > 0;
  });

  // 每日休假人數（只算週期內）
  const dailyOff: Record<string,number> = {};
  for (const d of allDays) {
    dailyOff[d] = nurseUsers.filter(u => {
      const s = schedule.find(r => r.nurse_uid===u.uid && r.date===d)?.shift;
      return s && isOff(s, allOffShifts);
    }).length;
  }

  useEffect(() => { fetchUsers(); fetchRules(); }, []);
  useEffect(() => { if (tab==="schedule") fetchSchedule(); }, [tab, ym, cycle.start_date, cycle.end_date]);
  // ── 預班即時同步:輪詢 5 秒(其他人編輯後自動跳最新,類 Google 共享體驗)
  //   - 頁籤隱藏時 skip(省電、省流量)
  //   - 自己剛改的 cell 還在 saving 時 skip(避免 optimistic update 被舊 response 蓋)
  //   - 拖曳中 skip(dragFill),避免拖曳途中 state 被 reset
  //   - 從背景切回前景時立即 refetch 一次(user 切回來馬上看到最新)
  // dragFillRef 已在 line 452 宣告並由 touchmove 手動維護,不重複定義
  const savingRef = useRef(saving);
  useEffect(() => { savingRef.current = saving; }, [saving]);
  useEffect(() => {
    if (tab !== "schedule") return;
    if (!cycleIsSet) return;
    const POLL_MS = 5000;
    const tick = () => {
      if (document.hidden) return;
      if (savingRef.current.size > 0) return;
      if (dragFillRef.current) return;
      fetchSchedule();
    };
    const id = window.setInterval(tick, POLL_MS);
    const onVis = () => { if (!document.hidden) tick(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVis); };
  }, [tab, cycleIsSet, cycle.start_date, cycle.end_date]);
  useEffect(() => { if (tab==="logs") fetchLogs(); }, [tab]);
  // 進入「一鍵生成」tab 時 refetch /rules,讓用戶看到的 = DB 中 solver 會用的值;若有編輯中未存的改動,此時會被 DB 覆蓋,用戶能發現「沒存到」
  useEffect(() => { if (tab==="generate") { fetchRules(); fetchUsers(); } }, [tab]);

  // ── 浮動日期表頭：量測欄寬 + 表格容器左緣/寬度（避免錯位）
  useEffect(() => {
    const measure = () => {
      const row = apTheadRowRef.current;
      if (!row) return;
      const ths = Array.from(row.querySelectorAll("th"));
      if (!ths.length || ths[0].getBoundingClientRect().width === 0) return;
      // 用「下一欄 left 減這欄 left」算寬度,保留小數,避免 Math.round 把某欄進位 1px 後面所有欄全部偏移。
      // 同一張 table 的 thead 跟 body 共用欄寬,所以直接用 thead TH 的 left 邊緣即可。
      const rects = ths.map(th => th.getBoundingClientRect());
      const tableRight = row.getBoundingClientRect().right;
      const widths = rects.map((r, i) => {
        const nextLeft = i + 1 < rects.length ? rects[i + 1].left : tableRight;
        return nextLeft - r.left;
      });
      setApColWidths(widths);
      const wrap = tableWrapRef.current;
      const tabs = apTabsRef.current;
      if (wrap) {
        const r = wrap.getBoundingClientRect();
        const top = tabs ? tabs.getBoundingClientRect().bottom : 96;
        setApStickyBox({ left: Math.round(r.left), width: Math.round(r.width), top: Math.round(top) });
      }
    };
    // rAF 兩次確保 layout+paint 完成再量(第一次可能還沒 render 完 tags/字重)
    requestAnimationFrame(() => requestAnimationFrame(measure));
    window.addEventListener("resize", measure, { passive: true });
    // 監聽 tableWrap 尺寸變化(工具列高度變化會推移 wrap 位置)
    const wrap = tableWrapRef.current;
    let ro: ResizeObserver | null = null;
    if (wrap && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measure());
      ro.observe(wrap);
      const tabs = apTabsRef.current;
      if (tabs) ro.observe(tabs);
      // 也觀察 wrap 的父容器(工具列變化會影響)
      if (wrap.parentElement) ro.observe(wrap.parentElement);
    }
    return () => {
      window.removeEventListener("resize", measure);
      if (ro) ro.disconnect();
    };
  }, [tab, schedule, nurseUsers, cycle.start_date, cycle.end_date, ctrlSelected.size, multiSelectMode]);

  // ── 監聽垂直捲動：表頭捲過頁籤列後顯示浮動表頭 + 每次 scroll 都 update sticky top
  useEffect(() => {
    const onScroll = () => {
      const row = apTheadRowRef.current;
      const tabs = apTabsRef.current;
      if (!row || !tabs) { setApShowStickyHdr(false); return; }
      const threshold = tabs.getBoundingClientRect().bottom;
      setApShowStickyHdr(row.getBoundingClientRect().bottom <= threshold);
      // scroll 時 tabs.bottom 可能因 sticky 定位變化(工具列 wrap 影響),update top 避免對不齊
      setApStickyBox(prev => prev.top !== threshold ? { ...prev, top: threshold } : prev);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [tab]);

  // ── 浮動表頭 TH 寬度強制同步本體 TH 實際 rect
  // 不信任 apColWidths state(可能因 async 資料 late load 而過時,導致班屬欄少 ~22px 累加偏移),
  // 直接讀 body thead 對應 TH 的 getBoundingClientRect.width 寫入浮動 TH。
  // useLayoutEffect 確保 paint 前執行,避免 iOS Safari 短暫 flash。
  useLayoutEffect(() => {
    if (!apShowStickyHdr) return;
    const stickyRow = apStickyTheadRef.current;
    const bodyRow = apTheadRowRef.current;
    if (!stickyRow || !bodyRow) return;
    const stickyThs = stickyRow.querySelectorAll("th");
    const bodyThs = bodyRow.querySelectorAll("th");
    bodyThs.forEach((bodyTh, i) => {
      const stickyTh = stickyThs[i] as HTMLElement | undefined;
      if (!stickyTh) return;
      const w = (bodyTh as HTMLElement).getBoundingClientRect().width;
      if (w > 0) {
        stickyTh.style.setProperty("width", `${w}px`, "important");
        stickyTh.style.setProperty("min-width", `${w}px`, "important");
      }
    });
  }, [apShowStickyHdr, apColWidths, prevCycleCounts, schedule, nurseUsers]);

  // ── 桌面多選拖曳:window mouseup 結束
  useEffect(() => {
    if (!multiSelectMode) return;
    const onUp = () => { if (multiDragRef.current) multiDragRef.current.active = false; };
    window.addEventListener("mouseup", onUp);
    return () => window.removeEventListener("mouseup", onUp);
  }, [multiSelectMode]);

  // ── 同步水平捲動：表格 → 浮動表頭
  useEffect(() => {
    const wrap = tableWrapRef.current;
    const sticky = apStickyScrollRef.current;
    if (!wrap || !sticky) return;
    // 初始立即同步(避免剛出現時位置未對齊,需左右滑才對正)
    sticky.scrollLeft = wrap.scrollLeft;
    // 用 requestAnimationFrame 再同步一次(確保 sticky 已 render 完成後對齊)
    requestAnimationFrame(() => {
      if (apStickyScrollRef.current && tableWrapRef.current) {
        apStickyScrollRef.current.scrollLeft = tableWrapRef.current.scrollLeft;
      }
    });
    const onScroll = () => { sticky.scrollLeft = wrap.scrollLeft; };
    wrap.addEventListener("scroll", onScroll, { passive: true });
    return () => wrap.removeEventListener("scroll", onScroll);
  }, [apShowStickyHdr]);

  // 手機長按拖曳：React onTouchStart 在 span 上啟動計時，
  // 長按觸發後才動態掛 non-passive 的 document.touchmove 阻止頁面捲動。
  function handleCellTouchStart(e: React.TouchEvent<HTMLSpanElement>) {
    e.preventDefault(); // 阻止文字選取選單
    const span = e.currentTarget;
    const nurseUid = span.dataset.nurseUid;
    const date     = span.dataset.date;
    const shift    = span.dataset.shift;
    if (!nurseUid || !date) return;

    // ── 多選模式:touch 加/減 selection(150ms 長按後進拖曳,短按 = 單擊 toggle)
    if (multiSelectMode) {
      e.stopPropagation();
      const startKey = `${nurseUid}_${date}`;
      const startTouch = e.touches[0];
      const startX = startTouch.clientX;
      const startY = startTouch.clientY;
      // 起始 cell 已選 → 拖曳走 remove 模式;否則 add 模式
      const removeMode = ctrlSelected.has(startKey);
      const seenKeys = new Set<string>([startKey]);
      let entered = false;
      let cancelled = false;

      // 150ms 長按後進入拖曳:toggle 起始 cell + 震動反饋
      const timer = setTimeout(() => {
        if (cancelled) return;
        entered = true;
        multiDragRef.current = { active: true, started: false, removeMode };
        setCtrlSelected(prev => {
          const next = new Set(prev);
          if (removeMode) next.delete(startKey); else next.add(startKey);
          return next;
        });
        try { if (navigator.vibrate) navigator.vibrate(50); } catch {}
      }, 150);

      const onMove = (ev: TouchEvent) => {
        const t = ev.touches[0];
        if (!entered) {
          // 未進拖曳:若移動明顯 → cancel(讓使用者知道要從空白處 scroll)
          const dx = Math.abs(t.clientX - startX);
          const dy = Math.abs(t.clientY - startY);
          if (dx > 8 || dy > 8) {
            cancelled = true;
            clearTimeout(timer);
            document.removeEventListener('touchmove', onMove);
            document.removeEventListener('touchend', onEnd);
            document.removeEventListener('touchcancel', onEnd);
          }
          return;
        }
        // 已進拖曳:preventDefault + 加/減
        ev.preventDefault();
        const el = document.elementFromPoint(t.clientX, t.clientY) as HTMLElement | null;
        if (el) {
          const target = (el.dataset?.nurseUid ? el : el.closest("[data-nurse-uid]")) as HTMLElement | null;
          if (target) {
            const cUid = target.dataset.nurseUid;
            const cDate = target.dataset.date;
            if (cUid && cDate) {
              const cKey = `${cUid}_${cDate}`;
              if (!seenKeys.has(cKey)) {
                seenKeys.add(cKey);
                multiDragRef.current!.started = true;
                setCtrlSelected(prev => {
                  const has = prev.has(cKey);
                  if (removeMode && !has) return prev;
                  if (!removeMode && has) return prev;
                  const next = new Set(prev);
                  if (removeMode) next.delete(cKey); else next.add(cKey);
                  return next;
                });
              }
            }
          }
        }
        // 邊緣自動水平捲動(180px/秒),讓使用者拖到螢幕邊緣時表格自動跟上
        const wrap = tableWrapRef.current;
        const spd = 3;
        if (wrap) {
          if (autoScrollFrameRef.current) cancelAnimationFrame(autoScrollFrameRef.current);
          const W = window.innerWidth;
          if (t.clientX > W * 0.8) {
            const scroll = () => { wrap.scrollLeft += spd; autoScrollFrameRef.current = requestAnimationFrame(scroll); };
            autoScrollFrameRef.current = requestAnimationFrame(scroll);
          } else if (t.clientX < W * 0.2) {
            const scroll = () => { wrap.scrollLeft -= spd; autoScrollFrameRef.current = requestAnimationFrame(scroll); };
            autoScrollFrameRef.current = requestAnimationFrame(scroll);
          } else {
            autoScrollFrameRef.current = null;
          }
        }
      };
      const onEnd = () => {
        clearTimeout(timer);
        lastTouchTsRef.current = Date.now();
        if (autoScrollFrameRef.current) { cancelAnimationFrame(autoScrollFrameRef.current); autoScrollFrameRef.current = null; }
        if (!entered && !cancelled) {
          // 短按(< 150ms 抬起):toggle 起始 cell(單擊)
          setCtrlSelected(prev => {
            const next = new Set(prev);
            if (removeMode) next.delete(startKey); else next.add(startKey);
            return next;
          });
        }
        multiDragRef.current = null;
        document.removeEventListener('touchmove', onMove);
        document.removeEventListener('touchend', onEnd);
        document.removeEventListener('touchcancel', onEnd);
      };
      document.addEventListener('touchmove', onMove, { passive: false });
      document.addEventListener('touchend', onEnd);
      document.addEventListener('touchcancel', onEnd);
      return;
    }

    // 非多選模式:完全不做拖曳偵測(拖曳功能限制在多選模式,避免誤觸)
    // 單擊由 React onClick 處理,不需要 touchmove/touchend 監聽
    if (!multiSelectMode) return;

    const touch = e.touches[0];
    touchStartPos.current = { x: touch.clientX, y: touch.clientY };
    touchSrcRef.current   = { nurseUid, date, shift: shift ?? "" };

    // 滑動偵測狀態
    let swipeStarted = false;
    let dirDecided = false;

    function nativeMove(ev: TouchEvent) {
      const t = ev.touches[0];
      const dx = t.clientX - touchStartPos.current.x;
      const dy = t.clientY - touchStartPos.current.y;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);

      // 已進入拖曳模式（長按）：阻止捲動並追蹤格子
      if (dragFillRef.current) {
        ev.preventDefault();
        const el = document.elementFromPoint(t.clientX, t.clientY) as HTMLElement | null;
        if (!el) return;
        const target = (el.dataset.nurseUid ? el : el.closest("[data-nurse-uid]")) as HTMLElement | null;
        if (!target) return;
        const cellUid  = target.dataset.nurseUid;
        const cellDate = target.dataset.date;
        if (!cellUid || !cellDate || cellUid !== dragFillRef.current.nurseUid) return;
        if (!dragFillRef.current.dates.has(cellDate)) {
          dragFillRef.current.dates.add(cellDate);
          setDragFill({ ...dragFillRef.current, dates: new Set(dragFillRef.current.dates) });
        }
        return;
      }

      // 判斷滑動方向（只決定一次）
      if (!dirDecided && (absDx > 6 || absDy > 6)) {
        dirDecided = true;
        if (absDx > absDy) {
          // 橫向：進入滑動選取模式，取消長按計時器
          swipeStarted = true;
          if (touchTimerRef.current) { clearTimeout(touchTimerRef.current); touchTimerRef.current = null; }
          const src = touchSrcRef.current;
          if (!src) return;
          swipeRef.current = { nurseUid: src.nurseUid, startDate: src.date, dates: new Set([src.date]), active: true };
          setSwipeDates(new Set([src.date]));
          if (navigator.vibrate) navigator.vibrate(30);
        } else {
          // 縱向：取消長按計時器，讓頁面正常捲動
          if (touchTimerRef.current) { clearTimeout(touchTimerRef.current); touchTimerRef.current = null; }
          touchSrcRef.current = null;
          document.removeEventListener("touchmove", nativeMove);
          document.removeEventListener("touchend",  nativeEnd);
          document.removeEventListener("touchcancel", nativeEnd);
          return;
        }
      }

      if (swipeStarted && swipeRef.current) {
        ev.preventDefault();

        // 邊緣自動捲動
        const wrap = tableWrapRef.current;
        const spd = 3;   // 固定 180px/秒(60fps × 3)
        if (wrap) {
          if (autoScrollFrameRef.current) cancelAnimationFrame(autoScrollFrameRef.current);
          const W = window.innerWidth;
          if (t.clientX > W * 0.8) {
            const scroll = () => { wrap.scrollLeft += spd; autoScrollFrameRef.current = requestAnimationFrame(scroll); };
            autoScrollFrameRef.current = requestAnimationFrame(scroll);
          } else if (t.clientX < W * 0.2) {
            const scroll = () => { wrap.scrollLeft -= spd; autoScrollFrameRef.current = requestAnimationFrame(scroll); };
            autoScrollFrameRef.current = requestAnimationFrame(scroll);
          } else {
            autoScrollFrameRef.current = null;
          }
        }

        const el = document.elementFromPoint(t.clientX, t.clientY) as HTMLElement | null;
        if (!el) return;
        const target = (el.dataset.nurseUid ? el : el.closest("[data-nurse-uid]")) as HTMLElement | null;
        if (!target) return;
        const cellUid  = target.dataset.nurseUid;
        const cellDate = target.dataset.date;
        if (!cellUid || !cellDate || cellUid !== swipeRef.current.nurseUid) return;

        // 計算起點到終點之間所有日期
        const days = allDaysRef.current;
        const startIdx = days.indexOf(swipeRef.current.startDate);
        const endIdx   = days.indexOf(cellDate);
        if (startIdx < 0 || endIdx < 0) return;
        const lo = Math.min(startIdx, endIdx);
        const hi = Math.max(startIdx, endIdx);
        const rangeSet = new Set(days.slice(lo, hi + 1));
        swipeRef.current.dates = rangeSet;
        setSwipeDates(new Set(rangeSet));
      }
    }

    function nativeEnd(ev: TouchEvent) {
      document.removeEventListener("touchmove",   nativeMove);
      document.removeEventListener("touchend",    nativeEnd);
      document.removeEventListener("touchcancel", nativeEnd);
      if (autoScrollFrameRef.current) { cancelAnimationFrame(autoScrollFrameRef.current); autoScrollFrameRef.current = null; }

      // 長按拖曳結束
      if (dragFillRef.current) {
        const df = dragFillRef.current;
        const updates = Array.from(df.dates).map(dd => ({ nurse_uid: df.nurseUid, date: dd, shift: df.shift }));
        batchSaveRef.current(updates);
        dragFillRef.current = null;
        setDragFill(null);
        touchSrcRef.current = null;
        return;
      }

      // 滑動選取結束
      if (swipeStarted && swipeRef.current && swipeRef.current.dates.size >= 2) {
        ev.preventDefault();
        const sw = swipeRef.current;
        const sorted = allDaysRef.current.filter(d => sw.dates.has(d));
        const nurse = nurseUsers.find(u => u.uid === sw.nurseUid);
        setSwipePopup({ nurseUid: sw.nurseUid, nurseName: nurse?.name ?? sw.nurseUid, dates: sorted });
        swipeRef.current = null;
        // swipeDates 留著讓高亮顯示到 popup 關閉
        return;
      }

      // 清除滑動狀態（單格）
      swipeRef.current = null;
      setSwipeDates(new Set());

      if (touchTimerRef.current) {
        clearTimeout(touchTimerRef.current);
        touchTimerRef.current = null;
      }
      touchSrcRef.current = null;
    }

    // 長按計時器（只在有班別的格子啟動）
    if (shift) {
      touchTimerRef.current = setTimeout(() => {
        if (!touchSrcRef.current) return;
        const src = touchSrcRef.current;
        if (navigator.vibrate) navigator.vibrate(50);
        dragFillRef.current = { nurseUid: src.nurseUid, dates: new Set([src.date]), shift: src.shift };
        setDragFill({ nurseUid: src.nurseUid, dates: new Set([src.date]), shift: src.shift });
      }, 500);
    }

    document.addEventListener("touchmove",   nativeMove, { passive: false });
    document.addEventListener("touchend",    nativeEnd);
    document.addEventListener("touchcancel", nativeEnd);
  }

  function handleCellTouchMove(_e: React.TouchEvent) {
    // native handler 接管，React 這邊不需處理
  }

  function handleCellTouchEnd() {
    // native handler 接管，React 這邊不需處理
  }

  // Ctrl / Shift 放開時顯示批次填入 Popup
  useEffect(() => {
    function parseSel(sel: Set<string>): Map<string, string[]> {
      const byNurse = new Map<string, string[]>();
      for (const key of sel) {
        const idx = key.indexOf("_");
        const uid = key.slice(0, idx);
        const date = key.slice(idx + 1);
        if (!byNurse.has(uid)) byNurse.set(uid, []);
        byNurse.get(uid)!.push(date);
      }
      return byNurse;
    }

    function showBatchPopupFor(sel: Set<string>) {
      if (!sel.size) return;
      const byNurse = parseSel(sel);
      if (byNurse.size !== 1) return; // only single-nurse batch supported
      const [uid, dates] = [...byNurse.entries()][0];
      const allD = allDaysRef.current;
      const sorted = allD.filter(d => dates.includes(d));
      const nurse = nurseUsersRef.current.find(u => u.uid === uid);
      setBatchPopup({ nurseUid: uid, nurseName: nurse?.name ?? uid, dates: sorted });
    }

    function onKeyUp(e: KeyboardEvent) {
      if (e.key === "Control" || e.key === "Meta") {
        const sel = ctrlSelectedRef.current;
        if (sel.size) {
          showBatchPopupFor(sel);
        }
        ctrlSrcShift.current = null;
        return;
      }
      if (e.key === "Shift") {
        const sel = shiftRangeRef.current;
        if (sel.size) {
          showBatchPopupFor(sel);
        }
        return;
      }
    }
    window.addEventListener("keyup", onKeyUp);
    return () => window.removeEventListener("keyup", onKeyUp);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function fetchUsers() {
    try { const { data } = await api.get("/users"); setUsers(data.users ?? []); }
    catch (err: any) { showToast("✗ 載入帳號失敗：" + (err.response?.data?.detail ?? err.message), false); }
  }
  async function fetchSchedule() {
    try {
      if (cycleIsSet) {
        // 週期可能跨月（如 6/29-7/26），需抓所有涉及的月份
        const refStart = dayjs(cycle.start_date).subtract(7,'day');
        const rangeEnd = dayjs(cycle.end_date);
        const months = new Set<string>();
        let cur = refStart.startOf('month');
        while (cur.isBefore(rangeEnd) || cur.isSame(rangeEnd, 'month')) {
          months.add(cur.format("YYYY-MM"));
          cur = cur.add(1,'month');
        }
        // 平行抓取所有月份，加快載入
        const results = await Promise.all(
          Array.from(months).map(m => {
            const y = parseInt(m.slice(0,4)), mo = parseInt(m.slice(5,7));
            return api.get("/schedule", { params: { year: y, month: mo } });
          })
        );
        const allRows: ShiftRow[] = results.flatMap(r => r.data.schedule ?? []);
        setSchedule(allRows);
      } else {
        const { data } = await api.get("/schedule", { params: { year, month } });
        setSchedule(data.schedule ?? []);
      }
    } catch {}
  }
  async function fetchLogs() {
    try { const { data } = await api.get("/logs"); setLogs(data.logs ?? []); }
    catch {}
  }
  async function clearLogs(hours: number, all?: boolean) {
    try {
      await api.delete("/logs", { params: all ? {} : { before_hours: hours } });
      showToast("✓ 操作紀錄已清除");
      fetchLogs();
    } catch { showToast("✗ 清除失敗", false); }
    finally { setClearLogsConfirm(null); }
  }
  async function fetchRules() {
    try {
      const { data } = await api.get("/rules");
      const r = data.rules ?? {};
      setAllRules(r);
      if (r.cycle) {
        setCycle(prev => {
          const merged = {
            ...prev,
            ...r.cycle,
            period_days: r.cycle.period_days ?? (
              r.cycle.start_date && r.cycle.end_date
                ? Math.max(1, dayjs(r.cycle.end_date).diff(dayjs(r.cycle.start_date),'day') + 1)
                : prev.period_days
            ),
            holiday_dates: Array.isArray(r.cycle.holiday_dates) ? r.cycle.holiday_dates : [],
            nurse_pred_blocked_dates: Array.isArray(r.cycle.nurse_pred_blocked_dates) ? r.cycle.nurse_pred_blocked_dates : [],
          };
          setSavedCycle(merged);
          // 快取到 localStorage 供下次登入即刻 hydrate（避免載入 flash）
          try { localStorage.setItem("adminCycle", JSON.stringify(merged)); } catch {}
          return merged;
        });
      }
      if (r.scheduling) {
        setRulesForm(prev => {
          const merged = { ...prev, ...r.scheduling };
          setSavedRules(merged);
          return merged;
        });
      }
      // 統一採 merge 策略:前端 default + DB 覆蓋,新增 key 時舊 DB 沒有這 key 也不會破壞
      if (r.ratio) {
        setRatioForm(prev => {
          const merged = { ...prev, ...r.ratio };
          setSavedRatio(merged);
          return merged;
        });
      } else {
        setRatioForm(prev => { setSavedRatio(prev); return prev; });
      }
      if (r.penalties) {
        setPenaltyForm(prev => {
          const merged = { ...prev, ...r.penalties };
          setSavedPenalty(merged);
          return merged;
        });
      } else {
        setPenaltyForm(prev => { setSavedPenalty(prev); return prev; });
      }
      if (r.ratio_overrides) {
        setRatioOverrides(r.ratio_overrides);
        setSavedRatioOverrides(r.ratio_overrides);
      } else {
        setSavedRatioOverrides([]);
      }
      if (r.prev_cycle_counts) setPrevCycleCounts(r.prev_cycle_counts);
      if (r.shift_restrictions && Array.isArray(r.shift_restrictions)) setShiftRestrictions(r.shift_restrictions);
      if (r.forbidden_pairs && Array.isArray(r.forbidden_pairs)) setForbiddenPairs(r.forbidden_pairs);
      if (r.forbidden_date_pairs && Array.isArray(r.forbidden_date_pairs)) setForbiddenDatePairs(r.forbidden_date_pairs);
      if (r.extra_off_this_cycle && Array.isArray(r.extra_off_this_cycle)) setExtraOffThisCycle(r.extra_off_this_cycle);
      if (Array.isArray(r.no_extra_off_this_cycle)) setNoExtraOff(r.no_extra_off_this_cycle);
      if (r.avoid_shifts && typeof r.avoid_shifts === "object") setAvoidShifts(r.avoid_shifts);
      if (r.extra_off_days_by_uid && typeof r.extra_off_days_by_uid === "object") setExtraOffDaysByUid(r.extra_off_days_by_uid);
      if (r.shifts?.work) { setWorkShifts(r.shifts.work); setEditWorkShifts(r.shifts.work); }
      if (r.shifts?.rest) { setRestShifts(r.shifts.rest); setEditRestShifts(r.shifts.rest); }
      if (r.shifts?.off)  { setOffShifts(r.shifts.off);  setEditOffShifts(r.shifts.off);   }
    } catch {}
    finally { setRulesFetched(true); }
  }

  function showToast(msg: string, ok = true) {
    if (toastRef.current) clearTimeout(toastRef.current);
    setToast({ msg, ok });
    toastRef.current = setTimeout(() => setToast({ msg:"", ok:true }), 2500);
  }

  // ── 單格 debounce 佇列
  const pendingSingle = useRef<Map<string, { nurse_uid: string; date: string; shift: string | null }>>(new Map());
  const singleTimer   = useRef<ReturnType<typeof setTimeout> | null>(null);

  function flushSingle() {
    if (!pendingSingle.current.size) return;
    const updates = Array.from(pendingSingle.current.values());
    pendingSingle.current.clear();
    singleTimer.current = null;
    _batchCommit(updates);
  }

  // ── 班表操作（樂觀更新 + debounce 500ms）
  function updateShift(nurse_uid: string, date: string, shift: string | null) {
    if (!nurse_uid || !date) {
      showToast("✗ 資料錯誤：缺少護理師或日期", false);
      return;
    }
    const key = `${nurse_uid}_${date}`;
    // 立即更新畫面（樂觀更新）
    setSchedule(cur => {
      const f = cur.filter(r => !(r.nurse_uid===nurse_uid && r.date===date));
      if (shift) f.push({ nurse_uid, date, shift, confirmed: false, updated_by: user.uid });
      return f;
    });
    setSaving(s => new Set(s).add(key));
    // 加入 debounce 佇列
    pendingSingle.current.set(key, { nurse_uid, date, shift });
    if (singleTimer.current) clearTimeout(singleTimer.current);
    singleTimer.current = setTimeout(flushSingle, 500);
  }

  // ── 批次儲存（Shift/Ctrl/滑動共用）— 一次 API
  async function batchSave(updates: Array<{ nurse_uid: string; date: string; shift: string | null }>) {
    if (!updates.length) return;
    const deduped = Array.from(
      new Map(updates.map(u => [`${u.nurse_uid}_${u.date}`, u])).values()
    );
    // 樂觀更新 UI
    setSchedule(prev => {
      let next = [...prev];
      for (const u of deduped) {
        next = next.filter(r => !(r.nurse_uid===u.nurse_uid && r.date===u.date));
        if (u.shift) next.push({ nurse_uid: u.nurse_uid, date: u.date, shift: u.shift, confirmed: false, updated_by: user.uid });
      }
      return next;
    });
    const keys = deduped.map(u => `${u.nurse_uid}_${u.date}`);
    setSaving(s => { const n = new Set(s); keys.forEach(k => n.add(k)); return n; });
    await _batchCommit(deduped, keys);
  }

  // ── 實際發送 batch API（供 updateShift debounce 和 batchSave 共用）
  async function _batchCommit(
    updates: Array<{ nurse_uid: string; date: string; shift: string | null }>,
    knownKeys?: string[],
  ) {
    const keys = knownKeys ?? updates.map(u => `${u.nurse_uid}_${u.date}`);
    try {
      await api.post("/schedule/shifts/batch", updates);
      if (updates.length === 1) showToast("✓ 已儲存");
      else showToast(`✓ 已儲存 ${updates.length} 格`);
    } catch (err: any) {
      const detail = err.response?.data?.detail ?? err.message ?? "網路錯誤";
      showToast(`✗ 儲存失敗：${detail}`, false);
      await fetchSchedule();   // 回滾：重新載入真實狀態
    } finally {
      setSaving(s => { const n = new Set(s); keys.forEach(k => n.delete(k)); return n; });
    }
  }

  async function confirmAll() {
    const pending = schedule.filter(r => !r.confirmed && r.shift);
    if (!pending.length) { showToast("沒有待確認的班別"); return; }
    setConfirmingAll(true);
    try {
      await api.post("/schedule/confirm", pending.map(r => ({ nurse_uid: r.nurse_uid, date: r.date, shift: r.shift })));
      setSchedule(cur => cur.map(r => r.confirmed ? r : { ...r, confirmed: true }));
      showToast(`✓ 已確認 ${pending.length} 筆班別`);
    } catch (err: any) {
      showToast("✗ " + (err.response?.data?.detail ?? "確認失敗"), false);
    } finally {
      setConfirmingAll(false);
    }
  }

  // ── 帳號管理
  async function createUser() {
    if (!newUser.uid || !newUser.password || !newUser.name) return;
    setCreating(true);
    try {
      await api.post("/users", newUser);
      showToast("✓ 帳號建立成功");
      setNewUser({ uid:"", password:"", name:"", role:"nurse", level:"member", attr:"輪班DEN", halftime:false, admin_staff:false, is_trainee:false, mentor_uid:"", note:"" });
      fetchUsers();
    } catch (err: any) {
      showToast("✗ " + (err.response?.data?.detail ?? "建立失敗"), false);
    } finally { setCreating(false); }
  }

  async function saveEditUser() {
    if (!editUser) return;
    try {
      const { new_password, ...patch } = editForm;
      await api.patch(`/users/${editUser.uid}`, patch);
      if (new_password && new_password.length >= 4) {
        await api.post(`/users/${editUser.uid}/reset-password`, { new_password });
      }
      showToast("✓ 已更新");
      setEditUser(null);
      fetchUsers();
    } catch (err: any) {
      showToast("✗ " + (err.response?.data?.detail ?? "更新失敗"), false);
    }
  }

  async function deleteUser() {
    if (!deleteTarget) return;
    try {
      await api.delete(`/users/${deleteTarget.uid}`);
      showToast("✓ 已刪除");
      setDeleteTarget(null);
      fetchUsers();
    } catch (err: any) {
      showToast("✗ " + (err.response?.data?.detail ?? "刪除失敗"), false);
    }
  }

  async function saveSortOrder(ordered: User[]) {
    try {
      await api.post("/users/reorder", ordered.map(u => u.uid));
    } catch {}
  }

  function dropUser(fromIdx: number, toIdx: number) {
    if (fromIdx === toIdx) return;
    const visible = isSuperAdmin ? [...users] : users.filter(u => u.role !== "superadmin");
    const hidden  = isSuperAdmin ? [] : users.filter(u => u.role === "superadmin");
    const [moved] = visible.splice(fromIdx, 1);
    visible.splice(toIdx, 0, moved);
    const merged = [...hidden, ...visible];
    setUsers(merged);
    saveSortOrder(merged);
  }

  // 通用拖曳（觸控 + 滑鼠）
  function startDragSession(
    startY: number,
    itemRefs: React.MutableRefObject<(HTMLDivElement | null)[]>,
    fromIdx: number,
    itemCount: number,
    onDrop: (from: number, to: number) => void,
  ) {
    const elOrNull = itemRefs.current[fromIdx];
    if (!elOrNull) return;
    const el: HTMLDivElement = elOrNull;
    const rect = el.getBoundingClientRect();
    const itemH = rect.height || 60;
    let overIdx = fromIdx;

    // Ghost 跟著手指/滑鼠移動
    const ghost = el.cloneNode(true) as HTMLElement;
    ghost.style.cssText = [
      `position:fixed`, `top:${rect.top}px`, `left:${rect.left}px`,
      `width:${rect.width}px`, `height:${rect.height}px`,
      `z-index:9999`, `pointer-events:none`, `opacity:0.95`,
      `box-shadow:0 8px 28px rgba(0,0,0,.22)`, `border-radius:10px`,
      `background:#fff`, `transform:scale(1.03)`, `transition:none`,
    ].join(';');
    document.body.appendChild(ghost);
    el.style.opacity = '0.25';
    el.style.transition = 'none';
    if (navigator.vibrate) navigator.vibrate(40);

    function shiftOthers(newOver: number) {
      overIdx = newOver;
      itemRefs.current.forEach((e, i) => {
        if (!e || i === fromIdx) return;
        e.style.transition = 'transform 0.12s ease';
        if (fromIdx < newOver) {
          e.style.transform = (i > fromIdx && i <= newOver) ? `translateY(-${itemH}px)` : '';
        } else {
          e.style.transform = (i >= newOver && i < fromIdx) ? `translateY(${itemH}px)` : '';
        }
      });
    }

    function onMove(clientY: number) {
      const dy = clientY - startY;
      ghost.style.top = `${rect.top + dy}px`;
      const newOver = Math.max(0, Math.min(itemCount - 1, fromIdx + Math.round(dy / itemH)));
      if (newOver !== overIdx) shiftOthers(newOver);
    }

    function end() {
      ghost.remove();
      el.style.opacity = '';
      el.style.transition = '';
      itemRefs.current.forEach(e => { if (e) { e.style.transform = ''; e.style.transition = ''; } });
      onDrop(fromIdx, overIdx);
    }

    // Touch
    function onTouchMove(ev: TouchEvent) { ev.preventDefault(); onMove(ev.touches[0].clientY); }
    function onTouchEnd() {
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
      document.removeEventListener('touchcancel', onTouchEnd);
      end();
    }
    // Mouse
    function onMouseMove(ev: MouseEvent) { ev.preventDefault(); onMove(ev.clientY); }
    function onMouseUp() {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      end();
    }

    document.addEventListener('touchmove', onTouchMove, { passive: false });
    document.addEventListener('touchend', onTouchEnd);
    document.addEventListener('touchcancel', onTouchEnd);
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }

  function handleUserDragStart(startY: number, idx: number) {
    const count = (isSuperAdmin ? users : users.filter(u => u.role !== "superadmin")).length;
    startDragSession(startY, userItemRefs, idx, count, (from, to) => dropUser(from, to));
  }

  function handleShiftDragStart(startY: number, type: "work"|"rest"|"off", idx: number) {
    const refs = type === "work" ? shiftWorkRefs : type === "rest" ? shiftRestRefs : shiftOffRefs;
    const list = type === "work" ? editWorkShifts : type === "rest" ? editRestShifts : editOffShifts;
    startDragSession(startY, refs, idx, list.length, (from, to) => {
      if (from !== to) {
        const setter = type === "work" ? setEditWorkShifts : type === "rest" ? setEditRestShifts : setEditOffShifts;
        setter(prev => {
          const arr = [...prev];
          const [moved] = arr.splice(from, 1);
          arr.splice(to, 0, moved);
          return arr;
        });
      }
    });
  }

  async function confirmAttrChange() {
    if (!attrChangeWarn) return;
    const { uid, newAttr } = attrChangeWarn;
    setAttrChangeWarn(null);
    try {
      await api.patch(`/users/${uid}`, { attr: newAttr });
      setUsers(prev => prev.map(u => u.uid === uid ? { ...u, attr: newAttr } : u));
    } catch (err: any) {
      showToast("✗ " + (err.response?.data?.detail ?? "更新失敗"), false);
    }
  }

  // 帳號卡片本地編輯 helpers
  function getUserVal<K extends keyof User>(u: User, k: K): User[K] {
    return (userEdits[u.uid]?.[k] ?? u[k]) as User[K];
  }
  function setUserEdit(uid: string, patch: Partial<User>) {
    setUserEdits(prev => ({ ...prev, [uid]: { ...prev[uid], ...patch } }));
    setUserDirty(prev => { const s = new Set(prev); s.add(uid); return s; });
  }
  async function saveUserCard(u: User) {
    const edits = userEdits[u.uid];
    if (!edits) return;
    const uid = u.uid;
    setUserSaving(prev => { const s = new Set(prev); s.add(uid); return s; });
    try {
      // handle attr change warning (same logic as patchUserField)
      if (edits.attr && edits.attr !== u.attr && isRotationAttr(u.attr) && isRotationAttr(edits.attr)) {
        const hasOverride = ratioOverrides.some(o => o.nurse_uid === uid);
        if (hasOverride) {
          setAttrChangeWarn({ uid, oldAttr: u.attr, newAttr: edits.attr });
          setUserSaving(prev => { const s = new Set(prev); s.delete(uid); return s; });
          return;
        }
      }
      await api.patch(`/users/${uid}`, edits);
      setUsers(prev => prev.map(x => x.uid === uid ? { ...x, ...edits } : x));
      setUserEdits(prev => { const n = { ...prev }; delete n[uid]; return n; });
      setUserDirty(prev => { const s = new Set(prev); s.delete(uid); return s; });
      showToast("✓ 已儲存", true);
    } catch (err: any) {
      showToast("✗ " + (err.response?.data?.detail ?? "更新失敗"), false);
    } finally {
      setUserSaving(prev => { const s = new Set(prev); s.delete(uid); return s; });
    }
  }

  // ── 三方連動 handlers
  const DOW_FULL = ["週日","週一","週二","週三","週四","週五","週六"];
  function fmtDateDay(d: string) {
    if (!d || !dayjs(d).isValid()) return "";
    return `${dayjs(d).format("YYYY/MM/DD")} ${DOW_FULL[dayjs(d).day()]}`;
  }

  function handleStartDate(val: string) {
    setCycle(prev => {
      const p = { ...prev, start_date: val };
      if (val && dayjs(val).isValid()) {
        if (prev.end_date && dayjs(prev.end_date).isValid()) {
          // start + end → 計算天數
          p.period_days = Math.max(1, dayjs(prev.end_date).diff(dayjs(val),'day') + 1);
        } else if (prev.period_days > 0) {
          // start + 天數 → 計算結束日
          p.end_date = dayjs(val).add(prev.period_days - 1,'day').format("YYYY-MM-DD");
        }
      }
      return p;
    });
  }

  function handleEndDate(val: string) {
    setCycle(prev => {
      const p = { ...prev, end_date: val };
      if (val && dayjs(val).isValid()) {
        if (prev.start_date && dayjs(prev.start_date).isValid()) {
          // start + end → 計算天數
          p.period_days = Math.max(1, dayjs(val).diff(dayjs(prev.start_date),'day') + 1);
        } else if (prev.period_days > 0) {
          // 天數 + end → 計算開始日
          p.start_date = dayjs(val).subtract(prev.period_days - 1,'day').format("YYYY-MM-DD");
        }
      }
      return p;
    });
  }

  function handlePeriodDays(val: number) {
    const v = Math.max(1, val || 1);
    setCycle(prev => {
      const p = { ...prev, period_days: v };
      if (prev.start_date && dayjs(prev.start_date).isValid()) {
        // start + 天數 → 計算結束日
        p.end_date = dayjs(prev.start_date).add(v - 1,'day').format("YYYY-MM-DD");
      } else if (prev.end_date && dayjs(prev.end_date).isValid()) {
        // 天數 + end → 計算開始日
        p.start_date = dayjs(prev.end_date).subtract(v - 1,'day').format("YYYY-MM-DD");
      }
      return p;
    });
  }

  // ── 規則儲存
  async function saveCycle() {
    try {
      // 若 cycle 的起或迄日期變了,視為「換週期」,連帶清理 3 項:
      // 1. extra_off_this_cycle(含護理師介面「這個月我想多放假」)
      // 2. special_dates:只保留落在新週期內的
      // 3. shift_restrictions:兩端有一端超出週期就整條移除
      // ❌ 不再強制重設 max_off_days — 用戶在排班規則 tab 設好的值會被這個路徑悄悄清掉,
      //    是 bug #1「顯示已儲存但沒有改變」的真因。想重設請用戶自己去規則 tab 改。
      const cycleChanged = !!savedCycle && (
        savedCycle.start_date !== cycle.start_date ||
        savedCycle.end_date   !== cycle.end_date
      );
      const payload: any = { cycle };
      let newScheduling = rulesForm;
      let newRestrictions = shiftRestrictions;
      let removedSpecial = 0;
      let removedRestrict = 0;
      if (cycleChanged) {
        payload.extra_off_this_cycle = [];
        payload.extra_off_days_by_uid = {};
        payload.no_extra_off_this_cycle = [];
        const prunedAvoid: Record<string, Record<string, string[]>> = {};
        for (const [au, dm] of Object.entries(avoidShifts)) {
          const keep = Object.fromEntries(Object.entries(dm).filter(([dd]) => inCycle(dd)));
          if (Object.keys(keep).length) prunedAvoid[au] = keep;
        }
        payload.avoid_shifts = prunedAvoid;
        const s = cycle.start_date;
        const e = cycle.end_date;
        const inCycle = (d: string) => !!d && d >= s && d <= e;
        const origSpecial = rulesForm.special_dates || [];
        const filteredSpecial = origSpecial.filter(sd => inCycle(sd.date));
        removedSpecial = origSpecial.length - filteredSpecial.length;
        newRestrictions = shiftRestrictions.filter(sr => inCycle(sr.start_date) && inCycle(sr.end_date));
        removedRestrict = shiftRestrictions.length - newRestrictions.length;
        newScheduling = { ...rulesForm, special_dates: filteredSpecial };
        payload.scheduling = newScheduling;
        payload.shift_restrictions = newRestrictions;
        // 禁止預班日期:換週期時過濾掉超出新週期範圍的
        const origBlocked = cycle.nurse_pred_blocked_dates || [];
        const filteredBlocked = origBlocked.filter(d => inCycle(d));
        if (filteredBlocked.length !== origBlocked.length) {
          payload.cycle = { ...cycle, nurse_pred_blocked_dates: filteredBlocked };
        }
      }
      await api.post("/rules", { rules: payload });
      setSavedCycle(cycle);
      if (cycleChanged) {
        setExtraOffThisCycle([]);
        setExtraOffDaysByUid({});
        setNoExtraOff([]);
        if (payload.avoid_shifts) setAvoidShifts(payload.avoid_shifts);
        setRulesForm(newScheduling);
        setShiftRestrictions(newRestrictions);
        setSavedRules(newScheduling);
        const msgParts = ["本期多休名單與不能多給名單已清空"];
        if (removedSpecial > 0) msgParts.push(`移除 ${removedSpecial} 個週期外特殊日期`);
        if (removedRestrict > 0) msgParts.push(`移除 ${removedRestrict} 條週期外班別限制`);
        showToast(`✓ 週期設定已儲存(${msgParts.join('、')})`);
      } else {
        showToast("✓ 週期設定已儲存");
      }
    } catch (err: any) {
      const msg = err.response?.data?.detail ?? err.response?.statusText ?? err.message ?? "儲存失敗";
      showToast(`✗ ${msg}`, false);
    }
  }
  // scope 控制只送改過的那包,減少傳輸體積與後端整包 rewrite;
  // 後端 /rules 是 merge({...current_data, ...incoming}),沒送的 key 不會動。
  async function saveSchedulingRules(scope: "penalties" | "ratio" | "all" = "all") {
    if (savingRules) return;   // 防連點
    setSavingRules(scope);
    try {
      let payload: Record<string, any>;
      if (scope === "penalties") {
        payload = { penalties: penaltyForm };
      } else if (scope === "ratio") {
        payload = { ratio: ratioForm, ratio_overrides: ratioOverrides };
      } else {
        payload = { scheduling: rulesForm, ratio: ratioForm, ratio_overrides: ratioOverrides, penalties: penaltyForm };
      }
      await api.post("/rules", { rules: payload });
      if (scope === "all") setSavedRules(rulesForm);   // 僅 all 情境更新一鍵生成頁籤的快照
      if (scope === "all" || scope === "penalties") setSavedPenalty(penaltyForm);
      if (scope === "all" || scope === "ratio") { setSavedRatio(ratioForm); setSavedRatioOverrides(ratioOverrides); }
      showToast(scope === "penalties" ? "✓ 進階調參已儲存" : scope === "ratio" ? "✓ 輪班比例已儲存" : "✓ 排班規則已儲存");
    } catch (err: any) {
      showToast(`✗ ${err.response?.data?.detail ?? err.message ?? "儲存失敗"}`, false);
    } finally {
      setSavingRules(null);
    }
  }

  // ─── 離職:設定 / 清除 terminated_at ──────────────────────
  async function submitTerminate(uid: string, date: string | null) {
    try {
      const { data } = await api.post(`/users/${uid}/terminate`, { terminated_at: date });
      const n = nurseUsers.find(u => u.uid === uid);
      if (date) {
        showToast(`✓ ${n?.name ?? uid} 離職日已設 ${date}${data.deleted_shifts ? `,清除 ${data.deleted_shifts} 筆班別` : ""}`);
      } else {
        showToast(`✓ ${n?.name ?? uid} 已取消離職狀態`);
      }
      await fetchUsers();
      setTermDialog(null);
      setTermConfirm(null);
    } catch (err: any) {
      showToast(`✗ ${err.response?.data?.detail ?? err.message ?? "設定失敗"}`, false);
    }
  }

  // ─── 預班健檢:掃描 schedule + users + cycle 找違規 ─────────
  // 「不要某班」存檔:先讀最新 rules 再改這一格,避免蓋掉別人剛改的
  async function saveAvoid(uid: string, date: string, codes: string[]) {
    let base = avoidShifts;
    try {
      const { data } = await api.get("/rules");
      const cur = data?.rules?.avoid_shifts;
      if (cur && typeof cur === "object") base = cur;
    } catch {}
    const next: Record<string, Record<string, string[]>> = { ...base };
    const m = { ...(next[uid] || {}) };
    if (codes.length) m[date] = codes; else delete m[date];
    if (Object.keys(m).length) next[uid] = m; else delete next[uid];
    setAvoidShifts(next);
    await api.post("/rules", { rules: { avoid_shifts: next } });
  }
  const [healthLoading, setHealthLoading] = useState(false);
  async function runHealthCheck() {
    const critical: string[] = [];
    const warning: string[] = [];
    const info: string[] = [];
    if (!cycle.start_date || !cycle.end_date) {
      critical.push("尚未設定排班週期日期");
      setHealthResult({ critical, warning, info });
      return;
    }
    const cycDays: string[] = [];
    // 用字串直接遞增避免 toISOString() 的時區偏移(台灣 UTC+8 會 -1 天)
    const [sy, sm, sd0] = cycle.start_date.split("-").map(Number);
    const [ey, em, ed0] = cycle.end_date.split("-").map(Number);
    const d0 = new Date(sy, sm - 1, sd0);
    const d1 = new Date(ey, em - 1, ed0);
    const fmt = (dt: Date) => `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,"0")}-${String(dt.getDate()).padStart(2,"0")}`;
    for (let d = new Date(d0); d <= d1; d.setDate(d.getDate() + 1)) {
      cycDays.push(fmt(d));
    }
    const nurses = schedulableNurses.filter(u => !u.is_trainee);
    const max_consec = rulesForm.max_consecutive_work ?? 5;
    const one_in_seven = rulesForm.one_in_seven ?? true;
    const weekly_max_off_total = rulesForm.weekly_max_off_total ?? 3;
    // 歷史天數:為了跨週期檢查反向班(需 2 天)+ 連續上班(需 max_consec 天)
    const histDaysNeeded = Math.max(max_consec, 2);
    const histDays: string[] = [];
    for (let i = histDaysNeeded; i >= 1; i--) {
      const dh = new Date(d0); dh.setDate(dh.getDate() - i);
      histDays.push(fmt(dh));
    }
    // 歷史+週期 的合併時間軸(反向班、連續上班用這個,屬性衝突/每週檢查仍只看週期內)
    const cycSet = new Set(cycDays);
    const histSet = new Set(histDays);
    const extDays = [...histDays, ...cycDays];
    const schedByUid: Record<string, Record<string, string>> = {};
    const confSet = new Set<string>();   // "uid|date" for confirmed shifts
    for (const r of schedule) {
      if (!cycSet.has(r.date) && !histSet.has(r.date)) continue;
      if (!r.shift) continue;
      (schedByUid[r.nurse_uid] ||= {})[r.date] = r.shift;
      if (r.confirmed) confSet.add(`${r.nurse_uid}|${r.date}`);
    }
    const workCodes = new Set(["D","E","N"]);
    const restCodes = new Set(["OFF","半"]);
    const includeLaConsec = true;   // 固定:只有 OFF/半 能中斷連續出勤(勞基法)
    const restDefCodes = restShifts.map(s => s.code).filter(Boolean);
    const laCodes = offShifts.map(s => s.code).filter(Boolean);
    const consecBreakCodes = new Set<string>([
      "OFF",
      ...(restDefCodes.length ? restDefCodes : ["OFF", "半"]),
      ...(includeLaConsec ? [] : (laCodes.length ? laCodes : ["V","員","喪","延休","補休","調移"])),
    ]);
    // 行政班(會/公/書記)在 solver 當 D 處理,健檢也要一致 → 正規化成 D 再比對
    const adminAsD = new Set(["會","公","書記"]);
    const normalizeShift = (s: string) => adminAsD.has(s) ? "D" : s;
    const attrAllowed: Record<string, Set<string>> = {
      "固定D": new Set(["D"]), "固定E": new Set(["E"]), "固定N": new Set(["N"]),
      "輪班DE": new Set(["D","E"]), "輪班EN": new Set(["E","N"]), "輪班DN": new Set(["D","N"]),
      "輪班DEN": new Set(["D","E","N"]),
    };
    let totalEmpty = 0;
    let totalFilled = 0;
    for (const u of nurses) {
      const sch = schedByUid[u.uid] || {};
      const termAt = u.terminated_at;
      // 可用天數範圍
      const effCycDays = termAt ? cycDays.filter(d => d <= termAt) : cycDays;
      // 填寫率
      for (const d of effCycDays) {
        if (sch[d]) totalFilled++; else totalEmpty++;
      }
      // 連續上班(對齊後端 generate.py 診斷 5):空白格斷開;應休班別(OFF/半…)斷開;
      // V/員/喪/病等放假類一律算入連續(只有 OFF/半 斷開)
      // 從歷史開始累計,但只在「當前日在週期內」時才報警(避免歷史內的過往狀況被標)
      let streak = 0;
      let streakStart: string | null = null;
      let streakReported = false;
      const extForStreak = [...histDays, ...effCycDays];
      for (const d of extForStreak) {
        const s = sch[d] || "";
        if (!s || consecBreakCodes.has(s)) {
          streak = 0; streakStart = null; streakReported = false;
        } else {
          if (streak === 0) streakStart = d;
          streak++;
          // 只在當前日在週期內 + 超限 + 尚未報 時才 push(歷史內就滿 5 不干我們事)
          if (cycSet.has(d) && streak > max_consec && !streakReported) {
            const prefix = histSet.has(streakStart ?? "") ? "(含上週期)" : "";
            critical.push(includeLaConsec
              ? `【連續上班類+LA 超過 ${max_consec} 天】${u.name} ${streakStart}~${d}${prefix}(連 ${streak} 天工作/LA,需插 OFF/半)`
              : `【連續上班超過 ${max_consec} 天】${u.name} ${streakStart}~${d}${prefix}(連 ${streak} 天工作,需插 OFF/半/LA)`);
            streakReported = true;
          }
        }
      }
      // 反向班(E→D、N→E、N→D 需隔 1-2 天 OFF;行政班公/會/書記 當 D;跨週期)
      // 顯示時保留原班 → 看得出是「E→公」還是「E→D」觸發
      const dispPair = (raw: string, norm: string) => raw === norm ? raw : `${raw}(當 ${norm})`;
      // 以 extDays(歷史+週期)迭代,但只報「至少一端在週期內」的配對(歷史 vs 歷史 跳過)
      const extEff = termAt ? extDays.filter(d => d <= termAt) : extDays;
      for (let i = 0; i < extEff.length - 1; i++) {
        const d1 = extEff[i]; const d2 = extEff[i+1];
        if (!cycSet.has(d1) && !cycSet.has(d2)) continue;   // 兩端都是歷史,跳過
        const r1 = sch[d1]; const r2 = sch[d2];
        if (!r1 || !r2) continue;
        const s1 = normalizeShift(r1); const s2 = normalizeShift(r2);
        const mark = histSet.has(d1) ? "(上週期)" : "";
        if (s1 === "E" && s2 === "D") critical.push(`【反向班 E→D】${u.name} ${d1}${mark} ${dispPair(r1,s1)}→${d2} ${dispPair(r2,s2)}(需隔 1 天 OFF)`);
        if (s1 === "N" && s2 === "E") critical.push(`【反向班 N→E】${u.name} ${d1}${mark} ${dispPair(r1,s1)}→${d2} ${dispPair(r2,s2)}(需隔 1 天 OFF)`);
        if (s1 === "N" && s2 === "D") critical.push(`【反向班 N→D】${u.name} ${d1}${mark} ${dispPair(r1,s1)}→${d2} ${dispPair(r2,s2)}(需隔 2 天 OFF)`);
      }
      for (let i = 0; i < extEff.length - 2; i++) {
        const d1 = extEff[i]; const d3 = extEff[i+2];
        if (!cycSet.has(d1) && !cycSet.has(d3)) continue;
        const r1 = sch[d1]; const r3 = sch[d3];
        if (!r1 || !r3) continue;
        const s1 = normalizeShift(r1); const s3 = normalizeShift(r3);
        if (s1 === "N" && s3 === "D") {
          const mark = histSet.has(d1) ? "(上週期)" : "";
          warning.push(`【反向班 N→D(隔 1 天)】${u.name} ${d1}${mark} ${dispPair(r1,s1)}→${d3} ${dispPair(r3,s3)}(需隔 2 天)`);
        }
      }
      // 屬性衝突(行政班公/會/書記 正規化成 D 比對,因 solver 當 D 處理)
      const allowed = attrAllowed[u.attr];
      if (allowed) {
        for (const d of effCycDays) {
          const sRaw = sch[d];
          if (!sRaw) continue;
          const s = normalizeShift(sRaw);
          if (workCodes.has(s) && !allowed.has(s)) {
            const isConf = confSet.has(`${u.uid}|${d}`);
            const disp = sRaw === s ? `${s} 班` : `${sRaw}(當 ${s} 班)`;
            warning.push(`【屬性衝突】${u.name}(${u.attr})${d} ${isConf ? "已確認" : "預填"} ${disp}(系統會由例外機制接受,但可能擠壓其他規則)`);
          }
        }
      }
      // 每週檢查(以 cycle 開始為基準 7 天一組;行政班正規化成 D)
      for (let wi = 0; wi < effCycDays.length; wi += 7) {
        const week = effCycDays.slice(wi, Math.min(wi + 7, effCycDays.length));
        if (week.length < 7) continue;   // 不完整週略過
        const kinds = new Set<string>();
        let offCount = 0;
        for (const d of week) {
          const sRaw = sch[d];
          if (!sRaw) continue;
          const s = normalizeShift(sRaw);
          if (workCodes.has(s)) kinds.add(s);
          if (restCodes.has(sRaw)) offCount++;
        }
        if (kinds.size > 2) {
          critical.push(`【H4 每週 ≤ 2 種班別】${u.name} ${week[0]}~${week[week.length-1]}:${[...kinds].join("/")}(${kinds.size} 種)`);
        }
        // 一例一休:已填的 OFF/半 + 空白格(生成時可排成 OFF)仍不到 2 天,才是真的排不出來
        if (!u.halftime && one_in_seven && offCount < 2) {
          const emptyCnt = week.filter(d => !sch[d]).length;
          if (offCount + emptyCnt < 2) {
            critical.push(`【一例一休】${u.name} ${week[0]}~${week[week.length-1]} 已填 ${offCount} 天 OFF、空白 ${emptyCnt} 格,湊不到每週 2 天休(特休 V 不能抵);請把一格上班改成 OFF`);
          }
        }
        if (!u.halftime && offCount > weekly_max_off_total) {
          warning.push(`【每週 OFF 超過 ${weekly_max_off_total}】${u.name} ${week[0]}~${week[week.length-1]}:${offCount} 天`);
        }
      }
    }
    // 統計
    const total = totalFilled + totalEmpty;
    const fillRate = total > 0 ? Math.round(totalFilled / total * 100) : 0;
    info.push(`填寫率:${fillRate}%(已填 ${totalFilled} / 總計 ${total} 格)`);
    const confCount = Array.from(confSet).length;
    info.push(`已確認班別數:${confCount} 格`);
    const termCount = activeTerminated.length;
    if (termCount > 0) info.push(`離職者:${termCount} 位(班表範圍已按在職日切短)`);
    // 後端預先檢查(與生成程式同一套規則):比例、每日人數/leader、應休、孤立日、日期互斥、連休 2 天…
    // 前端已檢查的類別(反向班/連續上班/每週兩種班/一例一休)不重複列
    setHealthLoading(true);
    try {
      const res = await api.get("/schedule/precheck");
      const dup = ["【反向班預填】", "【連續上班", "【每週超過兩種班】", "【一例一休衝突】"];
      const keep = (m: string) => !dup.some(p => m.startsWith(p));
      critical.push(...((res.data?.critical || []) as string[]).filter(keep));
      warning.push(...((res.data?.warning || []) as string[]).filter(keep));
    } catch (e: any) {
      warning.push(`後端檢查(比例/人數/leader 等)暫時無法執行:${e?.response?.data?.detail || e?.message || e}`);
    } finally {
      setHealthLoading(false);
    }
    setHealthResult({ critical, warning, info });
  }

  // 新增/修改前先檢查該日期之後有幾筆已確認班別,若有則跳確認框
  // 儲存人員去留的延遲變更(逐一送 submitTerminate / 透過 checkAndTerminate 檢查 confirmed 班別)
  async function flushTermStaged() {
    if (savingTerm) return;
    const entries = Object.entries(termStaged);
    if (entries.length === 0) {
      showToast("沒有未儲存的變更");
      return;
    }
    setSavingTerm(true);
    try {
      for (const [uid, date] of entries) {
        if (date === null) {
          // 清除離職
          await submitTerminate(uid, null);
        } else {
          // 設定/變更離職日期(透過 checkAndTerminate 檢查後面是否還有已確認班別)
          await checkAndTerminate(uid, date);
        }
      }
      setTermStaged({});
    } finally {
      setSavingTerm(false);
    }
  }

  async function checkAndTerminate(uid: string, date: string) {
    try {
      // 讀取 schedule 中 date 之後的已確認班別
      const confirmedAfter = schedule.filter(r =>
        r.nurse_uid === uid && r.date > date && r.confirmed && r.shift
      );
      if (confirmedAfter.length > 0) {
        const n = nurseUsers.find(u => u.uid === uid);
        setTermConfirm({ uid, name: n?.name ?? uid, date, confirmedCount: confirmedAfter.length });
      } else {
        await submitTerminate(uid, date);
      }
    } catch (err: any) {
      showToast(`✗ ${err.message ?? "設定失敗"}`, false);
    }
  }

  // 試算各輪班屬性的預估班別天數
  // 從屬性取出輪班代碼列表
  function attrShifts(attr: string): string[] {
    if (attr === "輪班DE") return ["D","E"];
    if (attr === "輪班EN") return ["E","N"];
    if (attr === "輪班DN") return ["D","N"];
    if (attr === "輪班DEN") return ["D","E","N"];
    return [];
  }

  // 判斷班別是否與護理師輪班屬性不符（固定班用屬性名稱比對）
  function isAttrConflict(shift: string, attr: string): boolean {
    if (!shift) return false;
    // 應休類（OFF、半）和放假/調整類（V、員、喪⋯）不觸發衝突
    if (allOffShifts.some(s => s.code === shift)) return false;
    if (restShifts.some(s => s.code === shift)) return false;
    // 會/公/書記 性質等同 D
    const effectiveShift = ["會", "公", "書記"].includes(shift) ? "D" : shift;
    if (attr.startsWith("固定")) {
      const fixedShift = attr.replace("固定", "");
      return effectiveShift !== fixedShift;
    }
    const allowed = attrShifts(attr);
    if (allowed.length === 0) return false; // 未知屬性，不標示
    return !allowed.includes(effectiveShift);
  }

  function isRotationAttr(attr: string) { return attr.startsWith("輪班"); }

  function defaultRatioForAttr(attr: string): Record<string, number> {
    const keys = attrShifts(attr);
    return Object.fromEntries(keys.map(k => [k, 1]));
  }

  function calcRatioDays() {
    const offDays = { full: fullTimeOff, part: partTimeOff };
    const results: { label: string; days: string; isOverride?: boolean }[] = [];
    const workDays = (off: number) => cycle.period_days - off;
    const fmt = (n: number) => `${Math.floor(n)}～${Math.ceil(n)} 天`;

    // 全域
    const totalDE = ratioForm.de_d + ratioForm.de_e;
    if (totalDE > 0) {
      const wd = workDays(offDays.full);
      results.push({ label: "輪班DE（全職）", days: `D: ${fmt(wd*ratioForm.de_d/totalDE)}　E: ${fmt(wd*ratioForm.de_e/totalDE)}` });
    }
    const totalEN = ratioForm.en_e + ratioForm.en_n;
    if (totalEN > 0) {
      const wd = workDays(offDays.full);
      results.push({ label: "輪班EN（全職）", days: `E: ${fmt(wd*ratioForm.en_e/totalEN)}　N: ${fmt(wd*ratioForm.en_n/totalEN)}` });
    }
    const totalDN = ratioForm.dn_d + ratioForm.dn_n;
    if (totalDN > 0) {
      const wd = workDays(offDays.full);
      results.push({ label: "輪班DN（全職）", days: `D: ${fmt(wd*ratioForm.dn_d/totalDN)}　N: ${fmt(wd*ratioForm.dn_n/totalDN)}` });
    }
    const totalDEN = ratioForm.den_d + ratioForm.den_e + ratioForm.den_n;
    if (totalDEN > 0) {
      const wdF = workDays(offDays.full);
      const wdP = workDays(offDays.part);
      results.push({ label: "輪班DEN（全職）", days: `D: ${fmt(wdF*ratioForm.den_d/totalDEN)}　E: ${fmt(wdF*ratioForm.den_e/totalDEN)}　N: ${fmt(wdF*ratioForm.den_n/totalDEN)}` });
      results.push({ label: "輪班DEN（半職）", days: `D: ${fmt(wdP*ratioForm.den_d/totalDEN)}　E: ${fmt(wdP*ratioForm.den_e/totalDEN)}　N: ${fmt(wdP*ratioForm.den_n/totalDEN)}` });
    }

    // 個別覆蓋試算
    for (const ov of ratioOverrides) {
      const nurse = nurseUsers.find(u => u.uid === ov.nurse_uid);
      if (!nurse) continue;
      const keys = Object.keys(ov.ratio);
      const total = Object.values(ov.ratio).reduce((a, b) => a + b, 0);
      if (total <= 0) continue;
      const isHalf = nurse.halftime;
      const wd = workDays(isHalf ? offDays.part : offDays.full);
      const daysStr = keys.map(k => `${k}: ${fmt(wd * ov.ratio[k] / total)}`).join("　");
      results.push({ label: `${nurse.name}（個別覆蓋）`, days: daysStr, isOverride: true });
    }

    setRatioCalc(results);
  }
  async function saveShiftConfig() {
    try {
      await api.post("/rules", { rules: { shifts: { work: editWorkShifts, rest: editRestShifts, off: editOffShifts } } });
      setWorkShifts(editWorkShifts);
      setRestShifts(editRestShifts);
      setOffShifts(editOffShifts);
      showToast("✓ 班別設定已儲存");
    } catch (err: any) {
      showToast(`✗ ${err.response?.data?.detail ?? err.message ?? "儲存失敗"}`, false);
    }
  }

  // ── 班別設定：新增 / 移除 / 改名
  function addShift(type: "work"|"rest"|"off") {
    const s: ShiftDef = { code: "", label: "", type };
    if (type === "work") setEditWorkShifts(p => [...p, s]);
    else if (type === "rest") setEditRestShifts(p => [...p, s]);
    else setEditOffShifts(p => [...p, s]);
  }
  function removeShift(type: "work"|"rest"|"off", idx: number) {
    const list = type === "work" ? editWorkShifts : type === "rest" ? editRestShifts : editOffShifts;
    const code = list[idx]?.code || "?";
    setDeleteShiftTarget({ type, idx, code });
  }
  function confirmRemoveShift() {
    if (!deleteShiftTarget) return;
    const { type, idx } = deleteShiftTarget;
    if (type === "work") setEditWorkShifts(p => p.filter((_,i) => i!==idx));
    else if (type === "rest") setEditRestShifts(p => p.filter((_,i) => i!==idx));
    else setEditOffShifts(p => p.filter((_,i) => i!==idx));
    setDeleteShiftTarget(null);
  }
  function updateShiftDef(type: "work"|"rest"|"off", idx: number, field: keyof ShiftDef, val: unknown) {
    if (type === "work") setEditWorkShifts(p => p.map((s,i) => i===idx ? {...s,[field]:val} : s));
    else if (type === "rest") setEditRestShifts(p => p.map((s,i) => i===idx ? {...s,[field]:val} : s));
    else setEditOffShifts(p => p.map((s,i) => i===idx ? {...s,[field]:val} : s));
  }

  // ── 格子樣式（nurseUid: 判斷 updated_by 是否為本人 → 綠色；否則 → 藍色）
  function cellStyle(shift: string|undefined, confirmed: boolean|undefined, saving: boolean, nurseUid?: string, updatedBy?: string, attrConflict?: boolean): { cls: string; style: React.CSSProperties } {
    let cls = "ap-cell";
    let style: React.CSSProperties = {};
    if (saving) { cls += " is-saving"; }
    else if (!shift) { cls += " is-empty"; }
    else if (attrConflict) {
      // 屬性衝突：黃色底色警告
      style = confirmed
        ? { background:"#854d0e", borderColor:"#713f12", color:"#fff" }
        : { background:"#fef9c3", borderColor:"#eab308", color:"#713f12" };
    } else {
      const isNurseFilled = !!updatedBy && !!nurseUid && updatedBy === nurseUid;
      if (isNurseFilled) {
        style = confirmed
          ? { background:"#166534", borderColor:"#14532d", color:"#fff" }
          : { background:"#dcfce7", borderColor:"#16a34a", color: shiftColor(shift, allOffShifts) };
      } else {
        style = confirmed
          ? { background:"#1e40af", borderColor:"#1e3a8a", color:"#fff" }
          : { background:"#dbeafe", borderColor:"#3b82f6", color: shiftColor(shift, allOffShifts) };
      }
    }
    return { cls, style };
  }

  // 每個 tab 一個 inline SVG icon(16px,outline style);顏色跟字體顏色連動(stroke:currentColor)
  const ICON = {
    edit:  <path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>,
    cal:   <><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></>,
    rules: <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></>,
    list:  <><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></>,
    spark: <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3zM5 3v4M3 5h4M19 17v4M17 19h4"/>,
    users: <><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></>,
    tag:   <><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></>,
    log:   <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></>,
  } as const;
  const TABS: { key: Tab; label: string; icon: React.ReactNode }[] = [
    { key:"schedule",       label:"手動填寫", icon: ICON.edit },
    { key:"cycle",          label:"排班週期", icon: ICON.cal },
    { key:"rules",          label:"排班規則", icon: ICON.rules },
    { key:"rules_overview", label:"規則總覽", icon: ICON.list },
    { key:"generate",       label:"一鍵生成", icon: ICON.spark },
    { key:"users",          label:"帳號管理", icon: ICON.users },
    { key:"shifts_cfg",     label:"班別設定", icon: ICON.tag },
    { key:"logs",           label:"操作紀錄", icon: ICON.log },
  ];

  return (
    <div className="ap-root">
      <style>{`
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        html, body { background: #f1f5f9 !important; color-scheme: light !important; }
        html { overflow-x: hidden; }
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft JhengHei", sans-serif; color: #111827; font-size: 14px; }

        /* Navbar */
        .ap-nav {
          position: sticky; top: 0; z-index: 200;
          height: 52px; background: #1e3a5f; color: #fff;
          display: flex; align-items: center; justify-content: space-between;
          padding: 0 20px; gap: 10px;
          box-shadow: 0 2px 8px rgba(0,0,0,.2);
        }
        .ap-nav-l { display: flex; align-items: center; gap: 10px; }
        .ap-nav-r { display: flex; align-items: center; gap: 8px; }

        /* Tab bar — Pill 風格:淡藍 active 底、淡灰 hover、Tabler-style icon */
        .ap-tabs {
          position: sticky; top: 52px; z-index: 100;
          background: #fff; border-bottom: 1px solid #e5e7eb;
          display: flex; flex-wrap: wrap; gap: 4px;
          padding: 6px 8px;
          box-shadow: 0 1px 3px rgba(0,0,0,.06);
        }
        .ap-tab {
          display: inline-flex; align-items: center; gap: 6px;
          padding: 8px 12px; border: none; background: transparent; cursor: pointer;
          font-family: inherit; font-size: 13px; font-weight: 400; white-space: nowrap;
          border-radius: 8px; color: #6b7280;
          transition: background .15s, color .15s;
        }
        .ap-tab:hover:not(.active) { background: #f3f4f6; color: #374151; }
        .ap-tab.active { background: #e6f1fb; color: #0c447c; font-weight: 500; }

        /* Layout */
        .ap-root { max-width: 100vw; box-sizing: border-box; }
        .ap-body { max-width: 1400px; margin: 0 auto; padding: 20px 16px 80px; box-sizing: border-box; width: 100%; }
        .card { background: #fff; border-radius: 12px; border: 1px solid #e5e7eb; box-sizing: border-box; width: 100%; overflow: hidden; }
        .card-head { padding: 16px 20px 12px; border-bottom: 1px solid #f3f4f6; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; }
        .card-body { padding: 20px; box-sizing: border-box; }

        /* Buttons */
        .btn { border: none; border-radius: 8px; font-family: inherit; cursor: pointer; font-size: 13px; font-weight: 600; padding: 8px 16px; transition: opacity .15s, background .15s; white-space: nowrap; }
        .btn:disabled { opacity: .4; cursor: not-allowed; }
        .btn-primary { background: #2563eb; color: #fff; }
        .btn-primary:hover:not(:disabled) { background: #1d4ed8; }
        .btn-green  { background: #16a34a; color: #fff; }
        .btn-green:hover:not(:disabled) { background: #15803d; }
        .btn-gray   { background: #f3f4f6; color: #374151; }
        .btn-gray:hover:not(:disabled) { background: #e5e7eb; }
        .btn-red    { background: #dc2626; color: #fff; }
        .btn-red:hover:not(:disabled) { background: #b91c1c; }
        .btn-ghost  { background: rgba(255,255,255,.15); color: #fff; border: 1px solid rgba(255,255,255,.25); }
        .btn-ghost:hover { background: rgba(255,255,255,.25); }
        .btn-sm { padding: 5px 10px; font-size: 12px; border-radius: 6px; }
        .btn-outline { background: transparent; border: 1.5px solid #d1d5db; color: #374151; }
        .btn-outline:hover { background: #f3f4f6; }

        /* Forms */
        .fl { display: flex; flex-direction: column; gap: 14px; }
        .frow { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
        .frow3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 14px; }
        .flabel { display: block; font-size: 12px; font-weight: 600; color: #6b7280; margin-bottom: 5px; }
        .finput {
          width: 100%; max-width: 100%; padding: 9px 12px;
          border: 1.5px solid #d1d5db; border-radius: 8px;
          font-size: 14px; font-family: inherit; color: #111827;
          background: #fff; outline: none; color-scheme: light; -webkit-appearance: none;
          box-sizing: border-box;
        }
        .finput:focus { border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37,99,235,.1); }
        .finput-sm { padding: 6px 9px; font-size: 13px; }
        select.finput { cursor: pointer; }
        /* 日期/時間欄位：選項 5「完全無 icon」— appearance:none 徹底移除 iOS shadow DOM，
           同時解決 iOS 超框 + date/time 高度不一致問題；tap 仍會開 iOS 原生日曆/時鐘選單（type 決定的） */
        input[type="date"].finput, input[type="time"].finput {
          -webkit-appearance: none; appearance: none;
          min-width: 0; width: 100%;
          height: 40px;
          padding: 0 12px;
          box-sizing: border-box;
        }
        input[type="date"].finput::-webkit-calendar-picker-indicator,
        input[type="time"].finput::-webkit-calendar-picker-indicator { display: none; -webkit-appearance: none; }
        input[type="date"].finput::-webkit-inner-spin-button,
        input[type="time"].finput::-webkit-inner-spin-button { display: none; -webkit-appearance: none; }
        /* 佔位提示（空值時）文字對齊左邊 */
        input[type="date"].finput, input[type="time"].finput { text-align: left; }
        /* 填表截止日時間欄:桌面 140px(留時鐘 icon 空間)、手機 100px(避免佔太寬) */
        .deadline-time-input { width: 140px !important; flex: 0 0 140px !important; }
        @media (max-width: 768px) {
          .deadline-time-input { width: 100px !important; flex: 0 0 100px !important; }
        }
        .fcheck { display: flex; align-items: center; gap: 8px; }
        .fcheck input[type=checkbox] { width: 16px; height: 16px; cursor: pointer; accent-color: #2563eb; }

        /* Table */
        .tbl { border-collapse: collapse; width: 100%; }
        .tbl th, .tbl td { border: 1px solid #f0f0f0; }
        .tbl th { background: #f8fafc; padding: 9px 10px; font-size: 12px; font-weight: 700; color: #6b7280; text-align: left; white-space: nowrap; }
        .tbl td { padding: 10px; vertical-align: middle; font-size: 13px; }
        .tbl tr:hover td { background: #f8fafc; }

        /* 班表格子 */
        .ap-cell {
          display: inline-flex; align-items: center; justify-content: center;
          width: 36px; height: 30px; border-radius: 6px;
          font-size: 12px; font-weight: 700; cursor: pointer;
          border: 1.5px solid transparent;
          transition: background .1s, opacity .15s;
          user-select: none;
        }
        .ap-cell:hover { filter: brightness(.9); }
        .ap-cell.is-saving { opacity: .3; pointer-events: none; }
        .ap-cell.is-empty { color: #d1d5db; font-size: 17px; font-weight: 300; }
        .ap-cell.is-empty:hover { background: #f0f7ff; color: #6b7280; border-color: #bfdbfe; filter: none; }
        .ap-cell.is-ctrl-sel  { outline: 2px solid #7c3aed; background: #ede9fe !important; filter: none; }
        .ap-cell.is-shift-sel { outline: 2px solid #2563eb; background: #dbeafe !important; color: #1e3a8a !important; filter: none; }
        .ap-cell.is-drag-fill  { outline: 2.5px solid #2563eb; outline-offset: 1px; background: #dbeafe !important; color: #1e40af !important; filter: none; }
        .ap-cell.is-swipe-sel  { outline: 2.5px solid #0891b2; outline-offset: 1px; background: #cffafe !important; color: #164e63 !important; filter: none; }
        .ap-cell.is-anchor    { outline: 2px solid #2563eb; outline-offset: 1px; filter: none; }

        /* 固定左欄 + 固定表頭列 */
        .sticky-name {
          position: sticky; left: 0; z-index: 2;
          background: #fff;
          white-space: nowrap;
          width: 70px; min-width: 70px;
        }
        .sticky-name-head {
          background: #f8fafc !important;
          position: sticky; left: 0; z-index: 5;
          padding: 8px 10px !important;
          font-size: 13px; font-weight: 700; color: #6b7280;
        }
        /* 班屬欄 */
        .sticky-attr {
          position: sticky; left: 70px; z-index: 2;
          background: #fff; border-right: 2px solid #e2e8f0 !important;
          white-space: nowrap; text-align: center;
          width: 34px; min-width: 34px;
          font-size: 10px; font-weight: 600; color: #9ca3af;
          padding: 4px 2px;
        }
        .sticky-attr-head {
          background: #f8fafc !important;
          position: sticky; left: 70px; z-index: 5;
          border-right: 2px solid #e2e8f0 !important;
          text-align: center !important; font-size: 11px; font-weight: 700; color: #6b7280;
          padding: 8px 4px; width: 34px; min-width: 34px;
        }
        .ap-th-day {
          padding: 6px 2px; text-align: center !important; font-size: 11px; font-weight: 700;
          color: #374151; background: #f8fafc; min-width: 42px; width: 42px;
        }
        .ap-th-day.we { color: #dc2626; background: #fef2f2; }
        .ap-td-shift { text-align: center; padding: 3px 2px; }
        .ap-td-shift.we { background: #fef9f9; }

        /* Badge */
        .badge { display: inline-block; padding: 2px 9px; border-radius: 99px; font-size: 11px; font-weight: 700; }
        .badge-nurse { background: #eff6ff; color: #1d4ed8; }
        .badge-dual  { background: #fef3c7; color: #92400e; }
        .badge-admin { background: #dcfce7; color: #15803d; }
        .badge-super { background: #f3e8ff; color: #7c3aed; }
        .badge-leader  { background: #fef9c3; color: #854d0e; }
        .badge-second  { background: #e0f2fe; color: #0369a1; }
        .badge-member  { background: #f3f4f6; color: #6b7280; }

        /* Drag rows */
        .drag-row { cursor: grab; }
        .drag-row.drag-over { background: #eff6ff !important; outline: 2px dashed #2563eb; }

        /* 班別設定編輯列 */
        .shift-edit-row { display: flex; align-items: center; gap: 8px; padding: 5px 0; border-bottom: 1px solid #f3f4f6; }

        /* iOS 風格拖曳把手 */
        .drag-handle {
          color: #d1d5db; font-size: 17px; line-height: 1;
          cursor: grab; flex-shrink: 0;
          padding: 6px 4px;
          user-select: none; -webkit-user-select: none;
          -webkit-touch-callout: none; touch-action: none;
        }
        .drag-handle:active { cursor: grabbing; color: #9ca3af; }

        /* 拖曳中的項目 */
        .drag-item {
          transition: transform 0.15s ease, box-shadow 0.15s ease;
          position: relative; z-index: 1;
        }
        .drag-item.is-dragging {
          transform: scale(1.02);
          box-shadow: 0 8px 24px rgba(0,0,0,.15);
          z-index: 10; background: #fff !important;
          border-radius: 10px;
        }
        .drag-item.is-drag-over {
          transform: translateY(-4px);
        }

        /* 橫向模式縮小格子
         * 註:width/min-width 不加 !important —— 讓浮動表頭的 React inline style 能自然蓋過,
         *   避免 iOS Safari 的 !important vs inline-style race 造成浮動欄位對不齊本體。
         *   mobile media 寫在 desktop 之後,specificity 相同下後者贏,不需 !important。
         *   font-size/padding/height 等不影響欄位對齊,保留 !important。 */
        @media (max-width: 480px) {
          .sticky-name, .sticky-name-head { width: 56px; min-width: 56px; font-size: 11px !important; padding: 6px 7px !important; }
          .sticky-attr, .sticky-attr-head { width: 28px; min-width: 28px; font-size: 9px !important; }
          .ap-th-day { width: 34px; min-width: 34px; }
          .ap-cell { width: 28px; height: 26px !important; font-size: 11px !important; }
        }
        @media (orientation: landscape) and (max-width: 1024px) {
          .ap-cell { width: 26px; height: 24px !important; font-size: 10px !important; }
          .ap-th-day { min-width: 30px; width: 30px; font-size: 9px !important; padding: 4px 1px !important; }
          .ap-td-shift { padding: 1px !important; }
          .sticky-name, .sticky-name-head { font-size: 12px !important; min-width: 50px; max-width: 50px; width: 50px; }
          .sticky-attr, .sticky-attr-head { width: 26px; min-width: 26px; font-size: 9px !important; }
        }

        /* Toast */
        .ap-toast {
          position: fixed; bottom: 34px; left: 50%; transform: translateX(-50%);
          padding: 11px 26px; border-radius: 12px; font-size: 16px; font-weight: 500;
          z-index: 10000; pointer-events: none; white-space: nowrap; letter-spacing: .3px;
          box-shadow: 0 5px 18px rgba(0,0,0,.2);
          animation: toast-up .18s ease;
        }
        .ap-toast.ok  { background: #15803d; color: #fff; }
        .ap-toast.err { background: #dc2626; color: #fff; }
        @keyframes toast-up { from { opacity:0; transform: translateX(-50%) translateY(10px); } }
        @keyframes sk-shimmer { 0% { background-position: -400px 0; } 100% { background-position: 400px 0; } }
        @keyframes sk-spin { to { transform: rotate(360deg); } }
        @keyframes sk-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
        .sk-line { background: linear-gradient(90deg, #f1f5f9 0%, #e2e8f0 50%, #f1f5f9 100%); background-size: 800px 100%; animation: sk-shimmer 1.6s infinite linear; border-radius: 6px; }
        .sk-spin { width: 14px; height: 14px; border: 2px solid #e2e8f0; border-top-color: #185fa5; border-radius: 50%; animation: sk-spin 0.8s linear infinite; }
        .sk-dot { width: 8px; height: 8px; border-radius: 50%; background: #cbd5e1; animation: sk-pulse 1.5s ease-in-out infinite; }
        @media (min-width: 768px) {
          .ap-toast { font-size: 18px; font-weight: 600; }
        }

        /* 設定頁區塊 */
        .setting-section { background: #f8fafc; border-radius: 10px; padding: 16px 18px; border: 1px solid #e5e7eb; }
        .setting-title { font-size: 13px; font-weight: 700; color: #374151; margin-bottom: 14px; display: flex; align-items: center; gap: 6px; }

        /* 手機專屬：桌面才顯示的贅字 */
        .ap-desktop-only { display: inline; }
        /* 手動填寫班表週期標題基本尺寸（桌面顯示大） */
        .ap-cycle-title { font-size: 18px; }

        @media (max-width: 640px) {
          .frow  { grid-template-columns: minmax(0, 1fr); }
          .frow3 { grid-template-columns: minmax(0, 1fr); }
          .ap-body { padding: 12px 10px 80px; }
          .card-body { padding: 14px; }
          /* 手動填寫班表：週期標題縮字避免換行；桌面才顯示的字隱藏；按鈕縮 padding 塞同一行 */
          .ap-cycle-title { font-size: 16px; }
          .ap-desktop-only { display: none; }
          .card-head .btn { padding: 8px 10px; font-size: 12px; }
          /* 手機 card-head 縮左右 padding 讓字往邊界靠 */
          .card-head { padding: 12px 12px 10px; }
        }
      `}</style>

      {/* ── Navbar */}
      <nav className="ap-nav">
        <div className="ap-nav-l">
          <span style={{ fontSize:16, fontWeight:800, letterSpacing:-.3 }}>護理排班後台</span>
          <span style={{ fontSize:12, opacity:.7 }}>｜{user.name}</span>
        </div>
        <div className="ap-nav-r">
          {isDual && (
            <button className="btn btn-ghost btn-sm" onClick={() => { window.location.href = "/nurse"; }}>護理師介面</button>
          )}
          <button className="btn btn-ghost btn-sm" onClick={() => { window.location.href = "/home"; }}>回首頁</button>
          <button className="btn btn-ghost btn-sm" onClick={() => { clearAuth(); window.location.href = "/login"; }}>登出</button>
        </div>
      </nav>

      {/* ── Tab bar */}
      <div className="ap-tabs" ref={apTabsRef}>
        {TABS.map(t => (
          <button key={t.key} className={`ap-tab${tab===t.key?" active":""}`} onClick={() => {
              if (t.key !== "users" && tab === "users" && userDirty.size > 0) {
                setPendingTab(t.key);
              } else {
                setTab(t.key);
              }
            }}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="ap-body">

        {/* ══════════════════════════════════
            Tab: 手動填寫班表
        ══════════════════════════════════ */}
        {tab === "schedule" && (
          <div className="card">
            <div className="card-head">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize:16, fontWeight:700 }}>手動填寫班表</div>
                {cycleIsSet ? (
                  <>
                    <div style={{ marginTop:2 }}>
                      <span className="ap-cycle-title" style={{ color:"#000", fontWeight:600, whiteSpace:"nowrap" }}>{cycleTitleLabel}</span>
                    </div>
                    <div style={{ marginTop:2, fontSize:12, color:"#d1d5db" }}>灰色欄為上週參考，護理師不可見</div>
                  </>
                ) : !rulesFetched ? (
                  <div style={{ marginTop:2 }}>
                    <span style={{ fontSize:12, color:"#9ca3af" }}>載入中…</span>
                  </div>
                ) : (
                  <div style={{ marginTop:2 }}>
                    <span style={{ fontSize:12, color:"#9ca3af" }}>點格子選擇班別，填完後「確認送出」</span>
                  </div>
                )}
              </div>
              <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"nowrap" }}>
                {!cycleIsSet && (
                  <input type="month" value={ym} onChange={e => setYm(e.target.value)} className="finput" style={{ width:150 }} />
                )}
                <div style={{ position:"relative" }}>
                  <button
                    className="btn btn-gray"
                    disabled={reverting}
                    onClick={() => setRevertMenuOpen(v => !v)}>
                    清除 ▾
                  </button>
                  {revertMenuOpen && (
                    <>
                    <div onClick={() => setRevertMenuOpen(false)}
                      style={{ position:"fixed", inset:0, zIndex:19 }} />
                    <div style={{
                      position:"absolute", top:"100%", left:0, marginTop:4, zIndex:20,
                      background:"#fff", border:"1px solid #e5e7eb", borderRadius:8,
                      boxShadow:"0 4px 16px rgba(0,0,0,.12)", minWidth:280, overflow:"hidden",
                    }}>
                      <button className="btn-menu-item" onClick={() => { setRevertMenuOpen(false); setRevertConfirm("clearUnconfirmed"); }}
                        style={{ display:"block", width:"100%", textAlign:"left", padding:"10px 14px", border:"none", background:"none", cursor:"pointer", fontSize:13 }}>
                        1. 清除此預班週期內未確認內容<br/>
                        <span style={{ fontSize:11, color:"#9ca3af" }}>只留下人員填寫已確認內容</span>
                      </button>
                      <button className="btn-menu-item" onClick={() => { setRevertMenuOpen(false); setRevertConfirm("clearCycle"); }}
                        style={{ display:"block", width:"100%", textAlign:"left", padding:"10px 14px", border:"none", borderTop:"1px solid #f3f4f6", background:"none", cursor:"pointer", fontSize:13 }}>
                        2. 清除此預班週期內所有內容<br/>
                        <span style={{ fontSize:11, color:"#9ca3af" }}>含已確認、未確認、CP-SAT 生成</span>
                      </button>
                      <button className="btn-menu-item" onClick={() => { setRevertMenuOpen(false); setRevertConfirm("clearGenerated"); }}
                        style={{ display:"block", width:"100%", textAlign:"left", padding:"10px 14px", border:"none", borderTop:"1px solid #f3f4f6", background:"none", cursor:"pointer", fontSize:13 }}>
                        3. 清除此預班週期 CP-SAT 生成內容<br/>
                        <span style={{ fontSize:11, color:"#9ca3af" }}>只留下人員填寫(含已確認、未確認)</span>
                      </button>
                      <button className="btn-menu-item" onClick={() => { setRevertMenuOpen(false); setRevertConfirm("purgeOld"); }}
                        style={{ display:"block", width:"100%", textAlign:"left", padding:"10px 14px", border:"none", borderTop:"1px solid #f3f4f6", background:"none", cursor:"pointer", fontSize:13, color:"#dc2626" }}>
                        4. 清除往前 15 個月以外的所有班表<br/>
                        <span style={{ fontSize:11, color:"#f87171" }}>不可復原，釋放資料庫空間</span>
                      </button>
                    </div>
                    </>
                  )}
                </div>
                <button className="btn btn-green" onClick={confirmAll} disabled={confirmingAll}>
                  {confirmingAll ? "確認中…" : (
                    <>確認送出（{schedule.filter(r=>!r.confirmed&&r.shift).length}<span className="ap-desktop-only"> 格待確認</span>）</>
                  )}
                </button>
              </div>
            </div>

            {/* 統計 */}
            <div style={{ padding:"10px 20px", display:"flex", flexWrap:"wrap", gap:"8px 18px", alignItems:"center", borderBottom:"1px solid #f3f4f6", fontSize:13 }}>
              {(() => {
                const trainees = nurseUsers.filter(u => u.is_trainee).length;
                const clinical = nurseUsers.length - trainees;
                return (
                  <span style={{ color:"#9ca3af", fontWeight:400 }}>
                    共 {nurseUsers.length} 人{trainees > 0 && (
                      <span style={{ marginLeft:6, fontSize:12 }}>（臨床 {clinical}、新人 {trainees}）</span>
                    )}
                  </span>
                );
              })()}
              <span style={{ marginLeft:"auto", fontSize:12, color:"#6b7280" }}>
                已確認 {schedule.filter(r=>cycleDays.includes(r.date)&&r.confirmed&&r.shift).length} 格 ／
                待確認 {schedule.filter(r=>cycleDays.includes(r.date)&&!r.confirmed&&r.shift).length} 格
              </span>
            </div>

            {/* 回復結果提示 */}
            {revertResult && (
              <div style={{
                margin:"8px 20px 0", padding:"8px 14px", borderRadius:8, fontSize:13, fontWeight:600,
                background: revertResult.startsWith("✗") ? "#fef2f2" : "#dcfce7",
                color:      revertResult.startsWith("✗") ? "#dc2626" : "#15803d",
                border:     `1px solid ${revertResult.startsWith("✗") ? "#fecaca" : "#bbf7d0"}`,
              }}>{revertResult}</div>
            )}

            {/* 批次填入工具列:多選(點=toggle、拖曳=加選)+ 已選數量 + 填入按鈕 */}
            <div style={{ display:"flex", flexWrap:"wrap", alignItems:"center", gap:6, padding:"6px 10px", background:"#f8fafc", borderTop:"1px solid #f3f4f6", borderBottom:"1px solid #f3f4f6" }}>
              <button
                onClick={() => { setMultiSelectMode(m => !m); if (!multiSelectMode) setCtrlSelected(new Set()); }}
                style={{ padding:"4px 10px", borderRadius:6, border:"1px solid", cursor:"pointer", fontSize:12, fontWeight:600,
                  background: multiSelectMode ? "#3b82f6" : "#fff",
                  color: multiSelectMode ? "#fff" : "#374151",
                  borderColor: multiSelectMode ? "#3b82f6" : "#e5e7eb" }}>
                ☑ 多選{multiSelectMode ? "(開,點=選、拖=加)" : ""}
              </button>
              <button
                onClick={() => setPrevCycleMode(m => !m)}
                title="開啟後,點護理師「班屬」格會彈窗編輯上週期 D/E/N 計數,供 H7 雙週期硬上限使用。session-only,重整頁面自動關"
                style={{ padding:"4px 10px", borderRadius:6, border:"1px solid", cursor:"pointer", fontSize:12, fontWeight:600,
                  background: prevCycleMode ? "#3b82f6" : "#f3f4f6",
                  color: prevCycleMode ? "#fff" : "#6b7280",
                  borderColor: prevCycleMode ? "#3b82f6" : "#d1d5db" }}>
                上週期{prevCycleMode ? "(點班屬編輯)" : ""}
              </button>
              <button
                onClick={() => {
                  if (!cycleIsSet) { showToast("✗ 請先設定排班週期", false); return; }
                  // 打開時把現有限制複製進 draft;若沒有則給一列空白
                  const base = shiftRestrictions.length > 0
                    ? shiftRestrictions.map(r => ({ ...r, allowed_shifts: [...r.allowed_shifts] }))
                    : [{ nurse_uid: "", start_date: cycle.start_date, end_date: cycle.end_date, allowed_shifts: [] }];
                  setRestrictDraft(base);
                  setRestrictModalOpen(true);
                }}
                title="指定某護理師某段日期若排上班「只能」是哪個班別(例:莉莉 12/14-1/3 只能 D 帶新人)。solver 照常決定哪天上班,但只能排該班別。"
                style={{ padding:"4px 10px", borderRadius:6, border:"1px solid", cursor:"pointer", fontSize:12, fontWeight:600,
                  background: shiftRestrictions.length > 0 ? "#7c3aed" : "#fff",
                  color: shiftRestrictions.length > 0 ? "#fff" : "#7c3aed",
                  borderColor:"#c4b5fd" }}>
                班別限制{shiftRestrictions.length > 0 ? `(${shiftRestrictions.length})` : ""}
              </button>
              <button
                onClick={() => {
                  if (!cycleIsSet) { showToast("✗ 請先設定排班週期", false); return; }
                  const base = forbiddenPairs.length > 0
                    ? forbiddenPairs.map(p => ({ a_uid: p.a_uid, b_uid: p.b_uid, mode: "same_shift" as const }))
                    : [{ a_uid: "", b_uid: "", mode: "same_shift" as const }];
                  setPairDraft(base);
                  setPairModalOpen(true);
                }}
                title="禁止 A 和 B 同一天同一班(整週期生效)。不同班可以。"
                style={{ padding:"4px 10px", borderRadius:6, border:"1px solid", cursor:"pointer", fontSize:12, fontWeight:600,
                  background: forbiddenPairs.length > 0 ? "#dc2626" : "#fff",
                  color: forbiddenPairs.length > 0 ? "#fff" : "#dc2626",
                  borderColor:"#fca5a5" }}>
                王不見王{forbiddenPairs.length > 0 ? `(${forbiddenPairs.length})` : ""}
              </button>
              <button
                onClick={() => {
                  if (!cycleIsSet) { showToast("✗ 請先設定排班週期", false); return; }
                  const base = forbiddenDatePairs.length > 0
                    ? forbiddenDatePairs.map(p => ({ ...p }))
                    : [{ dates_a: [], dates_b: [], nurse_uids: [], label: "" }];
                  setDatePairDraft(base);
                  setDatePairModalOpen(true);
                }}
                title="日期互斥:兩組日期 A/B 的 OFF 總和 ≤ 兩組相加/2(例:12/24+25 vs 12/31+1/1,總 OFF ≤ 2)。全體或指定護理師。"
                style={{ padding:"4px 10px", borderRadius:6, border:"1px solid", cursor:"pointer", fontSize:12, fontWeight:600,
                  background: forbiddenDatePairs.length > 0 ? "#b45309" : "#fff",
                  color: forbiddenDatePairs.length > 0 ? "#fff" : "#b45309",
                  borderColor:"#fcd34d" }}>
                日期互斥{forbiddenDatePairs.length > 0 ? `(${forbiddenDatePairs.length})` : ""}
              </button>
              {ctrlSelected.size > 0 && (
                <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                  <span style={{ fontSize:12, color:"#374151", fontWeight:600 }}>已選 {ctrlSelected.size} 格</span>
                  <button onClick={() => {
                    const cells = [...ctrlSelected].map(k => { const idx = k.indexOf("_"); return { uid: k.slice(0, idx), date: k.slice(idx+1) }; });
                    setBatchFillPopup({ cells });
                  }}
                    style={{ padding:"3px 10px", borderRadius:5, background:"#16a34a", color:"#fff", border:"none", cursor:"pointer", fontSize:12, fontWeight:600 }}>
                    填入 ▾
                  </button>
                  <button onClick={async () => {
                    const cells = [...ctrlSelected].map(k => { const idx = k.indexOf("_"); return { uid: k.slice(0, idx), date: k.slice(idx+1) }; });
                    if (!window.confirm(`確定要清空 ${cells.length} 格班別?(含已確認的格子)`)) return;
                    const updates = cells.map(c => ({ nurse_uid: c.uid, date: c.date, shift: null }));
                    setSchedule(prev => {
                      const map = new Map(prev.map(r => [`${r.nurse_uid}_${r.date}`, r]));
                      for (const c of cells) {
                        const k = `${c.uid}_${c.date}`;
                        const old = map.get(k);
                        map.set(k, {
                          ...(old || { nurse_uid: c.uid, date: c.date, confirmed: false } as any),
                          shift: null,
                          confirmed: false,
                        });
                      }
                      return Array.from(map.values());
                    });
                    setCtrlSelected(new Set());
                    showToast(`✓ 已清空 ${cells.length} 格班別`);
                    api.post("/schedule/shifts/batch", updates).catch((err: any) => {
                      showToast(`✗ ${err.response?.data?.detail ?? err.message}`, false);
                      fetchSchedule();
                    });
                  }}
                    title="把目前框選的格子(不管跨幾位護理師/幾天)班別全部清成空白。已確認的也會一併清掉。"
                    style={{ padding:"3px 10px", borderRadius:5, background:"#fff", color:"#dc2626", border:"1px solid #fca5a5", cursor:"pointer", fontSize:12, fontWeight:600 }}>
                    🗑 清空班別
                  </button>
                  <button onClick={() => setCtrlSelected(new Set())}
                    title="只清掉目前的框選,不動班別內容"
                    style={{ padding:"3px 8px", borderRadius:5, background:"#fff", color:"#6b7280", border:"1px solid #e5e7eb", cursor:"pointer", fontSize:11 }}>
                    清除選取
                  </button>
                </div>
              )}
            </div>

            {/* 浮動日期表頭（表頭捲過頁籤列後固定，對齊表格容器左緣） */}
            {apShowStickyHdr && apColWidths.length >= 2 && apStickyBox.width > 0 && (
              <div style={{
                position:"fixed", top:apStickyBox.top, left:apStickyBox.left, width:apStickyBox.width,
                zIndex:90, background:"#fff", boxShadow:"0 2px 6px rgba(0,0,0,.10)", overflow:"hidden",
              }}>
                <div ref={apStickyScrollRef} style={{ overflowX:"auto", scrollbarWidth:"none" }}>
                  <table className="tbl" style={{ tableLayout:"fixed", width:apColWidths.reduce((a,b)=>a+b,0) }}>
                    <tbody>
                      <tr ref={apStickyTheadRef}>
                        {apColWidths.map((w, i) => {
                          if (i === 0) return <th key={i} className="sticky-name sticky-name-head" style={{ width:w, minWidth:w }}>姓名</th>;
                          if (i === 1) return <th key={i} className="sticky-attr-head" style={{ width:w, minWidth:w, left: apColWidths[0] || 70 }}>班屬</th>;
                          const d = allDays[i-2];
                          if (!d) return <th key={i} style={{ width:w }} />;
                          const isRef = refDays.includes(d);
                          const dow = dayjs(d).day();
                          const isWe = dow===0||dow===6;
                          return (
                            <th key={i} className={`ap-th-day${isWe?" we":""}`}
                              style={{ width:w, minWidth:w, background: isRef ? "#f8fafc" : undefined,
                                       color: isRef ? "#c4c4c4" : (isWe ? "#dc2626" : undefined) }}>
                              <div style={{ fontSize:9, opacity:.6, color: isRef?"#d1d5db":undefined }}>{String(dayjs(d).month()+1).padStart(2,"0")}</div>
                              <div style={{ color: isRef?"#d1d5db":undefined }}>{dayjs(d).date()}</div>
                              <div style={{ fontSize:9, opacity:.7 }}>{DOW_ZH[dow].replace("週","")}</div>
                            </th>
                          );
                        })}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 表格 */}
            <div ref={tableWrapRef} style={{ overflowX:"auto", WebkitOverflowScrolling:"touch", userSelect:"none", WebkitUserSelect:"none" as any }}>
              <table className="tbl">
                <thead>
                  {/* 分段標題列（只在有週期時顯示） */}
                  {cycleIsSet && refDays.length > 0 && (
                    <tr>
                      <th className="sticky-name sticky-name-head" style={{ minWidth:70, width:70 }} />
                      <th className="sticky-attr-head" style={{ left: apColWidths[0] || 70 }} />
                      <th colSpan={refDays.length} style={{
                        textAlign:"center", fontSize:11, fontWeight:700, padding:"4px 6px",
                        background:"#f3f4f6", color:"#9ca3af", borderBottom:"none",
                        position:"sticky", top:0, zIndex:2,
                      }}>上週參考（管理員填寫，護理師不可見）</th>
                      <th colSpan={cycleDays.length} style={{
                        textAlign:"center", fontSize:11, fontWeight:700, padding:"4px 6px",
                        background:"#eff6ff", color:"#1d4ed8", borderBottom:"none",
                        position:"sticky", top:0, zIndex:2,
                      }}>本次排班週期（{cycle.start_date} ～ {cycle.end_date}）</th>
                    </tr>
                  )}
                  <tr ref={apTheadRowRef}>
                    <th className="sticky-name sticky-name-head" style={{ minWidth:70, width:70 }}>姓名</th>
                    <th className="sticky-attr-head" style={{ left: apColWidths[0] || 70 }}>班屬</th>
                    {allDays.map(d => {
                      const isRef = refDays.includes(d);
                      const dow = dayjs(d).day();
                      const isWe = dow===0||dow===6;
                      return (
                        <th key={d} className={`ap-th-day${isWe?" we":""}`}
                          style={{ background: isRef ? "#f8fafc" : undefined,
                                   color: isRef ? "#c4c4c4" : (isWe ? "#dc2626" : undefined) }}>
                          <div style={{ fontSize:9, opacity:.6, color: isRef?"#d1d5db":undefined }}>{String(dayjs(d).month()+1).padStart(2,"0")}</div>
                          <div style={{ color: isRef?"#d1d5db":undefined }}>{dayjs(d).date()}</div>
                          <div style={{ fontSize:9, opacity:.7 }}>{DOW_ZH[dow].replace("週","")}</div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {nurseUsers.map(u => (
                    <tr key={u.uid}>
                      <td className="sticky-name" style={{ padding:"7px 10px", fontSize:15, fontWeight:700 }}>
                        {u.name}
                        {u.halftime && <span style={{ fontSize:9, color:"#16a34a", fontWeight:700, marginLeft:3 }}>半</span>}
                        {u.is_trainee && <span style={{ fontSize:9, color:"#f97316", fontWeight:700, marginLeft:3 }}>新</span>}
                        {u.admin_staff && <span style={{ fontSize:9, color:"#7c3aed", fontWeight:700, marginLeft:3 }}>行政</span>}
                      </td>
                      <td className="sticky-attr"
                        onClick={prevCycleMode ? () => setPrevCyclePopup({ uid: u.uid, name: u.name || u.uid }) : undefined}
                        style={{
                          left: apColWidths[0] || 70,
                          cursor: prevCycleMode ? "pointer" : undefined,
                          background: prevCycleMode ? "#dbeafe" : undefined,
                        }}>
                        {attrShort(u.attr) || "—"}
                        {prevCycleCounts[u.uid] && (
                          <div style={{ fontSize:9, color:"#1e40af", fontWeight:700, marginTop:1, lineHeight:1 }}>
                            {prevCycleCounts[u.uid].D || 0}/{prevCycleCounts[u.uid].E || 0}/{prevCycleCounts[u.uid].N || 0}
                          </div>
                        )}
                      </td>
                      {allDays.map(d => {
                        const isRef = refDays.includes(d);
                        const isWe  = [0, 6].includes(dayjs(d).day());
                        const row = schedule.find(r => r.nurse_uid===u.uid && r.date===d);
                        const key = `${u.uid}_${d}`;
                        const isCtrlSel   = ctrlSelected.has(key);
                        const isShiftSel  = shiftRange.has(key);
                        const isDragFill  = dragFill?.nurseUid === u.uid && dragFill.dates.has(d);
                        const isSwipeSel  = swipeDates.has(d) && (swipeRef.current?.nurseUid === u.uid || swipePopup?.nurseUid === u.uid);
                        const isAnchor    = shiftAnchor?.nurseUid === u.uid && shiftAnchor.date === d && !shiftRange.size && !ctrlSelected.size;
                        const conflict = !!(row?.shift) && isAttrConflict(row.shift, u.attr);
                        // 離職日之後的格子:灰底「─」,不可編輯
                        const isTerm = !!u.terminated_at && d > u.terminated_at;
                        const { cls: baseCls, style } = cellStyle(row?.shift, row?.confirmed, saving.has(key), u.uid, row?.updated_by, conflict);
                        const cls = baseCls
                          + (isCtrlSel   ? " is-ctrl-sel"   : "")
                          + (isShiftSel  ? " is-shift-sel"  : "")
                          + (isDragFill  ? " is-drag-fill"  : "")
                          + (isSwipeSel  ? " is-swipe-sel"  : "")
                          + (isAnchor    ? " is-anchor"     : "");
                        // isRef 時完整覆蓋 style，避免綠色底色/外框
                        // isTerm (離職後):灰底、不可編輯,最高優先覆蓋
                        const cellAvoid = avoidShifts[u.uid]?.[d] || [];
                        const cellFinalStyle: React.CSSProperties = isTerm
                          ? { background: "#f3f4f6", border: "1.5px solid transparent", color: "#d1d5db", cursor: "not-allowed", fontWeight: 400 }
                          : isRef
                            ? row?.shift
                              ? { background: "transparent", border: "1.5px solid transparent", color: "#000000", fontWeight: 700 }
                              : { background: "transparent", border: "1.5px solid transparent", color: "#555555" }
                            : (!row?.shift && cellAvoid.length)
                              ? { ...style, background: "#f5f3ff", border: "1.5px dashed #a78bfa", color: "#7c3aed", fontWeight: 700, fontSize: 11 }
                              : style;

                        function handleClick(e: React.MouseEvent) {
                          // 離職後格子:完全不可點擊
                          if (isTerm) return;
                          // 剛 touch 完(手機):skip click 避免重複 toggle
                          if (Date.now() - lastTouchTsRef.current < 500) return;
                          // 多選模式:若剛拖曳過,拖曳邏輯已處理,skip click
                          if (multiSelectMode && multiDragRef.current?.started) {
                            multiDragRef.current = null;
                            return;
                          }
                          // Ctrl / Meta 或多選模式:切換選取(跨人 OK)
                          if (e.ctrlKey || e.metaKey || multiSelectMode) {
                            e.preventDefault();
                            setCtrlSelected(prev => {
                              const next = new Set(prev);
                              if (next.has(key)) next.delete(key); else next.add(key);
                              return next;
                            });
                            setShiftRange(new Set()); // 清除 shift range
                            return;
                          }
                          // Shift：設定高亮範圍（放開 Shift 才跳 popup）
                          if (e.shiftKey) {
                            e.preventDefault();
                            const anchor = shiftAnchorRef.current;
                            if (anchor && anchor.nurseUid === u.uid) {
                              const ai = allDays.indexOf(anchor.date);
                              const ti = allDays.indexOf(d);
                              const [from, to] = ai <= ti ? [ai, ti] : [ti, ai];
                              const range = new Set(allDays.slice(from, to + 1).map(dd => `${u.uid}_${dd}`));
                              setShiftRange(range);
                            } else {
                              // 沒有錨點：把此格設為錨點並開始 range
                              setShiftAnchor({ nurseUid: u.uid, date: d, shift: row?.shift ?? "" });
                              setShiftRange(new Set([key]));
                            }
                            setCtrlSelected(new Set()); // 清除 ctrl 選取
                            return;
                          }
                          // 一般點擊：清除批次選取，設錨點，開 popup
                          setCtrlSelected(new Set());
                          setShiftRange(new Set());
                          setShiftAnchor({ nurseUid: u.uid, date: d, shift: row?.shift ?? "" });
                          // 已確認格子先跳警告（須同時有班別，避免殘留空值誤判）
                          if (row?.confirmed && row?.shift) {
                            setConfirmEdit({ nurseUid: u.uid, date: d, nurseName: u.name });
                          } else {
                            setPopup({ date: d, nurseUid: u.uid, nurseName: u.name });
                          }
                        }

                        // 多選模式:拖曳滑鼠加/減選(桌面)
                        function handleMouseDown(e: React.MouseEvent) {
                          if (!multiSelectMode) return;
                          if (e.button !== 0) return;
                          // 起始 cell 已選 → 拖曳走 remove 模式,反之 add 模式
                          const removeMode = ctrlSelected.has(key);
                          multiDragRef.current = { active: true, started: false, removeMode };
                          // 不在 mousedown 時 add/remove,交給 click 或 mouseenter(避免和 click 抵消)
                        }
                        function handleMouseEnter() {
                          if (!multiSelectMode || !multiDragRef.current?.active) return;
                          multiDragRef.current.started = true;
                          const removeMode = multiDragRef.current.removeMode;
                          setCtrlSelected(prev => {
                            const has = prev.has(key);
                            if (removeMode && !has) return prev;
                            if (!removeMode && has) return prev;
                            const next = new Set(prev);
                            if (removeMode) next.delete(key); else next.add(key);
                            return next;
                          });
                        }
                        return (
                          <td key={d} className={`ap-td-shift${isWe && !isRef ? " we" : ""}`} style={{ background: isTerm ? "#f3f4f6" : isRef ? "#fafafa" : undefined }}
                            title={isTerm ? `${u.name} 已於 ${u.terminated_at} 離職` : undefined}>
                            <span
                              className={cls}
                              style={{ ...cellFinalStyle, touchAction: multiSelectMode ? "none" : undefined }}
                              data-nurse-uid={u.uid}
                              data-date={d}
                              data-shift={row?.shift ?? ""}
                              data-avoid={cellAvoid.join(",") || undefined}
                              title={cellAvoid.length ? `不要 ${cellAvoid.join("、")}(一定遵守)` : undefined}
                              onClick={isTerm ? undefined : handleClick}
                              onMouseDown={isTerm ? undefined : handleMouseDown}
                              onMouseEnter={isTerm ? undefined : handleMouseEnter}
                              onTouchStart={isTerm ? undefined : handleCellTouchStart}
                              onTouchMove={isTerm ? undefined : handleCellTouchMove}
                              onTouchEnd={isTerm ? undefined : handleCellTouchEnd}
                            >
                              {isTerm ? "─" : (row?.shift ?? (cellAvoid.length ? `✕${cellAvoid.map(c => c === "OFF" ? "休" : c).join("")}` : "+"))}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  {/* 每日休假統計 */}
                  <tr>
                    <td className="sticky-name" style={{ padding:"5px 10px", fontSize:11, color:"#9ca3af", fontWeight:600, background:"#f8fafc" }}>休假人數</td>
                    <td className="sticky-attr" style={{ background:"#f8fafc", left: apColWidths[0] || 70 }} />
                    {allDays.map(d => {
                      const isRef = refDays.includes(d);
                      return (
                        <td key={d} style={{ textAlign:"center", padding:2, background: isRef?"#f8fafc":"#fafafa" }}>
                          {dailyOff[d] > 0
                            ? <span style={{ fontSize:11, fontWeight:700, color: isRef?"#c4c4c4":"#dc2626" }}>{dailyOff[d]}</span>
                            : <span style={{ color:"#e5e7eb", fontSize:10 }}>─</span>
                          }
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════
            Tab: 帳號管理
        ══════════════════════════════════ */}
        {tab === "users" && (() => {
          // 非超管不顯示、不能操作 superadmin 帳號
          const visibleUsers = isSuperAdmin ? users : users.filter(u => u.role !== "superadmin");
          return (
          <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
            {/* 帳號列表 */}
            <div className="card">
              <div className="card-head">
                <div>
                  <div style={{ fontSize:16, fontWeight:700 }}>帳號管理</div>
                  <label style={{ display:"flex", alignItems:"center", gap:6, marginTop:4, cursor:"pointer" }}>
                    <input type="checkbox" checked={userDragEnabled} onChange={e => setUserDragEnabled(e.target.checked)}
                      style={{ width:14, height:14, accentColor:"#2563eb", cursor:"pointer" }} />
                    <span style={{ fontSize:12, color: userDragEnabled?"#2563eb":"#9ca3af" }}>
                      啟用拖曳排序　☰ 拖曳把手
                    </span>
                  </label>
                </div>
                <div style={{ fontSize:12, color:"#6b7280" }}>共 {visibleUsers.length} 位</div>
              </div>
              <div>
                {visibleUsers.map((u, i) => {
                  const canEditRole = isSuperAdmin || (u.role !== "superadmin" && u.uid !== user.uid);
                  const isDirty     = userDirty.has(u.uid);
                  const isSavingThis = userSaving.has(u.uid);
                  const curAttr     = getUserVal(u, "attr");
                  const curLevel    = getUserVal(u, "level");
                  const curRole     = getUserVal(u, "role");
                  const curHalftime = getUserVal(u, "halftime");
                  const curAdminStaff = getUserVal(u, "admin_staff");
                  const curTrainee  = getUserVal(u, "is_trainee");
                  const curMentor   = getUserVal(u, "mentor_uid") || "";
                  const curNote     = getUserVal(u, "note");
                  // 導師候選：僅 leader 職位、正式排班護理師（排除行政、其他新人、半職、本人）
                  const mentorOptions = nurseUsers.filter(x => x.level === "leader" && !x.admin_staff && !x.is_trainee && !x.halftime && x.uid !== u.uid);

                  const sel: React.CSSProperties = {
                    fontSize: 13, border: "1px solid #d1d5db", borderRadius: 6,
                    padding: "4px 4px", background: "#f9fafb",
                    cursor: "pointer", fontFamily: "inherit", flexShrink: 0,
                  };

                  // 輪班比例小字（個別覆蓋 or 全域預設）
                  const attrRatioBadge = (() => {
                    if (!isRotationAttr(curAttr)) return null;
                    const ov = ratioOverrides.find(o => o.nurse_uid === u.uid);
                    const ratio = ov ? ov.ratio : (() => {
                      if (curAttr === "輪班DE")  return { D: ratioForm.de_d, E: ratioForm.de_e };
                      if (curAttr === "輪班EN")  return { E: ratioForm.en_e, N: ratioForm.en_n };
                      if (curAttr === "輪班DN")  return { D: ratioForm.dn_d, N: ratioForm.dn_n };
                      if (curAttr === "輪班DEN") return { D: ratioForm.den_d, E: ratioForm.den_e, N: ratioForm.den_n };
                      return null;
                    })();
                    if (!ratio) return null;
                    const lbl = Object.entries(ratio).map(([k, v]) => `${k}:${v}`).join(" ");
                    return (
                      <span style={{
                        fontSize: 11, whiteSpace: "nowrap", flexShrink: 0,
                        color: ov ? "#1d4ed8" : "#6b7280",
                        background: ov ? "#eff6ff" : "#f3f4f6",
                        border: `1px solid ${ov ? "#bfdbfe" : "#e5e7eb"}`,
                        borderRadius: 5, padding: "1px 5px",
                      }}>
                        {lbl}{ov ? "（個別）" : "（全域）"}
                      </span>
                    );
                  })();

                  const btnSm: React.CSSProperties = {
                    flexShrink: 0, background: "none", border: "1px solid #d1d5db",
                    borderRadius: 6, padding: "3px 8px", cursor: "pointer", fontSize: 14,
                  };

                  return (
                    <div
                      key={u.uid}
                      ref={el => { userItemRefs.current[i] = el; }}
                      style={{
                        borderBottom: "1px solid #f3f4f6",
                        padding: "10px 11px",
                        background: isDirty ? "#fffbeb" : undefined,
                        position: "relative",
                      }}
                    >
                      {/* ☰ 絕對定位，往左突出，不佔內容空間 */}
                      <span
                        className="drag-handle"
                        style={{
                          position: "absolute", left: -25, top: "50%", transform: "translateY(-50%)",
                          color: userDragEnabled ? "#9ca3af" : "#e5e7eb",
                          cursor: userDragEnabled ? "grab" : "default",
                          fontSize: 15, userSelect: "none", lineHeight: 1,
                        }}
                        onTouchStart={userDragEnabled ? e => { e.preventDefault(); handleUserDragStart(e.touches[0].clientY, i); } : undefined}
                        onMouseDown={userDragEnabled ? e => { e.preventDefault(); handleUserDragStart(e.clientY, i); } : undefined}
                      >☰</span>

                      {/* ── 行 1：姓名 ｜ 帳號 ｜ 角色 */}
                      <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:6 }}>
                        <span style={{ fontWeight:600, fontSize:14, flexShrink:0 }}>{u.name}</span>
                        <code style={{ fontSize:11, background:"#f3f4f6", padding:"1px 5px", borderRadius:4, color:"#9ca3af", flexShrink:0 }}>{u.uid}</code>
                        {canEditRole ? (
                          <select value={curRole} disabled={curAdminStaff}
                            onChange={e => setUserEdit(u.uid, { role: e.target.value })}
                            style={{ ...sel, width: 120, ...(curAdminStaff ? disabledSelStyle : {}) }}>
                            <option value="nurse">護理師</option>
                            <option value="dual">管理員兼護理師</option>
                            <option value="admin">管理員</option>
                            {isSuperAdmin && <option value="superadmin">超級管理員</option>}
                          </select>
                        ) : (
                          <span style={{
                            display:"inline-block", padding:"2px 8px", borderRadius:5, fontSize:12, fontWeight:700, flexShrink:0,
                            background: u.role==="nurse"?"#e0f2fe": u.role==="dual"?"#fef3c7": u.role==="admin"?"#f3f4f6":"#f3e8ff",
                            color:      u.role==="nurse"?"#0369a1": u.role==="dual"?"#92400e": u.role==="admin"?"#374151":"#7e22ce",
                          }}>{ROLE_ABBR[u.role] ?? u.role}</span>
                        )}
                      </div>

                      {/* ── 行 2：層級 ｜ 輪班 ｜ 比例 */}
                      <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:6, flexWrap:"wrap" }}>
                        <select value={curLevel} disabled={curAdminStaff}
                          onChange={e => setUserEdit(u.uid, { level: e.target.value })}
                          style={{ ...sel, width: 80, ...(curAdminStaff ? disabledSelStyle : {}) }}>
                          <option value="leader">leader</option>
                          <option value="second">second</option>
                          <option value="member">member</option>
                        </select>
                        <select value={curAttr} disabled={curAdminStaff}
                          onChange={e => setUserEdit(u.uid, { attr: e.target.value })}
                          style={{ ...sel, width: 80, ...(curAdminStaff ? disabledSelStyle : {}) }}>
                          <option value="固定D">固定D</option>
                          <option value="固定E">固定E</option>
                          <option value="固定N">固定N</option>
                          <option value="輪班DE">輪班DE</option>
                          <option value="輪班EN">輪班EN</option>
                          <option value="輪班DN">輪班DN</option>
                          <option value="輪班DEN">輪班DEN</option>
                        </select>
                        {!curAdminStaff && attrRatioBadge}
                        {/* 升格日:僅 second 顯示;又只在「本次 session 剛改成 second」或「已有升格日」時顯示,
                             避免每次看帳號都有干擾欄位。空=整期生效、有值=該日期前視為 member。
                             過 30 天後 backend GET /users 會自動清空(見 users.py)。 */}
                        {!curAdminStaff && curLevel === "second" && (
                          (getUserVal(u, "level_effective_from") || userEdits[u.uid]?.level === "second")
                        ) && (
                          <label style={{ display:"flex", alignItems:"center", gap:4, fontSize:11, color:"#64748b" }}
                                 title="此日期前視為 member(不算 leader/second),空白=整期生效。例:2/1 才升 second,填 2027-02-01;升格日過 30 天會自動清除">
                            升格日
                            <DatePicker
                              value={getUserVal(u, "level_effective_from") ?? ""}
                              min={cycle.start_date || undefined} max={cycle.end_date || undefined}
                              clearable={false}
                              onChange={v => setUserEdit(u.uid, { level_effective_from: v || "" })}
                              style={{ border:"1px solid #e5e7eb", borderRadius:6, padding:"3px 6px", fontSize:12, fontFamily:"inherit" }} />
                            {getUserVal(u, "level_effective_from") && (
                              <button onClick={() => setUserEdit(u.uid, { level_effective_from: "" })}
                                style={{ background:"none", border:"none", color:"#9ca3af", cursor:"pointer", fontSize:14, padding:"0 2px" }}
                                title="清除日期,恢復整期生效">×</button>
                            )}
                          </label>
                        )}
                      </div>

                      {/* ── 行 3：☐ 半職 ｜ ☐ 行政 ｜ ☐ 新人 [選導師] — 手機 gap 7px、label 內 2px、選導師 100~140px */}
                      <div style={{ display:"flex", alignItems:"center", gap:7, marginBottom:6, flexWrap:"wrap" }}>
                        <label style={{ display:"flex", alignItems:"center", gap:3, fontSize:13, color: curAdminStaff ? "#9ca3af" : "#374151", cursor: curAdminStaff ? "not-allowed" : "pointer", flexShrink:0 }}>
                          <input type="checkbox" checked={curHalftime} disabled={curAdminStaff}
                            onChange={e => setUserEdit(u.uid, { halftime: e.target.checked })}
                            style={{ width:15, height:15, margin:0, cursor: curAdminStaff ? "not-allowed" : "pointer" }} />
                          半職
                        </label>
                        <label style={{ display:"flex", alignItems:"center", gap:3, fontSize:13, color:"#374151", cursor:"pointer", flexShrink:0 }}>
                          <input type="checkbox" checked={curAdminStaff}
                            onChange={e => setUserEdit(u.uid, e.target.checked
                              ? { admin_staff: true, role: "nurse", level: "member", halftime: false, is_trainee: false, mentor_uid: "" }
                              : { admin_staff: false })}
                            style={{ width:15, height:15, margin:0, cursor:"pointer" }} />
                          行政
                        </label>
                        <label style={{ display:"flex", alignItems:"center", gap:3, fontSize:13, color: curAdminStaff ? "#9ca3af" : "#374151", cursor: curAdminStaff ? "not-allowed" : "pointer", flexShrink:0 }}>
                          <input type="checkbox" checked={curTrainee} disabled={curAdminStaff}
                            onChange={e => setUserEdit(u.uid, e.target.checked
                              ? { is_trainee: true, role: "nurse" }
                              : { is_trainee: false, mentor_uid: "" })}
                            style={{ width:15, height:15, margin:0, cursor: curAdminStaff ? "not-allowed" : "pointer" }} />
                          新人
                        </label>
                        {curTrainee && (
                          <select value={curMentor} onChange={e => {
                            const mUid = e.target.value;
                            const mentor = mentorOptions.find(mo => mo.uid === mUid);
                            // 選導師時,新人的輪班屬性自動跟隨導師（確保 CP-SAT 能真的排出跟老師相同的班）
                            setUserEdit(u.uid, mentor
                              ? { mentor_uid: mUid, attr: mentor.attr }
                              : { mentor_uid: mUid });
                          }}
                            style={{ ...sel, maxWidth: 146, flex:"1 1 100px", minWidth:0, WebkitAppearance:"none", appearance:"none", backgroundImage:"none" }} title="導師（新人跟隨此人排班；選定後新人 attr 自動跟隨導師）">
                            <option value="">— 選導師 —</option>
                            {mentorOptions.map(mo => <option key={mo.uid} value={mo.uid}>{mo.name}（{mo.attr}）</option>)}
                          </select>
                        )}
                      </div>

                      {/* ── 行 4：備註 */}
                      <div style={{ marginBottom:6 }}>
                        <input
                          value={curNote}
                          placeholder="備註"
                          onChange={e => setUserEdit(u.uid, { note: e.target.value })}
                          style={{
                            width: "100%", minWidth: 0,
                            fontSize:13, border:"1px solid #d1d5db", borderRadius:6,
                            padding:"5px 10px", background:"#f9fafb", fontFamily:"inherit",
                          }}
                        />
                      </div>

                      {/* ── 行 5：儲存（靠左）｜ 🔑 ｜ 🗑（靠右） */}
                      <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                        <button
                          disabled={!isDirty || isSavingThis}
                          onClick={() => saveUserCard(u)}
                          style={{
                            width: 100, padding:"6px 0", borderRadius:7, border:"none",
                            fontSize:13, fontWeight:600, cursor: isDirty ? "pointer" : "default",
                            background: isDirty ? "#16a34a" : "#d1fae5",
                            color: isDirty ? "#fff" : "#9ca3af",
                          }}
                        >{isSavingThis ? "儲存中…" : "儲存"}</button>
                        <div style={{ marginLeft:"auto", display:"flex", gap:6 }}>
                          <button style={btnSm} title="重設密碼"
                            onClick={() => { setEditUser(u); setEditForm({ name:u.name, role:u.role, level:u.level, attr:u.attr, halftime:u.halftime, admin_staff:u.admin_staff, note:u.note, showEditPwd:true }); }}>🔑</button>
                          {u.uid !== user.uid && (
                            <button style={{ ...btnSm, background:"#fef2f2", border:"1px solid #fecaca", color:"#dc2626" }}
                              onClick={() => setDeleteTarget(u)}>🗑</button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {!visibleUsers.length && (
                  <div style={{ textAlign:"center", padding:32, color:"#9ca3af" }}>尚無帳號</div>
                )}
              </div>
            </div>

            {/* 新增帳號 */}
            <div className="card">
              <div className="card-head"><div style={{ fontSize:15, fontWeight:700 }}>新增帳號</div></div>
              <div className="card-body">
                <div className="fl">
                  <div className="frow">
                    <div>
                      <label className="flabel">姓名</label>
                      <input className="finput" placeholder="護理師姓名" value={newUser.name} onChange={e => setNewUser(p=>({...p,name:e.target.value}))} />
                    </div>
                    <div>
                      <label className="flabel">帳號代號 (UID)</label>
                      <input className="finput" placeholder="如 N001（大小寫有別）" value={newUser.uid} onChange={e => setNewUser(p=>({...p,uid:e.target.value}))} />
                    </div>
                  </div>
                  <div className="frow">
                    <div>
                      <label className="flabel">初始密碼</label>
                      <div style={{ position:"relative" }}>
                        <input className="finput" type={showNewPwd ? "text" : "password"} placeholder="至少 4 個字元（大小寫有別）"
                          value={newUser.password} onChange={e => setNewUser(p=>({...p,password:e.target.value}))}
                          style={{ paddingRight:38 }} />
                        <button type="button" onClick={() => setShowNewPwd(p => !p)}
                          style={{ position:"absolute", right:8, top:"50%", transform:"translateY(-50%)", background:"none", border:"none", cursor:"pointer", color:"#9ca3af", fontSize:16, padding:0, lineHeight:1 }}>
                          {showNewPwd ? "🙈" : "👁"}
                        </button>
                      </div>
                      {newUser.password.length > 0 && newUser.password.length < 4 && (
                        <div style={{ fontSize:11, color:"#dc2626", marginTop:3 }}>密碼至少 4 個字元</div>
                      )}
                    </div>
                    <div>
                      <label className="flabel">輪班屬性</label>
                      <select className="finput" value={newUser.attr} disabled={newUser.admin_staff}
                        style={newUser.admin_staff ? disabledSelStyle : undefined}
                        onChange={e => setNewUser(p=>({...p,attr:e.target.value}))}>
                        <option value="固定D">固定D（幾乎只排白班）</option>
                        <option value="固定E">固定E（幾乎只排小夜）</option>
                        <option value="固定N">固定N（幾乎只排大夜）</option>
                        <option value="輪班DE">輪班DE（白班＋小夜）</option>
                        <option value="輪班EN">輪班EN（小夜＋大夜）</option>
                        <option value="輪班DN">輪班DN（白班＋大夜）</option>
                        <option value="輪班DEN">輪班DEN（三班皆可）</option>
                      </select>
                    </div>
                  </div>
                  <div className="frow3">
                    <div>
                      <label className="flabel">角色</label>
                      <select className="finput" value={newUser.role} disabled={newUser.admin_staff}
                        style={newUser.admin_staff ? disabledSelStyle : undefined}
                        onChange={e => setNewUser(p=>({...p,role:e.target.value}))}>
                        <option value="nurse">護理師</option>
                        <option value="dual">管理員兼護理師</option>
                        <option value="admin">管理員</option>
                        {isSuperAdmin && <option value="superadmin">超級管理員</option>}
                      </select>
                    </div>
                    <div>
                      <label className="flabel">層級</label>
                      <select className="finput" value={newUser.level} disabled={newUser.admin_staff}
                        style={newUser.admin_staff ? disabledSelStyle : undefined}
                        onChange={e => setNewUser(p=>({...p,level:e.target.value}))}>
                        <option value="leader">leader</option>
                        <option value="second">second</option>
                        <option value="member">member</option>
                      </select>
                    </div>
                    <div style={{ display:"flex", alignItems:"flex-end", paddingBottom:2, gap:12 }}>
                      <label className="fcheck">
                        <input type="checkbox" checked={newUser.halftime} disabled={newUser.admin_staff}
                          onChange={e => setNewUser(p=>({...p,halftime:e.target.checked}))} />
                        <span style={{ fontSize:13 }}>半職人員</span>
                      </label>
                      <label className="fcheck">
                        <input type="checkbox" checked={newUser.admin_staff}
                          onChange={e => setNewUser(p=>({...p, admin_staff:e.target.checked,
                            ...(e.target.checked ? { role:"nurse", level:"member", halftime:false, is_trainee:false, mentor_uid:"" } : {}) }))} />
                        <span style={{ fontSize:13 }}>行政人員</span>
                      </label>
                      <label className="fcheck">
                        <input type="checkbox" checked={newUser.is_trainee} disabled={newUser.admin_staff}
                          onChange={e => setNewUser(p=>({...p, is_trainee:e.target.checked,
                            ...(e.target.checked ? { role:"nurse" } : { mentor_uid:"" }) }))} />
                        <span style={{ fontSize:13 }}>新人</span>
                      </label>
                    </div>
                    {newUser.is_trainee && (
                      <div>
                        <label className="flabel">導師（新人跟隨此人排班,可留空;選定後 attr 自動跟隨導師）</label>
                        <select className="finput" style={{ maxWidth:240 }} value={newUser.mentor_uid}
                          onChange={e => {
                            const mUid = e.target.value;
                            const mentor = nurseUsers.find(x => x.uid === mUid);
                            setNewUser(p => ({
                              ...p,
                              mentor_uid: mUid,
                              ...(mentor ? { attr: mentor.attr } : {}),
                            }));
                          }}>
                          <option value="">— 選導師 —</option>
                          {nurseUsers.filter(x => x.level === "leader" && !x.admin_staff && !x.is_trainee && !x.halftime).map(mo => <option key={mo.uid} value={mo.uid}>{mo.name}（{mo.attr}）</option>)}
                        </select>
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="flabel">備註（選填）</label>
                    <textarea className="finput" placeholder="其他說明" value={newUser.note} onChange={e => setNewUser(p=>({...p,note:e.target.value}))} rows={2} style={{ resize:"vertical", minHeight:52 }} />
                  </div>
                  <button className="btn btn-primary" style={{ alignSelf:"flex-start" }} onClick={createUser}
                    disabled={creating || !newUser.uid || !newUser.password || !newUser.name || newUser.password.length < 4}>
                    {creating ? "建立中…" : "建立帳號"}
                  </button>
                </div>
              </div>
            </div>
          </div>
          );
        })()}

        {/* ══════════════════════════════════
            Tab: 排班週期
        ══════════════════════════════════ */}
        {tab === "cycle" && (
          <div style={{ display:"flex", flexDirection:"column", gap:16, maxWidth:720 }}>
            <div className="card">
              <div className="card-head"><div style={{ fontSize:16, fontWeight:700 }}>排班週期設定</div></div>
              <div className="card-body">
                <div className="fl">

                  {/* ── 預班日期區間（三方連動） */}
                  <div className="setting-section">
                    <div className="setting-title">📅 預班日期區間</div>
                    <div className="frow3">
                      {/* 班表開始日 */}
                      <div>
                        <label className="flabel">班表開始日</label>
                        <DatePicker className="finput" value={cycle.start_date} clearable={false}
                          onChange={v => handleStartDate(v)} />
                        {cycle.start_date && (
                          <div style={{ fontSize:12, color:"#1d4ed8", marginTop:5, fontWeight:500 }}>
                            {fmtDateDay(cycle.start_date)}
                          </div>
                        )}
                      </div>

                      {/* 班表結束日 */}
                      <div>
                        <label className="flabel">班表結束日</label>
                        <DatePicker className="finput" value={cycle.end_date} clearable={false}
                          onChange={v => handleEndDate(v)} />
                        {cycle.end_date && (
                          <div style={{ fontSize:12, color:"#1d4ed8", marginTop:5, fontWeight:500 }}>
                            {fmtDateDay(cycle.end_date)}
                          </div>
                        )}
                      </div>

                      {/* 週期長度 */}
                      <div>
                        <label className="flabel">週期長度（天）</label>
                        <NumInput className="finput" min={1} max={365}
                          value={cycle.period_days}
                          onChange={n => handlePeriodDays(n)} />
                        {cycle.period_days > 0 && (
                          <div style={{ fontSize:12, color:"#6b7280", marginTop:5 }}>
                            約 {(cycle.period_days / 7).toFixed(1)} 週
                          </div>
                        )}
                      </div>
                    </div>

                    {/* 三方連動說明 */}
                    <div style={{ marginTop:10, fontSize:12, color:"#9ca3af", background:"#f8fafc", padding:"8px 12px", borderRadius:7 }}>
                      ✦ 三方連動：任意填入兩個欄位，第三個自動計算
                    </div>

                    {/* 預覽結果 */}
                    {cycle.start_date && cycle.end_date && (
                      <div style={{ marginTop:12, padding:"12px 16px", background:"#eff6ff", borderRadius:10, border:"1px solid #bfdbfe" }}>
                        <div style={{ fontSize:13, color:"#1d4ed8", fontWeight:700, marginBottom:4 }}>本次排班週期</div>
                        <div style={{ fontSize:14, color:"#1e40af", fontWeight:600 }}>
                          {fmtDateDay(cycle.start_date)} ～ {fmtDateDay(cycle.end_date)}
                        </div>
                        <div style={{ fontSize:12, color:"#6b7280", marginTop:4 }}>共 {cycle.period_days} 天</div>
                      </div>
                    )}
                  </div>

                  {/* ── 填表截止日 */}
                  <div className="setting-section">
                    <div className="setting-title">⏰ 填表截止日</div>
                    <div style={{ maxWidth:380 }}>
                      <label className="flabel">護理師填表截止日期</label>
                      <div style={{ display:"flex", gap:8, alignItems:"stretch" }}>
                        <DatePicker className="finput" value={cycle.deadline_date}
                          onChange={v => setCycle(p=>({...p,deadline_date:v}))} style={{ flex:1, minWidth:0 }} />
                        {/* Native type="time":有時鐘 icon 可點開選,24 小時制取決於瀏覽器/OS locale
                            (中文 zh-TW 環境預設 24 小時;若你看到 AM/PM,調整 OS 時間格式) */}
                        <input className="finput deadline-time-input" type="time" step={60}
                          lang="zh-Hant-TW"
                          value={cycle.deadline_time}
                          onChange={e => setCycle(p=>({...p,deadline_time:e.target.value}))} />
                      </div>
                      <div style={{ fontSize:11, color:"#94a3b8", marginTop:3 }}>時間會以 24 小時制儲存;若顯示 AM/PM 為瀏覽器格式偏好(不影響存值)</div>
                      {cycle.deadline_date && (
                        <div style={{ fontSize:12, color:"#1d4ed8", marginTop:5, fontWeight:500 }}>
                          {fmtDateDay(cycle.deadline_date)} {cycle.deadline_time}
                        </div>
                      )}
                    </div>
                    {cycle.deadline_date && (
                      <div style={{ marginTop:8, fontSize:12, color:"#6b7280" }}>
                        護理師需在 <b style={{ color:"#dc2626" }}>{fmtDateDay(cycle.deadline_date)} {cycle.deadline_time}</b> 前完成填寫並確認送出
                      </div>
                    )}
                  </div>

                  {/* ── 禁止護理師預班日期 */}
                  <div className="setting-section">
                    <div className="setting-title">🚫 禁止護理師預班日期</div>
                    <div style={{ fontSize:12, color:"#6b7280", marginBottom:8, lineHeight:1.5 }}>
                      填入的日期,護理師預班表那格會變灰色無法點選。<br/>
                      已存在的預班資料會保留,只是不能再改。換週期時會自動清理超出新週期範圍的日期。
                    </div>
                    <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
                      {(cycle.nurse_pred_blocked_dates || []).map((d, i) => (
                        <div key={i} style={{ display:"flex", gap:6, alignItems:"center" }}>
                          <DatePicker
                            className="finput"
                            value={d}
                            min={cycle.start_date || undefined}
                            max={cycle.end_date || undefined}
                            clearable={false}
                            onChange={v => {
                              setCycle(p => {
                                const arr = [...(p.nurse_pred_blocked_dates || [])];
                                arr[i] = v;
                                return { ...p, nurse_pred_blocked_dates: arr };
                              });
                            }}
                            style={{ maxWidth:200 }}
                          />
                          {d && (
                            <span style={{ fontSize:12, color:"#1d4ed8", fontWeight:500 }}>
                              {fmtDateDay(d)}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setCycle(p => ({
                              ...p,
                              nurse_pred_blocked_dates: (p.nurse_pred_blocked_dates || []).filter((_, idx) => idx !== i),
                            }))}
                            style={{
                              padding:"4px 10px", fontSize:12, background:"#fee2e2",
                              color:"#991b1b", border:"1px solid #fecaca", borderRadius:6,
                              cursor:"pointer", fontFamily:"inherit",
                            }}>刪除</button>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => setCycle(p => ({
                          ...p,
                          nurse_pred_blocked_dates: [...(p.nurse_pred_blocked_dates || []), ""],
                        }))}
                        style={{
                          padding:"6px 12px", fontSize:13, background:"#eff6ff",
                          color:"#1d4ed8", border:"1px dashed #93c5fd", borderRadius:7,
                          cursor:"pointer", alignSelf:"flex-start", fontFamily:"inherit",
                        }}>+ 新增禁止日期</button>
                    </div>
                  </div>

                  {(() => {
                    const dirty = !!savedCycle && (
                      savedCycle.start_date !== cycle.start_date ||
                      savedCycle.end_date !== cycle.end_date ||
                      savedCycle.period_days !== cycle.period_days ||
                      savedCycle.deadline_date !== cycle.deadline_date ||
                      savedCycle.deadline_time !== cycle.deadline_time ||
                      JSON.stringify(savedCycle.nurse_pred_blocked_dates || []) !== JSON.stringify(cycle.nurse_pred_blocked_dates || [])
                    );
                    return (
                      <div style={{ display:"flex", justifyContent:"center", alignItems:"center", gap:14, marginTop:20, paddingTop:16, borderTop:"1px solid #f3f4f6" }}>
                        {dirty && <span style={{ fontSize:13, color:"#dc2626", fontWeight:600 }}>● 未儲存</span>}
                        <button
                          className="btn btn-primary"
                          style={{ padding:"8px 24px", fontSize:14, opacity: !dirty ? 0.6 : 1 }}
                          disabled={!dirty}
                          onClick={saveCycle}
                          title="設定將儲存至資料庫,下次登入自動帶入"
                        >儲存</button>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>

            {/* 休假天數(週期內應休天數 + 多餘 OFF 分配) */}
            <div className="card">
              <div className="card-head"><div style={{ fontSize:16, fontWeight:700 }}>🏖 休假天數</div></div>
              <div className="card-body">
                <div className="fl">

                  <div className="setting-section">
                    <div className="setting-title">📅 週期內應休天數</div>
                    <div style={{ maxWidth:280 }}>
                      <label className="flabel">本週期國定假日天數（0 ～ 5 天）</label>
                      <NumInput className="finput" min={0} max={5} value={cycle.holiday_days}
                        onChange={n => setCycle(p=>({...p,holiday_days:n}))} />
                    </div>
                    <div style={{ marginTop:12, display:"flex", gap:14, flexWrap:"wrap" }}>
                      <div style={{ padding:"12px 16px", background:"#dcfce7", borderRadius:10, border:"1px solid #bbf7d0", minWidth:175 }}>
                        <div style={{ fontSize:12, color:"#15803d", fontWeight:600, marginBottom:4 }}>全職應休天數</div>
                        <div style={{ fontSize:28, fontWeight:800, color:"#15803d" }}>{fullTimeOff} 天</div>
                        <div style={{ fontSize:11, color:"#6b7280", marginTop:4 }}>= 8 + {cycle.holiday_days} 國定假日</div>
                      </div>
                      <div style={{ padding:"12px 16px", background:"#fef3c7", borderRadius:10, border:"1px solid #fde68a", minWidth:175 }}>
                        <div style={{ fontSize:12, color:"#92400e", fontWeight:600, marginBottom:4 }}>半職應休天數</div>
                        <div style={{ fontSize:28, fontWeight:800, color:"#92400e" }}>{partTimeOffExact} 天</div>
                        <div style={{ fontSize:11, color:"#6b7280", marginTop:4 }}>= 28 − (160 − {cycle.holiday_days}×8)÷2÷8</div>
                      </div>
                      <div style={{ padding:"12px 16px", background:"#eff6ff", borderRadius:10, border:"1px solid #bfdbfe", minWidth:175 }}>
                        <div style={{ fontSize:12, color:"#1d4ed8", fontWeight:600, marginBottom:4 }}>半職可上天數（試算用）</div>
                        <div style={{ fontSize:28, fontWeight:800, color:"#1d4ed8" }}>{partTimeWork} 天</div>
                        <div style={{ fontSize:11, color:"#6b7280", marginTop:4 }}>小數點無條件捨去</div>
                      </div>
                    </div>
                    {(() => {
                      const dirty = !!savedCycle && savedCycle.holiday_days !== cycle.holiday_days;
                      return (
                        <div style={{ display:"flex", justifyContent:"center", alignItems:"center", gap:14, marginTop:20, paddingTop:16, borderTop:"1px solid #f3f4f6" }}>
                          {dirty && <span style={{ fontSize:13, color:"#dc2626", fontWeight:600 }}>● 未儲存</span>}
                          <button
                            className="btn btn-primary"
                            style={{ padding:"8px 24px", fontSize:14, opacity: !dirty ? 0.6 : 1 }}
                            disabled={!dirty}
                            onClick={saveCycle}
                            title="修改國定假日天數後請按儲存"
                          >儲存</button>
                        </div>
                      );
                    })()}
                  </div>

                  <div className="setting-section">
                    <div className="setting-title">🎁 多餘 OFF 分配(本期限定)</div>
                    <div style={{ fontSize:12, color:"#6b7280", marginBottom:10, lineHeight:1.6 }}>
                      人力過剩時,系統會把多餘 OFF <b>優先</b>分給下方名單內的人。本期限定,排完班後可清空再開始下期。
                    </div>
                    <div style={{ display:"flex", flexWrap:"wrap", gap:6, padding:"10px 12px", border:"1px dashed #d1d5db", borderRadius:8, minHeight:60, background:"#fafafa", marginBottom:10 }}>
                      {extraOffThisCycle.length === 0 && (
                        <span style={{ fontSize:12, color:"#9ca3af", alignSelf:"center" }}>目前沒有指定(人力過剩時將依班屬平均分配)</span>
                      )}
                      {extraOffThisCycle.map(uid => {
                        const u = nurseUsers.find(x => x.uid === uid);
                        if (!u) return null;
                        const nDays = Math.max(1, Math.min(3, Number(extraOffDaysByUid[uid] ?? 1)));
                        const cycleDaysMap = (() => {
                          const next = { ...extraOffDaysByUid };
                          return next;
                        })();
                        return (
                          <span key={uid} style={{ display:"inline-flex", alignItems:"center", gap:4, padding:"4px 10px", background:"#dbeafe", color:"#1e40af", borderRadius:14, fontSize:12 }}>
                            {u.name || uid}
                            <select value={nDays} onChange={e => {
                              const nv = Math.max(1, Math.min(3, Number(e.target.value)));
                              const nextDaysMap = { ...cycleDaysMap, [uid]: nv };
                              setExtraOffDaysByUid(nextDaysMap);
                              api.post("/rules", { rules: { extra_off_days_by_uid: nextDaysMap } })
                                .then(() => showToast(`✓ ${u.name || uid} 改為多休 ${nv} 天`))
                                .catch(() => showToast("✗ 儲存天數失敗", false));
                            }}
                              style={{ marginLeft:2, padding:"1px 2px", fontSize:11, border:"1px solid #93c5fd", borderRadius:4, background:"white", color:"#1e40af", cursor:"pointer" }}
                              title="問卷填的想多休天數(1~3)">
                              <option value={1}>+1 天</option>
                              <option value={2}>+2 天</option>
                              <option value={3}>+3 天</option>
                            </select>
                            <span onClick={() => {
                              const next = extraOffThisCycle.filter(x => x !== uid);
                              const nextDays = { ...extraOffDaysByUid }; delete nextDays[uid];
                              setExtraOffThisCycle(next);
                              setExtraOffDaysByUid(nextDays);
                              api.post("/rules", { rules: { extra_off_this_cycle: next, extra_off_days_by_uid: nextDays } })
                                .then(() => showToast(`✓ 已移除 ${u.name || uid}(共 ${next.length} 人)`))
                                .catch(() => showToast("✗ 移除失敗,請手動點儲存名單", false));
                            }}
                              style={{ cursor:"pointer", fontWeight:700, marginLeft:2 }}>×</span>
                          </span>
                        );
                      })}
                    </div>
                    <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                      <select value="" onChange={e => {
                        const v = e.target.value;
                        if (v && !extraOffThisCycle.includes(v)) {
                          const next = [...extraOffThisCycle, v];
                          const nextDays = { ...extraOffDaysByUid, [v]: 1 };  // 新增預設 +1 天
                          setExtraOffThisCycle(next);
                          setExtraOffDaysByUid(nextDays);
                          const nm = nurseUsers.find(u => u.uid === v)?.name || v;
                          api.post("/rules", { rules: { extra_off_this_cycle: next, extra_off_days_by_uid: nextDays } })
                            .then(() => showToast(`✓ 已加入 ${nm} 多休 1 天(共 ${next.length} 人)`))
                            .catch(() => showToast("✗ 加入後儲存失敗,請手動點儲存名單", false));
                        }
                      }} style={{ padding:"7px 10px", border:"1px solid #d1d5db", borderRadius:7, fontSize:13, fontFamily:"inherit", maxWidth:200 }}>
                        <option value="">+ 新增護理師(自動儲存)…</option>
                        {nurseUsers.filter(u => !extraOffThisCycle.includes(u.uid) && !noExtraOff.includes(u.uid)).map(u => (
                          <option key={u.uid} value={u.uid}>{u.name || u.uid}{u.halftime ? " (半)" : ""}</option>
                        ))}
                      </select>
                      <button className="btn btn-primary" onClick={() => {
                        api.post("/rules", { rules: { extra_off_this_cycle: extraOffThisCycle } })
                          .then(() => showToast(`✓ 已重新儲存 ${extraOffThisCycle.length} 人`))
                          .catch(() => showToast("✗ 儲存失敗", false));
                      }} title="若擔心同步出錯可點此重送一次">重新儲存</button>
                      {extraOffThisCycle.length > 0 && (
                        <button className="btn" onClick={() => {
                          if (!confirm("確定清空本期多休名單?")) return;
                          setExtraOffThisCycle([]);
                          setExtraOffDaysByUid({});
                          api.post("/rules", { rules: { extra_off_this_cycle: [], extra_off_days_by_uid: {} } })
                            .then(() => showToast("✓ 已清空"));
                        }} style={{ background:"#fee2e2", color:"#b91c1c", borderColor:"#fecaca" }}>清空</button>
                      )}
                    </div>
                  </div>

                  <div className="setting-section">
                    <div className="setting-title">🚫 多餘 OFF 絕對不能多給(本期限定)</div>
                    <div style={{ fontSize:12, color:"#6b7280", marginBottom:10, lineHeight:1.6 }}>
                      名單內的人 OFF <b>剛好等於應休天數</b>,不會多給 OFF,也不會被排額外特休 V(硬規則)。人力過剩時多餘 OFF 只分給名單外的人。
                      預填 OFF 已超過應休時不讓步,健檢會報紅色,請先改預班。只有管理者能設定;換新週期自動清空。
                    </div>
                    <div style={{ display:"flex", flexWrap:"wrap", gap:6, padding:"10px 12px", border:"1px dashed #d1d5db", borderRadius:8, minHeight:44, background:"#fafafa", marginBottom:10 }}>
                      {noExtraOff.length === 0 && (
                        <span style={{ fontSize:12, color:"#9ca3af", alignSelf:"center" }}>目前沒有指定</span>
                      )}
                      {noExtraOff.map(uid => {
                        const u = nurseUsers.find(x => x.uid === uid);
                        if (!u) return null;
                        return (
                          <span key={uid} data-noextra={uid} style={{ display:"inline-flex", alignItems:"center", gap:4, padding:"4px 10px", background:"#fee2e2", color:"#b91c1c", borderRadius:14, fontSize:12 }}>
                            {u.name || uid}
                            <span role="button" aria-label={`移除 ${u.name || uid}`} onClick={() => {
                              const next = noExtraOff.filter(x => x !== uid);
                              setNoExtraOff(next);
                              api.post("/rules", { rules: { no_extra_off_this_cycle: next } })
                                .then(() => showToast(`✓ 已移除 ${u.name || uid}(共 ${next.length} 人)`))
                                .catch(() => showToast("✗ 移除失敗,請重試", false));
                            }} style={{ cursor:"pointer", fontWeight:700, marginLeft:2 }}>×</span>
                          </span>
                        );
                      })}
                    </div>
                    <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                      <select aria-label="新增不能多給 OFF 的護理師" value="" onChange={e => {
                        const v = e.target.value;
                        if (v && !noExtraOff.includes(v)) {
                          const next = [...noExtraOff, v];
                          setNoExtraOff(next);
                          const nm = nurseUsers.find(u => u.uid === v)?.name || v;
                          api.post("/rules", { rules: { no_extra_off_this_cycle: next } })
                            .then(() => showToast(`✓ 已加入 ${nm}(共 ${next.length} 人)`))
                            .catch(() => showToast("✗ 加入後儲存失敗,請重試", false));
                        }
                      }} style={{ padding:"7px 10px", border:"1px solid #d1d5db", borderRadius:7, fontSize:13, fontFamily:"inherit", maxWidth:200 }}>
                        <option value="">+ 新增護理師(自動儲存)…</option>
                        {nurseUsers.filter(u => !noExtraOff.includes(u.uid) && !extraOffThisCycle.includes(u.uid)).map(u => (
                          <option key={u.uid} value={u.uid}>{u.name || u.uid}{u.halftime ? " (半)" : ""}</option>
                        ))}
                      </select>
                      {noExtraOff.length > 0 && (
                        <button className="btn" onClick={() => {
                          if (!confirm("確定清空本期「不能多給」名單?")) return;
                          setNoExtraOff([]);
                          api.post("/rules", { rules: { no_extra_off_this_cycle: [] } })
                            .then(() => showToast("✓ 已清空"));
                        }} style={{ background:"#fee2e2", color:"#b91c1c", borderColor:"#fecaca" }}>清空</button>
                      )}
                    </div>
                    {extraOffThisCycle.length > 0 && (
                      <div style={{ fontSize:11, color:"#9ca3af", marginTop:6 }}>已在「🎁 多餘 OFF 分配」名單的人不會出現在選單(兩份名單不能重複)</div>
                    )}
                  </div>

                </div>
              </div>
            </div>

            {/* 國定假日日期清單(目前僅用於離職者在職期間國定假日分攤) */}
            <div className="card">
              <div className="card-head"><div style={{ fontSize:16, fontWeight:700 }}>🗓 國定假日</div></div>
              <div className="card-body">
                <div style={{ fontSize:13, color:"#6b7280", marginBottom:10, lineHeight:1.6 }}>
                  只用於離職者,計算在職期間實際遇到的國定假日。其他人仍走上方「國定假日天數」設定。
                </div>
                {cycle.start_date && cycle.end_date && (
                  <div style={{ fontSize:12, color:"#9ca3af", marginBottom:8 }}>本週期:{cycle.start_date} ～ {cycle.end_date}</div>
                )}
                <div style={{ display:"flex", flexWrap:"wrap", gap:6, padding:"10px 12px", border:"1px dashed #d1d5db", borderRadius:8, minHeight:56, background:"#fafafa", marginBottom:12 }}>
                  {(!cycle.holiday_dates || cycle.holiday_dates.length === 0) && (
                    <span style={{ fontSize:12, color:"#9ca3af", alignSelf:"center" }}>尚未新增國定假日日期</span>
                  )}
                  {[...(cycle.holiday_dates || [])].sort().map(d => {
                    const inCycle = !!cycle.start_date && !!cycle.end_date && d >= cycle.start_date && d <= cycle.end_date;
                    return (
                      <span key={d} title={inCycle ? "" : "此日期不在目前週期內"}
                        style={{
                          display:"inline-flex", alignItems:"center", gap:4, padding:"4px 10px",
                          background: inCycle ? "#dbeafe" : "#f3f4f6",
                          color: inCycle ? "#1e40af" : "#9ca3af",
                          borderRadius:14, fontSize:13,
                          textDecoration: inCycle ? "none" : "line-through",
                        }}>
                        {d}
                        <span onClick={() => setCycle(p => ({ ...p, holiday_dates: (p.holiday_dates || []).filter(x => x !== d) }))}
                          style={{ cursor:"pointer", fontWeight:700, marginLeft:2 }}>×</span>
                      </span>
                    );
                  })}
                </div>
                <div style={{ display:"flex", gap:8, alignItems:"center", marginBottom:12 }}>
                  <DatePicker value={holidayDateInput}
                    onChange={v => setHolidayDateInput(v)}
                    style={{ padding:"6px 10px", border:"1px solid #d1d5db", borderRadius:7, fontSize:13, fontFamily:"inherit" }} />
                  <button className="btn btn-primary" onClick={() => {
                    const v = (holidayDateInput || "").trim();
                    if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) { showToast("✗ 請選擇有效日期", false); return; }
                    if ((cycle.holiday_dates || []).includes(v)) { showToast("ℹ 已存在此日期", false); return; }
                    setCycle(p => ({ ...p, holiday_dates: [...(p.holiday_dates || []), v] }));
                    setHolidayDateInput("");
                  }}>+ 加入</button>
                </div>
                {(() => {
                  const terminated = nurseUsers.filter(u => u.terminated_at && !u.admin_staff);
                  if (terminated.length === 0 || !cycle.start_date || !cycle.end_date) return null;
                  const inCycleDates = (cycle.holiday_dates || []).filter(d => d >= cycle.start_date && d <= cycle.end_date);
                  return (
                    <div style={{ background:"#fef3c7", border:"1px solid #fde68a", borderRadius:8, padding:"10px 12px", fontSize:12, color:"#92400e", marginBottom:12 }}>
                      <div style={{ fontWeight:600, marginBottom:6 }}>本週期內的離職者分攤</div>
                      <div style={{ display:"grid", gridTemplateColumns:"1fr auto", gap:"4px 12px" }}>
                        {terminated.map(u => {
                          const td = u.terminated_at as string;
                          const share = inCycleDates.filter(d => d >= cycle.start_date && d <= td).length;
                          return (
                            <Fragment key={u.uid}>
                              <span>{u.name || u.uid}(離職日 {td})</span>
                              <span style={{ color:"#854F0B" }}>分攤 {share} 天</span>
                            </Fragment>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
                {(() => {
                  const dirty = !!savedCycle && JSON.stringify(savedCycle.holiday_dates || []) !== JSON.stringify(cycle.holiday_dates || []);
                  const validCount = (cycle.holiday_dates || []).filter(d => !cycle.start_date || !cycle.end_date || (d >= cycle.start_date && d <= cycle.end_date)).length;
                  return (
                    <div style={{ display:"flex", justifyContent:"center", alignItems:"center", gap:14, marginTop:20, paddingTop:16, borderTop:"1px solid #f3f4f6" }}>
                      {dirty && <span style={{ fontSize:13, color:"#dc2626", fontWeight:600 }}>● 未儲存</span>}
                      <button
                        className="btn btn-primary"
                        style={{ padding:"8px 24px", fontSize:14, opacity: !dirty ? 0.6 : 1 }}
                        disabled={!dirty}
                        onClick={saveCycle}
                        title={`目前 ${validCount} 個有效日期`}
                      >儲存</button>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* 參考說明 */}
            <div style={{ padding:"14px 16px", background:"#fafafa", border:"1px solid #e5e7eb", borderRadius:10, fontSize:13, color:"#6b7280", lineHeight:1.8 }}>
              <b style={{ color:"#374151" }}>📌 後台班表說明：</b><br />
              • 後台「手動填寫」分頁將額外顯示班表開始日<b>前 7 天</b>（灰色欄），由管理員填寫，護理師不可見。<br />
              • 這 7 天資料僅作為排班規則的參考依據（如連大夜判斷），不納入本次排班輸出。<br />
              • 護理師的預班頁面只顯示本次週期日期範圍（班表開始日 ～ 班表結束日）。
            </div>
          </div>
        )}

        {/* ══════════════════════════════════
            Tab: 排班規則
        ══════════════════════════════════ */}
        {tab === "rules" && (
          <div style={{ display:"flex", flexDirection:"column", gap:16, maxWidth:740 }}>

            {/* 休假與人數 */}
            <div className="card">
              <div className="card-head" style={{ padding:0, borderBottom:"none", display:"block" }}>
                <div style={{ padding:"12px 16px 4px" }}>
                  <div style={{ fontSize:16, fontWeight:700 }}>排班規則設定</div>
                </div>
                <div style={{ display:"flex", borderBottom:"1px solid #e5e7eb", padding:"0 16px", background:"#fafafa", overflowX:"auto" }}>
                  {(() => {
                    const rulesDirty = JSON.stringify(rulesForm) !== JSON.stringify(savedRules);
                    const penaltyDirty = JSON.stringify(penaltyForm) !== JSON.stringify(savedPenalty);
                    const tabs: Array<{ key:"basic"|"leave"|"advanced"; label:string; dirty:boolean }> = [
                      { key:"basic", label:"⚙ 基本", dirty: rulesDirty },
                      { key:"leave", label:"🌴 休假與連班", dirty: rulesDirty },
                    ];
                    if (isSuperAdmin) tabs.push({ key:"advanced", label:"🔧 進階調參", dirty: penaltyDirty });
                    return tabs.map(t => (
                      <div key={t.key} onClick={() => setRulesSubTab(t.key)}
                        style={{
                          padding:"10px 16px", fontSize:13, cursor:"pointer", whiteSpace:"nowrap",
                          borderBottom:`2px solid ${rulesSubTab === t.key ? "#2563eb" : "transparent"}`,
                          color: rulesSubTab === t.key ? "#2563eb" : "#6b7280",
                          fontWeight: rulesSubTab === t.key ? 700 : 500,
                          background: rulesSubTab === t.key ? "#eff6ff" : "transparent",
                          display:"flex", alignItems:"center", gap:6,
                        }}>
                        <span>{t.label}</span>
                        {t.dirty && <span title="有未儲存變更" style={{ width:6, height:6, borderRadius:"50%", background:"#f59e0b", display:"inline-block" }} />}
                      </div>
                    ));
                  })()}
                </div>
              </div>
              <div className="card-body">
                <div className="fl">
                  {rulesSubTab === "basic" && <>

                  <div className="setting-section">
                    <div className="setting-title">🌴 預班上限（天）</div>
                    <div style={{ maxWidth:280 }}>
                      <label className="flabel">全職護理師可預填的白班/小夜/大夜/OFF 總天數上限</label>
                      <NumInput className="finput" min={0} max={31} value={rulesForm.max_off_days}
                        onChange={n => setRulesForm(p=>({...p,max_off_days:n}))} />
                    </div>
                    <div style={{ fontSize:12, color:"#9ca3af", marginTop:6, lineHeight:1.6 }}>
                      超過此上限時，護理師預班會被硬擋、無法再填。半、特休V 等放假調整類不計入；半職不受限；設為 0 代表不限制。
                    </div>
                  </div>

                  <div className="setting-section">
                    <div className="setting-title">👥 每班人數設定</div>
                    <div className="frow3">
                      {([["D","daily_d","白班"],["E","daily_e","小夜"],["N","daily_n","大夜"]] as const).map(([c,k,lbl]) => (
                        <div key={k}>
                          <label className="flabel">{c} {lbl}（人）</label>
                          <NumInput className="finput" min={1} max={20}
                            value={(rulesForm as any)[k]}
                            onChange={n => setRulesForm(p=>({...p,[k]:n}))} />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="setting-section">
                    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:4 }}>
                      <div>
                        <div className="setting-title" style={{ marginBottom:2 }}>📅 特殊日期人數覆蓋</div>
                        <div style={{ fontSize:12, color:"#9ca3af" }}>可針對特定日期設定不同於預設的各班人數</div>
                      </div>
                      <button className="btn btn-outline btn-sm"
                        onClick={() => setRulesForm(p=>({...p,special_dates:[...p.special_dates,{date:"",d:3,e:3,n:3}]}))}>
                        ＋ 新增
                      </button>
                    </div>
                    {rulesForm.special_dates.length === 0 ? (
                      <div style={{ padding:16, background:"#f9fafb", borderRadius:8, border:"1px dashed #d1d5db", textAlign:"center", fontSize:13, color:"#9ca3af", marginTop:10 }}>
                        尚無特殊日期
                      </div>
                    ) : (
                      <div style={{ marginTop:10, background:"#fff", borderRadius:8, border:"1px solid #f3f4f6", overflow:"hidden" }}>
                        <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13 }}>
                          <thead>
                            <tr style={{ color:"#6b7280", fontSize:12, background:"#fafafa" }}>
                              <th style={{ textAlign:"left",   padding:"8px 12px", fontWeight:500 }}>日期</th>
                              <th style={{ textAlign:"center", padding:"8px 12px", fontWeight:500, width:70 }}>D 人數</th>
                              <th style={{ textAlign:"center", padding:"8px 12px", fontWeight:500, width:70 }}>E 人數</th>
                              <th style={{ textAlign:"center", padding:"8px 12px", fontWeight:500, width:70 }}>N 人數</th>
                              <th style={{ width:40 }}></th>
                            </tr>
                          </thead>
                          <tbody>
                            {rulesForm.special_dates.map((sd, i) => (
                              <tr key={i} style={{ borderTop:"1px solid #f3f4f6" }}>
                                <td style={{ padding:"8px 12px" }}>
                                  <DatePicker value={sd.date}
                                    min={cycle.start_date || undefined} max={cycle.end_date || undefined}
                                    clearable={false}
                                    onChange={v => setRulesForm(p=>({...p,special_dates:p.special_dates.map((x,j)=>j===i?{...x,date:v}:x)}))}
                                    style={{ border:"1px solid #e5e7eb", borderRadius:6, padding:"4px 8px", fontFamily:"inherit", fontSize:13 }} />
                                </td>
                                {(["d","e","n"] as const).map(f => (
                                  <td key={f} style={{ textAlign:"center", padding:"8px 12px" }}>
                                    <NumInput min={0} max={20} value={(sd as any)[f]}
                                      onChange={n => setRulesForm(p=>({...p,special_dates:p.special_dates.map((x,j)=>j===i?{...x,[f]:n}:x)}))}
                                      style={{ width:50, border:"1px solid #e5e7eb", borderRadius:6, padding:"4px 6px", fontFamily:"inherit", fontSize:13, textAlign:"center" }} />
                                  </td>
                                ))}
                                <td style={{ textAlign:"center", padding:"8px 12px" }}>
                                  <button onClick={() => setRulesForm(p=>({...p,special_dates:p.special_dates.filter((_,j)=>j!==i)}))}
                                    style={{ background:"none", border:"none", color:"#9ca3af", cursor:"pointer", fontSize:16, lineHeight:1, padding:"2px 4px" }}
                                    title="移除此日期">✕</button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  </>}

                  {rulesSubTab === "leave" && <>
                    {/* ── 連班限制 group (紅邊) */}
                    <div style={{ borderLeft:"3px solid #fecaca", paddingLeft:12, marginBottom:14 }}>
                      <div style={{ fontSize:12, fontWeight:700, color:"#dc2626", marginBottom:8 }}>📊 連班限制</div>
                      <div style={{ maxWidth:280, marginBottom:14 }}>
                        <label className="flabel">連續上班天數上限（天，跨週累計不歸零）</label>
                        <NumInput className="finput" min={1} max={14} value={rulesForm.max_consecutive_work}
                          onChange={n => setRulesForm(p=>({...p,max_consecutive_work:n}))} />
                      </div>
                      <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
                        <label className="fcheck">
                          <input type="checkbox" checked={rulesForm.lock_first_day}
                            onChange={e => setRulesForm(p=>({...p,lock_first_day:e.target.checked}))} />
                          <span style={{ fontSize:13 }}>第一天鎖定（參考前期最後7天的班別延伸）</span>
                        </label>
                      </div>
                      <div className="frow" style={{ marginTop:14 }}>
                        <div>
                          <label className="flabel">自動休連續上限（天）</label>
                          <NumInput className="finput" min={1} max={7} value={rulesForm.weekly_max_off_auto}
                            onChange={n => setRulesForm(p=>({...p,weekly_max_off_auto:n}))} />
                          <div style={{ fontSize:11, color:"#9ca3af", marginTop:2 }}>自動休最多連續 N 天，超過視為違規（半職護理師不受此限）</div>
                        </div>
                        <div>
                          <label className="flabel">連續 OFF 總上限（天）</label>
                          <NumInput className="finput" min={1} max={7} value={rulesForm.weekly_max_off_total}
                            onChange={n => setRulesForm(p=>({...p,weekly_max_off_total:n}))} />
                          <div style={{ fontSize:11, color:"#9ca3af", marginTop:2 }}>指定休 + 自動休合計不可連續超過 N 天（特休等放假/調整類自動中斷計算）（半職護理師不受此限）</div>
                        </div>
                      </div>
                    </div>

                    {/* ── 休假公平 group (黃邊) */}
                    <div style={{ borderLeft:"3px solid #fde68a", paddingLeft:12, marginBottom:14 }}>
                      <div style={{ fontSize:12, fontWeight:700, color:"#b45309", marginBottom:8 }}>🌴 休假公平</div>
                      <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
                        <label className="fcheck">
                          <input type="checkbox" checked={rulesForm.restrict_first_weekend}
                            onChange={e => setRulesForm(p=>({...p,restrict_first_weekend:e.target.checked}))} />
                          <div>
                            <span style={{ fontSize:13 }}>限制首個週末連休（護理師預班）</span><br />
                            <span style={{ fontSize:12, color:"#6b7280" }}>全職護理師預班時，不可將週期第一個週六、週日同時預成 OFF（只算 OFF、半職不受限）。自動排班不受此限。</span>
                          </div>
                        </label>
                        <label className="fcheck">
                          <input type="checkbox" checked={rulesForm.one_in_seven}
                            onChange={e => setRulesForm(p=>({...p,one_in_seven:e.target.checked}))} />
                          <div>
                            <span style={{ fontSize:13 }}>一例一休（每週至少 2 天休假）</span><br />
                            <span style={{ fontSize:12, color:"#6b7280" }}>硬規則：每週至少安排 2 天休假。人力或預班湊不出時，一鍵生成會失敗（非扣分），可取消勾選改為不強制</span>
                          </div>
                        </label>
                        <label className="fcheck">
                          <input type="checkbox" checked={rulesForm.preoff_no_n ?? true}
                            onChange={e => setRulesForm(p=>({...p,preoff_no_n:e.target.checked}))} />
                          <div>
                            <span style={{ fontSize:13 }}>預約 OFF 前一天盡量不排 N</span><br />
                            <span style={{ fontSize:12, color:"#6b7280" }}>大夜會上到隔天早上,吃掉預約 OFF 那天的 8 小時。勾選後系統盡量讓預約 OFF 的前一天不排 N(扣分規則,預設每次 20000 分,可在進階調參改)。只套用:連續預約休假的第一天、前一天是空白格、能排 D 或 E 的人(純 N 不套用);自己預填 N + OFF 不受影響。真的避不開時會在結果列出</span>
                          </div>
                        </label>
                        <label className="fcheck">
                          <input type="checkbox" checked={rulesForm.concentrate_shortfall ?? true}
                            onChange={e => setRulesForm(p=>({...p,concentrate_shortfall:e.target.checked}))} />
                          <div>
                            <span style={{ fontSize:13 }}>不足 8 天休時盡量一例一休(H22 OFF 分散硬約束)</span><br />
                            <span style={{ fontSize:12, color:"#6b7280" }}>
                              硬規則:當某人實際 OFF 不滿 8 天(例:應休 10 但人力不足只能 7 天),強制每週 OFF ≤ 2,
                              把短缺集中到少數週(例:7 天 OFF 只會變 [2,2,2,1] 不會變 [1,3,2,1])。
                              應休 ≥ 8 的人(含🎁多餘 OFF 名單)不受此限,可自由集中多拿。
                              預班 OFF 計入,若預班已塞 3 OFF 在同週 + 總量不足會 INFEASIBLE,請調整預班或關閉此規則。
                            </span>
                          </div>
                        </label>
                        <label className="fcheck">
                          <input type="checkbox" checked={rulesForm.allow_fixed_deviation}
                            onChange={e => setRulesForm(p=>({...p,allow_fixed_deviation:e.target.checked}))} />
                          <div>
                            <span style={{ fontSize:13 }}>允許固定班偏離（最多 2 格）</span><br />
                            <span style={{ fontSize:12, color:"#6b7280" }}>勾選：固定班（固定D/E/N）在人力缺口時最多可偏離 2 格到其他班別。取消勾選：固定班完全不可偏離、只排該班（湊不出時會生成失敗）。註：公平優先版一律不可偏離。</span>
                          </div>
                        </label>
                        <label className="fcheck">
                          <input type="checkbox" checked={rulesForm.off_priority ?? true}
                            onChange={e => setRulesForm(p=>({...p,off_priority:e.target.checked}))} />
                          <div>
                            <span style={{ fontSize:13 }}>應休優先（公平休假）</span><br />
                            <span style={{ fontSize:12, color:"#6b7280" }}>硬規則：若有任何人未達應休天數，則所有人不可超過應休天數。先確保每人拿到應休，才考慮多餘 OFF 分配。全職半職皆套用；V/員/喪等 LEAVE_ADJUST 不算入。可能讓 smooth 版換班變多（H18 硬約束會搶走換班順度的優化空間）</span>
                          </div>
                        </label>
                      </div>
                    </div>

                    {/* ── 公平硬約束 group (紫邊,進階) */}
                    <div style={{ borderLeft:"3px solid #c7d2fe", paddingLeft:12, marginBottom:14 }}>
                      <div style={{ fontSize:12, fontWeight:700, color:"#4f46e5", marginBottom:8 }}>
                        ⚖ 公平硬約束 <span style={{ fontSize:10, color:"#94a3b8", marginLeft:6, fontWeight:400 }}>進階,default 關</span>
                      </div>
                      <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
                        <label className="fcheck">
                          <input type="checkbox"
                            checked={Number(penaltyForm["SLACK_SPREAD_HARD_CAP"] ?? 0) > 0}
                            onChange={e => setPenaltyForm(p => ({...p, SLACK_SPREAD_HARD_CAP: e.target.checked ? 1 : 0}))} />
                          <div>
                            <span style={{ fontSize:13 }}>應休縮減差距硬性(所有人 slack 差 ≤ 1 天)</span><br />
                            <span style={{ fontSize:12, color:"#6b7280" }}>硬規則:人力不足時平均少放。當人力不足需縮減應休時,強制大家縮減天數最多差 1(如半職少 2 → 全職也各分擔 1)。能確保「少放的負擔平均分攤」;人力吃緊過頭可能 INFEASIBLE,此時取消勾選讓 solver 集中縮減某幾人。default 關</span>
                          </div>
                        </label>
                        <label className="fcheck">
                          <input type="checkbox"
                            checked={Number(penaltyForm["OVER_SPREAD_HARD_CAP"] ?? 0) > 0}
                            onChange={e => setPenaltyForm(p => ({...p, OVER_SPREAD_HARD_CAP: e.target.checked ? 1 : 0}))} />
                          <div>
                            <span style={{ fontSize:13 }}>人力過剩時平均多放(所有人 over 差 ≤ 1 天,硬性;多餘 OFF 名單除外)</span><br />
                            <span style={{ fontSize:12, color:"#6b7280" }}>硬規則:當人力過剩有多餘 OFF 時,強制大家超休天數最多差 1(避免一人獨拿多 OFF、其他人剛好應休)。「🎁 多餘 OFF 分配」名單內的人不受此規則限制,仍可集中多拿。離職者排除。default 關</span>
                          </div>
                        </label>
                      </div>
                    </div>
                  </>}

                  {/* ── ⚙ 進階調參(懲罰值) — 僅 superadmin 可見(存進 rules.penalties 影響所有人排班,權限收緊) */}
                  {rulesSubTab === "advanced" && isSuperAdmin && (() => {
                    type PenMeta = { key: string; label: string; def: number; min: number; max: number; step?: number; cat: string; tip: string };
                    const PENALTY_META: PenMeta[] = [
                      { key:"EXCESS_SWITCH_PENALTY",  label:"S1 多餘換班",       def:1500, min:0, max:20000, cat:"S1 順班",     tip:"S1:輪班超過必要換班數的每次罰。拉高 → 班表更整齊、少換班,代價可能孤立日增加" },
                      { key:"DIRECT_SWITCH_PENALTY",  label:"S1 沒休就換",       def:5000, min:0, max:20000, cat:"S1 順班",     tip:"S1:沒先排 OFF 就直接切換每次罰(必要/多餘都加)。預設 1000(拉高避免 E E N N 連環爛 pattern)" },
                      { key:"DIRECT_SWITCH_HARD_CAP", label:"H21 沒休就換硬上限",def:1,    min:-1, max:5,    cat:"S1 順班",     tip:"H21 硬規則:每人全週期「沒休就換」次數上限。-1=不限制;0=完全禁止(任何人都不能有);N>0=上限 N;預設 1。離職者也適用。設 0 時人力緊可能 INFEASIBLE" },
                      { key:"DIRECT_SWITCH_TOTAL_CAP", label:"H28 沒休就換總數硬上限",def:0, min:-1, max:100,  cat:"S1 順班",     tip:"H28 硬規則:全單位所有人合計「沒休就換」次數上限。-1=不限制;0=完全禁止(任何人都不能有);N>0=全體合計 ≤ N 次;預設 0。與 H21 每人上限同時生效,較嚴者為準(例:H21 設 1、H28 設 3 = 每人最多 1 次、全單位最多 3 次)" },
                      { key:"REVERSE_SWITCH_PENALTY", label:"S1 反向班換班",     def:450,  min:0, max:20000, cat:"S1 順班",     tip:"S1 軟罰:E→D、N→E、N→D 不論隔幾天 OFF/半/V/員/喪都額外罰;H3 硬規則已擋未隔 OFF,此為合法反向的軟罰" },
                      { key:"DIST_PENALTY",           label:"S4 班次比例偏差",   def:1000,  min:0, max:20000, cat:"S4 比例/公平", tip:"S4:各護理師 D/E/N 天數偏離設定比例每單位罰。單位以比例較小的一項為 1:每偏 1 天的單位 = 兩個比例數字相加 ÷ 較小的數字(例 1:1 = 2、1:2 = 3、2:3 = 2.5、3:7 ≈ 3.33;2:4 與 1:2 相同)" },
                      { key:"RATIO_CAP_DAYS",         label:"H13 單週期比例硬上限(天)", def:5,   min:1, max:10,     cat:"S4 比例/公平", tip:"H13 硬規則:輪班屬性(DE/DN/EN/DEN)的人,班種計數偏離公式 |Da·Rb − Db·Ra| ≤ 此值 × (Ra+Rb)。default 5(寬);設 2-3 較嚴、設 >5 幾乎不限制" },
                      { key:"RATIO_CAP_DAYS_DUAL",    label:"H14 雙週期累計目標(軟,天)", def:3,   min:0, max:10,     cat:"S4 比例/公平", tip:"H14:雙週期(上月+本月 committed)加總比例「軟」約束;0=關閉;default 3=兩月加起來比例偏差目標 ≤ 3 天。超出以 H14_SOFT_PENALTY 罰(不 INFEASIBLE):跨 attr(上月出現本月 attr 不允許的班種)會自動 fallback 不套 H14。與 H13 單期硬上限並存" },
                      { key:"H14_SOFT_PENALTY",       label:"H14 雙週超額每單位罰",   def:3000,  min:0, max:20000, cat:"S4 比例/公平", tip:"H14 雙期目標超出時,每 1 單位差距的罰值。default 3000(高於 DIST_PENALTY 1000,solver 會優先滿足 H14)。單位同 S4,以比例較小的一項為 1:每偏 1 天的單位 = 兩個比例數字相加 ÷ 較小的數字(例 1:1 = 2、1:2 = 3、2:3 = 2.5、3:7 ≈ 3.33;2:4 與 1:2 相同);設 0=完全不罰(等同關閉 H14)" },
                      { key:"SLACK_MAX_PER_NURSE",    label:"R2 每人少休上限(天)", def:0,     min:0, max:14,    cat:"S5 休假公平", tip:"R2:每位護理師可縮減應休天數的上限。default 0(不可縮減,強制休滿;人力不足時會 INFEASIBLE);拉高至 2-7 允許少休以降低失敗率。與「應休縮減差距硬性(L4)」搭配時,拉高此值可降低 INFEASIBLE 風險" },
                      { key:"OVER_OFF_PENALTY_HALF",  label:"R2 半職超休罰",     def:300,  min:0, max:20000, cat:"S5 休假公平",   tip:"R2:半職 OFF 天數超過應休 quota 每天罰(通常低於全職,鼓勵 solver 給半職多 OFF)" },
                      { key:"OVER_OFF_PENALTY_FULL",  label:"R2 全職超休罰",     def:1500, min:0, max:20000, cat:"S5 休假公平",   tip:"R2:全職 OFF 天數超過應休 quota 每天罰(比半職重 → 多餘 OFF 優先給半職填滿)" },
                      { key:"SLACK_PENALTY_HALF",     label:"R2 半職縮減應休罰", def:1000, min:0, max:20000, cat:"S5 休假公平",   tip:"R2:半職使用 off_slack(未達應休)每天罰(拉高 → 強逼給半職滿 OFF,配 OVER_OFF_HALF 低)" },
                      { key:"SLACK_PENALTY_FULL",     label:"R2 全職縮減應休罰", def:200,  min:0, max:20000, cat:"S5 休假公平",   tip:"R2:全職使用 off_slack(未達應休)每天罰(低於半職是刻意的:如果非要縮就縮全職)" },
                      { key:"SKILL_SPREAD_PENALTY",   label:"S5 應休縮減差距",   def:400,  min:0, max:20000, cat:"S5 休假公平", tip:"S5:各護理師縮減幅度差距罰(讓縮減平均分攤);配合 R2 應休配額" },
                      { key:"PREOFF_N_PENALTY",       label:"預約 OFF 前一天排 N", def:20000, min:0, max:20000, cat:"S5 休假公平", tip:"預約 OFF 前一天排大夜每次罰(需在休假規則勾選開啟)。調高=更不肯排;調低=較願意為了其他規則讓步" },
                      { key:"ISOLATED_WORK_PENALTY",  label:"S2 孤立上班日",     def:750,  min:0, max:20000, cat:"S2 孤立日",   tip:"S2:OFF-上班-OFF 只出來上一天罰;與 H18 每人硬上限並存" },
                      { key:"HT_ISOLATED_MULT",       label:"S2 半職孤立日倍率", def:2.5,  min:1, max:10,    step:0.1, cat:"S2 孤立日", tip:"S2:半職的孤立上班日 penalty × 倍率(半職工作天少易被排孤立日)" },
                      { key:"ISOLATED_MAX_TOTAL",     label:"全體孤立日總數硬上限",def:-1,  min:-1, max:100,  cat:"S2 孤立日", tip:"全體護理師 OFF-上班-OFF 總數硬上限(與 H18 每人上限並存)。-1=不限制(預設,讓 H18 每人上限把關);0=完全禁止(任何人都不能有);N>0 就是 ≤ N 天" },
                      { key:"ISO_MAX_PER_NURSE",      label:"H18 全職孤立日硬上限",def:2,   min:-1, max:10,   cat:"S2 孤立日", tip:"H18:每位全職整週期的孤立日硬上限。-1=不限制;0=完全禁止;N>0 就是 ≤ N;預設 2" },
                      { key:"ISO_MAX_PER_NURSE_HT",   label:"H18 半職孤立日硬上限",def:1,   min:-1, max:10,   cat:"S2 孤立日", tip:"H18:每位半職整週期的孤立日硬上限。-1=不限制;0=完全禁止;N>0 就是 ≤ N;預設 1" },
                      { key:"FIX_PENALTY",            label:"S3 固定班偏離",     def:1200,  min:0, max:20000, cat:"S3 固定班",   tip:"S3:固定班偏離其班種每格罰(與 H10 硬上限 ≤2 格並存)" },
                      { key:"ULTRA_SHORT_BLOCK_PENALTY", label:"S8 超短塊(1天)罰",  def:3000, min:0, max:20000, cat:"S8-S11 塊狀",     tip:"S8:同種班連續只 1 天(前後都不是同班)每塊罰;比 2 天塊更痛;全職套用" },
                      { key:"SHORT_BLOCK_PENALTY",    label:"S8 短塊(2天)罰",     def:800,  min:0, max:20000, cat:"S8-S11 塊狀",     tip:"S8:同種班連續 2 天每塊罰;比 1 天塊輕;全職套用" },
                      { key:"MID_BLOCK_REWARD",       label:"S9 中塊(3-4天)獎勵", def:1500, min:0, max:20000, cat:"S8-S11 塊狀",     tip:"S9:同種班連續 3-4 天每塊獎勵(建模時取負);讓 solver 主動堆中塊" },
                      { key:"LONG_BLOCK_PENALTY",     label:"S10 長塊(≥5天)罰",    def:800,  min:0, max:20000, cat:"S8-S11 塊狀",     tip:"S10:同種班連續 ≥5 天每塊罰(疲勞管理)" },
                      { key:"SEGMENT_PENALTY",        label:"S11 班種段數集中",   def:5000, min:0, max:20000, cat:"S8-S11 塊狀",     tip:"S11 軟罰:每人每種班 D/E/N 段數超過 1 每多 1 段罰(OFF/LA 穿透);讓每種班集中在月內一段。與 H20 段數硬上限並存" },
                      { key:"NO_LONG_OFF_PENALTY",    label:"S12 無長連休罰",     def:1000, min:0, max:20000, cat:"S8-S11 塊狀",     tip:"S12:全職應休 >8 天者,整期一次連續 N 天 OFF 也沒排出就扣分(N = 自動休連續上限)。設 0 = 關閉此規則;過高會讓 solver 變慢" },
                      { key:"TWO_OFF_EXTRA_REWARD",   label:"H17 連2休獎勵",    def:350,  min:0, max:20000, cat:"S8-S11 塊狀",     tip:"H17 額外:每多一次連續 2 天 OFF pair 獎勵(OFF-OFF-OFF 算 2 對,鼓勵 OFF 塊狀化)" },
                      { key:"SEG_HARD_CAP_2",         label:"H20 段數上限(輪班2種)", def:5,   min:0, max:20,     cat:"S8-S11 塊狀", tip:"H20 硬規則:輪班2種(DE/DN/EN)每人整週期「所有班種段數加總」上限;0=關閉。default 5(嚴),過緊會 INFEASIBLE 可調 6-8。半職、固定班不套用" },
                      { key:"SEG_HARD_CAP_3",         label:"H20 段數上限(輪班DEN)", def:6,   min:0, max:20,     cat:"S8-S11 塊狀", tip:"H20 硬規則:輪班DEN 每人整週期「所有班種段數加總」上限;0=關閉。default 6,過緊會 INFEASIBLE 可調 7-10。半職、固定班不套用" },
                      { key:"MENTOR_FOLLOW_PENALTY",  label:"S6 新人跟隨導師",   def:5000, min:0, max:20000, cat:"S6 新人",     tip:"S6:新人每天與導師不同班每格罰(要 ≥ EXCESS_SWITCH_PENALTY 才會真的跟)" },
                      { key:"SMOOTH_SWITCH_MULT",     label:"smooth 換班倍率",def:2,    min:1, max:5,     step:0.1, cat:"版本倍率", tip:"順班優先版的換班懲罰乘倍率(1.5~2.5 為佳)" },
                      { key:"FAIR_DIST_MULT",         label:"fair 比例倍率",  def:2,    min:1, max:5,     step:0.1, cat:"版本倍率", tip:"公平優先版的比例懲罰乘倍率" },
                      { key:"MAIN_SOLVE_SECONDS",     label:"求解時限(秒)",   def:180,  min:30,max:600,   cat:"求解器",   tip:"CP-SAT 每個 profile 最多跑幾秒才停(90/180 各有優缺)。可被 profile 專屬設定覆蓋" },
                      { key:"MAIN_SOLVE_SECONDS_BALANCED", label:"balanced 求解秒數", def:120, min:0, max:600, cat:"求解器", tip:"平衡版專屬。留 0 用通用值。因 balanced 較常走 seed fallback,建議 100-120 避 Railway 300s 上限" },
                      { key:"MAIN_SOLVE_SECONDS_SMOOTH", label:"smooth 求解秒數", def:120, min:0, max:600, cat:"求解器", tip:"順班優先版專屬。留 0 用通用值" },
                      { key:"MAIN_SOLVE_SECONDS_FAIR", label:"fair 求解秒數", def:120, min:0, max:600, cat:"求解器", tip:"公平優先版專屬。留 0 用通用值" },
                      { key:"MAIN_SOLVE_WORKERS",     label:"求解 CPU 數",    def:4,    min:1, max:16,    cat:"求解器",   tip:"CP-SAT 平行執行緒數(Hobby 給的 vCPU 越多可越大)" },
                      { key:"LOCAL_RESOLVE_ENABLED",  label:"局部re-solve開關",def:1,   min:0, max:1,     cat:"求解器",   tip:"主 solve 後 gap > 閾值時,挑分數最高的護理師固定其他人再 solve,突破 local minima;0=關閉,1=啟用" },
                      { key:"LOCAL_RESOLVE_SECONDS",  label:"局部re-solve時限",def:60,  min:10,max:600,   cat:"求解器",   tip:"局部 re-solve 最多跑幾秒" },
                      { key:"LOCAL_RESOLVE_HOTSPOTS", label:"熱點護理師人數",  def:5,   min:1, max:10,    cat:"求解器",   tip:"每次局部 re-solve 挑分數最高的 N 位護理師 optimize,其他人固定當前解" },
                      { key:"LOCAL_RESOLVE_MIN_GAP",  label:"觸發gap閾值(%)", def:20,  min:0, max:200,   cat:"求解器",   tip:"主 solve 完成後 gap 超過此值才啟動局部 re-solve;過低會頻繁觸發浪費時間" },
                    ];
                    const cats = Array.from(new Set(PENALTY_META.map(m => m.cat)));
                    // 常用 5 類(其他摺進「更多」);搜尋模式下不受此限制
                    const PRIMARY_CATS = ["S1 順班", "S4 比例/公平", "S8-S11 塊狀", "S5 休假公平", "S2 孤立日", "求解器"];
                    const primaryCats = PRIMARY_CATS.filter(c => cats.includes(c));
                    const moreCats = cats.filter(c => !PRIMARY_CATS.includes(c));
                    const q = advSearch.trim().toLowerCase();
                    const filtered = PENALTY_META.filter(m => {
                      if (advCat !== "all" && m.cat !== advCat) return false;
                      if (!q) return true;
                      return m.label.toLowerCase().includes(q)
                        || m.key.toLowerCase().includes(q)
                        || m.tip.toLowerCase().includes(q)
                        || m.cat.toLowerCase().includes(q);
                    });
                    // 一律由用戶手動點 ⌄ 展開(搜尋或選分類都不自動展開)
                    return (
                      <div style={{ background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:10, padding:"12px 14px" }}>
                        <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
                          {/* 搜尋 + 預設方案 */}
                          <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"wrap" }}>
                            <input
                              placeholder="🔍 搜尋規則名、代號、說明…"
                              value={advSearch}
                              onChange={e => setAdvSearch(e.target.value)}
                              style={{ flex:1, minWidth:180, border:"1px solid #e5e7eb", borderRadius:6, padding:"6px 10px", fontSize:13, fontFamily:"inherit", background:"#fff" }}
                            />
                            <button className="btn btn-sm btn-gray"
                              onClick={() => setPenaltyForm({})}>全部重置</button>
                          </div>
                          {/* 分類 chip:預設只顯示 5 常用 + 更多 */}
                          <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                            {(() => {
                              const showCats = advShowMoreCats ? [...primaryCats, ...moreCats] : primaryCats;
                              const items: Array<[string, string]> = [["all","全部"] as [string, string]].concat(showCats.map(c => [c, c] as [string, string]));
                              return items.map(([val, label]) => {
                                const active = advCat === val;
                                const count = val === "all" ? PENALTY_META.length : PENALTY_META.filter(m => m.cat === val).length;
                                // 顯示時移除代號前綴(S1/H14 等),保留純語意
                                const displayLabel = val === "all" ? label : label.replace(/^[HSLR]\d+\s+/, "");
                                return (
                                  <span key={val} onClick={() => setAdvCat(val)} style={{
                                    fontSize:11, padding:"3px 10px", borderRadius:999,
                                    border:`1px solid ${active ? "#2563eb" : "#e5e7eb"}`,
                                    background: active ? "#2563eb" : "#fff",
                                    color: active ? "#fff" : "#6b7280",
                                    cursor:"pointer", userSelect:"none", whiteSpace:"nowrap",
                                  }}>{displayLabel} <span style={{ opacity:0.7, marginLeft:3 }}>{count}</span></span>
                                );
                              });
                            })()}
                            {moreCats.length > 0 && (
                              <span onClick={() => setAdvShowMoreCats(v => !v)} style={{
                                fontSize:11, padding:"3px 10px", borderRadius:999,
                                border:"1px dashed #cbd5e1", background:"transparent", color:"#64748b",
                                cursor:"pointer", userSelect:"none", whiteSpace:"nowrap",
                              }}>{advShowMoreCats ? "收起" : `更多 ${moreCats.length}`} <span style={{ fontSize:10, marginLeft:2 }}>{advShowMoreCats ? "⌃" : "⌄"}</span></span>
                            )}
                          </div>
                          {/* 列表 */}
                          {filtered.length === 0 ? (
                            <div style={{ padding:20, textAlign:"center", color:"#9ca3af", fontSize:13 }}>
                              沒有符合條件的項目
                            </div>
                          ) : (
                            <div>
                              {filtered.map(m => {
                                const v = penaltyForm[m.key];
                                const isOverride = v !== undefined && v !== null && Number(v) !== m.def;
                                // 顯示時去掉代號前綴(S1/H14 等),只保留語意名稱
                                const text = m.label.replace(/^[HSLR]\d+\s+/, "");
                                // 從 label 擷取代號判斷硬/軟規則,給 key 標籤上色
                                // H 開頭=硬(粉紅底),S/L/R 開頭=軟(淡紫底);H14 是軟規則特例
                                const codeMatch = m.label.match(/^([HSLR]\d+)\s+/);
                                const codePrefix = codeMatch?.[1] || "";
                                const SOFT_H_CODES = new Set(["H14"]);
                                const isHard = codePrefix.startsWith("H") && !SOFT_H_CODES.has(codePrefix);
                                const keyBg = isHard ? "#fee2e2" : "#eef2ff";
                                const keyFg = isHard ? "#991b1b" : "#4f46e5";
                                const expanded = advExpanded.has(m.key);
                                const toggleExpand = () => {
                                  setAdvExpanded(p => { const n = new Set(p); if (n.has(m.key)) n.delete(m.key); else n.add(m.key); return n; });
                                };
                                const inputEl = (
                                  <input
                                    type="number"
                                    value={v ?? ""}
                                    placeholder={String(m.def)}
                                    min={m.min}
                                    max={m.max}
                                    step={m.step ?? 1}
                                    onClick={e => e.stopPropagation()}
                                    onChange={e => {
                                      const s = e.target.value;
                                      setPenaltyForm(p => {
                                        if (s === "") { const { [m.key]:_, ...rest } = p; return rest; }
                                        return { ...p, [m.key]: Number(s) };
                                      });
                                    }}
                                    style={{ width:"100%", border:`1px solid ${isOverride ? "#fde68a" : "#e5e7eb"}`, background: isOverride ? "#fef3c7" : "#fff", borderRadius:5, padding:"4px 6px", fontSize:12, textAlign:"right", fontFamily:"inherit" }}
                                  />
                                );
                                return (
                                  <Fragment key={m.key}>
                                    {!expanded ? (
                                      <div
                                        onClick={toggleExpand}
                                        style={{ display:"grid", gridTemplateColumns:"1fr 90px 24px", gap:10, padding:"10px 4px", borderBottom:"1px solid #f1f5f9", alignItems:"center", cursor:"pointer" }}
                                      >
                                        <div style={{ fontSize:13, color:"#1f2937" }}>{text}</div>
                                        {inputEl}
                                        <span style={{ fontSize:14, color:"#94a3b8", textAlign:"center", userSelect:"none" }}>⌄</span>
                                      </div>
                                    ) : (
                                      <div style={{ background:"#fafafa", borderBottom:"1px solid #f1f5f9", padding:"10px 10px 12px", margin:"0 -10px" }}>
                                        <div
                                          onClick={toggleExpand}
                                          style={{ display:"grid", gridTemplateColumns:"1fr 90px 24px", gap:10, alignItems:"center", cursor:"pointer" }}
                                        >
                                          <div style={{ fontSize:13, fontWeight:500, color:"#1f2937" }}>{text}</div>
                                          {inputEl}
                                          <span style={{ fontSize:14, color:"#94a3b8", textAlign:"center", userSelect:"none" }}>⌃</span>
                                        </div>
                                        <div style={{ fontSize:11, color:"#64748b", marginTop:8, display:"flex", gap:6, alignItems:"center", flexWrap:"wrap" }}>
                                          <span style={{ fontFamily:"monospace", fontSize:10, background:keyBg, color:keyFg, padding:"1px 5px", borderRadius:3 }} title={isHard ? "硬規則" : "軟規則"}>{m.key}</span>
                                          <span>· 預設 {m.def}</span>
                                          <span style={{ flex:1 }} />
                                          <button
                                            type="button"
                                            className="btn btn-sm btn-gray"
                                            style={{ padding:"2px 8px", fontSize:11 }}
                                            onClick={e => { e.stopPropagation(); setPenaltyForm(p => { const { [m.key]:_, ...rest } = p; return rest; }); }}
                                            title="清除此欄位使用預設值"
                                          >重置</button>
                                        </div>
                                        <div style={{ fontSize:12, color:"#334155", background:"#fff", border:"1px solid #e5e7eb", padding:"8px 10px", borderRadius:6, lineHeight:1.6, marginTop:8 }}>
                                          {m.tip}
                                        </div>
                                      </div>
                                    )}
                                  </Fragment>
                                );
                              })}
                            </div>
                          )}
                          {advCat === "S5 休假公平" && (
                            <div style={{ background:"#fff", border:"1px solid #e5e7eb", borderRadius:8, padding:"12px 14px" }}>
                              <div style={{ fontSize:12, fontWeight:600, marginBottom:6, color:"#1f2937" }}>📊 範例:10 人共需縮減 10 天應休,三類罰值如何互動</div>
                              <div style={{ fontSize:11, color:"#64748b", marginBottom:10, lineHeight:1.6 }}>
                                3 項規則擇優互補,不重複:<br/>
                                • <b>半/全職縮減應休罰</b> = 總量(少休每天 × penalty,半職 1000、全職 200)<br/>
                                • <b>應休縮減差距</b> = 分配(max − min slack × 400)
                              </div>
                              <div style={{ overflowX:"auto" }}>
                                <table style={{ width:"100%", fontSize:11, borderCollapse:"collapse" }}>
                                  <thead>
                                    <tr style={{ background:"#f8fafc", color:"#475569" }}>
                                      <th style={{ textAlign:"left", padding:"4px 6px" }}>方案</th>
                                      <th style={{ textAlign:"center", padding:"4px 6px" }}>半職扛</th>
                                      <th style={{ textAlign:"center", padding:"4px 6px" }}>全職扛</th>
                                      <th style={{ textAlign:"right", padding:"4px 6px" }}>總量罰</th>
                                      <th style={{ textAlign:"center", padding:"4px 6px" }}>spread</th>
                                      <th style={{ textAlign:"right", padding:"4px 6px" }}>公平罰</th>
                                      <th style={{ textAlign:"right", padding:"4px 6px" }}>總罰</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    <tr style={{ background:"#dcfce7" }}>
                                      <td style={{ padding:"4px 6px" }}>A. 全員各 1 天</td>
                                      <td style={{ textAlign:"center", padding:"4px 6px" }}>1×1000</td>
                                      <td style={{ textAlign:"center", padding:"4px 6px" }}>9×200=1800</td>
                                      <td style={{ textAlign:"right", padding:"4px 6px" }}>2800</td>
                                      <td style={{ textAlign:"center", padding:"4px 6px" }}>0</td>
                                      <td style={{ textAlign:"right", padding:"4px 6px" }}>0</td>
                                      <td style={{ textAlign:"right", padding:"4px 6px", fontWeight:700, color:"#15803d" }}>2800 ✓</td>
                                    </tr>
                                    <tr>
                                      <td style={{ padding:"4px 6px", borderTop:"1px solid #f1f5f9" }}>B. 1 個全職扛 10 天</td>
                                      <td style={{ textAlign:"center", padding:"4px 6px", borderTop:"1px solid #f1f5f9" }}>0</td>
                                      <td style={{ textAlign:"center", padding:"4px 6px", borderTop:"1px solid #f1f5f9" }}>10×200=2000</td>
                                      <td style={{ textAlign:"right", padding:"4px 6px", borderTop:"1px solid #f1f5f9" }}>2000</td>
                                      <td style={{ textAlign:"center", padding:"4px 6px", borderTop:"1px solid #f1f5f9" }}>10</td>
                                      <td style={{ textAlign:"right", padding:"4px 6px", borderTop:"1px solid #f1f5f9" }}>4000</td>
                                      <td style={{ textAlign:"right", padding:"4px 6px", fontWeight:600, borderTop:"1px solid #f1f5f9" }}>6000</td>
                                    </tr>
                                    <tr>
                                      <td style={{ padding:"4px 6px", borderTop:"1px solid #f1f5f9" }}>C. 1 半職 + 1 全職 各 5 天</td>
                                      <td style={{ textAlign:"center", padding:"4px 6px", borderTop:"1px solid #f1f5f9" }}>5×1000</td>
                                      <td style={{ textAlign:"center", padding:"4px 6px", borderTop:"1px solid #f1f5f9" }}>5×200</td>
                                      <td style={{ textAlign:"right", padding:"4px 6px", borderTop:"1px solid #f1f5f9" }}>6000</td>
                                      <td style={{ textAlign:"center", padding:"4px 6px", borderTop:"1px solid #f1f5f9" }}>5</td>
                                      <td style={{ textAlign:"right", padding:"4px 6px", borderTop:"1px solid #f1f5f9" }}>2000</td>
                                      <td style={{ textAlign:"right", padding:"4px 6px", fontWeight:600, borderTop:"1px solid #f1f5f9" }}>8000</td>
                                    </tr>
                                  </tbody>
                                </table>
                              </div>
                              <div style={{ fontSize:11, color:"#15803d", marginTop:8, fontWeight:500 }}>→ solver 會選 A(總罰最低),以全職分攤為主、半職盡量滿休</div>
                            </div>
                          )}
                          <div style={{ fontSize:11, color:"#64748b", background:"#fffbeb", border:"1px solid #fde68a", borderRadius:6, padding:"6px 10px" }}>
                            💡 空欄位＝用預設值。優先順序:此頁設定 &gt; Railway env &gt; 硬編預設。黃底=個人覆蓋值(非預設)。展開後代碼顏色:粉紅=硬規則、淡紫=軟規則。
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                </div>
                {/* ── sticky 底部儲存條 (隨當前子分頁切換按鈕) */}
                {(() => {
                  const rulesDirty = JSON.stringify(rulesForm) !== JSON.stringify(savedRules);
                  const penaltyDirty = JSON.stringify(penaltyForm) !== JSON.stringify(savedPenalty);
                  const inAdvanced = rulesSubTab === "advanced";
                  // 非 advanced 分頁也可能有 penaltyForm 的變更(例:「休假與連班」的公平硬約束 checkbox 改 SLACK_SPREAD_HARD_CAP / OVER_SPREAD_HARD_CAP)
                  // saveSchedulingRules("all") 的 payload 本就含 penalties(line 1831),所以 penaltyDirty 也應啟用儲存按鈕
                  const dirty = inAdvanced ? penaltyDirty : (rulesDirty || penaltyDirty);
                  return (
                    <div style={{
                      position:"sticky", bottom:0, background:"#fff",
                      borderTop:"1px solid #e5e7eb", padding:"10px 16px",
                      margin:"16px -16px -14px", display:"flex", gap:8,
                      justifyContent:"flex-end", alignItems:"center", zIndex:1,
                    }}>
                      <div style={{ marginRight:"auto", fontSize:12, color: dirty ? "#f59e0b" : "#9ca3af", display:"flex", alignItems:"center", gap:4 }}>
                        {dirty ? "● 有未儲存變更" : (inAdvanced ? "進階調參已儲存" : "排班規則已儲存")}
                      </div>
                      {inAdvanced ? (
                        <button
                          className="btn btn-primary"
                          style={{ background:"#6366f1", borderColor:"#6366f1", opacity: savingRules === "penalties" ? 0.6 : 1 }}
                          disabled={savingRules !== null || !penaltyDirty}
                          onClick={() => saveSchedulingRules("penalties")}
                        >
                          {savingRules === "penalties" ? "儲存中…" : "儲存進階調參"}
                        </button>
                      ) : (
                        <button
                          className="btn btn-primary"
                          style={{ opacity: savingRules === "all" ? 0.6 : 1 }}
                          disabled={savingRules !== null || !dirty}
                          onClick={() => saveSchedulingRules("all")}
                        >
                          {savingRules === "all" ? "儲存中…" : "儲存排班規則"}
                        </button>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* 輪班比例設定 */}
            <div className="card">
              <div className="card-head"><div style={{ fontSize:15, fontWeight:700 }}>輪班比例設定</div></div>
              <div className="card-body">
                <div className="fl">
                  <div style={{ fontSize:12, color:"#9ca3af", marginBottom:4 }}>設定各輪班屬性中每種班別的比例，預設為均等分配</div>
                  <div className="frow">
                    {([
                      {key:"DE", d:"de_d", e:"de_e", label:"輪班DE", desc:"D：E"},
                      {key:"EN", d:"en_e", e:"en_n", label:"輪班EN", desc:"E：N"},
                      {key:"DN", d:"dn_d", e:"dn_n", label:"輪班DN", desc:"D：N"},
                    ] as const).map(cfg => (
                      <div key={cfg.key}>
                        <label className="flabel">{cfg.label}（{cfg.desc}）</label>
                        <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                          <NumInput min={1} max={99} value={(ratioForm as any)[cfg.d]}
                            onChange={n => setRatioForm(p=>({...p,[cfg.d]:n}))}
                            style={{ width:54, border:"1px solid #e5e7eb", borderRadius:7, padding:"5px 8px", fontFamily:"inherit", fontSize:13 }} />
                          <span style={{ color:"#9ca3af" }}>：</span>
                          <NumInput min={1} max={99} value={(ratioForm as any)[cfg.e]}
                            onChange={n => setRatioForm(p=>({...p,[cfg.e]:n}))}
                            style={{ width:54, border:"1px solid #e5e7eb", borderRadius:7, padding:"5px 8px", fontFamily:"inherit", fontSize:13 }} />
                        </div>
                      </div>
                    ))}
                    <div>
                      <label className="flabel">輪班DEN（D：E：N）</label>
                      <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                        {(["den_d","den_e","den_n"] as const).map((k,i) => (
                          <Fragment key={k}>
                            {i > 0 && <span style={{ color:"#9ca3af" }}>：</span>}
                            <NumInput min={1} max={99} value={ratioForm[k]}
                              onChange={n => setRatioForm(p=>({...p,[k]:n}))}
                              style={{ width:54, border:"1px solid #e5e7eb", borderRadius:7, padding:"5px 8px", fontFamily:"inherit", fontSize:13 }} />
                          </Fragment>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* 個別護理師比例覆蓋 */}
                  <div style={{ borderTop:"1px solid #f3f4f6", paddingTop:16, marginTop:4 }}>
                    <div style={{ display:"flex", alignItems:"flex-start", justifyContent:"space-between", marginBottom:10 }}>
                      <div>
                        <div style={{ fontSize:13, fontWeight:700, color:"#374151" }}>個別護理師比例覆蓋</div>
                        <div style={{ fontSize:11, color:"#9ca3af" }}>列表中的護理師優先使用個人比例，其他人套用全域預設</div>
                      </div>
                      <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                        <button className="btn btn-outline" style={{ fontSize:12, padding:"4px 12px" }}
                          onClick={() => {
                            const taken = new Set(ratioOverrides.map(o => o.nurse_uid));
                            const first = nurseUsers.find(u => isRotationAttr(u.attr) && !taken.has(u.uid));
                            if (!first) return;
                            setRatioOverrides(prev => [...prev, { nurse_uid: first.uid, ratio: defaultRatioForAttr(first.attr) }]);
                          }}
                          disabled={nurseUsers.filter(u => isRotationAttr(u.attr) && !ratioOverrides.some(o => o.nurse_uid === u.uid)).length === 0}
                        >＋ 新增</button>
                      </div>
                    </div>

                    {ratioOverrides.length === 0 ? (
                      <div style={{ padding:16, background:"#f9fafb", borderRadius:8, border:"1px dashed #d1d5db", textAlign:"center", fontSize:13, color:"#9ca3af", marginTop:6 }}>
                        尚無個別設定
                      </div>
                    ) : isMobile ? (
                      // 手機:一人一張卡,姓名/屬性/比例整齊分行,避免 table 擠爆
                      <div style={{ marginTop:6, display:"flex", flexDirection:"column", gap:10 }}>
                        {ratioOverrides.map((ov, idx) => {
                          const nurse = users.find(u => u.uid === ov.nurse_uid);
                          const nurseAttr = nurse?.attr ?? "";
                          const availableKeys = attrShifts(nurseAttr);
                          const takenUids = new Set(ratioOverrides.filter((_, i) => i !== idx).map(o => o.nurse_uid));
                          const candidateNurses = nurseUsers.filter(u => isRotationAttr(u.attr) && !takenUids.has(u.uid));
                          return (
                            <div key={idx} style={{ background:"#fff", border:"1px solid #f3f4f6", borderRadius:10, padding:12, display:"grid", gridTemplateColumns:"1fr auto", gap:"8px 10px", alignItems:"center" }}>
                              <div style={{ display:"flex", alignItems:"center", gap:8, minWidth:0 }}>
                                <select value={ov.nurse_uid}
                                  onChange={e => {
                                    const newUid = e.target.value;
                                    const newNurse = users.find(u => u.uid === newUid);
                                    const newAttr = newNurse?.attr ?? "";
                                    setRatioOverrides(prev => prev.map((o, i) => i === idx
                                      ? { nurse_uid: newUid, ratio: defaultRatioForAttr(newAttr) }
                                      : o));
                                  }}
                                  style={{ flex:1, minWidth:0, border:"1px solid #e5e7eb", borderRadius:6, padding:"6px 8px", fontSize:14, fontFamily:"inherit", fontWeight:600, color:"#111827", background:"#fff" }}>
                                  {candidateNurses.map(u => (
                                    <option key={u.uid} value={u.uid}>{u.name}</option>
                                  ))}
                                </select>
                                <span style={{ fontSize:11, background:"#eff6ff", color:"#1d4ed8", padding:"3px 8px", borderRadius:999, fontWeight:600, whiteSpace:"nowrap" }}>{nurseAttr || "—"}</span>
                              </div>
                              <button onClick={() => setRatioOverrides(prev => prev.filter((_, i) => i !== idx))}
                                style={{ background:"none", border:"none", color:"#9ca3af", cursor:"pointer", fontSize:18, lineHeight:1, padding:"4px 6px" }}
                                title="移除此覆蓋">✕</button>
                              <div style={{ gridColumn:"1 / -1" }}>
                                {availableKeys.length > 0 ? (
                                  <div style={{ display:"flex", alignItems:"center", gap:4, background:"#fafafa", borderRadius:6, padding:"8px 10px", justifyContent:"center" }}>
                                    {availableKeys.map((k, ki) => (
                                      <Fragment key={k}>
                                        {ki > 0 && <span style={{ color:"#d1d5db", fontWeight:700 }}>:</span>}
                                        <span style={{ fontSize:12, fontWeight:700, color:"#374151", minWidth:12, textAlign:"center" }}>{k}</span>
                                        <NumInput min={1} max={99}
                                          value={ov.ratio[k] ?? 1}
                                          onChange={n => setRatioOverrides(prev => prev.map((o, i) => i === idx
                                            ? { ...o, ratio: { ...o.ratio, [k]: n } }
                                            : o))}
                                          style={{ width:46, border:"1px solid #d1d5db", borderRadius:6, padding:"5px 4px", fontFamily:"inherit", fontSize:14, fontWeight:600, textAlign:"center", background:"#fff" }} />
                                      </Fragment>
                                    ))}
                                  </div>
                                ) : (
                                  <span style={{ fontSize:12, color:"#ef4444" }}>屬性已非輪班，比例無效</span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div style={{ marginTop:6, background:"#fff", borderRadius:8, border:"1px solid #f3f4f6", overflow:"hidden" }}>
                        <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13 }}>
                          <thead>
                            <tr style={{ color:"#6b7280", fontSize:12, background:"#fafafa" }}>
                              <th style={{ textAlign:"left",  padding:"8px 12px", fontWeight:500 }}>護理師</th>
                              <th style={{ textAlign:"left",  padding:"8px 12px", fontWeight:500, width:90 }}>屬性</th>
                              <th style={{ textAlign:"left",  padding:"8px 12px", fontWeight:500 }}>比例設定</th>
                              <th style={{ width:40 }}></th>
                            </tr>
                          </thead>
                          <tbody>
                            {ratioOverrides.map((ov, idx) => {
                              const nurse = users.find(u => u.uid === ov.nurse_uid);
                              const nurseAttr = nurse?.attr ?? "";
                              const availableKeys = attrShifts(nurseAttr);
                              const takenUids = new Set(ratioOverrides.filter((_, i) => i !== idx).map(o => o.nurse_uid));
                              const candidateNurses = nurseUsers.filter(u => isRotationAttr(u.attr) && !takenUids.has(u.uid));
                              const inputStyle = { width:46, border:"1px solid #e5e7eb", borderRadius:6, padding:"3px 6px", fontFamily:"inherit", fontSize:13, textAlign:"center" as const };
                              return (
                                <tr key={idx} style={{ borderTop:"1px solid #f3f4f6" }}>
                                  <td style={{ padding:"8px 12px" }}>
                                    <select value={ov.nurse_uid}
                                      onChange={e => {
                                        const newUid = e.target.value;
                                        const newNurse = users.find(u => u.uid === newUid);
                                        const newAttr = newNurse?.attr ?? "";
                                        setRatioOverrides(prev => prev.map((o, i) => i === idx
                                          ? { nurse_uid: newUid, ratio: defaultRatioForAttr(newAttr) }
                                          : o));
                                      }}
                                      style={{ border:"1px solid #e5e7eb", borderRadius:6, padding:"4px 8px", fontSize:13, fontFamily:"inherit", maxWidth:160 }}>
                                      {candidateNurses.map(u => (
                                        <option key={u.uid} value={u.uid}>{u.name}</option>
                                      ))}
                                    </select>
                                  </td>
                                  <td style={{ padding:"8px 12px" }}>
                                    <span style={{ fontSize:11, background:"#f3f4f6", color:"#6b7280", padding:"2px 7px", borderRadius:4 }}>{nurseAttr || "—"}</span>
                                  </td>
                                  <td style={{ padding:"8px 12px" }}>
                                    {availableKeys.length > 0 ? (
                                      <div style={{ display:"flex", alignItems:"center", gap:6, flexWrap:"wrap" }}>
                                        {availableKeys.map((k, ki) => (
                                          <span key={k} style={{ display:"flex", alignItems:"center", gap:3 }}>
                                            {ki > 0 && <span style={{ color:"#d1d5db" }}>:</span>}
                                            <span style={{ fontSize:12, fontWeight:600, color:"#6b7280" }}>{k}</span>
                                            <NumInput min={1} max={99}
                                              value={ov.ratio[k] ?? 1}
                                              onChange={n => setRatioOverrides(prev => prev.map((o, i) => i === idx
                                                ? { ...o, ratio: { ...o.ratio, [k]: n } }
                                                : o))}
                                              style={inputStyle} />
                                          </span>
                                        ))}
                                      </div>
                                    ) : (
                                      <span style={{ fontSize:12, color:"#ef4444" }}>屬性已非輪班，比例無效</span>
                                    )}
                                  </td>
                                  <td style={{ textAlign:"center", padding:"8px 12px" }}>
                                    <button onClick={() => setRatioOverrides(prev => prev.filter((_, i) => i !== idx))}
                                      style={{ background:"none", border:"none", color:"#9ca3af", cursor:"pointer", fontSize:16, lineHeight:1, padding:"2px 4px" }}
                                      title="移除此覆蓋">✕</button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div style={{ display:"flex", gap:12, alignItems:"flex-start", flexWrap:"wrap" }}>
                    <button className="btn btn-outline" onClick={calcRatioDays}
                      disabled={!cycleIsSet}>
                      試算比例天數
                    </button>
                    {!cycleIsSet && <span style={{ fontSize:12, color:"#9ca3af", alignSelf:"center" }}>需先設定排班週期才可試算</span>}
                  </div>

                  {ratioCalc && (
                    <div style={{ background:"#eff6ff", border:"1px solid #bfdbfe", borderRadius:10, padding:"12px 16px" }}>
                      <div style={{ fontSize:13, fontWeight:700, color:"#1d4ed8", marginBottom:8 }}>
                        試算結果（週期 {cycle.period_days} 天，全職休 {fullTimeOff} 天，半職休 {partTimeOff} 天）
                      </div>
                      {ratioCalc.map((r, i) => (
                        <div key={i} style={{ fontSize:13, color: r.isOverride ? "#1d4ed8" : "#374151", marginBottom:4 }}>
                          <b>{r.label}：</b>{r.days}
                          {r.isOverride && <span style={{ fontSize:11, color:"#2563eb", marginLeft:6 }}>▲ 個別覆蓋</span>}
                        </div>
                      ))}
                      <div style={{ fontSize:11, color:"#6b7280", marginTop:6 }}>※ 彈性 ±1～3 天視實際排班調整</div>
                    </div>
                  )}

                  {/* 統一底部儲存列 */}
                  {(() => {
                    const ratioDirty = savedRatio != null && (
                      JSON.stringify(ratioForm) !== JSON.stringify(savedRatio) ||
                      JSON.stringify(ratioOverrides) !== JSON.stringify(savedRatioOverrides)
                    );
                    return (
                      <div style={{ display:"flex", justifyContent:"center", alignItems:"center", gap:14, marginTop:20, paddingTop:16, borderTop:"1px solid #f3f4f6" }}>
                        {ratioDirty && <span style={{ fontSize:13, color:"#dc2626", fontWeight:600 }}>● 未儲存</span>}
                        <button
                          className="btn btn-primary"
                          style={{ padding:"8px 24px", fontSize:14, opacity: (savingRules === "ratio" || !ratioDirty) ? 0.6 : 1 }}
                          disabled={savingRules !== null || !ratioDirty}
                          onClick={() => saveSchedulingRules("ratio")}
                        >
                          {savingRules === "ratio" ? "儲存中…" : "儲存輪班比例"}
                        </button>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>

            {/* ─── 🚪 人員去留 ─────────────────────────── */}
            <div className="card">
              <div className="card-head" style={{ display:"flex", alignItems:"flex-start", justifyContent:"space-between" }}>
                <div>
                  <div style={{ fontSize:16, fontWeight:700 }}>🚪 人員去留</div>
                  <span style={{ fontSize:12, color:"#6b7280" }}>離職後不計入排班池</span>
                </div>
                <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                  <button className="btn btn-outline" style={{ fontSize:12, padding:"4px 12px" }}
                    onClick={() => setTermDialog({ uid: "", date: cycle.start_date || "" })}>
                    ＋ 新增
                  </button>
                </div>
              </div>
              <div className="card-body">
                <div style={{ fontSize:12, color:"#6b7280", marginBottom:10, lineHeight:1.6 }}>
                  設定本週期內預計離職的護理師,系統會自動把離職日之後的天數從模型中排除。改日期或按 ✕ 清除後,需按下方「儲存人員去留」才會真的送出。
                </div>
                {activeTerminated.length === 0 ? (
                  <div style={{ padding:16, background:"#f9fafb", borderRadius:8, border:"1px dashed #d1d5db", textAlign:"center", fontSize:13, color:"#9ca3af" }}>
                    本週期尚無離職名單
                  </div>
                ) : (
                  <div style={{ background:"#fff", borderRadius:8, border:"1px solid #f3f4f6", overflow:"hidden" }}>
                    <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13 }}>
                      <thead>
                        <tr style={{ color:"#6b7280", fontSize:12, background:"#fafafa" }}>
                          <th style={{ textAlign:"left",  padding:"8px 12px", fontWeight:500 }}>護理師</th>
                          <th style={{ textAlign:"left",  padding:"8px 12px", fontWeight:500, width:70 }}>職階</th>
                          <th style={{ textAlign:"center", padding:"8px 12px", fontWeight:500, width:140 }}>最後上班日</th>
                          <th style={{ textAlign:"center", padding:"8px 12px", fontWeight:500, width:90 }}>在職天數</th>
                          <th style={{ width:40 }}></th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeTerminated.map(u => {
                          // 顯示值優先用 staged 中的,其次 DB 值;staged 為 null 表示要清除(顯示空值)
                          const stagedDate = u.uid in termStaged ? termStaged[u.uid] : u.terminated_at;
                          const isDirty = u.uid in termStaged;
                          const effDate = stagedDate ?? "";
                          const eff = effDaysInCycle(effDate || null);
                          return (
                            <tr key={u.uid} style={{ borderTop:"1px solid #f3f4f6", background: isDirty ? "#fef3c7" : undefined }}>
                              <td style={{ padding:"10px 12px", fontWeight:500 }}>
                                {u.name}
                                {isDirty && <span style={{ fontSize:10, color:"#92400e", marginLeft:6, background:"#fde68a", padding:"1px 6px", borderRadius:3 }}>未存</span>}
                              </td>
                              <td style={{ padding:"10px 12px", color:"#6b7280" }}>
                                <span style={{ fontSize:11, background:"#f3f4f6", padding:"2px 7px", borderRadius:4 }}>{u.halftime ? "半職" : "全職"}</span>
                              </td>
                              <td style={{ textAlign:"center", padding:"10px 12px" }}>
                                <DatePicker value={effDate}
                                  onChange={v => setTermStaged(p => ({ ...p, [u.uid]: v || null }))}
                                  style={{ width:130, height:28, fontSize:12, textAlign:"center", border:"1px solid #e5e7eb", borderRadius:6, fontFamily:"inherit" }} />
                              </td>
                              <td style={{ textAlign:"center", padding:"10px 12px", fontWeight:500 }}>{eff} 天</td>
                              <td style={{ textAlign:"center", padding:"10px 12px" }}>
                                <button
                                  onClick={() => setTermStaged(p => ({ ...p, [u.uid]: null }))}
                                  style={{ background:"none", border:"none", color:"#9ca3af", cursor:"pointer", fontSize:16, padding:"2px 4px" }}
                                  title="取消離職(清除離職日;需按儲存才生效)">✕</button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                {/* 統一底部儲存列 */}
                {(() => {
                  const termDirty = Object.keys(termStaged).length > 0;
                  return (
                    <div style={{ display:"flex", justifyContent:"center", alignItems:"center", gap:14, marginTop:20, paddingTop:16, borderTop:"1px solid #f3f4f6" }}>
                      {termDirty && <span style={{ fontSize:13, color:"#dc2626", fontWeight:600 }}>● 未儲存 ({Object.keys(termStaged).length} 筆)</span>}
                      <button
                        className="btn btn-primary"
                        style={{ padding:"8px 24px", fontSize:14, opacity: (savingTerm || !termDirty) ? 0.6 : 1 }}
                        disabled={savingTerm || !termDirty}
                        onClick={flushTermStaged}
                        title={!termDirty ? "沒有未儲存變更" : `儲存 ${Object.keys(termStaged).length} 筆變更`}
                      >
                        {savingTerm ? "儲存中…" : "儲存人員去留"}
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>

          </div>
        )}

        {/* ══════════════════════════════════
            Tab: 規則總覽（唯讀說明）
        ══════════════════════════════════ */}
        {tab === "rules_overview" && (() => {
          type Row = { no: string; title: string; desc?: string };
          // H11 動態抓取「班別設定 → 放假/調整類」目前設定的代碼
          const _offCodes = offShifts.map(s => s.code).filter(Boolean);
          const H11_DESC = _offCodes.length
            ? `目前包含：${_offCodes.join("、")}（來自「班別設定 → 放假/調整類」，自動同步）。最高優先鎖定，不佔應休名額`
            : "尚未設定放假/調整類班別（請至「班別設定」新增）";
          // H14 行政班也從「上班類」自動抓（admin_only 或非 D/E/N 的 code）
          const _adminCodes = workShifts.filter(s => s.code && (s.admin_only || !["D","E","N"].includes(s.code))).map(s => s.code);
          const H14_DESC = _adminCodes.length
            ? `目前包含：${_adminCodes.join("、")}（來自「班別設定 → 上班類」的 admin_only 或非 D/E/N 代碼）。視同 D 套用所有 D 規則（反向班、連上等），但不佔臨床人數、leader 名額`
            : "尚未設定行政類上班班別";
          const HARD: Row[] = [
            { no:"H1",  title:"每班每日恰好符合設定人數", desc:"預設 D/E/N 各 3 人（可覆蓋，見特殊日期）；行政班、新人不計入。湊不齊會生成失敗" },
            { no:"H2",  title:"已填班別一律保留", desc:"任何已填的格子(不論誰填的、什麼班種)都不會被生成覆蓋、只填空白格。涵蓋:指定休 OFF、預填 D/E/N、確認班、未確認預填、行政班(會/公/書)、放假調整類(V/員/喪/延休/補休/調移)等所有非空格" },
            { no:"H3",  title:"反向班禁止", desc:"E→D 隔 1 天休；N→E 隔 1 天休；N→D 隔 2 天休。固定啟用、不可關閉" },
            { no:"H4",  title:"每週 D/E/N 至多兩種班別", desc:"預填出現班屬外班別時，該週自動改為「例外+一種原班」" },
            { no:"H5",  title:"每週至少 1 天休", desc:"底線，恆常生效（OFF 或半）" },
            { no:"H7",  title:"每班每日至少 1 位 leader", desc:"行政班、新人的 leader 不算" },
            { no:"H8",  title:"D/E/N 每日至少 2 位 leader/second", desc:"受當班需求人數上限 min(2, 需求)；行政班、新人不算" },
            { no:"H9",  title:`連續上班 ≤ ${rulesForm.max_consecutive_work ?? 5} 天(含放假類)`, desc:"在法規上只有「例假」跟「休息日」(就是一例一休)能中斷連續出勤，特休、國定假日、病假、事假、延休......等，都會算在連續出勤天數範圍。系統做法:只有 OFF/半 才斷開連續;D/E/N、行政班(書/會/公)、特休 V(含系統自動排的額外 V)、喪/員/病/延休/補休/調移 都計入,跨週累計(含上週歷史)。例:D D D D V V 違規;D D D V OFF 可。註:國定假日已併入 OFF 天數(全職 = 8 + 國定假日),班表上無法區分,這部分 OFF 仍會斷開連續。固定啟用、不可關閉" },
            { no:"H10", title:"輪班屬性限制 + 固定班偏離", desc:"輪班DE 只排 D/E 等；勾「允許固定班偏離」＝最多 2 格，未勾＝0 格。公平優先版一律 0 格" },
            { no:"H11", title:"放假/調整類最高優先鎖定", desc:H11_DESC },
            { no:"H12", title:"半職視同應休", desc:"計入應休天數" },
            { no:"H13", title:`單週期比例硬上限 ±${Number(penaltyForm["RATIO_CAP_DAYS"] ?? 5)} 天`, desc:`本週期內各班種天數偏離理想比例最多 ±${Number(penaltyForm["RATIO_CAP_DAYS"] ?? 5)} 天（例 10:10 極限 ${10-Number(penaltyForm["RATIO_CAP_DAYS"] ?? 5)}:${10+Number(penaltyForm["RATIO_CAP_DAYS"] ?? 5)}）。全職半職皆同` },
            { no:"H14", title:Number(penaltyForm["RATIO_CAP_DAYS_DUAL"] ?? 3) > 0 ? `雙週期加總比例目標 ±${Number(penaltyForm["RATIO_CAP_DAYS_DUAL"] ?? 3)} 天(軟)` : "雙週期加總比例目標（未啟用）", desc:Number(penaltyForm["RATIO_CAP_DAYS_DUAL"] ?? 3) > 0 ? `本月+上月加總比例偏差目標 ±${Number(penaltyForm["RATIO_CAP_DAYS_DUAL"] ?? 3)} 天:solver 盡量滿足,超出以 H14_SOFT_PENALTY (現值 ${Number(penaltyForm["H14_SOFT_PENALTY"] ?? 3000)}) 每單位罰(以比例較小的一項為 1:每偏 1 天的單位 = 兩個比例數字相加 ÷ 較小的數字(例 1:1 = 2、1:2 = 3、2:3 = 2.5、3:7 ≈ 3.33;2:4 與 1:2 相同))。跨 attr(上月出現本月 attr 不允許的班種)自動不套 H14,避免 INFEASIBLE。與 H13 並存(H13 仍是硬上限)` : "設為 0 = 關閉。設 >0 才啟用（進階調參 → 硬規則參數 → H14 雙週期加總比例目標）" },
            { no:"H15", title:"行政類上班：視同 D、不計人力", desc:H14_DESC },
            { no:"H16", title:"新人不計臨床人力", desc:"新人=在學習的正式員工：照所有規則排、但 H1/H7/H8 排除。跟隨導師見 S6" },
            { no:"H17", title:"每週期至少一次連續 2 天 OFF", desc:`全職硬規則:週期內至少存在一次「OFF-OFF」(可跨週,如週日→週一 OK;僅不跨週期);半職不套用。V/喪/員等放假類也算休假,可以湊成連 2 休(例:OFF V、V V 都算)。額外獎勵:每多一次連 2 OFF -${Number(penaltyForm["TWO_OFF_EXTRA_REWARD"] ?? 350)}(鼓勵 OFF 塊狀化,OFF-OFF-OFF 算 2 對)` },
            { no:"H18", title:`每人孤立日硬上限(全職 ${(() => { const v = Number(penaltyForm["ISO_MAX_PER_NURSE"] ?? 2); return v < 0 ? "不限" : v === 0 ? "禁止" : `≤${v}`; })()}、半職 ${(() => { const v = Number(penaltyForm["ISO_MAX_PER_NURSE_HT"] ?? 1); return v < 0 ? "不限" : v === 0 ? "禁止" : `≤${v}`; })()})`, desc:`每人整週期內「放假類-上班-放假類」孤立上班日(OFF、半、V、喪、員、病等都算放假類)硬上限。-1=不限制;0=完全禁止;N>0=上限 N。與 S2 軟罰疊加,硬性擋掉過多` },
            { no:"H19", title:"應休優先(公平休假)", desc:"若有任何人未達應休天數(slack>0),則所有人不可超過應休天數(over=0)。先確保每人拿到應休,再考慮多餘 OFF 分配。全職半職皆套用;V/員/喪等 LEAVE_ADJUST 不算入。可在「排班規則 → 休假規則」勾選開關(預設開啟)" },
            { no:"H20", title:`班種段數硬上限(輪班2種 ≤${Number(penaltyForm["SEG_HARD_CAP_2"] ?? 5)}、輪班DEN ≤${Number(penaltyForm["SEG_HARD_CAP_3"] ?? 6)})`, desc:`S11 硬規則:每人整週期「所有班種段數加總」上限。段=同種班連續(OFF/半/V/員/喪 穿透),不同班切換算新段。半職、固定班不套用;可在「進階調參 → 硬規則參數」調整或設 0 關閉。過緊會 INFEASIBLE` },
            { no:"H21", title:`沒休就換硬上限(每人 ${(() => { const v = Number(penaltyForm["DIRECT_SWITCH_HARD_CAP"] ?? 1); return v < 0 ? "不限" : v === 0 ? "完全禁止" : `≤${v} 次`; })()})`, desc:`每人全週期「沒休就換」(E→N、N→E、D→E、D→N 等上班直接切換,中間無 OFF)次數硬上限。-1=不限制;0=完全禁止(任何人都不能有);N>0=上限 N;預設 1(配合 S1 沒休就換罰值 5000,可徹底消除 E E N N 連環爛 pattern);離職者也適用;設 0 時人力緊可能 INFEASIBLE` },
            { no:"H23", title:"班別限制", desc:"「手動填寫 → 班別限制」指定某人某段日期上班「只能」是哪些班(例:帶新人期間只能 D)。系統照常決定哪天上班,但只能排允許的班;已預填的格以預班為準" },
            { no:"H24", title:"王不見王", desc:"「手動填寫 → 王不見王」設定的兩人整個週期不能同一天上同一班;不同班可以" },
            { no:"H25", title:"日期互斥", desc:"「手動填寫 → 日期互斥」兩組日期 A/B 的 OFF 總和 ≤ 兩組天數相加的一半(例:12/24+25 vs 12/31+1/1 總 OFF ≤ 2),可設全體或指定護理師" },
            { no:"H26", title:"某天不要某班", desc:"管理員在格子選「不要D/E/N/OFF」:該空白格一定不排那些班(不要 OFF = 當天要上班,也不排特休 V);已預填的格以預班為準。算進預班天數上限;排不出來時診斷會點名「某人 M/D 不要X」" },
            { no:"H27", title:"多餘 OFF 絕對不能多給", desc:"「排班週期 → 🚫 多餘 OFF 絕對不能多給」名單的人,休假只到應休天數,不會被多給 OFF 或特休 V。預填 OFF 已超過應休時健檢報紅色。換週期自動清空" },
            { no:"H28", title:`沒休就換總數硬上限(全體 ${(() => { const v = Number(penaltyForm["DIRECT_SWITCH_TOTAL_CAP"] ?? 0); return v < 0 ? "不限" : v === 0 ? "完全禁止" : `≤${v} 次`; })()})`, desc:`全單位所有人合計「沒休就換」(上班直接換班種、中間沒有休假)次數硬上限。-1=不限制;0=完全禁止(任何人都不能有);N>0=全體合計 ≤ N 次;預設 0。與 H21 每人上限(目前${(() => { const v = Number(penaltyForm["DIRECT_SWITCH_HARD_CAP"] ?? 1); return v < 0 ? "不限" : v === 0 ? "完全禁止" : `≤${v} 次`; })()})同時生效,較嚴者為準。在「進階調參 → S1 順班」設定` },
            { no:"H22", title:`不足 8 天休時盡量一例一休${rulesForm.concentrate_shortfall ? "（啟用）" : "（未啟用）"}`, desc:rulesForm.concentrate_shortfall ? "全職硬規則:當某人實際 OFF ≤ 7 天(人力不足導致應休縮減)時,強制每週 OFF ≤ 2 天。效果:把短缺集中到少數幾週(如 [2,2,2,1]),而不是分散成 [1,3,2,1]。預班 OFF 計入;若預班已塞 3 OFF 在同週且總量不足,會 INFEASIBLE。半職、離職者、行政人員不套用。可在「排班規則 → 休假規則」勾選開關" : "設為關閉。啟用時 actual_off ≤ 7 的人強制每週 ≤ 2 OFF,避免短缺週出現 3 天連休。可在「排班規則 → 休假規則」勾選啟用" },
          ];
          const QUOTA: Row[] = [
            { no:"R1", title:"應休天數公式", desc:"全職 = 8 + 國定假日（最多 13）；半職 = 28 − ⌊(160 − 國定×8)÷2÷8⌋（可上天數捨去）" },
            { no:"R2", title:"應休下限為軟約束", desc:`人力不足時最多縮減 2 天;縮減每天罰:半職 +${Number(penaltyForm["SLACK_PENALTY_HALF"] ?? 1000)}、全職 +${Number(penaltyForm["SLACK_PENALTY_FULL"] ?? 200)}(強逼填滿半職);超休每天罰:半職 +${Number(penaltyForm["OVER_OFF_PENALTY_HALF"] ?? 300)}、全職 +${Number(penaltyForm["OVER_OFF_PENALTY_FULL"] ?? 1500)}(多餘 OFF 優先給半職);縮減不公另扣 ${Number(penaltyForm["SKILL_SPREAD_PENALTY"] ?? 400)}` },
          ];
          const LEAVE: Row[] = [
            { no:"L1", title:"第一天鎖定", desc:"週期第一天已有記錄時不被覆蓋" },
            { no:"L2", title:"自動休連續上限 N 天", desc:"系統排的 OFF 不超過 N 天連休,只算 OFF(V 等放假類不算、會切斷);指定休可切斷;半職不受限" },
            { no:"L3", title:"連續 OFF 總上限", desc:"指定休+自動休合計連續 OFF 不得超過設定值。只算 OFF/半,V(含系統額外 V)、喪、員等放假類不算、會切斷(例:OFF OFF V OFF OFF 算 2+2);半職不受限" },
            { no:"L4", title:`應休縮減差距硬性${Number(penaltyForm["SLACK_SPREAD_HARD_CAP"] ?? 0) > 0 ? "（啟用）" : "（未啟用）"}`, desc:Number(penaltyForm["SLACK_SPREAD_HARD_CAP"] ?? 0) > 0 ? "硬規則:所有人的應休縮減天數(slack)最多差 1 天。若無法達成會 INFEASIBLE。在「休假規則」勾選開關" : "設為關閉(預設)。啟用時強制大家平均分攤縮減,人力充足時能確保公平" },
            { no:"L5", title:`一例一休${rulesForm.one_in_seven ? "（啟用）" : "（未啟用）"}`, desc:rulesForm.one_in_seven ? "每週至少 2 天休(OFF 或半);湊不出會生成失敗。可在「休假規則」勾選取消(取消後仍套 H5 底線:每週至少 1 天休)" : "已取消 · 每週只需至少 1 天休(H5)。可在「休假規則」勾選啟用" },
          ];
          // 動態讀取當下懲罰值(進階調參 penaltyForm > default);與 [main.py:pen()] 對應
          const P = (key: string, def: number) => Number(penaltyForm[key] ?? def);
          const _excess = P("EXCESS_SWITCH_PENALTY", 1500);
          const _direct = P("DIRECT_SWITCH_PENALTY", 5000);
          const _rev = P("REVERSE_SWITCH_PENALTY", 450);
          const _iso = P("ISOLATED_WORK_PENALTY", 750);
          const _isoHt = P("HT_ISOLATED_MULT", 2.5);
          const _fix = P("FIX_PENALTY", 1200);
          const _dist = P("DIST_PENALTY", 1000);
          const _skSpread = P("SKILL_SPREAD_PENALTY", 400);
          const _mentor = P("MENTOR_FOLLOW_PENALTY", 5000);
          const _shortBlk = P("SHORT_BLOCK_PENALTY", 800);
          const _ultraBlk = P("ULTRA_SHORT_BLOCK_PENALTY", 3000);
          const _midRew = P("MID_BLOCK_REWARD", 1500);
          const _longBlk = P("LONG_BLOCK_PENALTY", 800);
          const _seg = P("SEGMENT_PENALTY", 5000);
          const _noLongOff = P("NO_LONG_OFF_PENALTY", 1000);
          const _longOffN = Number(rulesForm.weekly_max_off_auto ?? 3);
          const SOFT: (Row & { penalty?: string })[] = [
            { no:"S1", title:"順班", desc:`只罰「多餘換班」(+${_excess})+「沒休就換」(+${_direct})+「反向班換班」(+${_rev},E→D、N→E、N→D 即使合法隔OFF 也罰);輪班必要換班不罰。順班優先版(smooth)全部乘 SWITCH_MULT(預設 2),搭配 S8/S9/S10/S11 同步加乘` },
            { no:"S2", title:"避免孤立上班日", desc:`放假類-上班-放假類(只出來上一天班;OFF、半、V、喪、員、病等都算放假類);半職 ×${_isoHt} 加重。每人另有硬上限(見 H18);仍保留軟罰疊加`, penalty:`+${_iso}` },
            { no:"S3", title:"固定班偏離", desc:"偏離固定班種每格;並硬性最多 2 格(H10)", penalty:`+${_fix} / 格` },
            { no:"S4", title:"班次比例偏差", desc:"各護理師班次數偏離設定比例(約 1 天以內不罰,硬上限見 H13);對每對班種各罰。以比例較小的一項為 1:每偏 1 天的單位 = 兩個比例數字相加 ÷ 較小的數字(例 1:1 = 2、1:2 = 3、2:3 = 2.5、3:7 ≈ 3.33;2:4 與 1:2 相同)", penalty:`+${_dist} / 單位` },
            { no:"S5", title:"應休縮減差距", desc:"各護理師縮減幅度差距(配合 R2)", penalty:`+${_skSpread}` },
            { no:"S6", title:"新人跟隨導師", desc:"新人每天與導師不同班每格扣分;懲罰值高於 S1/S4,確保跟得住。遇新人自己請假可彈性偏離", penalty:`+${_mentor} / 天` },
            { no:"S8", title:"短塊懲罰(塊狀化,階梯)", desc:"同種上班班(D/E/N 各自)連續 1-2 天算「短塊」,階梯罰:1 天塊罰較重、2 天塊罰較輕(越短越痛,solver 優先消滅 1 天塊)。全職套用;OFF/半/V/員/喪等會斷開塊", penalty:`1天+${_ultraBlk} / 2天+${_shortBlk}` },
            { no:"S9", title:"中塊獎勵(甜蜜區)", desc:"同種班連續 3-4 天算「中塊」,每個獎勵(負罰)。solver 會主動堆中塊而非只是「避免短塊」的副作用", penalty:`-${_midRew} / 塊` },
            { no:"S10", title:"長塊懲罰(疲勞管理)", desc:"同種班連續 ≥5 天算「長塊」。避免連上太久疲勞(H9 連上限預設 5 天已硬擋更長)", penalty:`+${_longBlk} / 塊` },
            { no:"S11", title:"班種段數集中", desc:"每人每種班 D/E/N 各自的「段數」超過 1 段就罰。段的定義:只看真正上班的工作日順序(OFF/半/V/員/喪 全部穿透),換到不同班種才算新段。例:D D OFF D D = 1 段 D;D E D = 2 段 D + 1 段 E。目的:讓每種班在月內集中在一段(手排精神:先排完 D 再排 E 再排 N)", penalty:`+${_seg} / 多餘段` },
            { no:"S13", title:`預約 OFF 前一天盡量不排 N${rulesForm.preoff_no_n ?? true ? "" : "(未啟用)"}`, desc:"大夜會上到隔天早上,吃掉預約 OFF 那天的 8 小時。只套用:連續預約休假的第一天、前一天是空白格、能排 D 或 E 的人(純 N 不套用);自己預填 N + OFF 不受影響。避不開時生成結果會列出。可在「排班規則 → 休假與連班」開關", penalty:`+${P("PREOFF_N_PENALTY", 20000)} / 格` },
            { no:"S12", title:`長連休獎勵(全職應休 >8 天)`, desc:`全職護理師若本期應休 > 8 天,盡量安排一次連續 ${_longOffN} 天 OFF(N = 自動休連續上限,目前 ${_longOffN})。整個週期內有任一段連續 N 天 OFF 即滿足;若一次都沒有,整人扣 ${_noLongOff}。只算 OFF:中間有 V(含系統額外 V)、喪、員等放假類的不算。半職、離職者、固定班 不套用。N ≤ 2 時由 H17「連 2 OFF」硬規則涵蓋,本規則不啟用`, penalty:`+${_noLongOff} / 人(整期沒 ${_longOffN} 連休才罰)` },
          ];
          // 前端硬擋：不進 CP-SAT，在護理師預班階段就擋住
          const FRONT: Row[] = [
            { no:"F1", title:"首個週末不同時休", desc:"全職預班時，週期第一個週六 + 週日不可同時填 OFF（只算 OFF、半職不受限）。自動排班不受此限" },
            { no:"F2", title:"預班上限", desc:"全職預班的 D/E/N/OFF 總數不得超過設定上限（半、特休等放假/調整類不計；半職不受限）" },
          ];
          // 可設定參數（後台「排班規則」分頁可調）
          const CFG_CHIPS: { k: string; v: string }[] = [
            { k:"各班每日人數",         v:"D／E／N 每日需求（預設 3／3／3）" },
            { k:"特殊日期人數覆蓋",     v:"某天可覆蓋不同 D/E/N（如國定假）" },
            { k:"連續上班上限",         v:"預設 5 天，跨週累計（H9）" },
            { k:"一例一休",             v:"每週 ≥2 天休（L5,可勾選開關）" },
            { k:"不足8天休盡量一例一休", v:"OFF≤7 時每週 ≤2 OFF 強制(H22,可勾選開關)" },
            { k:"允許固定班偏離",       v:"勾＝最多 2 格、未勾＝0（H10）" },
            { k:"每人休假上限",         v:"預班可填的總天數上限（F2）" },
            { k:"自動休每週上限",       v:"系統排的連休天數（L2）" },
            { k:"含指定休每週上限",     v:"指定休 + 自動休合計（L3）" },
            { k:"第一天鎖定",           v:"週期首日既有記錄不被覆蓋（L1）" },
            { k:"應休縮減差距硬性",     v:"所有人 slack 差 ≤ 1（L4,default 關）" },
            { k:"首個週末不同時休",     v:"前端預班硬擋（F1）" },
            { k:"輪班比例",             v:"各屬性 D/E/N 比例，可個別覆蓋（S4）" },
          ];

          const COLORS = {
            hard:  { bar:"#dc2626", badge:"#fee2e2", badgeText:"#b91c1c", head:"#7f1d1d" },
            quota: { bar:"#2563eb", badge:"#dbeafe", badgeText:"#1d4ed8", head:"#1e3a8a" },
            leave: { bar:"#059669", badge:"#d1fae5", badgeText:"#047857", head:"#064e3b" },
            soft:  { bar:"#d97706", badge:"#fef3c7", badgeText:"#b45309", head:"#78350f" },
            front: { bar:"#7c3aed", badge:"#ede9fe", badgeText:"#6d28d9", head:"#4c1d95" },
            cfg:   { bar:"#64748b", badge:"#f1f5f9", badgeText:"#475569", head:"#334155" },
          };

          const ruleRow = (r: Row & { penalty?: string }, kind: keyof typeof COLORS, isLast: boolean) => (
            <div key={r.no} style={{
              display:"flex", gap:14, alignItems:"flex-start",
              padding:"12px 4px",
              borderBottom: isLast ? "none" : "1px dashed #f3f4f6",
            }}>
              <div style={{
                flex:"0 0 44px", height:26,
                background: COLORS[kind].badge, color: COLORS[kind].badgeText,
                fontWeight:800, fontSize:12, letterSpacing:0.3,
                display:"flex", alignItems:"center", justifyContent:"center",
                borderRadius:6,
              }}>{r.no}</div>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontSize:14.5, fontWeight:700, color:"#111827", lineHeight:1.4 }}>
                  {r.title}
                </div>
                {r.desc && (
                  <div style={{ fontSize:12.5, color:"#6b7280", marginTop:4, lineHeight:1.7 }}>
                    {r.desc}
                  </div>
                )}
              </div>
              {"penalty" in r && r.penalty && (
                <div style={{
                  flex:"0 0 auto",
                  fontSize:11.5, color: COLORS.soft.badgeText,
                  background: COLORS.soft.badge, padding:"3px 8px",
                  borderRadius:999, fontWeight:700, whiteSpace:"nowrap",
                }}>{r.penalty}</div>
              )}
            </div>
          );

          const sectionCard = (
            kind: keyof typeof COLORS,
            title: string, subtitle: string,
            rows: (Row & { penalty?: string })[],
            extra?: React.ReactNode,
          ) => (
            <div style={{
              background:"#fff", borderRadius:12, overflow:"hidden",
              borderLeft: `4px solid ${COLORS[kind].bar}`,
              boxShadow:"0 1px 3px rgba(0,0,0,0.04)",
              border:"1px solid #e5e7eb", borderLeftWidth:4,
            }}>
              <div style={{
                padding:"14px 18px", borderBottom:"1px solid #f3f4f6",
                display:"flex", alignItems:"baseline", gap:10, flexWrap:"wrap",
              }}>
                <div style={{ fontSize:16, fontWeight:800, color: COLORS[kind].head }}>{title}</div>
                <div style={{ fontSize:12.5, color:"#9ca3af" }}>{subtitle}</div>
                <div style={{ marginLeft:"auto", fontSize:11.5, color:"#9ca3af" }}>共 {rows.length} 條</div>
              </div>
              <div style={{ padding:"4px 18px 12px" }}>
                {rows.map((r, i) => ruleRow(r, kind, i === rows.length - 1))}
              </div>
              {extra}
            </div>
          );

          const dualRatioTable = (
            <div style={{
              margin:"0 18px 16px", padding:"12px 14px",
              background:"#fffbeb", border:"1px solid #fde68a", borderRadius:8,
            }}>
              <div style={{ fontSize:12.5, fontWeight:700, color:"#78350f", marginBottom:8 }}>
                H13 / H14 單期・雙期比例硬上限 推薦組合
              </div>
              <div style={{ overflowX:"auto" }}>
                <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12.5 }}>
                  <thead>
                    <tr style={{ background:"#fef3c7" }}>
                      <th style={{ padding:"6px 10px", textAlign:"left", color:"#78350f", fontWeight:700, width:110 }}>單期／雙期</th>
                      <th style={{ padding:"6px 10px", textAlign:"left", color:"#78350f", fontWeight:700, width:110 }}>定位</th>
                      <th style={{ padding:"6px 10px", textAlign:"left", color:"#78350f", fontWeight:700 }}>說明</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td style={{ padding:"6px 10px", color:"#374151", fontWeight:700 }}>5 / 3</td>
                      <td style={{ padding:"6px 10px", color:"#059669", fontWeight:700 }}>最均衡</td>
                      <td style={{ padding:"6px 10px", color:"#374151" }}>單期給彈性、雙期把兩月加總拉回;推薦預設</td>
                    </tr>
                    <tr style={{ borderTop:"1px solid #fde68a" }}>
                      <td style={{ padding:"6px 10px", color:"#374151", fontWeight:700 }}>4 / 3</td>
                      <td style={{ padding:"6px 10px", color:"#0369a1", fontWeight:700 }}>重視單期</td>
                      <td style={{ padding:"6px 10px", color:"#374151" }}>如果特別重視「每個月自己就要平衡」,單期收緊到 4</td>
                    </tr>
                    <tr style={{ borderTop:"1px solid #fde68a" }}>
                      <td style={{ padding:"6px 10px", color:"#374151", fontWeight:700 }}>6 / 3</td>
                      <td style={{ padding:"6px 10px", color:"#a16207", fontWeight:700 }}>單期較寬</td>
                      <td style={{ padding:"6px 10px", color:"#374151" }}>如果願意接受單期較極端(換取更好可行性),靠雙期收斂</td>
                    </tr>
                    <tr style={{ borderTop:"1px solid #fde68a" }}>
                      <td style={{ padding:"6px 10px", color:"#7c3aed", fontWeight:700 }}>5 / 2</td>
                      <td style={{ padding:"6px 10px", color:"#7c3aed", fontWeight:700 }}>公平較強</td>
                      <td style={{ padding:"6px 10px", color:"#374151" }}>雙期收到 2,長期公平性更強;可行空間縮小,較易 INFEASIBLE</td>
                    </tr>
                    <tr style={{ borderTop:"1px solid #fde68a" }}>
                      <td style={{ padding:"6px 10px", color:"#dc2626", fontWeight:700 }}>4 / 2</td>
                      <td style={{ padding:"6px 10px", color:"#dc2626", fontWeight:700 }}>最公平</td>
                      <td style={{ padding:"6px 10px", color:"#374151" }}>單期雙期都收緊到極限,最公平;也很容易把程式逼瘋(INFEASIBLE 頻繁)</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div style={{ fontSize:11.5, color:"#78350f", marginTop:8, lineHeight:1.7 }}>
                單期 = H13 <b>RATIO_CAP_DAYS</b>(現值 {Number(penaltyForm["RATIO_CAP_DAYS"] ?? 5)}) / 雙期 = H14 <b>RATIO_CAP_DAYS_DUAL</b>(現值 {Number(penaltyForm["RATIO_CAP_DAYS_DUAL"] ?? 3)},0 = 關閉)<br/>
                可於「進階調參 → 硬規則參數」調整。雙期需上月已有 committed 資料;無資料的人自動只套 H13。
              </div>
            </div>
          );

          const segmentTable = (
            <div style={{
              margin:"0 18px 16px", padding:"12px 14px",
              background:"#fffbeb", border:"1px solid #fde68a", borderRadius:8,
            }}>
              <div style={{ fontSize:12.5, fontWeight:700, color:"#78350f", marginBottom:8 }}>
                S11 班種段數計算說明
              </div>
              <div style={{ overflowX:"auto" }}>
                <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12.5 }}>
                  <thead>
                    <tr style={{ background:"#fef3c7" }}>
                      <th style={{ padding:"6px 10px", textAlign:"left", color:"#78350f", fontWeight:700, width:90 }}>屬性</th>
                      <th style={{ padding:"6px 10px", textAlign:"left", color:"#78350f", fontWeight:700 }}>甜蜜區條件(不罰)</th>
                      <th style={{ padding:"6px 10px", textAlign:"left", color:"#78350f", fontWeight:700 }}>舉例(甜蜜)</th>
                      <th style={{ padding:"6px 10px", textAlign:"left", color:"#78350f", fontWeight:700 }}>舉例(開始罰)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td style={{ padding:"6px 10px", color:"#374151", fontWeight:700 }}>輪班DE</td>
                      <td style={{ padding:"6px 10px", color:"#374151" }}>D ≤ 1 段 且 E ≤ 1 段</td>
                      <td style={{ padding:"6px 10px", color:"#059669" }}>D×10 E×10(2 段) 或 D×20(1 段)</td>
                      <td style={{ padding:"6px 10px", color:"#dc2626" }}>D×5 E×5 D×5(D 2 段 → 罰 1)</td>
                    </tr>
                    <tr style={{ borderTop:"1px solid #fde68a" }}>
                      <td style={{ padding:"6px 10px", color:"#374151", fontWeight:700 }}>輪班DN</td>
                      <td style={{ padding:"6px 10px", color:"#374151" }}>D ≤ 1 段 且 N ≤ 1 段</td>
                      <td style={{ padding:"6px 10px", color:"#059669" }}>D×7 N×13(2 段)</td>
                      <td style={{ padding:"6px 10px", color:"#dc2626" }}>D×3 N×6 D×4(D 2 段 → 罰 1)</td>
                    </tr>
                    <tr style={{ borderTop:"1px solid #fde68a" }}>
                      <td style={{ padding:"6px 10px", color:"#374151", fontWeight:700 }}>輪班EN</td>
                      <td style={{ padding:"6px 10px", color:"#374151" }}>E ≤ 1 段 且 N ≤ 1 段</td>
                      <td style={{ padding:"6px 10px", color:"#059669" }}>同上</td>
                      <td style={{ padding:"6px 10px", color:"#dc2626" }}>同上</td>
                    </tr>
                    <tr style={{ borderTop:"1px solid #fde68a" }}>
                      <td style={{ padding:"6px 10px", color:"#374151", fontWeight:700 }}>輪班DEN</td>
                      <td style={{ padding:"6px 10px", color:"#374151" }}>D ≤ 1 段 且 E ≤ 1 段 且 N ≤ 1 段</td>
                      <td style={{ padding:"6px 10px", color:"#059669" }}>D×5 E×5 N×5(3 段)</td>
                      <td style={{ padding:"6px 10px", color:"#dc2626" }}>D×3 E×5 N×5 D×2(D 2 段 → 罰 1)</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div style={{ fontSize:11.5, color:"#78350f", marginTop:8, lineHeight:1.7 }}>
                段的定義:同種上班班連續(OFF/半/V/員/喪/延休/補休/調移 全部穿透),換到不同班種才算新段。<br/>
                罰值公式:Σ 每個班種 max(0, 段數 − 1) × SEGMENT_PENALTY(現值 {_seg})。順班優先版另乘 SWITCH_MULT(1.5)。
              </div>
            </div>
          );

          return (
            <div style={{ display:"flex", flexDirection:"column", gap:16, maxWidth:880 }}>
              <div style={{
                padding:"12px 16px", background:"#eef2ff",
                border:"1px solid #c7d2fe", borderRadius:10,
                fontSize:13, color:"#3730a3", lineHeight:1.7,
              }}>
                本頁為排班演算法的<b>唯讀規則說明</b>，方便查閱。
                想調整「一例一休/固定班偏離/連續上班上限」等，請至上方「<b>排班規則</b>」分頁。
              </div>

              {sectionCard("hard",  "硬規則",   "違反即生成失敗（會提示衝突原因）", HARD, dualRatioTable)}
              {sectionCard("quota", "應休天數", "計算公式與縮減上限", QUOTA)}
              {sectionCard("leave", "休假規則", "OFF 鎖定與連休上限", LEAVE)}
              {sectionCard("soft",  "軟規則",   "人力允許時盡量遵守；每項有懲罰值", SOFT, segmentTable)}
              {sectionCard("front", "前端硬擋", "護理師預班階段擋住，不進 CP-SAT；自動排班不受此限", FRONT)}

              {/* 可設定參數區（chip 樣式） */}
              <div style={{
                background:"#fff", borderRadius:12, overflow:"hidden",
                borderLeft: `4px solid ${COLORS.cfg.bar}`,
                boxShadow:"0 1px 3px rgba(0,0,0,0.04)",
                border:"1px solid #e5e7eb", borderLeftWidth:4,
              }}>
                <div style={{
                  padding:"14px 18px", borderBottom:"1px solid #f3f4f6",
                  display:"flex", alignItems:"baseline", gap:10, flexWrap:"wrap",
                }}>
                  <div style={{ fontSize:16, fontWeight:800, color: COLORS.cfg.head }}>可設定參數</div>
                  <div style={{ fontSize:12.5, color:"#9ca3af" }}>後台「排班規則」分頁可調整</div>
                  <div style={{ marginLeft:"auto", fontSize:11.5, color:"#9ca3af" }}>共 {CFG_CHIPS.length} 項</div>
                </div>
                <div style={{
                  padding:14, display:"grid",
                  gridTemplateColumns:"repeat(auto-fill, minmax(220px, 1fr))",
                  gap:10,
                }}>
                  {CFG_CHIPS.map(c => (
                    <div key={c.k} style={{
                      background: COLORS.cfg.badge, border:"1px solid #e2e8f0",
                      borderRadius:10, padding:"10px 12px",
                    }}>
                      <div style={{ fontSize:13.5, fontWeight:700, color:"#111827" }}>{c.k}</div>
                      <div style={{ fontSize:12, color:"#64748b", marginTop:3, lineHeight:1.6 }}>{c.v}</div>
                    </div>
                  ))}
                </div>
                {/* 護理師問卷討厭度分數(1-4 分,4 = 最討厭) */}
                <div style={{
                  padding:"12px 18px", borderTop:"1px solid #f3f4f6",
                  background:"#fafaf9",
                }}>
                  <div style={{ fontSize:12.5, color:"#6b7280", marginBottom:6 }}>
                    護理師問卷討厭度(1-4 分,4 = 最討厭) — 懲罰值設計依據
                  </div>
                  <div style={{ display:"flex", flexWrap:"wrap", gap:8, fontSize:12.5 }}>
                    <span style={{ padding:"4px 10px", background:"#fef2f2", border:"1px solid #fecaca", borderRadius:999, color:"#991b1b" }}>
                      沒順班:<b>3.32</b>
                    </span>
                    <span style={{ padding:"4px 10px", background:"#fff7ed", border:"1px solid #fed7aa", borderRadius:999, color:"#9a3412" }}>
                      班次比例偏差:<b>2.95</b>
                    </span>
                    <span style={{ padding:"4px 10px", background:"#fefce8", border:"1px solid #fde68a", borderRadius:999, color:"#854d0e" }}>
                      孤立日:<b>2.45</b>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* ══════════════════════════════════
            Tab: 班別設定
        ══════════════════════════════════ */}
        {tab === "shifts_cfg" && (() => {
          const shiftRow = (s: ShiftDef, i: number, type: "work"|"rest"|"off") => (
            <div
              key={i}
              ref={el => { (type==="work" ? shiftWorkRefs : type==="rest" ? shiftRestRefs : shiftOffRefs).current[i] = el; }}
              className="shift-edit-row"
              style={{ borderBottom:"1px solid #f3f4f6", paddingBottom:8, marginBottom:8 }}
            >
              <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", width:"100%" }}>
                <span
                  className="drag-handle"
                  style={{ color: shiftDragEnabled ? "#9ca3af" : "#e5e7eb", cursor: shiftDragEnabled ? "grab" : "default" }}
                  onTouchStart={shiftDragEnabled ? e => { e.preventDefault(); handleShiftDragStart(e.touches[0].clientY, type as "work"|"rest"|"off", i); } : undefined}
                  onMouseDown={shiftDragEnabled ? e => { e.preventDefault(); handleShiftDragStart(e.clientY, type as "work"|"rest"|"off", i); } : undefined}
                >☰</span>
                {/* 代碼 */}
                <div style={{ flex:"0 0 80px" }}>
                  <div style={{ fontSize:11, color:"#6b7280", marginBottom:2 }}>代碼</div>
                  <input className="finput finput-sm" value={s.code}
                    onChange={e => updateShiftDef(type, i, "code", e.target.value)}
                    placeholder="D" style={{ width:"100%" }} />
                </div>
                {/* 說明 */}
                <div style={{ flex:"0 0 100px" }}>
                  <div style={{ fontSize:11, color:"#6b7280", marginBottom:2 }}>說明</div>
                  <input className="finput finput-sm" value={s.label}
                    onChange={e => updateShiftDef(type, i, "label", e.target.value)}
                    placeholder="白班" style={{ width:"100%" }} />
                </div>
                {/* 預覽 */}
                <div style={{ minWidth:36, textAlign:"center" }}>
                  <div style={{ fontSize:11, color:"#6b7280", marginBottom:2 }}>預覽</div>
                  <span style={{ fontSize:14, fontWeight:700, color: type==="off" ? "#dc2626" : "#111827" }}>{s.code || "?"}</span>
                </div>
                {/* 僅管理員 */}
                <div>
                  <label className="fcheck" style={{ margin:0 }}>
                    <input type="checkbox" checked={!!s.admin_only}
                      onChange={e => updateShiftDef(type, i, "admin_only", e.target.checked)} />
                    <span style={{ fontSize:12 }}>管理員才能填入</span>
                  </label>
                  {s.admin_only && (
                    <div style={{ fontSize:11, color:"#9ca3af", marginTop:4, paddingLeft:4 }}>🔒 此班別護理師不可自行填入</div>
                  )}
                </div>
                {/* 操作 */}
                <div style={{ marginLeft:"auto" }}>
                  <button className="btn btn-sm" style={{ background:"#fef2f2", color:"#dc2626", border:"1px solid #fecaca" }}
                    onClick={() => removeShift(type, i)}>刪除</button>
                </div>
              </div>
            </div>
          );
          return (
          <div style={{ display:"flex", flexDirection:"column", gap:16, maxWidth:680 }}>
            {/* 說明 */}
            <div style={{ padding:"12px 16px", background:"#fffbeb", border:"1px solid #fde68a", borderRadius:10, fontSize:13, color:"#92400e", lineHeight:1.8 }}>
              <b>班別設定說明：</b><br />
              • <b>上班類</b>（黑色）：計入上班天數，影響臨床人力計算<br />
              • <b>應休班別</b>（紅色）：OFF 一般休假、半 半職，計入應休天數名額<br />
              • <b>放假 / 調整類</b>（紅色）：特休、員旅、喪假等，不佔應休名額，最高優先鎖定<br />
              • 勾選「僅管理員」後，護理師填寫頁面不會顯示該班別<br />
              • 儲存後立即套用，建議先設定好再開放護理師填表
            </div>

            {/* 拖曳啟用 */}
            <label style={{ display:"flex", alignItems:"center", gap:6, cursor:"pointer", padding:"4px 0" }}>
              <input type="checkbox" checked={shiftDragEnabled} onChange={e => setShiftDragEnabled(e.target.checked)}
                style={{ width:14, height:14, accentColor:"#2563eb", cursor:"pointer" }} />
              <span style={{ fontSize:12, color: shiftDragEnabled?"#2563eb":"#9ca3af" }}>
                啟用拖曳排序　☰ 拖曳把手
              </span>
            </label>

            {/* 上班類 */}
            <div className="card">
              <div className="card-head">
                <div>
                  <div style={{ fontSize:15, fontWeight:700 }}>上班類班別</div>
                  <div style={{ fontSize:12, color:"#9ca3af" }}>顯示為黑色字</div>
                </div>
                <button className="btn btn-outline btn-sm" onClick={() => addShift("work")}>＋ 新增班別</button>
              </div>
              <div className="card-body">
                {editWorkShifts.map((s, i) => shiftRow(s, i, "work"))}
                {!editWorkShifts.length && <div style={{ color:"#9ca3af", fontSize:13, textAlign:"center", padding:16 }}>尚未設定上班類班別</div>}
              </div>
            </div>

            {/* 應休班別 */}
            <div className="card">
              <div className="card-head">
                <div>
                  <div style={{ fontSize:15, fontWeight:700 }}>應休班別</div>
                  <div style={{ fontSize:12, color:"#9ca3af" }}>顯示為紅色字・計入應休天數名額</div>
                </div>
                <button className="btn btn-outline btn-sm" onClick={() => addShift("rest")}>＋ 新增班別</button>
              </div>
              <div className="card-body">
                {editRestShifts.map((s, i) => shiftRow(s, i, "rest"))}
                {!editRestShifts.length && <div style={{ color:"#9ca3af", fontSize:13, textAlign:"center", padding:16 }}>尚未設定應休班別</div>}
              </div>
            </div>

            {/* 放假/調整類 */}
            <div className="card">
              <div className="card-head">
                <div>
                  <div style={{ fontSize:15, fontWeight:700 }}>放假 / 調整類班別</div>
                  <div style={{ fontSize:12, color:"#9ca3af" }}>顯示為紅色字・不佔應休名額・最高優先鎖定</div>
                </div>
                <button className="btn btn-outline btn-sm" onClick={() => addShift("off")}>＋ 新增班別</button>
              </div>
              <div className="card-body">
                {editOffShifts.map((s, i) => shiftRow(s, i, "off"))}
                {!editOffShifts.length && <div style={{ color:"#9ca3af", fontSize:13, textAlign:"center", padding:16 }}>尚未設定放假 / 調整類班別</div>}
              </div>
            </div>

            {/* dirty 檢測:editXxxShifts vs workShifts/restShifts/offShifts(saveShiftConfig 成功後會同步) */}
            {(() => {
              const shiftsDirty = JSON.stringify(editWorkShifts) !== JSON.stringify(workShifts) ||
                                  JSON.stringify(editRestShifts) !== JSON.stringify(restShifts) ||
                                  JSON.stringify(editOffShifts) !== JSON.stringify(offShifts);
              return (
                <div style={{ display:"flex", justifyContent:"center", alignItems:"center", gap:14, marginTop:20, paddingTop:16, borderTop:"1px solid #f3f4f6" }}>
                  {shiftsDirty && <span style={{ fontSize:13, color:"#dc2626", fontWeight:600 }}>● 未儲存</span>}
                  <button className="btn btn-primary"
                    style={{ padding:"8px 24px", fontSize:14, opacity: !shiftsDirty ? 0.6 : 1 }}
                    disabled={!shiftsDirty}
                    onClick={saveShiftConfig}>儲存班別設定</button>
                  <span style={{ fontSize:12, color:"#9ca3af" }}>儲存後立即套用至班表填寫</span>
                </div>
              );
            })()}
          </div>
          );
        })()}

        {/* ══════════════════════════════════
            Tab: 一鍵生成
        ══════════════════════════════════ */}
        {tab === "generate" && (() => {

          // 一鍵生成頁籤只反映「已儲存至資料庫」的設定（generate 讀 DB），避免誤以為已儲存
          const dCycle = savedCycle ?? cycle;
          const dRules = savedRules ?? rulesForm;
          const dHd = dCycle.holiday_days;
          const dFullOff = Math.min(8 + dHd, 13);
          const dPartWork = Math.floor((160 - dHd * 8) / 2 / 8);
          const dPartOff = 28 - dPartWork;
          const dCycleIsSet = !!(dCycle.start_date && dCycle.end_date);
          const dPeriod = (dCycle.start_date && dCycle.end_date)
            ? dayjs(dCycle.end_date).diff(dayjs(dCycle.start_date), "day") + 1
            : dCycle.period_days;
          const dCycleDays = dCycleIsSet
            ? Array.from({ length: dPeriod }, (_, i) => dayjs(dCycle.start_date).add(i, "day").format("YYYY-MM-DD"))
            : [];

          function cancelGenerate() {
            genCanceledRef.current = true;
            const _jid = genJobRef.current;
            if (_jid) api.post(`/schedule/generate_job/${_jid}/cancel`).catch(() => {});
            try { genAbortRef.current?.abort(); } catch {}
          }

          async function runGenerate() {
            genCanceledRef.current = false;
            setGenStartMs(Date.now());
            setGenLastCompleteMs(0);
            setGenerating(true);
            setGenResult(""); setCommitResult("");
            setGenVersions({}); setSelectedProfile(null);
            setConfirmGenerate(false);
            // 按下生成前再 refetch 一次 /rules,保險起見:確保 solver 拿到的是 DB 最新值,跟畫面顯示 100% 一致
            try { await fetchRules(); await fetchUsers(); } catch {}
            const results: Partial<Record<GenProfileKey, GenVersion>> = {};
            const currentHash = computeRulesHash();
            for (const p of GEN_PROFILES) {
              if (genCanceledRef.current) break;
              const controller = new AbortController();
              genAbortRef.current = controller;
              try {
                // 暖啟動優先取「歷史最佳解」(同規則 hash 才用),沒有才 fallback 上次的解
                const best = bestGen[p.key];
                const hint = (best && best.rules_hash === currentHash && best.schedules)
                  ? best.schedules
                  : lastGenSchedules[p.key];
                const body = hint ? { hint_schedules: hint } : {};
                // seed 選擇:深度輪替(考慮已 tried 失敗的 seeds);random_search 依 profile 各自 checkbox
                const cachedSeed = pickSeedForProfile(p.key, currentHash);
                const rs = randomExplore[p.key] ? 1 : 0;
                const params = new URLSearchParams({
                  overwrite_confirmed: "false",
                  profile: p.key,
                  ...(cachedSeed ? { seed: String(cachedSeed) } : {}),
                  ...(rs ? { random_search: "1" } : {}),
                  ...(twoPhaseMode ? { two_phase: "1" } : {}),
                  ...(multiSeed ? { multi_seed: "1" } : {}),
                });
                // 號碼牌模式:送出後立刻拿 job_id,後端背景慢慢算(不受單一請求約 300 秒上限),每 3 秒問一次
                const { data: jobRes } = await api.post(
                  `/schedule/generate_job?${params.toString()}`,
                  body,
                  { signal: controller.signal },
                );
                genJobRef.current = jobRes.job_id;
                let data: any = null;
                let pollFails = 0;
                while (true) {
                  await new Promise(r => setTimeout(r, 3000));
                  if (genCanceledRef.current) throw { code: "ERR_CANCELED" };
                  let st: any;
                  try {
                    st = (await api.get(`/schedule/generate_job/${jobRes.job_id}`, { signal: controller.signal })).data;
                    pollFails = 0;
                  } catch (pe: any) {
                    if (pe?.code === "ERR_CANCELED" || pe?.name === "CanceledError" || pe?.response?.status === 404) throw pe;
                    if (++pollFails >= 10) throw pe;   // 網路短暫中斷就再問,連續 10 次失敗才放棄
                    continue;
                  }
                  if (st.status === "done") { data = st.result; break; }
                  if (st.status === "canceled") throw { code: "ERR_CANCELED" };
                  if (st.status === "error") throw { response: { data: { detail: st.detail } } };
                }
                genJobRef.current = null;
                results[p.key] = {
                  schedules: data.schedules,
                  cycle_dates: data.cycle_dates,
                  message: data.message ?? "完成",
                  warnings: data.warnings ?? [],
                  anomalies: data.anomalies ?? [],
                  prefill_warnings: data.prefill_warnings ?? [],
                  metrics: data.metrics ?? null,
                };
                setGenDemand(data.demand_config ?? null);
              } catch (err: any) {
                // 使用者取消 → 直接離開迴圈,不記為失敗
                if (genCanceledRef.current || err?.code === "ERR_CANCELED" || err?.name === "CanceledError") {
                  break;
                }
                results[p.key] = {
                  schedules: {}, cycle_dates: [], message: "", warnings: [], anomalies: [],
                  prefill_warnings: [], metrics: null,
                  error: err.response?.data?.detail ?? err.message ?? "生成失敗",
                };
              }
              setGenVersions({ ...results });
              // 每版完成 → reset 當前版倒數起點,讓下一版有獨立 60s 倒數
              setGenLastCompleteMs(Date.now());
            }
            genAbortRef.current = null;
            setGenerating(false);
            // 更新暖啟動記憶（只記成功的版本；失敗的保留舊值以免下次拿不到 hint）
            const nextHints = { ...lastGenSchedules };
            for (const p of GEN_PROFILES) {
              const v = results[p.key];
              if (v && !v.error && v.schedules && Object.keys(v.schedules).length) {
                nextHints[p.key] = v.schedules;
              }
            }
            setLastGenSchedules(nextHints);
            // 更新「歷史最佳解」:僅 FEASIBLE(非救援解)且分數更好時才覆蓋
            const nextBest = { ...bestGen };
            const nextBestSeed = { ...bestSeedByProfile };
            for (const p of GEN_PROFILES) {
              const v = results[p.key];
              if (!v || v.error || !v.schedules || !Object.keys(v.schedules).length) continue;
              const m = v.metrics ?? null;
              const rescued = m?.rescued ?? false;
              const obj = m?.objective_value ?? null;
              if (rescued || obj === null) continue;   // 救援解或無 obj 不當 best
              const cur = nextBest[p.key];
              const same_hash = cur && cur.rules_hash === currentHash;
              // 更新條件:規則變過(hash 不同)、或無現有 best、或新解更好
              if (!cur || !same_hash || (cur.objective !== null && obj < cur.objective)) {
                nextBest[p.key] = { schedules: v.schedules, objective: obj, rules_hash: currentHash };
              }
              // 記住這次用的 seed(下次生成優先用它)
              const usedSeed = (m as any)?.used_seed;
              if (typeof usedSeed === "number" && usedSeed > 0) {
                nextBestSeed[p.key] = usedSeed;
              }
            }
            persistBestGen(nextBest);
            persistBestSeed(nextBestSeed);
            // 深度輪替:成功 → 清 triedSeeds(重置);失敗 → 加該 profile 首選 seed 到 triedSeeds
            const nextFail = { ...seedFailState };
            for (const p of GEN_PROFILES) {
              const v = results[p.key];
              const usedSeed = ((v?.metrics as any)?.used_seed) ?? 0;
              if (v && !v.error && v.schedules && Object.keys(v.schedules).length && !(v.metrics as any)?.rescued) {
                // 成功且非救援 → 清除該 profile 的 tried 記錄(下次從最佳 seed 開始)
                delete nextFail[p.key];
              } else if (usedSeed > 0) {
                // 失敗或救援 → 加該 seed 到 triedSeeds
                const cur = nextFail[p.key];
                const same_hash = cur && cur.rules_hash === currentHash;
                const tried = same_hash ? [...cur.triedSeeds] : [];
                if (!tried.includes(usedSeed)) tried.push(usedSeed);
                nextFail[p.key] = { rules_hash: currentHash, triedSeeds: tried };
              }
            }
            persistSeedFail(nextFail);
            const okCount = Object.values(results).filter(v => v && !v.error).length;
            if (genCanceledRef.current) {
              setGenResult(okCount === 0
                ? "⚠ 已取消生成"
                : `⚠ 已取消，保留已生成 ${okCount}／3 個版本`);
            } else {
              setGenResult(okCount === 0 ? "✗ 三個版本皆生成失敗" : `✓ 已生成 ${okCount}／3 個版本，請比較後選擇一版匯入`);
            }
          }

          async function runCommit() {
            if (!selectedProfile) return;
            const v = genVersions[selectedProfile];
            if (!v) return;
            setCommitting(true); setCommitResult("");
            try {
              const { data } = await api.post("/schedule/commit", {
                schedules: v.schedules, cycle_dates: v.cycle_dates, overwrite_confirmed: false,
              });
              setCommitResult(data.message ?? "匯入完成");
              setHasGenerated(true);
              setGenVersions({}); setSelectedProfile(null);
              setLastGenSchedules({});   // 匯入後暖啟動記憶失效（所有 cell 已鎖定，不再需要 hint）
              persistBestGen({});         // 歷史最佳解也清空(匯入後模型完全鎖死,舊 best 無意義)
              // 匯入後 best seed 保留(seed 選擇跟模型狀態無關,下次生成新月份仍可用)
              fetchSchedule();
            } catch (err: any) {
              setCommitResult("✗ " + (err.response?.data?.detail ?? err.message ?? "匯入失敗"));
            } finally { setCommitting(false); }
          }

          async function downloadVersionTemp(p: GenProfileKey) {
            const v = genVersions[p];
            if (!v) return;
            try {
              const { data } = await api.post("/export/temp", {
                schedules: v.schedules, cycle_dates: v.cycle_dates,
              }, { responseType: "blob" });
              const blobUrl = URL.createObjectURL(data);
              const link = document.createElement("a");
              link.href = blobUrl;
              const label = GEN_PROFILES.find(g => g.key === p)?.label ?? p;
              link.download = `暫時班表_${label}_${dCycle.start_date}_${dCycle.end_date}.xlsx`;
              link.click();
              URL.revokeObjectURL(blobUrl);
            } catch (err: any) {
              alert("匯出失敗：" + (err.response?.data?.detail ?? err.message ?? "網路錯誤"));
            }
          }

          async function downloadExport(type: "preview" | "schedule") {
            const token = getAuth()?.token;
            const base = (api.defaults.baseURL ?? "").replace(/\/$/, "");
            const url  = `${base}/export/${type}?_=${Date.now()}`;
            try {
              const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
              if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                alert("匯出失敗：" + (err.detail ?? res.statusText));
                return;
              }
              const blob = await res.blob();
              const blobUrl = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.href = blobUrl;
              link.download = type === "preview"
                ? `預假狀態_${dCycle.start_date}_${dCycle.end_date}.xlsx`
                : `完整班表_${dCycle.start_date}_${dCycle.end_date}.xlsx`;
              link.click();
              URL.revokeObjectURL(blobUrl);
            } catch (e: any) {
              alert("匯出失敗：" + (e.message ?? "網路錯誤"));
            }
          }

          return (
          <div style={{ display:"flex", flexDirection:"column", gap:16, maxWidth:620 }}>
            <div className="card">
              <div className="card-head"><div style={{ fontSize:16, fontWeight:700 }}>一鍵生成排班</div></div>
              <div className="card-body">
                <div className="fl">

                  {/* ── 生成前確認：4 個 metric 卡 */}
                  {(() => {
                    const _tr = schedulableNurses.filter(u => u.is_trainee).length;
                    const _cl = schedulableNurses.length - _tr;
                    const cards: { label: string; value: React.ReactNode; sub?: string; ok: boolean }[] = [
                      {
                        label: "排班週期",
                        value: dCycleIsSet ? <>{dCycle.period_days}<span style={{ fontSize:13, color:"#6b7280", fontWeight:400 }}> 天</span></> : "未設定",
                        sub: dCycleIsSet ? `${dCycle.start_date} ~ ${dCycle.end_date}` : "請至「排班週期」tab 設定",
                        ok: dCycleIsSet,
                      },
                      {
                        label: "護理師人數",
                        value: <>{schedulableNurses.length}<span style={{ fontSize:13, color:"#6b7280", fontWeight:400 }}> 人</span></>,
                        sub: _tr > 0 ? `臨床 ${_cl} · 新人 ${_tr}` : "不含行政",
                        ok: schedulableNurses.length > 0,
                      },
                      {
                        label: "全職應休",
                        value: <>{dFullOff}<span style={{ fontSize:13, color:"#6b7280", fontWeight:400 }}> 天</span></>,
                        ok: true,
                      },
                      {
                        label: "半職應休",
                        value: <>{dPartOff}<span style={{ fontSize:13, color:"#6b7280", fontWeight:400 }}> 天</span></>,
                        ok: true,
                      },
                    ];
                    return (
                      <div style={{ display:"grid", gridTemplateColumns:"1.6fr 1fr 1fr 1fr", gap:8 }}>
                        {cards.map((c, i) => (
                          <div key={i} style={{
                            background: c.ok ? "#fff" : "#fef2f2",
                            border: `1px solid ${c.ok ? "#e5e7eb" : "#fecaca"}`,
                            borderRadius: 10, padding: "10px 12px",
                          }}>
                            <div style={{ fontSize:11, color:"#6b7280", marginBottom:6, fontWeight:500 }}>
                              {c.label}
                            </div>
                            <div style={{ fontSize:20, fontWeight:600, color: c.ok ? "#111827" : "#dc2626", lineHeight:1.1 }}>
                              {c.value}
                            </div>
                            {c.sub && (
                              <div style={{ fontSize:10.5, color:"#9ca3af", marginTop:4, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
                                {c.sub}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  })()}

                  {/* ── 上月資料異常偵測 (H14 雙週期軟目標相關) */}
                  {(() => {
                    const dualCap = Number(penaltyForm["RATIO_CAP_DAYS_DUAL"] ?? 3);
                    const h14Pen = Number(penaltyForm["H14_SOFT_PENALTY"] ?? 3000);
                    const prevKeys = Object.keys(prevCycleCounts);
                    if (prevKeys.length === 0) return null;

                    const rOv = (uid: string, generic: string): number | undefined => {
                      const ov = ratioOverrides.find(o => o.nurse_uid === uid);
                      return ov?.ratio?.[generic];
                    };
                    const rGet = (uid: string, attrKey: string, generic: string): number => {
                      const v = rOv(uid, generic);
                      return Math.max(1, v ?? (ratioForm as any)[attrKey] ?? 1);
                    };

                    // 對照 backend SHIFT_ALLOWED
                    const attrAllowed = (attr: string): Set<string> => {
                      if (attr === "固定D") return new Set(["D"]);
                      if (attr === "固定E") return new Set(["E"]);
                      if (attr === "固定N") return new Set(["N"]);
                      if (attr === "輪班DE") return new Set(["D","E"]);
                      if (attr === "輪班DN") return new Set(["D","N"]);
                      if (attr === "輪班EN") return new Set(["E","N"]);
                      return new Set(["D","E","N"]);
                    };

                    type Sev = "fallback" | "over" | "heavy" | "info";
                    type Anomaly = { uid: string; name: string; attr: string; pc: {D:number;E:number;N:number}; issues: {text:string; sev:Sev}[] };
                    const anomalies: Anomaly[] = [];

                    for (const u of schedulableNurses) {
                      const raw = prevCycleCounts[u.uid];
                      if (!raw) continue;
                      const pc = { D: raw.D || 0, E: raw.E || 0, N: raw.N || 0 };
                      if (pc.D === 0 && pc.E === 0 && pc.N === 0) continue;
                      const attr = u.attr || "輪班DEN";
                      const issues: {text:string; sev:Sev}[] = [];

                      // 1. 跨 attr 偵測 → backend 走 C1 智慧補償(對共同班種加軟目標)
                      const allowed = attrAllowed(attr);
                      const prevPresent: string[] = [];
                      if (pc.D > 0) prevPresent.push("D");
                      if (pc.E > 0) prevPresent.push("E");
                      if (pc.N > 0) prevPresent.push("N");
                      const crossShifts = prevPresent.filter(s => !allowed.has(s));
                      if (crossShifts.length > 0) {
                        const commonShifts = prevPresent.filter(s => allowed.has(s));
                        // 估算 C1 補償目標(和 backend 同公式:上月假設均分,本月同 attr 允許班種均分)
                        const prevTotal = pc.D + pc.E + pc.N;
                        const nPrev = Math.max(1, prevPresent.length);
                        const nThis = Math.max(1, [...allowed].filter(s => s === "D" || s === "E" || s === "N").length);
                        const thisTotal = dPeriod;  // 粗估本月上班天數
                        const targets: string[] = [];
                        for (const s of commonShifts) {
                          const prevShould = prevTotal / nPrev;
                          const prevActual = pc[s as "D"|"E"|"N"];
                          const deficit = prevShould - prevActual;   // 正=欠
                          const thisShould = thisTotal / nThis;
                          const target = Math.max(0, Math.min(thisTotal, Math.round(thisShould + deficit)));
                          targets.push(`${s}→本月目標 ${target} 天(上月${prevActual < prevShould ? "欠" : "超"} ${Math.abs(deficit).toFixed(1)})`);
                        }
                        if (dualCap > 0 && commonShifts.length > 0) {
                          issues.push({
                            text: `跨 attr → C1 智慧補償:上月 [${crossShifts.map(s => `${s}=${pc[s as "D"|"E"|"N"]}`).join(",")}] 本月不允許;共同班種 [${commonShifts.join(",")}] 會補償 → ${targets.join(" · ")}`,
                            sev: "fallback",
                          });
                        } else {
                          issues.push({
                            text: `跨 attr:上月有 ${crossShifts.map(s => `${s}=${pc[s as "D"|"E"|"N"]}`).join(", ")} 本月不允許${dualCap === 0 ? "(H14 已關,不補償)" : "(無共同班種可補償)"}`,
                            sev: "fallback",
                          });
                        }
                      }

                      // 2. pair 目標 (只在 H14 啟用且非固定班且非跨 attr 時)
                      if (dualCap > 0 && !attr.startsWith("固定") && crossShifts.length === 0) {
                        type Pair = { a: "D"|"E"|"N"; b: "D"|"E"|"N"; ra: number; rb: number; label: string };
                        const pairs: Pair[] = [];
                        if (attr === "輪班DE") pairs.push({a:"D",b:"E",ra:rGet(u.uid,"de_d","D"),rb:rGet(u.uid,"de_e","E"),label:"D:E"});
                        else if (attr === "輪班DN") pairs.push({a:"D",b:"N",ra:rGet(u.uid,"dn_d","D"),rb:rGet(u.uid,"dn_n","N"),label:"D:N"});
                        else if (attr === "輪班EN") pairs.push({a:"E",b:"N",ra:rGet(u.uid,"en_e","E"),rb:rGet(u.uid,"en_n","N"),label:"E:N"});
                        else if (attr === "輪班DEN") {
                          const rd = rGet(u.uid,"den_d","D"), re = rGet(u.uid,"den_e","E"), rn = rGet(u.uid,"den_n","N");
                          pairs.push({a:"D",b:"E",ra:rd,rb:re,label:"D:E"});
                          pairs.push({a:"D",b:"N",ra:rd,rb:rn,label:"D:N"});
                          pairs.push({a:"E",b:"N",ra:re,rb:rn,label:"E:N"});
                        }
                        for (const p of pairs) {
                          const va = pc[p.a], vb = pc[p.b];
                          const prev_diff = va * p.rb - vb * p.ra;
                          const hard = dualCap * (p.ra + p.rb);
                          const nDays = dPeriod;
                          const maxCompensate = nDays * Math.max(p.ra, p.rb);
                          if (Math.abs(prev_diff) > hard + maxCompensate) {
                            const shortage = Math.abs(prev_diff) - hard - maxCompensate;
                            issues.push({
                              text: `pair ${p.label} 上月差 ${prev_diff > 0 ? "+" : ""}${prev_diff} 超目標 ±${hard}(本月最多補 ${maxCompensate},仍差 ${shortage} 單位 → 罰約 ${Math.round(shortage * h14Pen / Math.max(1, Math.min(p.ra, p.rb)))})`,
                              sev: "heavy",
                            });
                          } else if (Math.abs(prev_diff) > hard) {
                            issues.push({
                              text: `pair ${p.label} 上月差 ${prev_diff > 0 ? "+" : ""}${prev_diff} 超目標 ±${hard}(solver 會極端補償)`,
                              sev: "over",
                            });
                          }
                        }
                      }

                      if (issues.length > 0) {
                        anomalies.push({ uid: u.uid, name: u.name, attr, pc, issues });
                      }
                    }

                    if (anomalies.length === 0) return null;
                    const heavyCount = anomalies.filter(a => a.issues.some(i => i.sev === "heavy")).length;
                    const overCount = anomalies.filter(a => a.issues.some(i => i.sev === "over")).length - heavyCount;
                    const fallbackCount = anomalies.filter(a => a.issues.some(i => i.sev === "fallback")).length;

                    const sevColor = (sev: Sev) => sev === "heavy" ? "#dc2626" : sev === "over" ? "#f97316" : sev === "fallback" ? "#3b82f6" : "#6b7280";
                    const anomalyBorder = (a: Anomaly) => {
                      const hasHeavy = a.issues.some(i => i.sev === "heavy");
                      const hasOver = a.issues.some(i => i.sev === "over");
                      return hasHeavy ? "#dc2626" : hasOver ? "#f97316" : "#3b82f6";
                    };

                    return (
                      <details style={{
                        background:"#fffbeb", border:"1px solid #fde68a", borderRadius:10,
                        fontSize:13, color:"#78350f",
                      }}>
                        <summary style={{ listStyle:"none", cursor:"pointer", padding:"10px 14px", display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", fontWeight:700 }}>
                          <span>⚠ 上月資料提示</span>
                          <span style={{ fontSize:11, fontWeight:700, color:"#92400e", padding:"2px 8px", background:"#fde68a", borderRadius:999 }}>
                            {anomalies.length} 人需調整
                          </span>
                          {fallbackCount > 0 && (
                            <span style={{ fontSize:11, fontWeight:700, color:"#1e40af", padding:"2px 6px", background:"#dbeafe", borderRadius:4 }}>
                              {fallbackCount} 跨 attr
                            </span>
                          )}
                          {overCount > 0 && (
                            <span style={{ fontSize:11, fontWeight:700, color:"#9a3412", padding:"2px 6px", background:"#ffedd5", borderRadius:4 }}>
                              {overCount} 極端補償
                            </span>
                          )}
                          {heavyCount > 0 && (
                            <span style={{ fontSize:11, fontWeight:700, color:"#991b1b", padding:"2px 6px", background:"#fee2e2", borderRadius:4 }}>
                              {heavyCount} 補不完
                            </span>
                          )}
                          <span style={{ marginLeft:"auto", fontSize:11, fontWeight:500, color:"#78350f" }}>⌄ 展開</span>
                        </summary>
                        <div style={{ padding:"0 14px 12px" }}>
                          <div style={{ fontSize:11, color:"#78350f", marginBottom:8 }}>
                            H14:{dualCap === 0 ? "已關閉" : `軟目標 DUAL=${dualCap}、每單位罰 ${h14Pen}`}
                          </div>
                          <div style={{ display:"flex", flexDirection:"column", gap:6, fontSize:12 }}>
                            {anomalies.map(a => {
                              const longIssues = a.issues.filter(i => i.text.length > 50);
                              const shortIssues = a.issues.filter(i => i.text.length <= 50);
                              return (
                                <div key={a.uid} style={{
                                  padding:"6px 10px", background:"#fff",
                                  border:"1px solid #fde68a",
                                  borderLeft:`3px solid ${anomalyBorder(a)}`,
                                  borderRadius:6,
                                }}>
                                  <div style={{ fontWeight:700, color:"#374151" }}>
                                    {a.name}<span style={{ color:"#6b7280", fontWeight:400 }}>({a.attr})</span>
                                    <span style={{ marginLeft:8, color:"#6b7280", fontWeight:400 }}>上月 D:E:N = {a.pc.D}:{a.pc.E}:{a.pc.N}</span>
                                  </div>
                                  {shortIssues.length > 0 && (
                                    <ul style={{ margin:"4px 0 0 18px", padding:0 }}>
                                      {shortIssues.map((it, k) => (
                                        <li key={k} style={{ color: sevColor(it.sev) }}>{it.text}</li>
                                      ))}
                                    </ul>
                                  )}
                                  {longIssues.map((it, k) => (
                                    <details key={`lg${k}`} style={{ marginTop:4, marginLeft:18 }}>
                                      <summary style={{ cursor:"pointer", color: sevColor(it.sev), fontSize:12, listStyle:"none" }}>
                                        {it.sev === "fallback" ? "跨 attr→C1 智慧補償" : it.sev === "heavy" ? "補不完→H14 重罰" : "需極端補償"} <span style={{ color:"#6b7280", fontSize:11 }}>(查看詳情 →)</span>
                                      </summary>
                                      <div style={{ marginTop:4, padding:"6px 8px", background:"#fafafa", borderRadius:4, color: sevColor(it.sev), fontSize:11.5 }}>
                                        {it.text}
                                      </div>
                                    </details>
                                  ))}
                                </div>
                              );
                            })}
                          </div>
                          {dualCap > 0 && (heavyCount > 0 || overCount > 0) && (
                            <div style={{ marginTop:8, fontSize:11.5, color:"#78350f", lineHeight:1.6 }}>
                              💡 H14 是「軟目標」,超出只是加罰不會 INFEASIBLE。若不想被罰太重,可到「進階調參 → 硬規則參數」放寬 <b>RATIO_CAP_DAYS_DUAL</b>(如 5-7)、降低 <b>H14_SOFT_PENALTY</b>(如 500),或直接設 DUAL=0 關閉 H14
                            </div>
                          )}
                        </div>
                      </details>
                    );
                  })()}

                  {/* ── 人力試算 B 版:3 big metric + 查看拆解 */}
                  {(() => {
                    const n = dCycle.period_days;
                    const clinicalNurses = schedulableNurses.filter(u => !u.is_trainee);
                    const traineeCount = schedulableNurses.filter(u => u.is_trainee).length;
                    const dActiveTerminated = clinicalNurses.filter(u => effDaysInCycle(u.terminated_at) > 0);
                    const _termUids = new Set(dActiveTerminated.map(u => u.uid));
                    const nonTermClin = clinicalNurses.filter(u => !_termUids.has(u.uid));
                    const fullNurses  = nonTermClin.filter(u => !u.halftime).length;
                    const halfNurses  = nonTermClin.filter(u =>  u.halftime).length;
                    let termMin = 0, termMax = 0;
                    const termRows = dActiveTerminated.map(u => {
                      const eff = effDaysInCycle(u.terminated_at);
                      const hInSvc = holidaysInService(u.terminated_at);
                      const lk = termLookup(eff, hInSvc);
                      termMin += lk.workMin;
                      termMax += lk.workMax;
                      return { u, eff, lk, hInSvc };
                    });
                    const _baseShifts = ["D", "E", "N", "OFF", "半"];
                    const _schedulableUids = new Set(schedulableNurses.filter(u => !u.is_trainee).map(u => u.uid));
                    const specialShiftCount = schedule.filter(r =>
                      dCycleDays.includes(r.date) && r.shift &&
                      !_baseShifts.includes(r.shift) && _schedulableUids.has(r.nurse_uid)
                    ).length;
                    const defaultDaily = dRules.daily_d + dRules.daily_e + dRules.daily_n;
                    const sdMap: Record<string, { d:number; e:number; n:number }> = {};
                    for (const sd of dRules.special_dates) {
                      if (sd.date) sdMap[sd.date] = sd;
                    }
                    const totalRequired = dCycleDays.reduce((acc, d) => {
                      const ov = sdMap[d];
                      return acc + (ov ? ov.d + ov.e + ov.n : defaultDaily);
                    }, 0);
                    const specialCount = dCycleDays.filter(d => !!sdMap[d]).length;
                    const baseAvail = fullNurses * (n - dFullOff) + halfNurses * dPartWork;
                    const totalAvailableMin = baseAvail + termMin;
                    const totalAvailableMax = baseAvail + termMax;
                    const surplusMin = totalAvailableMin - totalRequired;
                    const surplusMax = totalAvailableMax - totalRequired;
                    const surplus = surplusMin;
                    const supplyStr = totalAvailableMin === totalAvailableMax
                      ? `${totalAvailableMin}` : `${totalAvailableMin}~${totalAvailableMax}`;
                    const surplusStr = surplusMin === surplusMax
                      ? (surplusMin >= 0 ? `+${surplusMin}` : `${surplusMin}`)
                      : `${surplusMin >= 0 ? "+" : ""}${surplusMin}~${surplusMax >= 0 ? "+" : ""}${surplusMax}`;
                    const card = surplus < 0
                      ? { border:"#fecaca", bg:"#fef2f2", fg:"#dc2626" }
                      : surplus === 0
                      ? { border:"#86efac", bg:"#f0fdf4", fg:"#15803d" }
                      : { border:"#86efac", bg:"#f0fdf4", fg:"#15803d" };
                    const specialDatesInCycle = dRules.special_dates.filter(sd => sd.date && dCycleDays.includes(sd.date));
                    return (
                      <div style={{ background:"#f8fafc", border:"1px solid #e5e7eb", borderRadius:10, padding:14 }}>
                        <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:12, fontSize:14, fontWeight:600, color:"#111827" }}>
                          🧮 人力試算
                          {dActiveTerminated.length > 0 && (
                            <span style={{ fontSize:11, color:"#92400e", background:"#fef3c7", padding:"2px 8px", borderRadius:999, fontWeight:600 }}>
                              含 {dActiveTerminated.length} 位離職
                            </span>
                          )}
                        </div>
                        <div style={{ display:"grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "1fr 1fr 1fr 1fr", gap:8, marginBottom:10 }}>
                          <div style={{ background:"#fff", border:"1px solid #e5e7eb", borderRadius:10, padding:"12px 14px" }}>
                            <div style={{ fontSize:11, color:"#6b7280", marginBottom:6, fontWeight:500 }}>可提供人力</div>
                            <div style={{ fontSize:20, fontWeight:600, color:"#111827", lineHeight:1.1 }}>
                              {supplyStr}<span style={{ fontSize:12, color:"#6b7280", fontWeight:400, marginLeft:2 }}> 天</span>
                            </div>
                          </div>
                          <div style={{ background:"#fff", border:"1px solid #e5e7eb", borderRadius:10, padding:"12px 14px" }}>
                            <div style={{ fontSize:11, color:"#6b7280", marginBottom:6, fontWeight:500 }}>需求總人力</div>
                            <div style={{ fontSize:20, fontWeight:600, color:"#111827", lineHeight:1.1 }}>
                              {totalRequired}<span style={{ fontSize:12, color:"#6b7280", fontWeight:400, marginLeft:2 }}> 天</span>
                            </div>
                          </div>
                          <div style={{ background:card.bg, border:`2px solid ${card.border}`, borderRadius:10, padding:"12px 14px" }}>
                            <div style={{ fontSize:11, color:"#6b7280", marginBottom:6, fontWeight:500 }}>多餘人力</div>
                            <div style={{ fontSize:20, fontWeight:600, color:card.fg, lineHeight:1.1 }}>
                              {surplusStr}
                            </div>
                          </div>
                          <div style={{ background:"#fff", border:"1px solid #e5e7eb", borderRadius:10, padding:"12px 14px" }}>
                            <div style={{ fontSize:11, color:"#6b7280", marginBottom:6, fontWeight:500 }}>額外上班及休假</div>
                            <div style={{ fontSize:20, fontWeight:600, color:"#111827", lineHeight:1.1 }}>
                              {specialShiftCount}<span style={{ fontSize:12, color:"#6b7280", fontWeight:400, marginLeft:2 }}> 格</span>
                            </div>
                          </div>
                        </div>
                        <details style={{ background:"#fff", border:"1px solid #e5e7eb", borderRadius:8 }}>
                          <summary style={{ listStyle:"none", cursor:"pointer", padding:"8px 12px", fontSize:12, color:"#6b7280", display:"flex", alignItems:"center", justifyContent:"space-between" }}>
                            <span>📋 查看拆解明細</span>
                            <span style={{ color:"#9ca3af" }}>⌄</span>
                          </summary>
                          <div style={{ fontSize:12 }}>
                            <div style={{ padding:"6px 12px", fontSize:11, color:"#9ca3af", background:"#f9fafb", borderTop:"1px solid #e5e7eb", fontWeight:500 }}>
                              可提供人力({supplyStr})
                            </div>
                            <div style={{ display:"flex", justifyContent:"space-between", padding:"6px 12px", color:"#6b7280", borderTop:"1px solid #f3f4f6" }}>
                              <span>全職 {fullNurses} 人 × 可上 {n - dFullOff} 天</span>
                              <b style={{ color:"#111827", fontWeight:500 }}>= {fullNurses * (n - dFullOff)}</b>
                            </div>
                            <div style={{ display:"flex", justifyContent:"space-between", padding:"6px 12px", color:"#6b7280", borderTop:"1px solid #f3f4f6" }}>
                              <span>半職 {halfNurses} 人 × 可上 {dPartWork} 天</span>
                              <b style={{ color:"#111827", fontWeight:500 }}>= {halfNurses * dPartWork}</b>
                            </div>
                            {termRows.map(({ u, eff, lk, hInSvc }) => (
                              <div key={u.uid} style={{ display:"flex", justifyContent:"space-between", padding:"6px 12px", color:"#1e40af", borderTop:"1px solid #f3f4f6" }}>
                                <span>🚪 {u.name} ({u.terminated_at} 離職,在職 {eff} 天{hInSvc > 0 ? `,含 ${hInSvc} 國定假日` : ""})</span>
                                <b style={{ color:"#1e3a8a", fontWeight:500 }}>{lk.workMin === lk.workMax ? `${lk.workMin}` : `${lk.workMin}~${lk.workMax}`} 天</b>
                              </div>
                            ))}
                            {traineeCount > 0 && (
                              <div style={{ display:"flex", justifyContent:"space-between", padding:"6px 12px", color:"#6b7280", borderTop:"1px solid #f3f4f6" }}>
                                <span>新人(不計臨床人力)</span>
                                <b style={{ color:"#111827", fontWeight:500 }}>{traineeCount} 位</b>
                              </div>
                            )}
                            <div style={{ padding:"6px 12px", fontSize:11, color:"#9ca3af", background:"#f9fafb", borderTop:"1px solid #e5e7eb", fontWeight:500 }}>
                              需求總人力({totalRequired})
                            </div>
                            <div style={{ display:"flex", justifyContent:"space-between", padding:"6px 12px", color:"#6b7280", borderTop:"1px solid #f3f4f6" }}>
                              <span>預設 D{dRules.daily_d}+E{dRules.daily_e}+N{dRules.daily_n} = {defaultDaily} 人 × {n} 天</span>
                              <b style={{ color:"#111827", fontWeight:500 }}>= {defaultDaily * n}</b>
                            </div>
                            {specialCount > 0 && (
                              <div style={{ display:"flex", justifyContent:"space-between", padding:"6px 12px", color:"#6b7280", borderTop:"1px solid #f3f4f6" }}>
                                <span>特殊日期覆蓋 ({specialDatesInCycle.map(sd => sd.date).join("、")})</span>
                                <b style={{ color:"#111827", fontWeight:500 }}>{totalRequired - defaultDaily * n >= 0 ? "+" : ""}{totalRequired - defaultDaily * n}</b>
                              </div>
                            )}
                            {(() => {
                              // 想多放假(用特休 V):天數 = 問卷填的 N(1~3),沒填用全域 EXTRA_OFF_MIN_DAYS;與後端相同規則
                              const _defN = Number(penaltyForm["EXTRA_OFF_MIN_DAYS"] ?? 1) || 1;
                              const _rows = extraOffThisCycle
                                .map(uid => {
                                  const u = nurseUsers.find(x => x.uid === uid);
                                  const days = Math.max(1, Math.min(3, Number(extraOffDaysByUid[uid] ?? _defN) || 1));
                                  return { uid, name: u ? `${u.name}${u.halftime ? "(半)" : ""}` : uid, days };
                                });
                              if (_rows.length === 0) return null;
                              const _total = _rows.reduce((a, r) => a + r.days, 0);
                              const _afterMin = surplusMin - _total;
                              const _afterMax = surplusMax - _total;
                              const _fmt = (v: number) => `${v >= 0 ? "+" : ""}${v}`;
                              const _afterStr = _afterMin === _afterMax ? _fmt(_afterMin) : `${_fmt(_afterMin)}~${_fmt(_afterMax)}`;
                              return (
                                <>
                                  <div style={{ padding:"6px 12px", fontSize:11, color:"#9ca3af", background:"#f9fafb", borderTop:"1px solid #e5e7eb", fontWeight:500 }}>
                                    想多放假(用特休 V,合計 {_total} 天)
                                  </div>
                                  {_rows.map(r => (
                                    <div key={r.uid} style={{ display:"flex", justifyContent:"space-between", padding:"6px 12px", color:"#6b21a8", borderTop:"1px solid #f3f4f6" }}>
                                      <span>🎁 {r.name}</span>
                                      <b style={{ color:"#581c87", fontWeight:500 }}>+{r.days} 天</b>
                                    </div>
                                  ))}
                                  <div style={{ display:"flex", justifyContent:"space-between", padding:"6px 12px", color:"#6b7280", borderTop:"1px solid #f3f4f6" }}>
                                    <span>多餘人力扣掉想多放的天數</span>
                                    <b style={{ color: _afterMin < 0 ? "#dc2626" : "#15803d", fontWeight:600 }}>{_afterStr}</b>
                                  </div>
                                </>
                              );
                            })()}
                          </div>
                        </details>
                        {surplus < 0 && (
                          <div style={{ marginTop:8, fontSize:12, color:"#dc2626", fontWeight:600 }}>
                            ⚠ 人力不足 {Math.abs(surplus)} 格,CP-SAT 可能無法生成班表。建議增加護理師人數或減少每日需求。
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* ── 三個版本差異說明:chip + 折疊 */}
                  <div className="setting-section" style={{ background:"#f8fafc" }}>
                    <div className="setting-title">🎯 三個版本差異</div>
                    <div style={{ display:"flex", flexDirection:"column", gap:6, fontSize:12 }}>
                      {(() => {
                        // 動態讀取進階調參(penaltyForm > 後端預設),和 generate.py 的 pen() 對應
                        const V = (k: string, d: number) => Number(penaltyForm[k] ?? d);
                        const sm = V("SMOOTH_SWITCH_MULT", 2), fm = V("FAIR_DIST_MULT", 2);
                        const ex = V("EXCESS_SWITCH_PENALTY", 1500), dr = V("DIRECT_SWITCH_PENALTY", 5000);
                        const dist = V("DIST_PENALTY", 1000), sk = V("SKILL_SPREAD_PENALTY", 400);
                        const fix = V("FIX_PENALTY", 1200), iso = V("ISOLATED_WORK_PENALTY", 750);
                        const isoBan = V("ISO_MAX_PER_NURSE", 2) === 0;
                        const drBan = V("DIRECT_SWITCH_HARD_CAP", 1) === 0 || V("DIRECT_SWITCH_TOTAL_CAP", 0) === 0;
                        const n = (x: number) => Math.round(x).toLocaleString();
                        return [
                        { chip:"分數最高版", bg:"#dbeafe", fg:"#1d4ed8", summary:"預設 · 綜合平衡", detail:(<>全部懲罰值用<b>原倍率</b>(多餘換班 {n(ex)}、比例 {n(dist)}/單位、孤立日 {isoBan ? "已硬性禁止" : n(iso)}、固定班 {n(fix)}…),總懲罰分數通常最低。<b>適合大多數情況</b>。</>) },
                        { chip:"順班優先版", bg:"#dcfce7", fg:"#15803d", summary:"少換班 · 班表整齊", detail:(<><b>換班懲罰 ×{sm}</b>(多餘換班 {n(ex*sm)}、沒休就換 {drBan ? "已硬性禁止" : n(dr*sm)},短塊與段數懲罰也一起乘倍率),壓低多餘換班次數。代價:比例可能更偏。</>) },
                        { chip:"公平優先版", bg:"#f3e8ff", fg:"#6b21a8", summary:"比例貼近理想", detail:(<><b>比例/公平懲罰 ×{fm}</b>(比例 {n(dist*fm)}/單位、應休縮減差距 {n(sk*fm)}),各護理師 D/E/N 天數更貼近設定比例。<b>固定班強制 0 偏離</b>。代價:人力吃緊時 fair 這版可能無解(不影響其他兩版)。</>) },
                        ];
                      })().map((v, i) => (
                        <details key={i} style={{ background:"#fff", border:"1px solid #e5e7eb", borderRadius:8 }}>
                          <summary style={{ listStyle:"none", cursor:"pointer", padding:"8px 12px", display:"flex", alignItems:"center", gap:8 }}>
                            <span style={{ display:"inline-block", padding:"2px 10px", background:v.bg, color:v.fg, borderRadius:999, fontWeight:700, fontSize:12 }}>{v.chip}</span>
                            <span style={{ color:"#6b7280", fontSize:12 }}>{v.summary}</span>
                            <span style={{ marginLeft:"auto", color:"#9ca3af", fontSize:11 }}>⌄</span>
                          </summary>
                          <div style={{ padding:"0 12px 10px", fontSize:12, color:"#6b7280", lineHeight:1.6 }}>
                            {v.detail}
                          </div>
                        </details>
                      ))}
                    </div>
                  </div>

                  {/* ── 生成原則說明（內建：已填班別一律保留） */}
                  <div className="setting-section">
                    <div style={{ fontSize:12, color:"#6b7280" }}>
                      已填班別（含未確認）一律保留，不得覆蓋，只填寫空白格子。將依序生成「分數最高版」「順班優先版」「公平優先版」三種供比較選擇。
                    </div>
                  </div>

                  {/* ── 生成中 banner:總進度條 + 剩餘時間 + 次要樣式取消按鈕 */}
                  {generating ? (() => {
                    // 讀 user 設定的求解時限(秒):profile 專屬 > 0 則用,否則用通用值;再加 LOCAL_RESOLVE
                    const genericSec = Number(penaltyForm["MAIN_SOLVE_SECONDS"] ?? 180);
                    const localSec = Number(penaltyForm["LOCAL_RESOLVE_SECONDS"] ?? 60);
                    const getEst = (k: string) => {
                      const prof = Number(penaltyForm[`MAIN_SOLVE_SECONDS_${k.toUpperCase()}`] ?? 0);
                      return (prof > 0 ? prof : genericSec) + localSec;
                    };
                    const perVerEst = GEN_PROFILES.map(p => getEst(p.key));
                    const totalSec = perVerEst.reduce((a,b) => a + b, 0);
                    const completedCount = GEN_PROFILES.filter(pp => genVersions[pp.key]).length;
                    // 當前版起點:若已有版本完成則從最後完成時間算起,否則從總起點
                    const currentVerStartMs = genLastCompleteMs || genStartMs;
                    const currentVerElapsed = currentVerStartMs ? Math.floor((Date.now() - currentVerStartMs) / 1000) : 0;
                    const currentVerEst = perVerEst[completedCount] ?? perVerEst[perVerEst.length - 1];
                    const currentVerUsed = Math.min(currentVerEst, currentVerElapsed);
                    const currentVerRemain = Math.max(0, currentVerEst - currentVerElapsed);
                    // 剩餘 = 當前版還剩 + 之後各版 EST 加總
                    const remainingVersEst = perVerEst.slice(completedCount + 1).reduce((a,b) => a + b, 0);
                    const remainSec = currentVerRemain + remainingVersEst;
                    // 進度 = 已完成各版 EST 加總 + 當前版已用
                    const completedEst = perVerEst.slice(0, completedCount).reduce((a,b) => a + b, 0);
                    const progressSec = completedEst + currentVerUsed;
                    const progressPct = Math.min(95, Math.round(progressSec / totalSec * 100));
                    const mm = Math.floor(remainSec / 60);
                    const ss = remainSec % 60;
                    // 當前版已超過預估時間 → 改顯示「即將完成」避免卡 0:00
                    const countdownOverrun = remainSec <= 5;
                    return (
                      <div style={{ background:"#ffffff", border:"1px solid #e2e8f0", borderRadius:12, padding:"14px 16px" }}>
                        <div style={{ display:"flex", alignItems:"flex-start", justifyContent:"space-between", gap:12, marginBottom:10 }}>
                          <div>
                            <div style={{ fontSize:13, fontWeight:500, color:"#0f172a" }}>正在生成三種版本</div>
                            <div style={{ fontSize:11, color:"#64748b", marginTop:2 }}>
                              {countdownOverrun ? (
                                <span style={{ fontWeight:500, color:"#0f172a" }}>即將完成</span>
                              ) : (
                                <>剩餘約 <span style={{ fontVariantNumeric:"tabular-nums", fontWeight:500, color:"#0f172a" }}>{mm}:{ss.toString().padStart(2, "0")}</span></>
                              )}
                              <span style={{ marginLeft:8 }}>已完成 {completedCount} / {GEN_PROFILES.length}</span>
                            </div>
                          </div>
                          <button
                            onClick={cancelGenerate}
                            style={{ background:"transparent", border:"1px solid #e2e8f0", color:"#64748b", fontSize:12, padding:"6px 12px", borderRadius:6, cursor:"pointer" }}
                          >取消</button>
                        </div>
                        <div style={{ background:"#e2e8f0", height:4, borderRadius:2, overflow:"hidden" }}>
                          <div style={{ background:"#185fa5", height:"100%", width:`${progressPct}%`, borderRadius:2, transition:"width 0.5s ease" }} />
                        </div>
                      </div>
                    );
                  })() : confirmGenerate ? (
                    <div style={{ background:"#fef9c3", border:"1px solid #fde68a", borderRadius:10, padding:"12px 16px" }}>
                      <div style={{ fontSize:13, fontWeight:700, color:"#92400e", marginBottom:8 }}>
                        確定要生成班表嗎？將依序生成三個版本供比較（只填入空白格子，已填班別一律保留）
                      </div>
                      <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"wrap" }}>
                        <button className="btn btn-gray btn-sm" onClick={() => setConfirmGenerate(false)}>取消</button>
                        <button className="btn btn-primary btn-sm" onClick={runGenerate}>確認生成</button>
                      </div>
                      <label
                        title="每版同時用兩個 seed 各解一次(CPU 對半、總時間不變),留懲罰分較低的那個。不保證一定更好。重新整理頁面自動取消"
                        style={{ display:"flex", alignItems:"center", gap:6, marginTop:10, cursor:"pointer", width:"fit-content" }}>
                        <input type="checkbox" checked={multiSeed} onChange={e => setMultiSeed(e.target.checked)}
                          style={{ width:15, height:15, accentColor:"#2563eb", cursor:"pointer" }} />
                        <span style={{ fontSize:12, color:"#78350f", fontWeight:600 }}>多種子並跑</span>
                      </label>
                      <div style={{ display:"flex", gap:4, alignItems:"center", flexWrap:"wrap", marginTop:8 }}>
                        <span style={{ fontSize:12, color:"#78350f", fontWeight:600, whiteSpace:"nowrap" }}>隨機探索:</span>
                        {GEN_PROFILES.map(p => {
                          const on = !!randomExplore[p.key];
                          return (
                            <button key={p.key} type="button"
                              onClick={() => setRandomExplore(prev => ({ ...prev, [p.key]: !prev[p.key] }))}
                              title={`點擊切換:${p.label} 是否啟用 CP-SAT 隨機探索(randomize_search)。適合 seed 都卡住時。重新整理頁面自動取消`}
                              style={{
                                padding:"4px 10px",
                                border: on ? "1px solid #1d4ed8" : "1px solid #d1d5db",
                                borderRadius:5,
                                background: on ? "#2563eb" : "#f3f4f6",
                                color: on ? "#fff" : "#6b7280",
                                cursor:"pointer",
                                fontSize:12,
                                fontWeight: on ? 600 : 500,
                                whiteSpace:"nowrap",
                                marginLeft:4,
                                lineHeight:1.3,
                              }}>
                              {p.label.replace("優先", "")}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div style={{ display:"flex", gap:10, alignSelf:"flex-start", flexWrap:"wrap", alignItems:"center" }}>
                      <button
                        className="btn btn-primary"
                        disabled={!dCycleIsSet}
                        onClick={() => { setTwoPhaseMode(false); setConfirmGenerate(true); }}>
                        一鍵生成排班
                      </button>
                      <button
                        className="btn btn-primary"
                        disabled={!dCycleIsSet}
                        onClick={() => { setTwoPhaseMode(true); setConfirmGenerate(true); }}
                        title="分兩步解:先用 stop-after-first-solution(80s)找任意可行解,再以此為 hint 暖啟動優化。適合硬約束多卡 UNKNOWN 的場景。Phase1 失敗會自動退回原流程。"
                        style={{ background:"#7c3aed", borderColor:"#7c3aed" }}>
                        兩階段排班 <span style={{ fontSize:10, opacity:0.75 }}>(beta)</span>
                      </button>
                      <button
                        className="btn btn-outline"
                        disabled={!dCycleIsSet || healthLoading}
                        onClick={runHealthCheck}
                        title="掃描預班/已確認班別與排班規則,找出一定排不出來的問題(反向班、連續上班、班次比例、每日人數/leader、應休、孤立日…)">
                        {healthLoading ? "⏳ 健檢中…(有衝突時約 1 分鐘)" : "🔍 健檢"}
                      </button>
                    </div>
                  )}

                  {/* ── 生成結果 */}
                  {genResult && (
                    <div style={{
                      padding:"12px 16px", borderRadius:10, fontSize:13, fontWeight:600,
                      background: genResult.startsWith("✗") ? "#fef2f2" : "#eff6ff",
                      color:      genResult.startsWith("✗") ? "#dc2626" : "#1e40af",
                      border:     `1px solid ${genResult.startsWith("✗") ? "#fecaca" : "#bfdbfe"}`,
                      whiteSpace: "pre-line", lineHeight: 1.8,
                    }}>{genResult}</div>
                  )}
                  {genDemand && !genResult.startsWith("✗") && (
                    <div style={{ fontSize:12, color:"#374151", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:8, padding:"8px 12px" }}>
                      後端讀取設定確認：D={genDemand.daily_d}、E={genDemand.daily_e}、N={genDemand.daily_n}
                      {genDemand.special_dates_count > 0 && `（＋${genDemand.special_dates_count} 個特殊日期）`}
                      　總需求人力 = {genDemand.total_work_demand}
                    </div>
                  )}

                  {/* ── 三版比較區 */}
                  {(Object.keys(genVersions).length > 0 || generating) && (() => {
                    // 判斷每版狀態:done / running(當前進行)/ waiting(等待中)
                    const firstPendingIdx = GEN_PROFILES.findIndex(pp => !genVersions[pp.key]);
                    return (
                    <div style={{ display:"flex", gap:12, flexWrap:"wrap" }}>
                      {GEN_PROFILES.map((p, myIdx) => {
                        const v = genVersions[p.key];
                        if (!v) {
                          const isRunning = generating && myIdx === firstPendingIdx;
                          const isWaiting = generating && myIdx > firstPendingIdx;
                          return (
                            <div key={p.key} style={{ flex:"1 1 260px", minWidth:240, border: isRunning ? "1px solid #93c5fd" : "1px solid #e5e7eb", borderRadius:10, padding:"12px 14px", background:"#fff", opacity: isWaiting ? 0.55 : 1 }}>
                              <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:10 }}>
                                {isRunning ? (
                                  <div className="sk-spin" aria-hidden="true" />
                                ) : isWaiting ? (
                                  <div className="sk-dot" aria-hidden="true" />
                                ) : (
                                  <div style={{ width:14, height:14 }} />
                                )}
                                <span style={{ fontSize:13, fontWeight:500, color: isWaiting ? "#94a3b8" : "#0f172a" }}>{p.label}</span>
                              </div>
                              <div className="sk-line" style={{ height:28, marginBottom:8, width:"70%", animation: isWaiting ? "none" : undefined, background: isWaiting ? "#e2e8f0" : undefined }} />
                              <div className="sk-line" style={{ height:12, marginBottom:6, width:"90%", animation: isWaiting ? "none" : undefined, background: isWaiting ? "#e2e8f0" : undefined }} />
                              <div className="sk-line" style={{ height:12, width:"60%", animation: isWaiting ? "none" : undefined, background: isWaiting ? "#e2e8f0" : undefined }} />
                              <div style={{ fontSize:10.5, marginTop:10, color: isRunning ? "#185fa5" : "#94a3b8" }}>
                                {isRunning ? "排班中…" : isWaiting ? "等待中" : "準備中"}
                              </div>
                            </div>
                          );
                        }
                        const isSelected = selectedProfile === p.key;
                        return (
                          <div key={p.key} style={{
                            flex:"1 1 260px", minWidth:240, borderRadius:10, padding:"12px 14px",
                            border: isSelected ? "2px solid #16a34a" : "1px solid #e5e7eb",
                            background: isSelected ? "#f0fdf4" : "#fff",
                          }}>
                            <div style={{ fontSize:13, fontWeight:700, marginBottom:2 }}>{p.label}</div>
                            <div style={{ fontSize:11, color:"#9ca3af", marginBottom:8 }}>{p.desc}</div>
                            {v.error ? (
                              <div style={{ fontSize:12, color:"#dc2626", whiteSpace:"pre-line" }}>✗ {v.error}</div>
                            ) : (
                              <>
                                {/* ── 總分區塊:大字 + 狀態 pill + 進度條(比最差版本省 X%) */}
                                {(() => {
                                  const obj = v.metrics?.objective_value ?? null;
                                  const status = v.metrics?.solver_status ?? "";
                                  const rescued = v.metrics?.rescued ?? false;
                                  // 嚴重度由輕到重:A OPTIMAL → B FEASIBLE → C rescued → D UNKNOWN → E INFEASIBLE
                                  // 色彩哲學:Pill 圓角 + 淡底 + 深字,柔和不刺眼
                                  let badge: { label: string; tip: string; bg: string; fg: string };
                                  if (status === "OPTIMAL" && !rescued) {
                                    badge = { label: "A(OPTIMAL:最佳解)", tip: "已證明無更優解", bg: "#e1f5ee", fg: "#04342c" };
                                  } else if (status === "FEASIBLE" && !rescued) {
                                    badge = { label: "B(FEASIBLE:可行解)", tip: "找到解但未證明是最佳(solver 逾時中止)", bg: "#eaf3de", fg: "#173404" };
                                  } else if (rescued) {
                                    badge = { label: "C(rescued=true:救援解)", tip: "主 solver 逾時或無解,改用只滿足硬規則的備援班表(未最佳化)", bg: "#faeeda", fg: "#412402" };
                                  } else if (status === "UNKNOWN") {
                                    badge = { label: "D(UNKNOWN:逾時未解)", tip: "時限內未找到任何解", bg: "#fbeaf0", fg: "#4b1528" };
                                  } else if (status === "INFEASIBLE") {
                                    badge = { label: "E(INFEASIBLE:無解)", tip: "規則互相衝突,邏輯上排不出來", bg: "#fcebeb", fg: "#501313" };
                                  } else {
                                    badge = { label: status || "未知", tip: "", bg: "#f1efe8", fg: "#2c2c2a" };
                                  }
                                  // 計算「比最差版本省 X%」:跨所有版本比較 objective_value
                                  const allObjs = GEN_PROFILES
                                    .map(pp => genVersions[pp.key]?.metrics?.objective_value)
                                    .filter((n): n is number => n != null && !isNaN(n));
                                  const maxObj = allObjs.length > 1 ? Math.max(...allObjs) : 0;
                                  const savePct = (obj != null && maxObj > 0 && obj < maxObj)
                                    ? Math.round((maxObj - obj) / maxObj * 100) : 0;
                                  return (
                                    <div style={{ background:"#f8fafc", borderRadius:8, padding:"10px 12px", marginBottom:10 }}>
                                      <div style={{ display:"flex", alignItems:"flex-start", justifyContent:"space-between", gap:8 }}>
                                        <div style={{ flex:1, minWidth:0 }}>
                                          <div style={{ fontSize:10.5, color:"#64748b", marginBottom:2, fontWeight:500 }}>總分</div>
                                          <div style={{ fontSize:26, fontWeight:600, lineHeight:1, letterSpacing:"-0.5px", color:"#0f172a" }}>
                                            {obj != null ? obj.toLocaleString() : "—"}
                                          </div>
                                        </div>
                                        <span
                                          title={badge.tip}
                                          style={{ display:"inline-block", padding:"3px 10px", borderRadius:999, background:badge.bg, color:badge.fg, fontWeight:500, fontSize:11, cursor:"help", whiteSpace:"nowrap" }}
                                        >
                                          {badge.label}
                                        </span>
                                      </div>
                                      {savePct > 0 && (
                                        <>
                                          <div style={{ height:4, background:"#e2e8f0", borderRadius:2, overflow:"hidden", marginTop:8 }}>
                                            <div style={{ height:"100%", width:`${savePct}%`, background:"#1d9e75", borderRadius:2 }} />
                                          </div>
                                          <div style={{ fontSize:10.5, color:"#64748b", marginTop:3 }}>比最差版本省 {savePct}% 懲罰</div>
                                        </>
                                      )}
                                    </div>
                                  );
                                })()}

                                {/* ── 4 個指標卡:多餘換班 / 孤立日 / 比例偏差 / 工作塊數 */}
                                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:6, marginBottom:10 }}>
                                  <div style={{ background:"#f8fafc", borderRadius:6, padding:"8px 10px" }}>
                                    <div style={{ fontSize:10, color:"#64748b" }}>多餘換班/未休換</div>
                                    <div style={{ fontSize:16, fontWeight:600, color:"#0f172a" }} title={`多餘換班:總換班 ${v.metrics?.switches ?? "—"},已扣必要換班數(輪班 2 種 1 次、DEN 2 次)\n未休換:沒休就換(前一天上班、隔天直接換另一種班,中間沒休)的實際次數,含上月最後一天→本期第一天;固定班人員不受 H21/H28 限制但也會算進來,所以可能比 H28 上限多`}>
                                      {v.metrics?.excess_switches ?? "—"}/{v.metrics?.direct_switches ?? "—"}
                                    </div>
                                  </div>
                                  <div style={{ background:"#f8fafc", borderRadius:6, padding:"8px 10px" }}>
                                    <div style={{ fontSize:10, color:"#64748b" }}>孤立日</div>
                                    <div style={{ fontSize:16, fontWeight:600, color: (v.metrics?.isolated_days === 0) ? "#16a34a" : "#0f172a" }} title="OFF-上班-OFF 只出來上一天(越少越好)">
                                      {v.metrics?.isolated_days ?? "—"}
                                    </div>
                                  </div>
                                  <div style={{ background:"#f8fafc", borderRadius:6, padding:"8px 10px" }}>
                                    <div style={{ fontSize:10, color:"#64748b" }}>比例偏差</div>
                                    <div style={{ fontSize:16, fontWeight:600, color:"#0f172a" }} title="班次比例與設定值的最大偏差">
                                      {v.metrics?.max_ratio_dev ?? "—"}
                                      <span style={{ fontSize:10, color:"#94a3b8", marginLeft:2, fontWeight:400 }}>天</span>
                                    </div>
                                  </div>
                                  <div style={{ background:"#f8fafc", borderRadius:6, padding:"8px 10px" }}>
                                    <div style={{ fontSize:10, color:"#64748b" }}>工作塊數</div>
                                    <div style={{ fontSize:16, fontWeight:600, color:"#0f172a" }} title="連續同班算 1 塊,全組加總。越少 = 越整齊(換班少/塊短)">
                                      {v.metrics?.blocks ?? "—"}
                                    </div>
                                  </div>
                                </div>

                                <div style={{ fontSize:12, color:"#374151" }}>
                                  {v.metrics?.person_quality && Object.keys(v.metrics.person_quality).length > 0 && (() => {
                                    const sorted = Object.entries(v.metrics.person_quality).sort((a,b) => b[1] - a[1]);
                                    const top2 = sorted.slice(0, 2);
                                    const open = !!pqOpen[p.key];
                                    const pqColor = (s:number) => s > 50000 ? "#dc2626" : s > 20000 ? "#d97706" : "#16a34a";
                                    return (
                                      <div style={{ marginTop:2, fontSize:11.5, color:"#6b7280" }}>
                                        <div
                                          onClick={() => setPqOpen(o => ({ ...o, [p.key]: !o[p.key] }))}
                                          style={{ cursor:"pointer", userSelect:"none" }}
                                        >
                                          <span style={{ color:"#3730a3", fontWeight:700 }}>{open ? "▾" : "▸"} 品質分數</span>
                                          {top2.map(([nm, sc]) => (
                                            <span key={nm} style={{ marginRight:6, color: pqColor(sc) }}>
                                              {nm}({sc.toLocaleString()})
                                            </span>
                                          ))}
                                        </div>
                                        {open && (
                                          <div style={{ marginTop:4, paddingLeft:12, display:"grid", gridTemplateColumns:"auto 1fr auto", rowGap:2, columnGap:8, fontSize:11.5 }}>
                                            {sorted.map(([nm, sc]) => (
                                              <Fragment key={nm}>
                                                <span style={{ color:"#6b7280" }}>{nm}</span>
                                                <span style={{ height:10, background:"#f3f4f6", borderRadius:2, marginTop:3, overflow:"hidden" }}>
                                                  <span style={{ display:"block", height:"100%", width:`${Math.min(100, sc / (sorted[0][1]||1) * 100)}%`, background: pqColor(sc) }} />
                                                </span>
                                                <span style={{ color: pqColor(sc), fontWeight:600, textAlign:"right", minWidth:60 }}>
                                                  {sc.toLocaleString()}
                                                </span>
                                              </Fragment>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })()}
                                  {/* ── 資訊提示 / 警告:ℹ 跟 ⚠ 分流,不要讓資訊訊息被誤認為錯誤 */}
                                  {(v.warnings.length + v.anomalies.length + v.prefill_warnings.length) > 0 && (() => {
                                    const allMsgs = [...v.prefill_warnings, ...v.warnings, ...v.anomalies];
                                    const realWarns = allMsgs.filter(w => w.startsWith('⚠') || w.startsWith('❌') || w.startsWith('✗'));
                                    const infoMsgs = allMsgs.filter(w => !w.startsWith('⚠') && !w.startsWith('❌') && !w.startsWith('✗'));
                                    const open = !!warnOpen[p.key];
                                    const hasWarn = realWarns.length > 0;
                                    return (
                                      <div style={{ marginTop:6 }}>
                                        <div
                                          onClick={() => setWarnOpen(o => ({ ...o, [p.key]: !o[p.key] }))}
                                          style={{ cursor:"pointer", userSelect:"none", display:"flex", alignItems:"center", gap:5, fontSize:11.5, color: hasWarn ? "#b45309" : "#64748b", fontWeight:500 }}
                                        >
                                          <span style={{ fontSize:10 }}>{open ? "▼" : "▶"}</span>
                                          <span style={{ fontSize:13 }}>{hasWarn ? "⚠" : "ⓘ"}</span>
                                          {hasWarn ? (
                                            <span><b>{realWarns.length}</b> 則警告{infoMsgs.length > 0 && ` · ${infoMsgs.length} 則資訊`}</span>
                                          ) : (
                                            <span><b>{infoMsgs.length}</b> 則資訊提示</span>
                                          )}
                                        </div>
                                        {open && (
                                          <div style={{ marginTop:4, padding:"6px 8px", background: hasWarn ? "#fffbeb" : "#f1f5f9", border:`1px solid ${hasWarn ? "#fde68a" : "#e2e8f0"}`, borderRadius:6, maxHeight:180, overflowY:"auto" }}>
                                            {[...realWarns, ...infoMsgs].map((w, i) => {
                                              const isWarn = w.startsWith('⚠') || w.startsWith('❌') || w.startsWith('✗');
                                              return (
                                                <div key={i} style={{ fontSize:11, color: isWarn ? "#92400e" : "#334155", marginBottom:3, lineHeight:1.5 }}>{w}</div>
                                              );
                                            })}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })()}
                                </div>
                                {/* ── 底部按鈕:選這版(3/5) + 下載 icon(2/5) — 與上方加大間距避免誤點 */}
                                <div style={{ display:"flex", gap:10, marginTop:20, paddingTop:12, borderTop:"1px solid #f1f5f9", alignItems:"center" }}>
                                  <button
                                    className={`btn btn-sm ${isSelected ? "btn-primary" : "btn-gray"}`}
                                    onClick={() => setSelectedProfile(p.key)}
                                    style={{ flex:3, padding:"6px 14px" }}>
                                    {isSelected ? "✓ 已選擇" : "選這版"}
                                  </button>
                                  <button
                                    className="btn btn-gray btn-sm"
                                    onClick={() => downloadVersionTemp(p.key)}
                                    title="匯出暫時班表"
                                    aria-label="匯出暫時班表"
                                    style={{ flex:2, padding:"6px 0", display:"flex", alignItems:"center", justifyContent:"center" }}>
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                                      <polyline points="7 10 12 15 17 10"/>
                                      <line x1="12" y1="15" x2="12" y2="3"/>
                                    </svg>
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    );
                  })()}

                  {/* ── 匯入確認區 */}
                  {selectedProfile && genVersions[selectedProfile] && !genVersions[selectedProfile]!.error && (
                    <div style={{ background:"#f0fdf4", border:"1px solid #86efac", borderRadius:10, padding:"14px 16px" }}>
                      <div style={{ fontSize:13, fontWeight:700, color:"#15803d", marginBottom:6 }}>
                        已選擇「{GEN_PROFILES.find(g => g.key === selectedProfile)?.label}」，班表尚未寫入
                      </div>
                      <div style={{ fontSize:12, color:"#166534", marginBottom:12 }}>
                        確認結果無誤後，點擊「匯入到班表」將班表寫入，再進行手動微調。
                      </div>
                      <button
                        className="btn btn-primary"
                        onClick={runCommit}
                        disabled={committing}
                        style={{ background:"#16a34a", borderColor:"#15803d" }}>
                        {committing ? "匯入中…" : "匯入到班表"}
                      </button>
                    </div>
                  )}

                  {/* ── 匯入結果 */}
                  {commitResult && (
                    <div style={{
                      padding:"12px 16px", borderRadius:10, fontSize:13, fontWeight:600,
                      background: commitResult.startsWith("✗") ? "#fef2f2" : "#dcfce7",
                      color:      commitResult.startsWith("✗") ? "#dc2626" : "#15803d",
                      border:     `1px solid ${commitResult.startsWith("✗") ? "#fecaca" : "#bbf7d0"}`,
                    }}>{commitResult}</div>
                  )}

                  {/* ── 選定版本的詳細警告 */}
                  {selectedProfile && genVersions[selectedProfile] && (() => {
                    const v = genVersions[selectedProfile]!;
                    return (
                      <>
                        {v.prefill_warnings.length > 0 && (
                          <div style={{ background:"#fefce8", border:"1px solid #fde047", borderRadius:10, padding:"12px 16px", fontSize:13 }}>
                            <div style={{ fontWeight:700, color:"#854d0e", marginBottom:6 }}>⚠ 預填班別與輪班屬性不符（已保留，CP-SAT 將於後續天數導正）</div>
                            {v.prefill_warnings.map((w, i) => <div key={i} style={{ color:"#854d0e", marginBottom:2 }}>{w}</div>)}
                          </div>
                        )}
                        {v.warnings.length > 0 && (
                          <div style={{ background:"#fffbeb", border:"1px solid #fde68a", borderRadius:10, padding:"12px 16px", fontSize:13 }}>
                            <div style={{ fontWeight:700, color:"#92400e", marginBottom:6 }}>人力不足警告</div>
                            {v.warnings.map((w, i) => <div key={i} style={{ color:"#92400e", whiteSpace:"pre-line", lineHeight:1.7 }}>{w}</div>)}
                            <div style={{ fontSize:12, color:"#b45309", marginTop:6 }}>應休天數已平均縮減，請確認後再送出確認。</div>
                          </div>
                        )}
                        {v.anomalies.length > 0 && (
                          <div style={{ background:"#fef2f2", border:"1px solid #fecaca", borderRadius:10, padding:"12px 16px", fontSize:13 }}>
                            <div style={{ fontWeight:700, color:"#dc2626", marginBottom:6 }}>異常標示</div>
                            {v.anomalies.map((a, i) => <div key={i} style={{ color:"#dc2626" }}>{a}</div>)}
                          </div>
                        )}
                      </>
                    );
                  })()}

                  {/* ── 匯出區塊 */}
                  <div className="setting-section">
                    <div className="setting-title">匯出 Excel（.xlsx）</div>
                    <div style={{ display:"flex", gap:10, flexWrap:"wrap" }}>
                      <div>
                        <button
                          className="btn btn-gray"
                          disabled={!dCycleIsSet}
                          onClick={() => downloadExport("preview")}>
                          匯出預假狀態
                        </button>
                        <div style={{ fontSize:11, color:"#9ca3af", marginTop:4 }}>目前所有護理師已填寫的班別</div>
                      </div>
                      <div>
                        <button
                          className="btn btn-gray"
                          disabled={!dCycleIsSet || !hasGenerated}
                          onClick={() => downloadExport("schedule")}>
                          匯出完整班表
                        </button>
                        <div style={{ fontSize:11, color:"#9ca3af", marginTop:4 }}>生成後完整結果，人工填寫外框加粗</div>
                      </div>
                    </div>
                  </div>

                </div>
              </div>
            </div>
          </div>
          );
        })()}

        {/* ══════════════════════════════════
            Tab: 操作紀錄
        ══════════════════════════════════ */}
        {tab === "logs" && (
          <div className="card">
            <div className="card-head">
              <div style={{ fontSize:16, fontWeight:700 }}>操作紀錄</div>
              <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                <button className="btn btn-gray btn-sm" onClick={fetchLogs}>重新整理</button>
                <select
                  defaultValue=""
                  onChange={e => {
                    if (!e.target.value) return;
                    if (e.target.value === "all") {
                      setClearLogsConfirm({ hours: 0, label: "全部紀錄", all: true });
                    } else {
                      const hours = parseInt(e.target.value);
                      const labels: Record<string,string> = { "24":"一天之外","72":"三天之外","168":"一週之外","720":"一個月之外" };
                      setClearLogsConfirm({ hours, label: labels[e.target.value] ?? e.target.value });
                    }
                    e.target.value = "";
                  }}
                  style={{ fontSize:12, border:"1px solid #e5e7eb", borderRadius:6, padding:"4px 8px", background:"#f9fafb", fontFamily:"inherit", cursor:"pointer" }}>
                  <option value="">清除紀錄…</option>
                  <option value="24">一天之外</option>
                  <option value="72">三天之外</option>
                  <option value="168">一週之外</option>
                  <option value="720">一個月之外</option>
                  <option value="all">全部紀錄</option>
                </select>
              </div>
            </div>
            {/* 動作圖例 */}
            <div style={{ padding:"10px 14px", borderBottom:"1px solid #f3f4f6", background:"#fafbfc", display:"flex", flexWrap:"wrap", gap:"6px 14px", fontSize:12, alignItems:"center" }}>
              <span style={{ color:"#6b7280", fontWeight:600 }}>動作圖例:</span>
              {[
                { label:"➕新填", color:"#2563eb", desc:"原本沒班別 → 新填入" },
                { label:"✎更改", color:"#9333ea", desc:"原有班別 → 改為不同班別" },
                { label:"✖清除", color:"#dc2626", desc:"原有班別 → 清空" },
                { label:"✓確認", color:"#16a34a", desc:"確認該日預班,狀態鎖定" },
                { label:"↩取消", color:"#f59e0b", desc:"取消已確認狀態" },
              ].map(it => (
                <span key={it.label} title={it.desc} style={{ display:"inline-flex", alignItems:"center", gap:4, cursor:"help" }}>
                  <span style={{ color:it.color, fontWeight:700, textDecoration:"underline dotted", textUnderlineOffset:3 }}>{it.label}</span>
                  <span style={{ color:"#9ca3af" }}>{it.desc}</span>
                </span>
              ))}
            </div>
            {/* ── 篩選 panel:active filter badges + 展開的 input/select */}
            {(logFilterDate || logFilterOperator || logFilterNurse || logFilterPopover) && (() => {
              // 以帳號管理的順序(users.sort_order)排列,只列 logs 裡出現過的 uid,較好找人
              const opSet = new Set(logs.map(l => l.operator_uid).filter(Boolean));
              const nuSet = new Set(logs.map(l => l.nurse_uid).filter(Boolean));
              const usersSorted = [...users].sort((a, b) => (a.sort_order ?? 9999) - (b.sort_order ?? 9999));
              const operatorsSet = usersSorted.filter(u => opSet.has(u.uid)).map(u => u.uid);
              const nursesSet = usersSorted.filter(u => nuSet.has(u.uid)).map(u => u.uid);
              const nameOf = (uid: string) => users.find(u => u.uid === uid)?.name ?? uid;
              const chip = (label: string, onClear: () => void) => (
                <span style={{ display:"inline-flex", alignItems:"center", gap:4, background:"#dbeafe", color:"#1e40af", fontSize:11, padding:"3px 4px 3px 8px", borderRadius:12, fontWeight:600 }}>
                  {label}
                  <button onClick={onClear} style={{ background:"transparent", border:"none", color:"#1e40af", cursor:"pointer", padding:"0 4px", fontSize:13, lineHeight:1 }} aria-label="清除">×</button>
                </span>
              );
              return (
                <div style={{ padding:"8px 14px", borderBottom:"1px solid #f3f4f6", background:"#f8fafc", display:"flex", flexWrap:"wrap", gap:8, alignItems:"center" }}>
                  {logFilterDate && chip(`時間:${logFilterDate}`, () => setLogFilterDate(""))}
                  {logFilterOperator && chip(`操作者:${nameOf(logFilterOperator)}`, () => setLogFilterOperator(""))}
                  {logFilterNurse && chip(`護理師:${nameOf(logFilterNurse)}`, () => setLogFilterNurse(""))}
                  {(logFilterDate || logFilterOperator || logFilterNurse) && (
                    <button onClick={() => { setLogFilterDate(""); setLogFilterOperator(""); setLogFilterNurse(""); setLogFilterPopover(null); }}
                      style={{ background:"transparent", border:"1px solid #e5e7eb", color:"#6b7280", fontSize:11, padding:"3px 10px", borderRadius:6, cursor:"pointer" }}>全部清除</button>
                  )}
                  {logFilterPopover === "date" && (
                    <span style={{ display:"inline-flex", alignItems:"center", gap:6, marginLeft:"auto" }}>
                      <span style={{ fontSize:11, color:"#6b7280" }}>篩選時間:</span>
                      <DatePicker value={logFilterDate} onChange={v => { setLogFilterDate(v); setLogFilterPopover(null); }}
                        style={{ fontSize:12, padding:"4px 8px", border:"1px solid #d1d5db", borderRadius:6 }} autoOpen />
                      <button onClick={() => setLogFilterPopover(null)} style={{ background:"transparent", border:"none", color:"#9ca3af", cursor:"pointer", fontSize:16, lineHeight:1 }}>×</button>
                    </span>
                  )}
                  {logFilterPopover === "operator" && (
                    <span style={{ display:"inline-flex", alignItems:"center", gap:6, marginLeft:"auto" }}>
                      <span style={{ fontSize:11, color:"#6b7280" }}>篩選操作者:</span>
                      <select value={logFilterOperator} onChange={e => { setLogFilterOperator(e.target.value); setLogFilterPopover(null); }}
                        style={{ fontSize:12, padding:"4px 8px", border:"1px solid #d1d5db", borderRadius:6, maxWidth:160 }} autoFocus>
                        <option value="">— 全部 —</option>
                        {operatorsSet.map(uid => <option key={uid} value={uid}>{nameOf(uid)}</option>)}
                      </select>
                      <button onClick={() => setLogFilterPopover(null)} style={{ background:"transparent", border:"none", color:"#9ca3af", cursor:"pointer", fontSize:16, lineHeight:1 }}>×</button>
                    </span>
                  )}
                  {logFilterPopover === "nurse" && (
                    <span style={{ display:"inline-flex", alignItems:"center", gap:6, marginLeft:"auto" }}>
                      <span style={{ fontSize:11, color:"#6b7280" }}>篩選護理師:</span>
                      <select value={logFilterNurse} onChange={e => { setLogFilterNurse(e.target.value); setLogFilterPopover(null); }}
                        style={{ fontSize:12, padding:"4px 8px", border:"1px solid #d1d5db", borderRadius:6, maxWidth:160 }} autoFocus>
                        <option value="">— 全部 —</option>
                        {nursesSet.map(uid => <option key={uid} value={uid}>{nameOf(uid)}</option>)}
                      </select>
                      <button onClick={() => setLogFilterPopover(null)} style={{ background:"transparent", border:"none", color:"#9ca3af", cursor:"pointer", fontSize:16, lineHeight:1 }}>×</button>
                    </span>
                  )}
                </div>
              );
            })()}
            <div style={{ overflowX:"auto", overflowY:"auto", maxHeight:"65vh" }}>
              <table style={{ width:"100%", borderCollapse:"collapse", tableLayout:"fixed", minWidth: isMobile ? 760 : 320 }}>
                <colgroup>
                  <col style={{ width: isMobile ? 70  : "15%" }} />
                  <col style={{ width: isMobile ? 70  : "16%" }} />
                  <col style={{ width: isMobile ? 36  : "9%"  }} />
                  <col style={{ width: isMobile ? 76  : "16%" }} />
                  <col style={{ width: isMobile ? 70  : "16%" }} />
                  <col style={{ width: isMobile ? 56  : "14%" }} />
                  <col style={{ width: isMobile ? 220 : "14%" }} />
                </colgroup>
                <thead>
                  <tr style={{ position:"sticky", top:0, zIndex:10, background:"#f8fafc" }}>
                    {(["時間","操作者","角色","動作","護理師","日期","班別"] as const).map(h => {
                      const thBase: React.CSSProperties = { padding:"8px 4px", fontSize:12, fontWeight:700, color:"#6b7280", textAlign:"center", borderBottom:"2px solid #e5e7eb", background:"#f8fafc", whiteSpace:"nowrap" };
                      const isFilterable = h === "時間" || h === "操作者" || h === "護理師";
                      const popKey = h === "時間" ? "date" : h === "操作者" ? "operator" : h === "護理師" ? "nurse" : null;
                      const activeVal = h === "時間" ? logFilterDate : h === "操作者" ? logFilterOperator : h === "護理師" ? logFilterNurse : "";
                      return (
                        <th key={h} style={thBase}>
                          {isFilterable ? (
                            <span
                              onClick={() => setLogFilterPopover(logFilterPopover === popKey ? null : popKey)}
                              style={{ cursor:"pointer", display:"inline-flex", alignItems:"center", gap:3, color: activeVal ? "#2563eb" : "#6b7280", textDecoration: activeVal ? "underline" : "none" }}
                              title="點擊篩選"
                            >
                              {h}<span style={{ fontSize:9, opacity:0.7 }}>▾</span>
                            </span>
                          ) : h}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    // 篩選套用
                    const filtered = logs.filter(l => {
                      if (logFilterDate && dayjs(l.created_at).format("YYYY-MM-DD") !== logFilterDate) return false;
                      if (logFilterOperator && l.operator_uid !== logFilterOperator) return false;
                      // 護理師篩選:nurse_uid 必須匹配,無 nurse_uid 的 log 直接跳過
                      if (logFilterNurse && l.nurse_uid !== logFilterNurse) return false;
                      return true;
                    });
                    return filtered;
                  })().map((log, i) => {
                    const operatorName = users.find(u => u.uid === log.operator_uid)?.name ?? log.operator_uid;
                    const nurseName    = users.find(u => u.uid === log.nurse_uid)?.name ?? log.nurse_uid;
                    const roleShort: Record<string,string> = { nurse:"護", dual:"兼", admin:"管", superadmin:"超" };
                    const logDate = log.date ? dayjs(log.date).format("MM/DD") : "";
                    const tdC: React.CSSProperties = { padding:"7px 4px", textAlign:"center", borderBottom:"1px solid #f3f4f6" };
                    return (
                      <tr key={i}>
                        <td style={{ ...tdC, fontSize:12, color:"#9ca3af", lineHeight:1.5 }}>
                          {dayjs(log.created_at).format("MM/DD")}<br />{dayjs(log.created_at).format("HH:mm")}
                        </td>
                        <td style={{ ...tdC, fontSize:12, fontWeight:600, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{operatorName}</td>
                        <td style={{ ...tdC }}>
                          <div style={{ display:"flex", justifyContent:"center" }}>
                            <span className={`badge badge-${log.operator_role==="nurse"?"nurse":log.operator_role==="dual"?"dual":log.operator_role==="admin"?"admin":"super"}`}>
                              {roleShort[log.operator_role] ?? log.operator_role}
                            </span>
                          </div>
                        </td>
                        <td style={{ ...tdC, fontSize:12 }}>
                          {(() => {
                            const before = (log as any).before_shift as (string | null | undefined);
                            const after  = log.shift as (string | null | undefined);
                            const hasB = !!before;
                            const hasA = !!after;
                            // edit action 再細分:新填入 / 更改 / 清除 / 無變動
                            let m: { label: string; color: string; desc: string };
                            if (log.action === "confirm") {
                              m = { label:"✓確認", color:"#16a34a", desc:"確認該日預班內容,狀態鎖定(未確認:橘黃色邊框 → 確認:實心綠色)" };
                            } else if (log.action === "unconfirm") {
                              m = { label:"↩取消", color:"#f59e0b", desc:"取消已確認狀態,該格回到可編輯的「未確認」狀態" };
                            } else if (log.action === "edit") {
                              if (!hasB && hasA)        m = { label:"➕新填", color:"#2563eb", desc:"該日原本沒有班別,這次新填入一個班別" };
                              else if (hasB && !hasA)   m = { label:"✖清除", color:"#dc2626", desc:"該日原本有班別,這次被清除為空白" };
                              else if (hasB && hasA && before !== after)
                                                        m = { label:"✎更改", color:"#9333ea", desc:"該日原本已有班別,這次改為不同的班別" };
                              else                      m = { label:"編輯",   color:"#6b7280", desc:"設定或變更該日的班別內容(前後值相同,可能來自舊紀錄或無差異的覆寫)" };
                            } else if (log.action === "rule_change") {
                              const chs = (log as any).detail?.changes || [];
                              const subCount = chs.reduce((n:number, c:any) => n + (c.sub_changes?.length || 1), 0);
                              m = { label:"⚙規則", color:"#6366f1", desc:`排班規則變更:共 ${subCount} 個欄位` };
                            } else if (log.action === "user_create") {
                              m = { label:"👤新增", color:"#2563eb", desc:"新增帳號" };
                            } else if (log.action === "user_update") {
                              const chs = (log as any).detail?.changes || [];
                              m = { label:"✎改帳", color:"#9333ea", desc:`變更帳號屬性:${chs.length} 欄` };
                            } else if (log.action === "user_delete") {
                              m = { label:"✖刪帳", color:"#dc2626", desc:"刪除帳號" };
                            } else if (log.action === "user_reset_password") {
                              m = { label:"🔑改密", color:"#f59e0b", desc:"重設密碼(不記密碼內容)" };
                            } else if (log.action === "user_reorder") {
                              m = { label:"↕排序", color:"#6b7280", desc:"帳號排序更新" };
                            } else if (log.action === "terminate_cascade") {
                              m = { label:"🗑離職cascade", color:"#b91c1c", desc:"設定離職日 → 清除離職日後的排班" };
                            } else {
                              m = { label: log.action, color:"#6b7280", desc:`動作:${log.action}` };
                            }
                            return (
                              <span
                                title={m.desc}
                                onClick={() => showToast(`${m.label}:${m.desc}`)}
                                style={{ color:m.color, fontWeight:700, cursor:"help", textDecoration:"underline dotted", textUnderlineOffset:3 }}
                              >{m.label}</span>
                            );
                          })()}
                        </td>
                        <td style={{ ...tdC, fontSize:12, fontWeight:600, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
                          {log.action === "rule_change" ? <span style={{ color:"#9ca3af" }}>系統</span>
                           : (log.nurse_uid ? nurseName : <span style={{ color:"#d1d5db" }}>—</span>)}
                        </td>
                        <td style={{ ...tdC, fontSize:12, color:"#374151" }}>
                          {log.action === "rule_change" || log.action?.startsWith("user_")
                            ? <span style={{ color:"#d1d5db" }} title="系統規則變更不綁日期">—</span>
                            : (logDate || <span style={{ color:"#d1d5db" }}>—</span>)}
                        </td>
                        <td style={{ ...tdC, minWidth: log.action === "rule_change" ? 170 : undefined }}>
                          {(() => {
                            // rule_change / user_* actions:顯示 detail 摘要
                            if (log.action === "rule_change") {
                              const chs = (log as any).detail?.changes || [];
                              if (!chs.length) return <span style={{ color:"#d1d5db" }}>—</span>;
                              // 把每個 top-level change 展平成行 [{label, before, after, isScalar}]
                              type Row = { label: string; before: any; after: any; isScalar: boolean };
                              const rows: Row[] = [];
                              for (const c of chs) {
                                if (c.sub_changes && c.sub_changes.length) {
                                  for (const s of c.sub_changes) {
                                    rows.push({ label: labelForRuleChange(c.key, s.key), before: s.before, after: s.after, isScalar: true });
                                  }
                                } else {
                                  rows.push({ label: labelForRuleChange(c.key), before: c.before, after: c.after, isScalar: false });
                                }
                              }
                              // >10 條:只顯示「共改 N 條,點展開」計數,點了彈 toast 看全部
                              // 1-10 條:直接秀最多 5 條,超過部分「+N 項 (點看全部)」
                              const SHOW_LIMIT = 5;
                              const COUNT_ONLY_THRESHOLD = 10;
                              const fullText = rows.map(r => `${r.label}: ${fmtRuleVal(r.before)} → ${fmtRuleVal(r.after)}`).join("\n");
                              const openFull = () => showToast(fullText.length > 800 ? fullText.slice(0, 800) + "…(其餘已截)" : fullText);
                              if (rows.length > COUNT_ONLY_THRESHOLD) {
                                return (
                                  <div style={{ fontSize:12, color:"#9333ea", cursor:"pointer", fontWeight:600 }}
                                    title={fullText} onClick={openFull}>
                                    共改 {rows.length} 條,點展開
                                  </div>
                                );
                              }
                              const shown = rows.slice(0, SHOW_LIMIT);
                              const extra = rows.length - shown.length;
                              return (
                                <div style={{ fontSize:11, color:"#4f46e5", lineHeight:1.5, cursor:"pointer" }}
                                  title={fullText}
                                  onClick={() => { if (extra > 0) openFull(); }}>
                                  {shown.map((r, i) => (
                                    <div key={i} style={{ whiteSpace:"normal", overflowWrap:"anywhere" }}>
                                      <b style={{ fontWeight:600 }}>{r.label}</b>
                                      {r.isScalar
                                        ? <>: <span style={{ color:"#dc2626" }}>{fmtRuleVal(r.before)}</span> → <span style={{ color:"#059669" }}>{fmtRuleVal(r.after)}</span></>
                                        : <span style={{ color:"#6b7280" }}>(整組更新)</span>}
                                    </div>
                                  ))}
                                  {extra > 0 && <div style={{ color:"#9333ea", fontSize:10, marginTop:2 }}>+{extra} 項 (點看全部)</div>}
                                </div>
                              );
                            }
                            if (log.action === "user_update") {
                              const chs = (log as any).detail?.changes || [];
                              if (!chs.length) return <span style={{ color:"#d1d5db" }}>—</span>;
                              return (
                                <span
                                  style={{ fontSize:11, color:"#9333ea", cursor:"help", textDecoration:"underline dotted", textUnderlineOffset:3 }}
                                  title={chs.map((c:any) => `${c.key}: ${JSON.stringify(c.before)}→${JSON.stringify(c.after)}`).join("\n")}
                                >{chs.map((c:any) => c.key).join(", ")}</span>
                              );
                            }
                            if (log.action === "user_create" || log.action === "user_delete") {
                              const d = (log as any).detail || {};
                              return <span style={{ fontSize:11, color:"#6b7280" }}>{d.name || ""} {d.role || ""}</span>;
                            }
                            if (log.action === "user_reset_password") {
                              return <span style={{ color:"#d1d5db" }}>—</span>;
                            }
                            if (log.action === "user_reorder") {
                              const d = (log as any).detail || {};
                              return <span style={{ fontSize:11, color:"#6b7280" }}>{d.count ?? "?"} 人</span>;
                            }
                            // 預設:原 shift edit 顯示 (before → after)
                            const before = (log as any).before_shift as (string | null | undefined);
                            const after  = log.shift as (string | null | undefined);
                            const bLbl = before ? before : "─";
                            const aLbl = after  ? after  : "─";
                            const bCol = before ? (isOff(before, allOffShifts) ? "#dc2626" : "#111827") : "#d1d5db";
                            const aCol = after  ? (isOff(after,  allOffShifts) ? "#dc2626" : "#111827") : "#d1d5db";
                            // 只有 edit action 且 before !== after 時顯示 →;confirm/unconfirm 或無變動只顯示現值
                            const showArrow = log.action === "edit" && (before ?? null) !== (after ?? null);
                            if (!showArrow) {
                              return after
                                ? <span style={{ fontWeight:700, fontSize:12, color:aCol }}>{aLbl}</span>
                                : <span style={{ color:"#d1d5db" }}>─</span>;
                            }
                            return (
                              <span style={{ fontSize:12, fontWeight:700, whiteSpace:"nowrap" }}>
                                <span style={{ color:bCol }}>{bLbl}</span>
                                <span style={{ color:"#9ca3af", margin:"0 4px", fontWeight:400 }}>→</span>
                                <span style={{ color:aCol }}>{aLbl}</span>
                              </span>
                            );
                          })()}
                        </td>
                      </tr>
                    );
                  })}
                  {!logs.length && (
                    <tr><td colSpan={7} style={{ textAlign:"center", padding:40, color:"#9ca3af" }}>尚無操作紀錄</td></tr>
                  )}
                  {!!logs.length && !logs.filter(l => {
                    if (logFilterDate && dayjs(l.created_at).format("YYYY-MM-DD") !== logFilterDate) return false;
                    if (logFilterOperator && l.operator_uid !== logFilterOperator) return false;
                    if (logFilterNurse && l.nurse_uid !== logFilterNurse) return false;
                    return true;
                  }).length && (
                    <tr><td colSpan={7} style={{ textAlign:"center", padding:40, color:"#9ca3af" }}>無符合篩選條件的紀錄</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

      </div>

      {/* ── 清除四選項確認 Dialog(不可復原) */}
      {revertConfirm && (
        <Dialog
          title={
            revertConfirm === "clearUnconfirmed" ? "清除此預班週期內未確認內容" :
            revertConfirm === "clearCycle"      ? "清除此預班週期內所有內容" :
            revertConfirm === "clearGenerated"  ? "清除此預班週期 CP-SAT 生成內容" :
            "清除往前 15 個月以外的所有班表"
          }
          body={
            <div style={{ fontSize:13, color:"#374151", lineHeight:1.6 }}>
              {revertConfirm === "clearUnconfirmed" && <span style={{ color:"#dc2626" }}>將刪除週期內所有<b>未確認</b>班別(含 CP-SAT 與人員未確認填寫),只保留已確認內容。<b>此動作無法復原</b>。</span>}
              {revertConfirm === "clearCycle" && <span style={{ color:"#dc2626" }}>將刪除週期內<b>所有</b>班別(含已確認、未確認、CP-SAT 生成)。<b>此動作無法復原</b>。</span>}
              {revertConfirm === "clearGenerated" && <span style={{ color:"#dc2626" }}>將刪除週期內 CP-SAT 生成的班別,只留下人員填寫內容(含已確認、未確認)。<b>此動作無法復原</b>。</span>}
              {revertConfirm === "purgeOld" && <span style={{ color:"#dc2626" }}>將永久刪除 15 個月(450 天)以前的所有班表資料,釋放資料庫空間。<b>此動作無法復原</b>,且與目前排班週期無關。</span>}
            </div>
          }
          actions={[
            { label: "取消", onClick: () => setRevertConfirm(null) },
            { label: reverting ? "處理中…" : "確定執行", danger: true, onClick: async () => {
              const action = revertConfirm;
              setRevertConfirm(null);
              setReverting(true);
              setRevertResult("");
              const endpoint =
                action === "clearUnconfirmed" ? "/schedule/clear-unconfirmed" :
                action === "clearCycle"      ? "/schedule/clear-cycle" :
                action === "clearGenerated"  ? "/schedule/clear-generated" :
                "/schedule/purge-old";
              try {
                const { data } = await api.post(endpoint);
                setRevertResult(data.message ?? "✓ 完成");
                if (action !== "purgeOld") fetchSchedule();
              } catch (err: any) {
                setRevertResult("✗ " + (err.response?.data?.detail ?? err.message ?? "操作失敗"));
              } finally {
                setReverting(false);
              }
            }},
          ]}
        />
      )}

      {/* ── 上週期 D/E/N 手動輸入 Modal(點彈窗外自動儲存) */}
      {prevCyclePopup && (() => {
        const uid = prevCyclePopup.uid;
        const cur = prevCycleCounts[uid] || { D: 0, E: 0, N: 0 };
        const formRef = { current: null as HTMLFormElement | null };
        const saveAndClose = () => {
          const f = formRef.current;
          if (!f) { setPrevCyclePopup(null); return; }
          const fd = new FormData(f);
          const d = Math.max(0, parseInt(String(fd.get("d") || "0"), 10) || 0);
          const eCnt = Math.max(0, parseInt(String(fd.get("e") || "0"), 10) || 0);
          const n = Math.max(0, parseInt(String(fd.get("n") || "0"), 10) || 0);
          // 只有跟原值不同才 POST(避免無變化也送 API)
          if (d !== (cur.D || 0) || eCnt !== (cur.E || 0) || n !== (cur.N || 0)) {
            setPrevCycleCounts(prev => {
              const next = { ...prev };
              if (d === 0 && eCnt === 0 && n === 0) delete next[uid];
              else next[uid] = { D: d, E: eCnt, N: n };
              api.post("/rules", { rules: { prev_cycle_counts: next } })
                .then(() => showToast("上週期已儲存"))
                .catch(() => showToast("✗ 上週期儲存失敗", false));
              return next;
            });
          }
          setPrevCyclePopup(null);
        };
        return (
          <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.4)", zIndex:1000, display:"flex", alignItems:"center", justifyContent:"center" }}
            onClick={saveAndClose}>
            <div onClick={e => e.stopPropagation()}
              style={{ background:"#fff", borderRadius:10, padding:"20px 24px", minWidth:280, boxShadow:"0 8px 24px rgba(0,0,0,.2)" }}>
              <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:4 }}>
                <div style={{ fontSize:15, fontWeight:700, color:"#374151" }}>上週期實際班數</div>
                <button type="button" onClick={saveAndClose}
                  title="關閉並儲存"
                  style={{ padding:"0 6px", border:"none", background:"transparent", color:"#9ca3af", cursor:"pointer", fontSize:20, lineHeight:1 }}>×</button>
              </div>
              <div style={{ fontSize:12, color:"#6b7280", marginBottom:14 }}>{prevCyclePopup.name} · 點空白處或右上 × 自動儲存</div>
              <form ref={f => { formRef.current = f; }}
                onSubmit={e => { e.preventDefault(); saveAndClose(); }}>
                {[
                  { key: "d", label: "D 班", val: cur.D || 0, color: "#dbeafe" },
                  { key: "e", label: "E 班", val: cur.E || 0, color: "#fef3c7" },
                  { key: "n", label: "N 班", val: cur.N || 0, color: "#e9d5ff" },
                ].map(({ key, label, val, color }) => (
                  <label key={key} style={{ display:"flex", alignItems:"center", gap:10, marginBottom:10 }}>
                    <span style={{
                      display:"inline-block", width:44, padding:"6px 10px", background:color, borderRadius:6,
                      fontSize:13, fontWeight:700, color:"#374151", textAlign:"center",
                    }}>{label}</span>
                    <input name={key} type="number" min={0} max={31}
                      defaultValue={val === 0 ? "" : String(val)}
                      placeholder="0"
                      onFocus={e => e.currentTarget.select()}
                      style={{ flex:1, padding:"7px 10px", border:"1px solid #d1d5db", borderRadius:6, fontSize:15, textAlign:"center" }} />
                  </label>
                ))}
              </form>
            </div>
          </div>
        );
      })()}

      {/* ── 批次填入 Modal(多選 N 格後選班別) */}
      {batchFillPopup && (
        <ShiftModal
          date={`批次填入`}
          nurseName={`已選 ${batchFillPopup.cells.length} 格`}
          current=""
          workShifts={workShifts}
          restShifts={restShifts}
          offShifts={offShifts}
          onSelect={async (shift) => {
            const cells = batchFillPopup.cells;
            setBatchFillPopup(null);
            if (!window.confirm(`確定要將 ${cells.length} 格填入「${shift || '(清空)'}」?`)) {
              return;
            }
            const updates = cells.map(c => ({ nurse_uid: c.uid, date: c.date, shift: shift || null }));
            // Optimistic update:立即更新本地 state,不等 API
            setSchedule(prev => {
              const map = new Map(prev.map(r => [`${r.nurse_uid}_${r.date}`, r]));
              for (const c of cells) {
                const k = `${c.uid}_${c.date}`;
                const old = map.get(k);
                map.set(k, {
                  ...(old || { nurse_uid: c.uid, date: c.date, confirmed: false } as any),
                  shift: shift || null,
                  confirmed: false,
                });
              }
              return Array.from(map.values());
            });
            setCtrlSelected(new Set());
            showToast(`✓ 批次填入 ${cells.length} 格`);
            // 背景 post,失敗時 refetch 恢復真實狀態
            api.post("/schedule/shifts/batch", updates).catch((err: any) => {
              showToast(`✗ ${err.response?.data?.detail ?? err.message}`, false);
              fetchSchedule();
            });
          }}
          onClose={() => setBatchFillPopup(null)}
        />
      )}

      {/* ── 王不見王 Modal(簡化:只選 A/B,固定 same_shift + 整週期) */}
      {pairModalOpen && (() => {
        const validRows = pairDraft.filter(p => p.a_uid && p.b_uid && p.a_uid !== p.b_uid);
        const nurseName = (uid: string) => nurseUsers.find(u => u.uid === uid)?.name || uid;

        const applyAll = async () => {
          const payload = validRows.map(p => ({ a_uid: p.a_uid, b_uid: p.b_uid, mode: "same_shift" as const }));
          setForbiddenPairs(payload);
          setPairModalOpen(false);
          try {
            const res = await api.post("/rules", { rules: { forbidden_pairs: payload } });
            const dbCnt = res?.data?.counts?.forbidden_pairs;
            if (typeof dbCnt === "number" && dbCnt !== payload.length) {
              showToast(`⚠ 送出 ${payload.length} 條但 DB 僅存 ${dbCnt} 條`, false);
            } else if (typeof dbCnt === "number") {
              showToast(`✓ 已儲存 ${payload.length} 條王不見王(DB 確認 ${dbCnt} 條)`);
            } else {
              showToast(`✓ 已儲存 ${payload.length} 條王不見王`);
            }
          } catch (err: any) {
            showToast(`✗ 儲存失敗:${err.response?.data?.detail ?? err.message}`, false);
          }
        };

        return (
          <div onClick={() => setPairModalOpen(false)}
            style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.4)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:1000, padding:12 }}>
            <div onClick={(e) => e.stopPropagation()}
              style={{ background:"#fff", borderRadius:12, padding:20, maxWidth:560, width:"100%", maxHeight:"90vh", overflowY:"auto", boxShadow:"0 10px 40px rgba(0,0,0,.2)" }}>
              <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:12 }}>
                <div style={{ fontSize:17, fontWeight:700, color:"#dc2626" }}>王不見王</div>
                <button onClick={() => setPairModalOpen(false)}
                  style={{ padding:"4px 10px", borderRadius:6, background:"transparent", border:"1px solid #e5e7eb", cursor:"pointer", color:"#6b7280", fontSize:13 }}>✕ 關閉</button>
              </div>

              <div style={{ fontSize:12, color:"#6b7280", background:"#fef2f2", padding:"10px 12px", borderRadius:8, marginBottom:12, lineHeight:1.65 }}>
                A 和 B <b style={{ color:"#dc2626" }}>不能同一天同一班</b>(整個週期內生效)。<br />
                A 白、B 大夜 OK(不同班可以)。預填鎖定優先,衝突讓路。
              </div>

              <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
                {pairDraft.map((p, idx) => (
                  <div key={idx} style={{ display:"flex", gap:8, alignItems:"center", padding:"10px", background:"#fafafa", borderRadius:8, border:"1px solid #f1f5f9" }}>
                    <select value={p.a_uid}
                      onChange={(e) => setPairDraft(rows => rows.map((r,i) => i===idx ? { ...r, a_uid: e.target.value } : r))}
                      style={{ padding:"6px 10px", borderRadius:6, border:"1px solid #d1d5db", fontSize:14, minWidth:120, flex:1 }}>
                      <option value="">— 護理師 A —</option>
                      {nurseUsers.map(u => <option key={u.uid} value={u.uid}>{u.name || u.uid}</option>)}
                    </select>
                    <span style={{ color:"#dc2626", fontSize:18, fontWeight:700 }}>X</span>
                    <select value={p.b_uid}
                      onChange={(e) => setPairDraft(rows => rows.map((r,i) => i===idx ? { ...r, b_uid: e.target.value } : r))}
                      style={{ padding:"6px 10px", borderRadius:6, border:"1px solid #d1d5db", fontSize:14, minWidth:120, flex:1 }}>
                      <option value="">— 護理師 B —</option>
                      {nurseUsers.map(u => <option key={u.uid} value={u.uid}>{u.name || u.uid}</option>)}
                    </select>
                    <button onClick={() => setPairDraft(rows => rows.filter((_,i) => i !== idx))}
                      style={{ padding:"5px 10px", borderRadius:6, background:"#fff", border:"1px solid #e5e7eb", cursor:"pointer", color:"#dc2626", fontSize:13 }}
                      title="移除">✕</button>
                  </div>
                ))}
              </div>

              <div style={{ marginTop:10, display:"flex", gap:8, alignItems:"center" }}>
                <button
                  onClick={() => setPairDraft(rows => [...rows, { a_uid: "", b_uid: "", mode: "same_shift" }])}
                  style={{ padding:"6px 12px", borderRadius:6, background:"#fff", border:"1px dashed #fca5a5", cursor:"pointer", color:"#dc2626", fontSize:12, fontWeight:600 }}
                >+ 新增一對</button>
                <button
                  onClick={() => { if (!window.confirm("確定要清空全部?")) return; setPairDraft([]); }}
                  disabled={pairDraft.length === 0}
                  style={{ padding:"6px 12px", borderRadius:6, background:"#fff", border:"1px solid #e5e7eb", cursor: pairDraft.length === 0 ? "not-allowed" : "pointer", color: pairDraft.length === 0 ? "#d1d5db" : "#dc2626", fontSize:12 }}
                >全部清空</button>
                <div style={{ marginLeft:"auto", fontSize:13, fontWeight:700, color: validRows.length > 0 ? "#059669" : "#9ca3af" }}>
                  有效 {validRows.length} / 共 {pairDraft.length}
                </div>
              </div>

              {validRows.length > 0 && (
                <div style={{ marginTop:12, padding:"8px 12px", background:"#fef2f2", borderRadius:8, fontSize:12, color:"#991b1b", lineHeight:1.7 }}>
                  <b>生效摘要:</b><br />
                  {validRows.map((p, i) => (
                    <div key={i}>• {nurseName(p.a_uid)} X {nurseName(p.b_uid)}(不同班)</div>
                  ))}
                </div>
              )}

              <div style={{ marginTop:16, display:"flex", justifyContent:"flex-end", gap:8 }}>
                <button onClick={() => setPairModalOpen(false)}
                  style={{ padding:"8px 16px", borderRadius:8, background:"#fff", border:"1px solid #d1d5db", cursor:"pointer", color:"#374151", fontSize:13 }}>取消</button>
                <button onClick={applyAll}
                  style={{ padding:"8px 16px", borderRadius:8, background:"#dc2626", border:"none", cursor:"pointer", color:"#fff", fontSize:13, fontWeight:600 }}>
                  儲存 ({validRows.length})
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Feature #5 日期互斥 Modal */}
      {datePairModalOpen && (() => {
        // 有效列定義:A/B 兩邊各至少一個日期(重複移除),互不重疊
        const normalizeRow = (row: ForbiddenDatePair): ForbiddenDatePair => ({
          dates_a: Array.from(new Set((row.dates_a || []).filter(Boolean))).sort(),
          dates_b: Array.from(new Set((row.dates_b || []).filter(Boolean))).sort(),
          nurse_uids: Array.from(new Set((row.nurse_uids || []).filter(Boolean))),
          label: row.label || "",
        });
        const validRows = datePairDraft
          .map(normalizeRow)
          .filter(r => r.dates_a.length > 0 && r.dates_b.length > 0
            && !r.dates_a.some(d => r.dates_b.includes(d)));
        const cap = (r: ForbiddenDatePair) => Math.floor((r.dates_a.length + r.dates_b.length) / 2);
        const nurseName = (uid: string) => nurseUsers.find(u => u.uid === uid)?.name || uid;

        const applyAll = async () => {
          const payload = validRows;
          setForbiddenDatePairs(payload);
          setDatePairModalOpen(false);
          try {
            await api.post("/rules", { rules: { forbidden_date_pairs: payload } });
            showToast(`✓ 已儲存 ${payload.length} 條日期互斥`);
          } catch (err: any) {
            showToast(`✗ 儲存失敗:${err.response?.data?.detail ?? err.message}`, false);
          }
        };

        const toggleDate = (idx: number, side: "a" | "b", date: string) => {
          if (!date) return;
          setDatePairDraft(rows => rows.map((r, i) => {
            if (i !== idx) return r;
            const key = side === "a" ? "dates_a" : "dates_b";
            const set = new Set(r[key] || []);
            if (set.has(date)) set.delete(date); else set.add(date);
            return { ...r, [key]: Array.from(set).sort() };
          }));
        };

        const toggleNurse = (idx: number, uid: string) => {
          setDatePairDraft(rows => rows.map((r, i) => {
            if (i !== idx) return r;
            const set = new Set(r.nurse_uids || []);
            if (set.has(uid)) set.delete(uid); else set.add(uid);
            return { ...r, nurse_uids: Array.from(set) };
          }));
        };

        return (
          <div onClick={() => setDatePairModalOpen(false)}
            style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.4)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:1000, padding:12 }}>
            <div onClick={(e) => e.stopPropagation()}
              style={{ background:"#fff", borderRadius:12, padding:20, maxWidth:720, width:"100%", maxHeight:"90vh", overflowY:"auto", boxShadow:"0 10px 40px rgba(0,0,0,.2)" }}>
              <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:12 }}>
                <div style={{ fontSize:17, fontWeight:700, color:"#b45309" }}>日期互斥</div>
                <button onClick={() => setDatePairModalOpen(false)}
                  style={{ padding:"4px 10px", borderRadius:6, background:"transparent", border:"1px solid #e5e7eb", cursor:"pointer", color:"#6b7280", fontSize:13 }}>✕ 關閉</button>
              </div>

              <div style={{ fontSize:12, color:"#78350f", background:"#fffbeb", padding:"10px 12px", borderRadius:8, marginBottom:12, lineHeight:1.65, border:"1px solid #fde68a" }}>
                <b>規則</b>:同一人在 A/B 兩組日期內的 <b>OFF 總天數</b> ≤ <code style={{ background:"#fef3c7", padding:"0 4px", borderRadius:3 }}>floor((|A|+|B|)/2)</code>。<br />
                <b>範例</b>:A=12/24+12/25(2 天), B=12/31+1/1(2 天) → 上限 = 2。
                若 A 放了 2 天 OFF,則 B 必須 0 天;若 A 放 1 天,B 最多 1 天。<br />
                <b>範圍</b>:未指定護理師 = 套在全體;有指定則只套名單。可一次建多組規則。
              </div>

              <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
                {datePairDraft.map((p, idx) => {
                  const normalized = normalizeRow(p);
                  const myCap = cap(normalized);
                  const overlap = normalized.dates_a.filter(d => normalized.dates_b.includes(d));
                  return (
                    <div key={idx} style={{ padding:"12px 14px", background:"#fafafa", borderRadius:10, border:"1px solid #e5e7eb", display:"flex", flexDirection:"column", gap:10 }}>
                      <div style={{ display:"flex", gap:10, alignItems:"center", flexWrap:"wrap" }}>
                        <input type="text" placeholder="標籤(選填,例:過年禁雙)"
                          value={p.label || ""}
                          onChange={e => setDatePairDraft(rs => rs.map((r,i) => i===idx ? { ...r, label: e.target.value } : r))}
                          style={{ padding:"5px 10px", border:"1px solid #d1d5db", borderRadius:6, fontSize:13, flex:1, minWidth:200 }} />
                        <span style={{ fontSize:13, fontWeight:700, color: myCap > 0 ? "#b45309" : "#9ca3af" }}>
                          上限 = {myCap} 天(A {normalized.dates_a.length} + B {normalized.dates_b.length})
                        </span>
                        <button onClick={() => setDatePairDraft(rs => rs.filter((_,i) => i !== idx))}
                          style={{ padding:"5px 10px", borderRadius:6, background:"#fff", border:"1px solid #e5e7eb", cursor:"pointer", color:"#dc2626", fontSize:13 }}
                          title="移除本列">✕</button>
                      </div>

                      {/* A/B 兩組日期選擇 */}
                      {(["a", "b"] as const).map(side => {
                        const dates = side === "a" ? p.dates_a || [] : p.dates_b || [];
                        return (
                          <div key={side} style={{ display:"flex", gap:8, alignItems:"flex-start", flexWrap:"wrap" }}>
                            <div style={{ fontSize:12, fontWeight:700, color: side === "a" ? "#2563eb" : "#db2777", minWidth:50, paddingTop:6 }}>
                              {side === "a" ? "A 組" : "B 組"}
                            </div>
                            <DatePicker value=""
                              min={cycle.start_date || undefined} max={cycle.end_date || undefined}
                              placeholder="+ 新增日期" clearable={false}
                              onChange={v => { if (v) toggleDate(idx, side, v); }}
                              style={{ padding:"5px 8px", border:"1px dashed #d1d5db", borderRadius:6, fontSize:12 }}
                              title={`新增 ${side.toUpperCase()} 組日期`} />
                            <div style={{ display:"flex", flexWrap:"wrap", gap:4, flex:1 }}>
                              {dates.length === 0 && (
                                <span style={{ fontSize:11, color:"#9ca3af", alignSelf:"center" }}>(尚未選日期)</span>
                              )}
                              {dates.map(d => (
                                <span key={d} style={{
                                  display:"inline-flex", alignItems:"center", gap:4, padding:"3px 8px",
                                  background: side === "a" ? "#dbeafe" : "#fce7f3",
                                  color: side === "a" ? "#1e40af" : "#9f1239",
                                  borderRadius:12, fontSize:11, fontWeight:600,
                                }}>
                                  {d.slice(5)}
                                  <span onClick={() => toggleDate(idx, side, d)}
                                    style={{ cursor:"pointer", fontWeight:700 }}>×</span>
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      })}

                      {overlap.length > 0 && (
                        <div style={{ fontSize:11, color:"#991b1b", background:"#fef2f2", padding:"5px 10px", borderRadius:6 }}>
                          ⚠ A/B 有重疊日期:{overlap.map(d => d.slice(5)).join(", ")} — 儲存時會略過本列
                        </div>
                      )}

                      {/* 套用對象 */}
                      <div style={{ borderTop:"1px dashed #e5e7eb", paddingTop:8 }}>
                        <div style={{ fontSize:11, color:"#6b7280", marginBottom:4 }}>
                          套用對象:<b>{(p.nurse_uids || []).length === 0 ? "全體護理師" : `指定 ${(p.nurse_uids || []).length} 位`}</b>
                        </div>
                        <div style={{ display:"flex", flexWrap:"wrap", gap:4, alignItems:"center" }}>
                          <select value="" onChange={e => { const v = e.target.value; if (v) { toggleNurse(idx, v); e.target.value = ""; } }}
                            style={{ padding:"4px 8px", border:"1px dashed #d1d5db", borderRadius:6, fontSize:12, maxWidth:150 }}>
                            <option value="">+ 新增護理師…</option>
                            {nurseUsers.filter(u => !(p.nurse_uids || []).includes(u.uid)).map(u => (
                              <option key={u.uid} value={u.uid}>{u.name || u.uid}</option>
                            ))}
                          </select>
                          {(p.nurse_uids || []).map(uid => (
                            <span key={uid} style={{ display:"inline-flex", alignItems:"center", gap:4, padding:"2px 8px", background:"#e0e7ff", color:"#3730a3", borderRadius:12, fontSize:11 }}>
                              {nurseName(uid)}
                              <span onClick={() => toggleNurse(idx, uid)} style={{ cursor:"pointer", fontWeight:700 }}>×</span>
                            </span>
                          ))}
                          {(p.nurse_uids || []).length > 0 && (
                            <button onClick={() => setDatePairDraft(rs => rs.map((r,i) => i===idx ? { ...r, nurse_uids: [] } : r))}
                              style={{ padding:"1px 8px", borderRadius:6, background:"#fff", border:"1px solid #e5e7eb", cursor:"pointer", color:"#6b7280", fontSize:10 }}
                              title="清空改套全體">改套全體</button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div style={{ marginTop:12, display:"flex", gap:8, alignItems:"center" }}>
                <button
                  onClick={() => setDatePairDraft(rs => [...rs, { dates_a: [], dates_b: [], nurse_uids: [], label: "" }])}
                  style={{ padding:"6px 12px", borderRadius:6, background:"#fff", border:"1px dashed #fcd34d", cursor:"pointer", color:"#b45309", fontSize:12, fontWeight:600 }}
                >+ 新增一組</button>
                <button
                  onClick={() => { if (!window.confirm("確定清空全部?")) return; setDatePairDraft([]); }}
                  disabled={datePairDraft.length === 0}
                  style={{ padding:"6px 12px", borderRadius:6, background:"#fff", border:"1px solid #e5e7eb", cursor: datePairDraft.length === 0 ? "not-allowed" : "pointer", color: datePairDraft.length === 0 ? "#d1d5db" : "#b45309", fontSize:12 }}
                >全部清空</button>
                <div style={{ marginLeft:"auto", fontSize:13, fontWeight:700, color: validRows.length > 0 ? "#059669" : "#9ca3af" }}>
                  有效 {validRows.length} / 共 {datePairDraft.length}
                </div>
              </div>

              <div style={{ marginTop:16, display:"flex", justifyContent:"flex-end", gap:8 }}>
                <button onClick={() => setDatePairModalOpen(false)}
                  style={{ padding:"8px 16px", borderRadius:8, background:"#fff", border:"1px solid #d1d5db", cursor:"pointer", color:"#374151", fontSize:13 }}>取消</button>
                <button onClick={applyAll}
                  style={{ padding:"8px 16px", borderRadius:8, background:"#b45309", border:"none", cursor:"pointer", color:"#fff", fontSize:13, fontWeight:600 }}>
                  儲存 ({validRows.length})
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── 班別限制 Modal */}
      {restrictModalOpen && (() => {
        const workCodes = workShifts.map(s => s.code);  // 可選的工作班 code

        // 驗證 draft:每列需 nurse_uid / 起日 / 迄日 / 至少一個 allowed_shifts;起日 ≤ 迄日
        const validRows = restrictDraft.filter(r =>
          r.nurse_uid && r.start_date && r.end_date &&
          !dayjs(r.end_date).isBefore(dayjs(r.start_date)) &&
          r.allowed_shifts && r.allowed_shifts.length > 0
        );

        const toggleShift = (idx: number, code: string) => {
          setRestrictDraft(rows => rows.map((r, i) => {
            if (i !== idx) return r;
            const set = new Set(r.allowed_shifts);
            if (set.has(code)) set.delete(code); else set.add(code);
            return { ...r, allowed_shifts: Array.from(set) };
          }));
        };

        const applyAll = async () => {
          // 取有效列 → 送到 rules.shift_restrictions
          const payload = validRows.map(r => ({
            nurse_uid: r.nurse_uid,
            start_date: r.start_date,
            end_date: r.end_date,
            allowed_shifts: r.allowed_shifts,
          }));
          setShiftRestrictions(payload);
          setRestrictModalOpen(false);
          try {
            const res = await api.post("/rules", { rules: { shift_restrictions: payload } });
            const dbCnt = res?.data?.counts?.shift_restrictions;
            if (typeof dbCnt === "number" && dbCnt !== payload.length) {
              showToast(`⚠ 送出 ${payload.length} 條但 DB 僅存 ${dbCnt} 條(資料結構錯誤)`, false);
            } else if (typeof dbCnt === "number") {
              showToast(`✓ 已儲存 ${payload.length} 條班別限制(DB 確認 ${dbCnt} 條)`);
            } else {
              showToast(`✓ 已儲存 ${payload.length} 條班別限制`);
            }
          } catch (err: any) {
            showToast(`✗ 儲存失敗:${err.response?.data?.detail ?? err.message}`, false);
          }
        };

        const nurseName = (uid: string) => nurseUsers.find(u => u.uid === uid)?.name || uid;

        return (
          <div
            onClick={() => setRestrictModalOpen(false)}
            style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.4)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:1000, padding:12 }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{ background:"#fff", borderRadius:12, padding:20, maxWidth:780, width:"100%", maxHeight:"90vh", overflowY:"auto", boxShadow:"0 10px 40px rgba(0,0,0,.2)" }}
            >
              <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:12 }}>
                <div style={{ fontSize:17, fontWeight:700, color:"#7c3aed" }}>班別限制</div>
                <button onClick={() => setRestrictModalOpen(false)}
                  style={{ padding:"4px 10px", borderRadius:6, background:"transparent", border:"1px solid #e5e7eb", cursor:"pointer", color:"#6b7280", fontSize:13 }}>✕ 關閉</button>
              </div>

              <div style={{ fontSize:12, color:"#6b7280", background:"#f8fafc", padding:"10px 12px", borderRadius:8, marginBottom:12, lineHeight:1.65 }}>
                <b style={{ color:"#7c3aed" }}>這不是預填</b>。這是告訴系統:這位護理師在這段日期內「若排上班」只能是勾選的班別。<br />
                <b>solver 照常決定哪幾天上班、哪幾天休</b>(依照所有硬/軟規則),但被排到上班時只能是勾的班別。<br />
                例:莉莉 12/14-1/3 勾 D → 這 21 天若上班只能排 D,不能排 E/N;但仍可能被排 OFF/V。<br />
                休假類(OFF/V/員/喪…)不受限制。<b>預填已鎖定的格以預填為準</b>(班別限制讓路)。
              </div>

              <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
                {restrictDraft.map((row, idx) => (
                  <div key={idx} style={{ display:"flex", gap:6, alignItems:"center", flexWrap:"wrap", padding:"10px", background:"#fafafa", borderRadius:8, border:"1px solid #f1f5f9" }}>
                    <select
                      value={row.nurse_uid}
                      onChange={(e) => setRestrictDraft(rows => rows.map((r,i) => i===idx ? { ...r, nurse_uid: e.target.value } : r))}
                      style={{ padding:"5px 8px", borderRadius:6, border:"1px solid #d1d5db", fontSize:13, minWidth:110 }}
                    >
                      <option value="">— 護理師 —</option>
                      {nurseUsers.map(u => (
                        <option key={u.uid} value={u.uid}>{u.name || u.uid}</option>
                      ))}
                    </select>
                    <DatePicker
                      value={row.start_date}
                      min={cycle.start_date}
                      max={cycle.end_date}
                      clearable={false}
                      onChange={(v) => setRestrictDraft(rows => rows.map((r,i) => i===idx ? { ...r, start_date: v } : r))}
                      style={{ padding:"5px 8px", borderRadius:6, border:"1px solid #d1d5db", fontSize:13 }}
                    />
                    <span style={{ color:"#9ca3af", fontSize:12 }}>~</span>
                    <DatePicker
                      value={row.end_date}
                      min={cycle.start_date}
                      max={cycle.end_date}
                      clearable={false}
                      onChange={(v) => setRestrictDraft(rows => rows.map((r,i) => i===idx ? { ...r, end_date: v } : r))}
                      style={{ padding:"5px 8px", borderRadius:6, border:"1px solid #d1d5db", fontSize:13 }}
                    />
                    <div style={{ display:"flex", gap:4, alignItems:"center", marginLeft:4 }}>
                      <span style={{ fontSize:11, color:"#6b7280", marginRight:2 }}>只能排:</span>
                      {workCodes.map(code => {
                        const active = row.allowed_shifts.includes(code);
                        return (
                          <button key={code}
                            onClick={() => toggleShift(idx, code)}
                            style={{
                              padding:"3px 8px", borderRadius:5, fontSize:12, fontWeight:600, cursor:"pointer",
                              background: active ? "#7c3aed" : "#fff",
                              color: active ? "#fff" : "#374151",
                              border: `1px solid ${active ? "#7c3aed" : "#d1d5db"}`,
                            }}>{code}</button>
                        );
                      })}
                    </div>
                    {(() => {
                      if (!row.nurse_uid || !row.start_date || !row.end_date) {
                        return <span style={{ fontSize:11, color:"#9ca3af", marginLeft:"auto" }}>請填完欄位</span>;
                      }
                      if (dayjs(row.end_date).isBefore(dayjs(row.start_date))) {
                        return <span style={{ fontSize:11, color:"#dc2626", marginLeft:"auto" }}>✗ 起日 &gt; 迄日</span>;
                      }
                      if (row.allowed_shifts.length === 0) {
                        return <span style={{ fontSize:11, color:"#dc2626", marginLeft:"auto" }}>✗ 請勾至少一個班別</span>;
                      }
                      const days = dateRange(row.start_date, row.end_date);
                      const inCycleDays = days.filter(d => cycleDays.includes(d)).length;
                      return (
                        <span style={{ fontSize:11, color:"#059669", marginLeft:"auto", fontWeight:600 }}>
                          {inCycleDays} 天{days.length > inCycleDays ? `(${days.length - inCycleDays} 超期)` : ""}
                        </span>
                      );
                    })()}
                    <button
                      onClick={() => setRestrictDraft(rows => rows.filter((_,i) => i !== idx))}
                      style={{ padding:"4px 8px", borderRadius:6, background:"#fff", border:"1px solid #e5e7eb", cursor:"pointer", color:"#dc2626", fontSize:12 }}
                      title="移除這一列"
                    >✕</button>
                  </div>
                ))}
              </div>

              <div style={{ marginTop:10, display:"flex", gap:8, alignItems:"center" }}>
                <button
                  onClick={() => setRestrictDraft(rows => [...rows, { nurse_uid: "", start_date: cycle.start_date, end_date: cycle.end_date, allowed_shifts: [] }])}
                  style={{ padding:"6px 12px", borderRadius:6, background:"#fff", border:"1px dashed #a78bfa", cursor:"pointer", color:"#7c3aed", fontSize:12, fontWeight:600 }}
                >+ 新增一條</button>
                <button
                  onClick={() => {
                    if (!window.confirm("確定要清空所有班別限制?")) return;
                    setRestrictDraft([]);
                  }}
                  disabled={restrictDraft.length === 0}
                  style={{ padding:"6px 12px", borderRadius:6, background:"#fff", border:"1px solid #e5e7eb", cursor: restrictDraft.length === 0 ? "not-allowed" : "pointer", color: restrictDraft.length === 0 ? "#d1d5db" : "#dc2626", fontSize:12 }}
                >全部清空</button>
                <div style={{ marginLeft:"auto", fontSize:13, fontWeight:700, color: validRows.length > 0 ? "#059669" : "#9ca3af" }}>
                  有效 {validRows.length} 條 / 共 {restrictDraft.length} 條
                </div>
              </div>

              {validRows.length > 0 && (
                <div style={{ marginTop:12, padding:"8px 12px", background:"#faf5ff", borderRadius:8, fontSize:12, color:"#6b21a8", lineHeight:1.7 }}>
                  <b>生效摘要:</b><br />
                  {validRows.map((r, i) => (
                    <div key={i}>
                      • {nurseName(r.nurse_uid)} {r.start_date} ~ {r.end_date} 若上班只能排 {r.allowed_shifts.join("/")}
                    </div>
                  ))}
                </div>
              )}

              <div style={{ marginTop:16, display:"flex", justifyContent:"flex-end", gap:8 }}>
                <button onClick={() => setRestrictModalOpen(false)}
                  style={{ padding:"8px 16px", borderRadius:8, background:"#fff", border:"1px solid #d1d5db", cursor:"pointer", color:"#374151", fontSize:13 }}>取消</button>
                <button onClick={applyAll}
                  style={{ padding:"8px 16px", borderRadius:8, background:"#7c3aed", border:"none", cursor:"pointer", color:"#fff", fontSize:13, fontWeight:600 }}>
                  儲存 ({validRows.length})
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── 班別選擇 Modal */}
      {popup && (
        <ShiftModal
          date={popup.date}
          nurseName={popup.nurseName}
          current={schedule.find(r=>r.nurse_uid===popup.nurseUid&&r.date===popup.date)?.shift ?? ""}
          workShifts={workShifts}
          restShifts={restShifts}
          offShifts={offShifts}
          avoidOptions={(() => {
            const nu = nurseUsers.find(u => u.uid === popup.nurseUid);
            return [...attrShifts(nu?.attr || "輪班DEN").filter(c => ["D","E","N"].includes(c)), "OFF"];
          })()}
          avoid={avoidShifts[popup.nurseUid]?.[popup.date] || []}
          onAvoid={async (codes) => {
            const nurseUid = popup!.nurseUid;
            const date     = popup!.date;
            const nurseName = popup!.nurseName;
            setPopup(null);
            try {
              const cur = schedule.find(r => r.nurse_uid === nurseUid && r.date === date)?.shift;
              if (codes.length && cur) await updateShift(nurseUid, date, null);   // 同一格擇一
              await saveAvoid(nurseUid, date, codes);
              showToast(codes.length ? `✓ ${nurseName} ${date} 不要${codes.join("、")}` : `✓ 已清除 ${nurseName} ${date} 的「不要」`);
            } catch {
              showToast("✗「不要」儲存失敗,請重試", false);
            }
          }}
          onSelect={async (shift) => {
            // 先讀取再關閉，避免 popup 被清空後取不到值
            const nurseUid = popup!.nurseUid;
            const date     = popup!.date;
            const nurseName = popup!.nurseName;
            // 同一格擇一:填了班就清掉這格的「不要」
            if (shift && (avoidShifts[nurseUid]?.[date] || []).length) {
              saveAvoid(nurseUid, date, []).catch(() => showToast("✗ 清除「不要」失敗", false));
            }
            console.log("[onSelect] shift=", shift, "nurseUid=", nurseUid, "date=", date);
            setPopup(null);
            // 屬性衝突警告
            if (shift) {
              const nurse = nurseUsers.find(u => u.uid === nurseUid);
              if (nurse && isAttrConflict(shift, nurse.attr)) {
                const allowed = attrShifts(nurse.attr);
                const allowedLabel = allowed.length ? allowed.join("/") : nurse.attr;
                showToast(`⚠ ${nurseName} 的輪班屬性為 ${nurse.attr}（只排 ${allowedLabel}），${date} 填入 ${shift} 與屬性不符，CP-SAT 將保留此格並於後續導正`, false);
              }
            }
            await updateShift(nurseUid, date, shift);
          }}
          onClose={() => setPopup(null)}
        />
      )}

      {/* ── 修改已確認格子警告 */}
      {confirmEdit && (
        <Dialog
          title="你真的要修改已送出的班別？"
          body={<>已確認的班別（{confirmEdit.nurseName}　{confirmEdit.date}）修改後將回到<b>待確認</b>狀態，需重新送出確認。</>}
          actions={[
            { label: "取消", onClick: () => setConfirmEdit(null) },
            {
              label: "繼續修改",
              danger: true,
              onClick: () => {
                const { nurseUid, date, nurseName } = confirmEdit!;
                setConfirmEdit(null);
                setPopup({ date, nurseUid, nurseName });
              },
            },
          ]}
        />
      )}

      {/* ── 編輯帳號 Modal */}
      {editUser && (
        <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.45)", zIndex:10000, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
          <div style={{ background:"#fff", borderRadius:14, padding:"22px 20px", width:"100%", maxWidth:480, boxShadow:"0 20px 60px rgba(0,0,0,.25)", maxHeight:"90vh", overflowY:"auto" }}>
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:18 }}>
              <div style={{ fontSize:15, fontWeight:700 }}>編輯帳號 — {editUser.name}</div>
              <button onClick={() => setEditUser(null)} style={{ background:"none", border:"none", cursor:"pointer", color:"#9ca3af", fontSize:22, lineHeight:1, padding:2 }}>×</button>
            </div>
            <div className="fl">
              <div className="frow">
                <div>
                  <label className="flabel">姓名</label>
                  <input className="finput" value={editForm.name ?? ""} onChange={e => setEditForm(p=>({...p,name:e.target.value}))} />
                </div>
                <div>
                  <label className="flabel">輪班屬性</label>
                  <select className="finput" value={editForm.attr ?? "輪班DEN"} disabled={editForm.admin_staff}
                    style={editForm.admin_staff ? disabledSelStyle : undefined}
                    onChange={e => setEditForm(p=>({...p,attr:e.target.value}))}>
                    <option value="固定D">固定D（幾乎只排白班）</option>
                    <option value="固定E">固定E（幾乎只排小夜）</option>
                    <option value="固定N">固定N（幾乎只排大夜）</option>
                    <option value="輪班DE">輪班DE（白班＋小夜）</option>
                    <option value="輪班EN">輪班EN（小夜＋大夜）</option>
                    <option value="輪班DN">輪班DN（白班＋大夜）</option>
                    <option value="輪班DEN">輪班DEN（三班皆可）</option>
                  </select>
                </div>
              </div>
              <div className="frow">
                <div>
                  <label className="flabel">層級</label>
                  <select className="finput" value={editForm.level ?? ""} disabled={editForm.admin_staff}
                    style={editForm.admin_staff ? disabledSelStyle : undefined}
                    onChange={e => setEditForm(p=>({...p,level:e.target.value}))}>
                    <option value="leader">leader</option>
                    <option value="second">second</option>
                    <option value="member">member</option>
                  </select>
                </div>
                {editUser && editUser.role !== "superadmin" && (
                  <div>
                    <label className="flabel">角色</label>
                    <select className="finput" value={editForm.role ?? ""} disabled={editForm.admin_staff}
                      style={editForm.admin_staff ? disabledSelStyle : undefined}
                      onChange={e => setEditForm(p=>({...p,role:e.target.value}))}>
                      <option value="nurse">護理師</option>
                      <option value="dual">管理員兼護理師</option>
                      <option value="admin">管理員</option>
                      {isSuperAdmin && <option value="superadmin">超級管理員</option>}
                    </select>
                  </div>
                )}
              </div>
              <div>
                <label className="flabel">備註（雙向可見）</label>
                <textarea className="finput" value={editForm.note ?? ""} onChange={e => setEditForm(p=>({...p,note:e.target.value}))} placeholder="選填，護理師也可在個人設定查看及填寫" rows={3} style={{ resize:"vertical", minHeight:64 }} />
              </div>
              <label className="fcheck">
                <input type="checkbox" checked={editForm.halftime ?? false} disabled={editForm.admin_staff}
                  onChange={e => setEditForm(p=>({...p,halftime:e.target.checked}))} />
                <span style={{ fontSize:13, color: editForm.admin_staff ? "#9ca3af" : undefined }}>半職人員（以半職公式計算應休天數）</span>
              </label>
              <label className="fcheck">
                <input type="checkbox" checked={editForm.admin_staff ?? false}
                  onChange={e => setEditForm(p=> e.target.checked
                    ? ({...p, admin_staff:true, role:"nurse", level:"member", halftime:false})
                    : ({...p, admin_staff:false}))} />
                <span style={{ fontSize:13 }}>行政人員（可預班，但不參與一鍵生成）</span>
              </label>
              <div style={{ borderTop:"1px solid #f3f4f6", paddingTop:14 }}>
                <label className="flabel">重設密碼（留空則不變更）</label>
                <div style={{ position:"relative" }}>
                  <input className="finput" type={editForm.showEditPwd ? "text" : "password"}
                    placeholder="輸入新密碼（至少 4 個字元，大小寫有別）"
                    value={editForm.new_password ?? ""}
                    onChange={e => setEditForm(p=>({...p,new_password:e.target.value}))}
                    style={{ paddingRight:38 }} />
                  <button type="button" onClick={() => setEditForm(p=>({...p,showEditPwd:!p.showEditPwd}))}
                    style={{ position:"absolute", right:8, top:"50%", transform:"translateY(-50%)", background:"none", border:"none", cursor:"pointer", color:"#9ca3af", fontSize:16, padding:0, lineHeight:1 }}>
                    {editForm.showEditPwd ? "🙈" : "👁"}
                  </button>
                </div>
              </div>
              <div style={{ display:"flex", gap:8, justifyContent:"flex-end" }}>
                <button className="btn btn-gray" onClick={() => setEditUser(null)}>取消</button>
                <button className="btn btn-primary" onClick={saveEditUser}>儲存</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── 未儲存離開提示 Dialog */}
      {pendingTab && (
        <Dialog
          title="帳號管理有未儲存的變更"
          body={`有 ${userDirty.size} 筆帳號有未儲存的變更，確定要離開嗎？`}
          actions={[
            { label: "取消", onClick: () => setPendingTab(null) },
            { label: "直接離開", danger: true, onClick: () => {
              setUserEdits({});
              setUserDirty(new Set());
              setTab(pendingTab!);
              setPendingTab(null);
            }},
            { label: "儲存後離開", primary: true, onClick: async () => {
              const dirtyUsers = users.filter(u => userDirty.has(u.uid));
              for (const u of dirtyUsers) await saveUserCard(u);
              setTab(pendingTab!);
              setPendingTab(null);
            }},
          ]}
        />
      )}

      {/* ── 刪除帳號確認 Dialog */}
      {deleteTarget && (
        <Dialog
          title={`確定要刪除 ${deleteTarget.name} 的帳號嗎？`}
          body={<>此操作無法復原。帳號 <code>{deleteTarget.uid}</code> 將被移除，班表歷史資料仍會保留。</>}
          actions={[
            { label:"取消", onClick:() => setDeleteTarget(null) },
            { label:"確認刪除", danger:true, onClick:deleteUser },
          ]}
        />
      )}

      {/* ── 刪除班別確認 Dialog */}
      {deleteShiftTarget && (
        <Dialog
          title={`確定要刪除班別「${deleteShiftTarget.code}」嗎？`}
          body="刪除後不可復原，如有護理師已填入此班別，班表資料仍保留但不再顯示於選項中。"
          actions={[
            { label:"取消", onClick:() => setDeleteShiftTarget(null) },
            { label:"確認刪除", danger:true, onClick:confirmRemoveShift },
          ]}
        />
      )}

      {/* ── 清除操作紀錄確認 Dialog */}
      {clearLogsConfirm && (
        <Dialog
          title={clearLogsConfirm.all ? "確定要清除所有操作紀錄嗎？" : `確定要清除「${clearLogsConfirm.label}」的操作紀錄？`}
          body={clearLogsConfirm.all ? "此動作無法復原，將刪除全部操作紀錄。" : "此操作無法復原，將刪除指定時間點之前的所有操作紀錄。"}
          actions={[
            { label:"取消", onClick:() => setClearLogsConfirm(null) },
            { label:"確認清除", danger:true, onClick:() => clearLogs(clearLogsConfirm.hours, clearLogsConfirm.all) },
          ]}
        />
      )}

      {/* ── 新增離職記錄 Dialog */}
      {termDialog && (
        <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.45)", zIndex:10000, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
          <div style={{ background:"#fff", borderRadius:14, padding:"20px 20px 16px", width:"100%", maxWidth:380, boxShadow:"0 20px 60px rgba(0,0,0,.25)" }}>
            <div style={{ fontSize:15, fontWeight:700, marginBottom:14 }}>新增離職記錄</div>
            <div style={{ display:"grid", gap:12, marginBottom:16 }}>
              <div>
                <div style={{ fontSize:12, color:"#6b7280", marginBottom:4 }}>護理師</div>
                <select value={termDialog.uid}
                  onChange={e => setTermDialog(d => d && ({ ...d, uid: e.target.value }))}
                  style={{ width:"100%", height:34, fontSize:13, border:"1px solid #e5e7eb", borderRadius:6, padding:"0 8px", fontFamily:"inherit" }}>
                  <option value="">-- 選擇 --</option>
                  {nurseUsers
                    .filter(u => !u.terminated_at)
                    .map(u => (
                      <option key={u.uid} value={u.uid}>{u.name}({u.halftime ? "半職" : "全職"})</option>
                    ))}
                </select>
              </div>
              <div>
                <div style={{ fontSize:12, color:"#6b7280", marginBottom:4 }}>最後上班日</div>
                <DatePicker value={termDialog.date}
                  min={cycle.start_date} max={cycle.end_date}
                  onChange={v => setTermDialog(d => d && ({ ...d, date: v }))}
                  style={{ width:"100%", height:34, fontSize:13, border:"1px solid #e5e7eb", borderRadius:6, padding:"0 8px", fontFamily:"inherit" }} />
              </div>
            </div>
            <div style={{ display:"flex", justifyContent:"flex-end", gap:8 }}>
              <button onClick={() => setTermDialog(null)}
                style={{ padding:"8px 16px", borderRadius:8, border:"none", fontSize:13, fontWeight:600, cursor:"pointer", fontFamily:"inherit", background:"#f3f4f6", color:"#374151" }}>取消</button>
              <button onClick={() => termDialog.uid && termDialog.date && checkAndTerminate(termDialog.uid, termDialog.date)}
                disabled={!termDialog.uid || !termDialog.date}
                style={{ padding:"8px 16px", borderRadius:8, border:"none", fontSize:13, fontWeight:600, cursor: (termDialog.uid && termDialog.date) ? "pointer" : "not-allowed", fontFamily:"inherit", background: (termDialog.uid && termDialog.date) ? "#2563eb" : "#d1d5db", color:"#fff" }}>確定新增</button>
            </div>
          </div>
        </div>
      )}

      {/* ── 預班健檢結果 Dialog */}
      {healthResult && (
        <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.45)", zIndex:10000, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
          <div style={{ background:"#fff", borderRadius:14, padding:"18px 20px 14px", width:"100%", maxWidth:560, maxHeight:"85vh", display:"flex", flexDirection:"column", boxShadow:"0 20px 60px rgba(0,0,0,.25)" }}>
            <div style={{ fontSize:16, fontWeight:700, marginBottom:12, display:"flex", alignItems:"center", gap:8 }}>
              🔍 預班健檢結果
              {healthResult.critical.length === 0 && healthResult.warning.length === 0 && (
                <span style={{ fontSize:12, color:"#16a34a", background:"#dcfce7", padding:"2px 8px", borderRadius:10 }}>✓ 全部通過</span>
              )}
            </div>
            <div style={{ overflowY:"auto", flex:1 }}>
              {/* 嚴重 */}
              {healthResult.critical.length > 0 && (
                <div style={{ marginBottom:14 }}>
                  <div style={{ fontSize:13, fontWeight:700, color:"#dc2626", marginBottom:6 }}>
                    🔴 嚴重問題({healthResult.critical.length} 筆)
                  </div>
                  <ul style={{ margin:0, paddingLeft:20, fontSize:12, color:"#7f1d1d", lineHeight:1.9 }}>
                    {healthResult.critical.map((msg, i) => <li key={i} style={{ whiteSpace:"pre-wrap" }}>{msg}</li>)}
                  </ul>
                </div>
              )}
              {/* 警告 */}
              {healthResult.warning.length > 0 && (
                <div style={{ marginBottom:14 }}>
                  <div style={{ fontSize:13, fontWeight:700, color:"#d97706", marginBottom:6 }}>
                    🟡 警告({healthResult.warning.length} 筆)
                  </div>
                  <ul style={{ margin:0, paddingLeft:20, fontSize:12, color:"#92400e", lineHeight:1.9 }}>
                    {healthResult.warning.map((msg, i) => <li key={i} style={{ whiteSpace:"pre-wrap" }}>{msg}</li>)}
                  </ul>
                </div>
              )}
              {/* 資訊 */}
              {healthResult.info.length > 0 && (
                <div>
                  <div style={{ fontSize:13, fontWeight:700, color:"#2563eb", marginBottom:6 }}>
                    ℹ️ 統計
                  </div>
                  <ul style={{ margin:0, paddingLeft:20, fontSize:12, color:"#1e3a8a", lineHeight:1.9 }}>
                    {healthResult.info.map((msg, i) => <li key={i}>{msg}</li>)}
                  </ul>
                </div>
              )}
              {healthResult.critical.length === 0 && healthResult.warning.length === 0 && (
                <div style={{ padding:20, textAlign:"center", color:"#16a34a", fontSize:13 }}>
                  ✓ 未發現硬規則違規。但不保證一鍵生成能成功(仍可能受比例、人力池等軟約束限制)。
                </div>
              )}
            </div>
            <div style={{ display:"flex", justifyContent:"flex-end", gap:8, marginTop:12, paddingTop:10, borderTop:"1px solid #f3f4f6" }}>
              <button onClick={() => setHealthResult(null)}
                style={{ padding:"8px 16px", borderRadius:8, border:"none", fontSize:13, fontWeight:600, cursor:"pointer", fontFamily:"inherit", background:"#2563eb", color:"#fff" }}>關閉</button>
            </div>
          </div>
        </div>
      )}

      {/* ── 離職 cascade 清空已確認班別確認 */}
      {termConfirm && (
        <Dialog
          title={`${termConfirm.name} 離職將清空已確認班別`}
          body={<>
            離職日之後(<b>{termConfirm.date}</b> 之後)還有 <b style={{ color:"#dc2626" }}>{termConfirm.confirmedCount}</b> 筆已確認班別。
            <br /><br />
            確定要清空嗎?此動作無法復原(會寫入操作紀錄)。
          </>}
          actions={[
            { label:"取消", onClick:() => setTermConfirm(null) },
            { label:"確認清空並設定離職", danger:true, onClick:() => submitTerminate(termConfirm.uid, termConfirm.date) },
          ]}
        />
      )}

      {/* ── 輪班屬性變更警告 */}
      {attrChangeWarn && (
        <Dialog
          title="輪班屬性已變更"
          body={<>
            您將此護理師的輪班屬性從「<b>{attrChangeWarn.oldAttr}</b>」改為「<b>{attrChangeWarn.newAttr}</b>」。<br /><br />
            原本針對「{attrChangeWarn.oldAttr}」設定的個別比例覆蓋可能不符合新屬性，<b>請至輪班比例設定頁面重新調整</b>。
          </>}
          actions={[
            { label: "取消", onClick: () => setAttrChangeWarn(null) },
            { label: "仍要變更", primary: true, onClick: confirmAttrChange },
          ]}
        />
      )}

      {/* ── Ctrl / Shift 批次填入 popup */}
      {batchPopup && (
        <SwipeRangePopup
          nurseName={batchPopup.nurseName}
          dates={batchPopup.dates}
          workShifts={workShifts}
          restShifts={restShifts}
          offShifts={offShifts}
          onSelect={async (shift) => {
            const updates = batchPopup.dates.map(d => ({ nurse_uid: batchPopup.nurseUid, date: d, shift }));
            setBatchPopup(null);
            setCtrlSelected(new Set());
            setShiftRange(new Set());
            await batchSave(updates);
          }}
          onClose={() => { setBatchPopup(null); setCtrlSelected(new Set()); setShiftRange(new Set()); }}
        />
      )}

      {/* ── 滑動選取 popup */}
      {swipePopup && (
        <SwipeRangePopup
          nurseName={swipePopup.nurseName}
          dates={swipePopup.dates}
          workShifts={workShifts}
          restShifts={restShifts}
          offShifts={offShifts}
          onSelect={async (shift) => {
            const updates = swipePopup.dates.map(d => ({ nurse_uid: swipePopup.nurseUid, date: d, shift }));
            setSwipePopup(null);
            setSwipeDates(new Set());
            await batchSave(updates);
          }}
          onClose={() => { setSwipePopup(null); setSwipeDates(new Set()); }}
        />
      )}

      {/* ── Toast */}
      {toast.msg && (
        <div className={`ap-toast ${toast.ok?"ok":"err"}`}>{toast.msg}</div>
      )}
    </div>
  );
}
