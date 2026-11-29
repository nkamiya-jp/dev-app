"use client";

// 社長ページの「経営ボード」。旧 claude.ai アーティファクト「神谷商会 経営ボード」の 今日・ロードマップ・PJT・タスク・予定 を移したもの
// データは /api/ceo/*（社長だけ。サーバーが社長以外には返さない）
import { useCallback, useEffect, useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { addDays, weekdayJa } from "@/lib/roadmap/portal";
import { EventLine, errorOf, selectCls, type EventRow } from "../portal-ui";

type Doc = { id: string; [k: string]: unknown };
interface Lane { k: string; name: string }
interface Board {
  today: string;
  lanes: Lane[];
  goalTags: Record<string, string>;
  rows: Doc[];
  items: Doc[];
  cards: Doc[];
  tasks: Doc[];
  projects: Doc[];
  events: EventRow[];
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
const md = (ymd: string) => (ymd ? `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}（${weekdayJa(ymd)}）` : "");
const yen = (n: number) => (n >= 10000 ? `${Math.round(n / 10000).toLocaleString()}万円` : `${n.toLocaleString()}円`);

const TASK_CATS = ["芸美堂", "Amazon運用", "商品開発", "移住・拠点", "日本", "イベント", "その他"];
const TASK_ST: Record<string, { label: string; cls: string; next: string }> = {
  todo: { label: "未着手", cls: "bg-gray-100 text-gray-600", next: "doing" },
  doing: { label: "進行中", cls: "bg-blue-50 text-blue-700", next: "done" },
  done: { label: "完了", cls: "bg-emerald-100 text-emerald-800", next: "todo" },
};
const PJT_ST: Record<string, { label: string; cls: string; next: string; order: number }> = {
  live: { label: "効いている", cls: "bg-emerald-100 text-emerald-800", next: "drop", order: 0 },
  doing: { label: "実行中", cls: "bg-blue-100 text-blue-800", next: "live", order: 1 },
  prep: { label: "準備中", cls: "bg-amber-100 text-amber-800", next: "doing", order: 2 },
  idea: { label: "案", cls: "bg-gray-100 text-gray-600", next: "prep", order: 3 },
  drop: { label: "見送り", cls: "bg-gray-50 text-gray-400", next: "idea", order: 4 },
};

type Tab = "home" | "roadmap" | "pjt" | "todo" | "import";
const TABS: { id: Tab; label: string }[] = [
  { id: "home", label: "今日" },
  { id: "roadmap", label: "ロードマップ" },
  { id: "pjt", label: "PJT" },
  { id: "todo", label: "タスク・予定" },
];
const TAB_KEY = "ceo-board-tab";

export function CeoBoard() {
  const [b, setB] = useState<Board | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [tab, setTab] = useState<Tab>("home");

  const load = useCallback(async () => {
    const res = await fetch("/api/ceo/board");
    if (!res.ok) return setError(await errorOf(res, "経営ボードを読み込めませんでした"));
    setB(await res.json());
  }, []);

  useEffect(() => {
    load();
    try {
      const t = sessionStorage.getItem(TAB_KEY) as Tab | null;
      if (t && [...TABS.map((x) => x.id), "import"].includes(t)) setTab(t);
    } catch {}
  }, [load]);

  function choose(t: Tab) {
    setTab(t);
    try { sessionStorage.setItem(TAB_KEY, t); } catch {}
  }

  // 書き込み：画面を先に変え、失敗したら知らせて読み直す
  const save = useCallback(
    async (method: "PATCH" | "POST" | "DELETE", col: string, id: string | null, data?: Record<string, unknown>, local?: (cur: Board) => Board) => {
      if (local) setB((cur) => (cur ? local(cur) : cur));
      const res = await fetch(`/api/ceo/docs/${col}${id ? `/${id}` : ""}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: data ? JSON.stringify(data) : undefined,
      });
      if (!res.ok) {
        setMsg(await errorOf(res));
        await load();
        return null;
      }
      setMsg("");
      if (method === "POST") await load();
      return res.json().catch(() => null);
    },
    [load],
  );

  const patchLocal = (key: "items" | "cards" | "tasks" | "projects", id: string, data: Record<string, unknown>) => (cur: Board) => ({
    ...cur,
    [key]: cur[key].map((x) => (x.id === id ? { ...x, ...data } : x)),
  });
  const dropLocal = (key: "items" | "cards" | "tasks" | "projects", id: string) => (cur: Board) => ({ ...cur, [key]: cur[key].filter((x) => x.id !== id) });

  const api = useMemo(
    () => ({
      patch: (key: "items" | "cards" | "tasks" | "projects", col: string, id: string, data: Record<string, unknown>) =>
        save("PATCH", col, id, data, patchLocal(key, id, data)),
      remove: (key: "items" | "cards" | "tasks" | "projects", col: string, id: string) => save("DELETE", col, id, undefined, dropLocal(key, id)),
      add: (col: string, data: Record<string, unknown>) => save("POST", col, null, data),
    }),
    [save],
  );

  if (error) return <Card className="bg-white shadow-sm"><CardContent className="py-3 text-sm text-gray-500">{error}</CardContent></Card>;
  if (!b) return <Card className="bg-white shadow-sm"><CardContent className="py-3 text-sm text-gray-400">経営ボードを読み込み中...</CardContent></Card>;

  const empty = !b.rows.length && !b.cards.length && !b.tasks.length && !b.projects.length;

  return (
    <Card className="bg-white shadow-sm">
      <CardContent className="py-3 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold mr-2">経営ボード</p>
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => choose(t.id)}
              className={`rounded-full border px-3 py-1 text-sm ${tab === t.id ? "bg-zinc-900 text-white border-zinc-900" : "bg-white hover:bg-gray-50"}`}
            >
              {t.label}
            </button>
          ))}
          <button type="button" onClick={() => choose("import")} className="ml-auto text-xs text-gray-500 hover:underline">
            データ取り込み
          </button>
        </div>
        {msg && <p className="rounded bg-rose-50 px-2 py-1 text-xs text-rose-700">{msg}</p>}
        {empty && tab !== "import" && (
          <p className="rounded border border-dashed p-3 text-sm text-gray-500">
            まだデータがありません。右上の「データ取り込み」から、経営ボードの書き出しファイル（JSON）を読み込んでください。
          </p>
        )}
        {tab === "home" && <HomeTab b={b} api={api} />}
        {tab === "roadmap" && <RoadmapTab b={b} api={api} />}
        {tab === "pjt" && <PjtTab b={b} api={api} />}
        {tab === "todo" && <TodoTab b={b} api={api} onEventAdded={load} />}
        {tab === "import" && <ImportTab onDone={load} />}
      </CardContent>
    </Card>
  );
}

type Api = {
  patch: (key: "items" | "cards" | "tasks" | "projects", col: string, id: string, data: Record<string, unknown>) => Promise<unknown>;
  remove: (key: "items" | "cards" | "tasks" | "projects", col: string, id: string) => Promise<unknown>;
  add: (col: string, data: Record<string, unknown>) => Promise<unknown>;
};

function H({ children, sub }: { children: React.ReactNode; sub?: string }) {
  return (
    <p className="text-xs font-semibold text-gray-600 mb-1">
      {children}
      {sub && <span className="ml-1.5 font-normal text-gray-400">{sub}</span>}
    </p>
  );
}

// ───────── 今日 ─────────
function HomeTab({ b, api }: { b: Board; api: Api }) {
  const soon = addDays(b.today, 7);
  const open = b.tasks.filter((t) => str(t.status) !== "done");
  const todayTasks = open.filter((t) => str(t.day) === b.today);
  const dueSoon = open
    .filter((t) => str(t.day) !== b.today && str(t.due) && str(t.due) <= soon)
    .sort((x, y) => str(x.due).localeCompare(str(y.due)));
  const events = b.events.filter((e) => e.startDate <= addDays(b.today, 30));
  const cards = [...b.cards].sort((x, y) => num(x.order) - num(y.order));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <H sub={`${todayTasks.length}件`}>今日やる</H>
          {todayTasks.length === 0 && <p className="text-xs text-gray-400">「タスク・予定」で☆を付けると、ここに出ます</p>}
          {todayTasks.map((t) => <TaskRow key={t.id} t={t} b={b} api={api} />)}
          <div className="mt-3">
            <H sub="期限切れ・7日以内">期限が近い</H>
            {dueSoon.length === 0 && <p className="text-xs text-gray-400">ありません</p>}
            {dueSoon.map((t) => <TaskRow key={t.id} t={t} b={b} api={api} />)}
          </div>
        </div>
        <div>
          <H sub="30日以内">次の予定</H>
          {events.length === 0 && <p className="text-xs text-gray-400">ありません</p>}
          {events.map((e) => <EventLine key={e.id} e={e} today={b.today} />)}
        </div>
      </div>
      <div>
        <H sub="カードを押すと書き換えられます（1行＝1項目）">PJTステータス</H>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {cards.map((c) => <StatusCard key={c.id} c={c} api={api} />)}
          <button
            type="button"
            onClick={() => api.add("board", { name: "新しいカード", text: "", order: (cards.at(-1) ? num(cards.at(-1)!.order) : 0) + 1 })}
            className="rounded-lg border border-dashed p-3 text-sm text-gray-400 hover:text-blue-600 hover:border-blue-300"
          >
            ＋ カードを追加
          </button>
        </div>
      </div>
    </div>
  );
}

function StatusCard({ c, api }: { c: Doc; api: Api }) {
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(str(c.name));
  const [text, setText] = useState(str(c.text));
  const lines = str(c.text).split("\n").map((s) => s.trim()).filter(Boolean);
  if (edit)
    return (
      <div className="rounded-lg border border-blue-300 bg-gray-50 p-2 space-y-1.5">
        <input className={selectCls + " font-semibold"} value={name} onChange={(e) => setName(e.target.value)} />
        <textarea className={selectCls + " min-h-[110px]"} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex justify-between">
          <button
            type="button"
            className="text-xs text-rose-600"
            onClick={() => confirm(`「${str(c.name)}」を削除しますか？`) && api.remove("cards", "board", c.id)}
          >
            削除
          </button>
          <div className="flex gap-2">
            <button type="button" className="text-xs text-gray-500" onClick={() => setEdit(false)}>やめる</button>
            <button
              type="button"
              className="rounded bg-zinc-900 px-2 py-0.5 text-xs text-white"
              onClick={async () => {
                await api.patch("cards", "board", c.id, { name: name.trim() || "（名前なし）", text });
                setEdit(false);
              }}
            >
              保存
            </button>
          </div>
        </div>
      </div>
    );
  return (
    <button
      type="button"
      onClick={() => { setName(str(c.name)); setText(str(c.text)); setEdit(true); }}
      className="rounded-lg border bg-gray-50 p-2.5 text-left hover:border-blue-300"
    >
      <p className="text-sm font-semibold">{str(c.name)}</p>
      {lines.length ? (
        <ul className="mt-1 list-disc pl-4 text-xs leading-relaxed text-gray-700">
          {lines.map((l, i) => <li key={i} className="break-words">{l}</li>)}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-gray-400">（空）</p>
      )}
    </button>
  );
}

// ───────── ロードマップ ─────────
function RoadmapTab({ b, api }: { b: Board; api: Api }) {
  const ym = b.today.slice(0, 7);
  const rows = [...b.rows].sort((x, y) => str(x.from).localeCompare(str(y.from)));
  const cell = (row: string, lane: string) =>
    b.items.filter((x) => x.row === row && x.lane === lane).sort((x, y) => num(x.order) - num(y.order));
  return (
    <div className="overflow-x-auto">
      <p className="text-xs text-gray-500 mb-2">縦が時期、横がセクション。□で完了、文字を押すと編集（空にすると削除）。「★」で始めると節目。</p>
      <table className="w-full min-w-[760px] table-fixed border-collapse text-sm">
        <thead>
          <tr>
            <th className="w-28 border-b bg-gray-50 px-2 py-1.5 text-left text-xs font-semibold">時期</th>
            {b.lanes.map((l) => <th key={l.k} className="border-b border-l bg-gray-50 px-2 py-1.5 text-left text-xs font-semibold">{l.name}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const now = str(r.from) <= ym && ym <= str(r.to || r.from);
            const past = str(r.to || r.from) < ym;
            const all = b.items.filter((x) => x.row === r.id);
            const done = all.filter((x) => x.done).length;
            return (
              <tr key={r.id} className={now ? "bg-amber-50" : past ? "opacity-50" : ""}>
                <td className={`border-b px-2 py-2 align-top ${now ? "shadow-[inset_3px_0_0_#9A6E14]" : ""}`}>
                  <p className="font-semibold">{str(r.label)}</p>
                  {now && <p className="text-[11px] text-amber-700">いまここ</p>}
                  {all.length > 0 && <p className="text-[10px] text-gray-400">{done}/{all.length}</p>}
                </td>
                {b.lanes.map((l) => (
                  <td key={l.k} className="border-b border-l px-1.5 py-1.5 align-top">
                    {cell(r.id, l.k).map((it) => <RmItem key={it.id} it={it} api={api} />)}
                    <AddLine
                      onAdd={(text) => {
                        const list = cell(r.id, l.k);
                        return api.add("rmitems", { row: r.id, lane: l.k, text, done: false, order: (list.at(-1) ? num(list.at(-1)!.order) : 0) + 1000 });
                      }}
                    />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function RmItem({ it, api }: { it: Doc; api: Api }) {
  const [edit, setEdit] = useState(false);
  const [text, setText] = useState(str(it.text));
  const key = str(it.text).startsWith("★");
  const done = !!it.done;
  async function commit() {
    setEdit(false);
    const v = text.trim();
    if (v === str(it.text)) return;
    if (!v) await api.remove("items", "rmitems", it.id);
    else await api.patch("items", "rmitems", it.id, { text: v });
  }
  return (
    <div className={`mb-1 flex items-start gap-1.5 rounded border px-1.5 py-1 text-[13px] leading-snug ${key ? "border-blue-400 font-semibold text-blue-800" : "bg-white"} ${done ? "bg-transparent" : ""}`}>
      <input
        type="checkbox"
        checked={done}
        className="mt-0.5 size-3.5 shrink-0 accent-blue-700"
        onChange={() => api.patch("items", "rmitems", it.id, done ? { done: false, doneAt: { __delete__: true } } : { done: true, doneAt: new Date().toISOString() })}
      />
      {edit ? (
        <input
          autoFocus
          className="w-full rounded border px-1 text-[13px]"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") { setText(str(it.text)); setEdit(false); }
          }}
        />
      ) : (
        <span className={`min-w-0 flex-1 cursor-text break-words ${done ? "text-gray-400 line-through font-normal" : ""}`} onClick={() => { setText(str(it.text)); setEdit(true); }}>
          {str(it.text)}
        </span>
      )}
    </div>
  );
}

function AddLine({ onAdd, placeholder = "＋" }: { onAdd: (text: string) => Promise<unknown>; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="w-full rounded border border-dashed text-xs text-gray-300 hover:text-blue-600 hover:border-blue-300">
        {placeholder}
      </button>
    );
  return (
    <input
      autoFocus
      className="w-full rounded border px-1 py-0.5 text-[13px]"
      placeholder="Enterで追加"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => { if (!text.trim()) setOpen(false); }}
      onKeyDown={async (e) => {
        if (e.key === "Escape") { setText(""); setOpen(false); }
        if (e.key === "Enter" && text.trim()) {
          const v = text.trim();
          setText("");
          setOpen(false);
          await onAdd(v);
        }
      }}
    />
  );
}

// ───────── PJT ─────────
function PjtTab({ b, api }: { b: Board; api: Api }) {
  const [gf, setGf] = useState<"all" | "p" | "m">("all");
  const list = [...b.projects]
    .filter((p) => gf === "all" || str(p.goal) === gf || str(p.goal) === "b")
    .sort((x, y) => (PJT_ST[str(x.status) || "idea"]?.order ?? 9) - (PJT_ST[str(y.status) || "idea"]?.order ?? 9) || num(y.est) - num(x.est));
  const live = b.projects.filter((p) => ["prep", "doing", "live"].includes(str(p.status) || "idea"));
  const lift = live.reduce((s, p) => s + num(p.est), 0);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {(["all", "p", "m"] as const).map((g) => (
          <button key={g} type="button" onClick={() => setGf(g)} className={`rounded-full border px-2.5 py-0.5 ${gf === g ? "bg-blue-700 text-white border-blue-700" : "bg-white"}`}>
            {g === "all" ? "全PJT" : b.goalTags[g]}
          </button>
        ))}
        <span className="text-gray-500">準備中・実行中・効いている {live.length}件、月の上積み見立て {yen(lift)}</span>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {list.map((p) => <PjtCard key={p.id} p={p} b={b} api={api} />)}
      </div>
      <AddLine placeholder="＋ PJTを追加" onAdd={(name) => api.add("measures", { name, goal: "p", est: 0, start: b.today.slice(0, 7), end: "", status: "idea", now: "", next: "", note: "", owner: "", order: b.projects.length + 1 })} />
    </div>
  );
}

function PjtCard({ p, b, api }: { p: Doc; b: Board; api: Api }) {
  const st = PJT_ST[str(p.status) || "idea"] ?? PJT_ST.idea;
  const tasks = b.tasks.filter((t) => t.pjt === p.id);
  const open = tasks.filter((t) => str(t.status) !== "done").sort((x, y) => (str(x.due) || "9").localeCompare(str(y.due) || "9"));
  const pct = tasks.length ? Math.round(((tasks.length - open.length) / tasks.length) * 100) : null;
  return (
    <div className={`rounded-lg border p-3 space-y-2 ${str(p.status) === "drop" ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold text-sm min-w-0 flex-1">{str(p.name)}</p>
        <button type="button" className={`rounded-full px-2 py-0.5 text-[11px] ${st.cls}`} onClick={() => api.patch("projects", "measures", p.id, { status: st.next })}>
          {st.label}
        </button>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-500">
        {b.goalTags[str(p.goal)] && <span>{b.goalTags[str(p.goal)]}</span>}
        {num(p.est) > 0 && <span>上積み {yen(num(p.est))}/月</span>}
        {(str(p.start) || str(p.end)) && <span>{str(p.start)}〜{str(p.end)}</span>}
        {pct !== null && <span>タスク {tasks.length - open.length}/{tasks.length}（{pct}%）</span>}
      </div>
      <EditableText label="現状" value={str(p.now)} onSave={(v) => api.patch("projects", "measures", p.id, { now: v, nowAt: b.today })} />
      <EditableText label="次の一手" value={str(p.next)} onSave={(v) => api.patch("projects", "measures", p.id, { next: v })} />
      {open.length > 0 && (
        <div>
          <p className="text-[11px] text-gray-500">残りのタスク</p>
          {open.slice(0, 5).map((t) => <TaskRow key={t.id} t={t} b={b} api={api} compact />)}
          {open.length > 5 && <p className="text-[11px] text-gray-400">ほか{open.length - 5}件</p>}
        </div>
      )}
    </div>
  );
}

function EditableText({ label, value, onSave }: { label: string; value: string; onSave: (v: string) => Promise<unknown> }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(value);
  return (
    <div className="rounded bg-gray-50 px-2 py-1.5 text-[13px]">
      <p className="text-[11px] text-gray-500">{label}</p>
      {edit ? (
        <textarea
          autoFocus
          className={selectCls + " min-h-[72px]"}
          value={v}
          onChange={(e) => setV(e.target.value)}
          onBlur={async () => { setEdit(false); if (v !== value) await onSave(v.trim()); }}
        />
      ) : (
        <p className="cursor-text whitespace-pre-wrap break-words" onClick={() => { setV(value); setEdit(true); }}>
          {value || <span className="text-gray-400">（押して入力）</span>}
        </p>
      )}
    </div>
  );
}

// ───────── タスク・予定 ─────────
function TaskRow({ t, b, api, compact }: { t: Doc; b: Board; api: Api; compact?: boolean }) {
  const st = TASK_ST[str(t.status) || "todo"] ?? TASK_ST.todo;
  const done = str(t.status) === "done";
  const due = str(t.due);
  const late = !done && due && due < b.today;
  const isToday = str(t.day) === b.today;
  const pjt = b.projects.find((p) => p.id === t.pjt);
  return (
    <div className={`flex items-start gap-2 border-t py-1.5 first:border-t-0 ${done ? "opacity-60" : ""}`}>
      <input
        type="checkbox"
        checked={done}
        className="mt-1 size-3.5 shrink-0 accent-emerald-700"
        onChange={() => api.patch("tasks", "tasks", t.id, { status: done ? "todo" : "done" })}
      />
      <div className="min-w-0 flex-1">
        <p className={`text-[13px] break-words ${done ? "line-through text-gray-400" : ""}`}>{str(t.title)}</p>
        {!compact && (
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-gray-500">
            <button type="button" className={`rounded px-1.5 ${st.cls}`} onClick={() => api.patch("tasks", "tasks", t.id, { status: st.next })}>{st.label}</button>
            {str(t.cat) && <span>{str(t.cat)}</span>}
            {pjt && <span className="truncate max-w-[220px]">PJT：{str(pjt.name)}</span>}
            {str(t.note) && <span className="block w-full truncate text-gray-400" title={str(t.note)}>{str(t.note)}</span>}
          </div>
        )}
      </div>
      {due && <span className={`shrink-0 text-[11px] tabular-nums ${late ? "text-rose-600 font-semibold" : "text-gray-500"}`}>{md(due)}</span>}
      {!done && (
        <button
          type="button"
          title="今日やる"
          className={`shrink-0 text-sm ${isToday ? "text-amber-600" : "text-gray-300 hover:text-amber-500"}`}
          onClick={() => api.patch("tasks", "tasks", t.id, { day: isToday ? "" : b.today })}
        >
          {isToday ? "★" : "☆"}
        </button>
      )}
    </div>
  );
}

function TodoTab({ b, api, onEventAdded }: { b: Board; api: Api; onEventAdded: () => void }) {
  const [showDone, setShowDone] = useState(false);
  const [cat, setCat] = useState("");
  const [f, setF] = useState({ title: "", cat: TASK_CATS[0], due: "", pjt: "" });
  const [ev, setEv] = useState({ title: "", start: "", end: "", kind: "", note: "" });
  const [evErr, setEvErr] = useState("");

  const soon = addDays(b.today, 7);
  const list = b.tasks.filter((t) => (showDone || str(t.status) !== "done") && (!cat || str(t.cat) === cat));
  const byDue = (x: Doc, y: Doc) => (str(x.due) || "9999").localeCompare(str(y.due) || "9999");
  const groups: { label: string; items: Doc[] }[] = [
    { label: "期限切れ", items: list.filter((t) => str(t.status) !== "done" && str(t.due) && str(t.due) < b.today).sort(byDue) },
    { label: "7日以内", items: list.filter((t) => str(t.status) !== "done" && str(t.due) >= b.today && str(t.due) <= soon).sort(byDue) },
    { label: "それ以降", items: list.filter((t) => str(t.status) !== "done" && str(t.due) > soon).sort(byDue) },
    { label: "期限なし", items: list.filter((t) => str(t.status) !== "done" && !str(t.due)) },
    { label: "完了", items: list.filter((t) => str(t.status) === "done").sort((x, y) => byDue(y, x)) },
  ];

  async function addTask(e: React.FormEvent) {
    e.preventDefault();
    if (!f.title.trim()) return;
    const goal = str(b.projects.find((p) => p.id === f.pjt)?.goal);
    await api.add("tasks", { title: f.title.trim(), cat: f.cat, due: f.due, pjt: f.pjt, goal, day: "", note: "", status: "todo" });
    setF({ ...f, title: "", due: "" });
  }

  async function addEvent(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/ceo/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ev) });
    if (!res.ok) return setEvErr(await errorOf(res));
    setEvErr("");
    setEv({ title: "", start: "", end: "", kind: "", note: "" });
    onEventAdded();
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4">
      <div className="space-y-2">
        <form onSubmit={addTask} className="flex flex-wrap items-end gap-2 rounded bg-gray-50 p-2">
          <input className={selectCls + " flex-[3_1_220px]"} placeholder="タスク" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <select className={selectCls + " flex-[1_1_110px]"} value={f.cat} onChange={(e) => setF({ ...f, cat: e.target.value })}>
            {TASK_CATS.map((c) => <option key={c}>{c}</option>)}
          </select>
          <input type="date" className={selectCls + " flex-[1_1_130px]"} value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} />
          <select className={selectCls + " flex-[2_1_160px]"} value={f.pjt} onChange={(e) => setF({ ...f, pjt: e.target.value })}>
            <option value="">PJTなし</option>
            {b.projects.map((p) => <option key={p.id} value={p.id}>{str(p.name)}</option>)}
          </select>
          <button className="rounded bg-zinc-900 px-3 py-1.5 text-sm text-white">追加</button>
        </form>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {["", ...TASK_CATS].map((c) => (
            <button key={c || "all"} type="button" onClick={() => setCat(c)} className={`rounded-full border px-2 py-0.5 ${cat === c ? "bg-blue-700 text-white border-blue-700" : "bg-white"}`}>
              {c || "すべて"}
            </button>
          ))}
          <label className="ml-auto flex items-center gap-1 text-gray-500">
            <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> 完了も表示
          </label>
        </div>
        {groups.filter((g) => g.items.length).map((g) => (
          <div key={g.label}>
            <H sub={`${g.items.length}件`}>{g.label}</H>
            {g.items.map((t) => <TaskRow key={t.id} t={t} b={b} api={api} />)}
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <H sub="会社カレンダーに「社長のみ」で入ります">予定</H>
        <form onSubmit={addEvent} className="space-y-1.5 rounded bg-gray-50 p-2">
          <input className={selectCls} placeholder="予定のタイトル" value={ev.title} onChange={(e) => setEv({ ...ev, title: e.target.value })} />
          <div className="flex gap-1.5">
            <input type="date" className={selectCls} value={ev.start} onChange={(e) => setEv({ ...ev, start: e.target.value })} />
            <input type="date" className={selectCls} value={ev.end} onChange={(e) => setEv({ ...ev, end: e.target.value })} />
          </div>
          <div className="flex gap-1.5">
            <select className={selectCls} value={ev.kind} onChange={(e) => setEv({ ...ev, kind: e.target.value })}>
              <option value="">区分</option>
              {["展示会", "渡航", "締切", "プログラム", "面談", "その他"].map((k) => <option key={k}>{k}</option>)}
            </select>
            <button className="shrink-0 rounded bg-zinc-900 px-3 py-1.5 text-sm text-white">追加</button>
          </div>
          <input className={selectCls} placeholder="メモ（場所・時間など）" value={ev.note} onChange={(e) => setEv({ ...ev, note: e.target.value })} />
          {evErr && <p className="text-xs text-rose-600">{evErr}</p>}
        </form>
        {b.events.map((e) => <EventLine key={e.id} e={e} today={b.today} />)}
        <p className="text-[11px] text-gray-400">編集・削除は「掲示板」の会社カレンダーから。</p>
      </div>
    </div>
  );
}

// ───────── 取り込み ─────────
function ImportTab({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  async function onFile(file: File) {
    setBusy(true);
    setResult("");
    try {
      const body = JSON.parse(await file.text());
      const res = await fetch("/api/ceo/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) return setResult(await errorOf(res, "取り込めませんでした"));
      const r = await res.json();
      const lines = Object.entries(r.counts as Record<string, { written: number; unchanged: number; skipped: number }>).map(
        ([k, c]) => `${k}：${c.written}件 書き込み${c.unchanged ? `・${c.unchanged}件 変化なし` : ""}${c.skipped ? `・${c.skipped}件 スキップ` : ""}`,
      );
      setResult(["取り込みました。", ...lines].join("\n"));
      onDone();
    } catch {
      setResult("ファイルを読めませんでした（JSONではないようです）");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 text-sm">
      <p className="text-gray-600">
        経営ボード（アーティファクト）から書き出したJSONを読み込みます。同じIDは上書き、予定は会社カレンダーに「社長のみ」で入ります（同じ日・同じタイトルは飛ばします）。何度読み込んでも重複しません。
      </p>
      <label className={`block rounded-lg border-2 border-dashed p-6 text-center ${busy ? "opacity-50" : "cursor-pointer hover:border-blue-300"}`}>
        {busy ? "取り込み中..." : "JSONファイルを選ぶ"}
        <input type="file" accept=".json,application/json" hidden disabled={busy} onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      </label>
      {result && <pre className="whitespace-pre-wrap rounded bg-gray-50 p-2 text-xs">{result}</pre>}
    </div>
  );
}
