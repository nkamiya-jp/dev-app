"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TASK_STATUSES } from "@/lib/task-status";
import { cn } from "@/lib/utils";
import {
  EVERYONE,
  TASK_STATE,
  addDays,
  assigneeNames,
  buildRows,
  chartRange,
  counts,
  diffDays,
  isDueThisWeek,
  md,
  monthHeaders,
  phoneGroups,
  shiftSpan,
  taskSpan,
  taskState,
  toYmd,
  todayYmd,
  weekday,
  type Focus,
  type GanttMilestone,
  type GanttProject,
  type GanttTask,
  type ProjectRow,
} from "@/lib/gantt";

interface Member { id: string; name: string; type: string }

type Scale = "month" | "day";
const CELL: Record<Scale, number> = { month: 6, day: 28 }; // 1日の幅(px)
const LEFT = 340; // 左の列の幅(px)
const COLLAPSE_KEY = "gantt-collapsed-projects";

type Drag =
  | { kind: "task"; id: string; mode: "move" | "start" | "end"; x: number; span: { start: string; end: string } }
  | { kind: "milestone"; id: string; mode: "move"; x: number; span: { start: string; end: string } };

// 編集画面で開いているもの。id が無ければ新しいやること
type EditTask = Partial<GanttTask> & { developmentId: string | null };

async function send(url: string, method: string, body?: unknown): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method,
      ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    if (res.ok) return true;
  } catch {}
  alert("保存できませんでした。もう一度お試しください。");
  return false;
}

function Assignee({ name }: { name: string | null }) {
  return assigneeNames(name).length ? (
    <span className="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-700">{name}</span>
  ) : (
    <span className="shrink-0 rounded border border-dashed border-red-400 px-1.5 py-0.5 text-[11px] text-red-600">担当 未定</span>
  );
}

export default function GanttPage() {
  const [projects, setProjects] = useState<GanttProject[] | null>(null);
  const [tasks, setTasks] = useState<GanttTask[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [me, setMe] = useState("");
  const [error, setError] = useState("");

  const [focus, setFocus] = useState<Focus>("all");
  const [person, setPerson] = useState(EVERYONE);
  const [showDone, setShowDone] = useState(false);
  const [scale, setScale] = useState<Scale>("month");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [farOpen, setFarOpen] = useState<Set<string>>(new Set()); // 「まだ先」を開いているプロジェクト

  const [editTask, setEditTask] = useState<EditTask | null>(null);
  const [editMs, setEditMs] = useState<GanttMilestone | null>(null);
  const [saving, setSaving] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [moved, setMoved] = useState(0);

  const scroller = useRef<HTMLDivElement>(null);
  const today = todayYmd();
  const cell = CELL[scale];

  const load = useCallback(async () => {
    try {
      const [p, t] = await Promise.all([fetch("/api/developments"), fetch("/api/tasks")]);
      if (!p.ok || !t.ok) throw new Error();
      const [pj, tj] = await Promise.all([p.json(), t.json()]);
      setProjects(pj);
      setTasks(tj);
      setError("");
    } catch {
      setError("読み込めませんでした。画面を開き直してください。");
    }
  }, []);

  useEffect(() => {
    load();
    fetch("/api/members?type=staff").then((r) => (r.ok ? r.json() : [])).then(setMembers).catch(() => {});
    fetch("/api/roadmap/me").then((r) => (r.ok ? r.json() : null)).then((v) => v?.name && setMe(v.name)).catch(() => {});
    try {
      const raw = localStorage.getItem(COLLAPSE_KEY);
      if (raw) setCollapsed(new Set(JSON.parse(raw)));
    } catch {}
  }, [load]);

  function toggle(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...next]));
      } catch {}
      return next;
    });
  }

  // 出しているプロジェクトのタスクだけを数える（案件のタスクなどは混ぜない）
  const projectTasks = useMemo(() => {
    const ids = new Set((projects ?? []).filter((p) => p.status === "active" || p.status === "paused").map((p) => p.id));
    return tasks.filter((t) => t.developmentId && ids.has(t.developmentId));
  }, [projects, tasks]);
  const n = useMemo(() => counts(projectTasks, today), [projectTasks, today]);
  const rows = useMemo(
    () => buildRows(projects ?? [], projectTasks, { today, focus, person, showDone }),
    [projects, projectTasks, today, focus, person, showDone]
  );
  const range = useMemo(() => chartRange(rows, today, scale === "month" ? 120 : 28), [rows, today, scale]);
  const months = useMemo(() => monthHeaders(range.start, range.days), [range]);
  const width = range.days * cell;
  const x = (ymd: string) => diffDays(range.start, ymd) * cell;

  // 担当の選択肢：スタッフ＋すでに担当に入っている外部の人
  const people = useMemo(() => {
    const names = new Set(members.map((m) => m.name));
    projectTasks.forEach((t) => assigneeNames(t.assignee).forEach((a) => names.add(a)));
    if (me) names.delete(me);
    return [...names];
  }, [members, projectTasks, me]);

  // 開いたとき・拡大したときは、今日が左寄りに見える位置へ
  const ready = projects !== null;
  useEffect(() => {
    if (ready && scroller.current) scroller.current.scrollLeft = Math.max(diffDays(range.start, today) * cell - 60, 0);
    // 範囲が変わるたびに動かすと操作の邪魔になるので、表示の切替時だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, scale]);

  // ドラッグ（PC）。動かさずに離したらクリックとして編集を開く
  useEffect(() => {
    if (!drag) return;
    let d = 0;
    const onMove = (e: MouseEvent) => {
      d = Math.round((e.clientX - drag.x) / cell);
      setMoved(d);
    };
    const onUp = async () => {
      setDrag(null);
      setMoved(0);
      if (d === 0) {
        if (drag.kind === "task") setEditTask(tasks.find((t) => t.id === drag.id) ?? null);
        else setEditMs((projects ?? []).flatMap((p) => p.milestones).find((m) => m.id === drag.id) ?? null);
        return;
      }
      const s = shiftSpan(drag.span, drag.mode, d);
      const ok =
        drag.kind === "task"
          ? await send("/api/tasks", "PUT", { id: drag.id, startDate: s.start, dueDate: s.end })
          : await send("/api/milestones", "PUT", { id: drag.id, date: s.start });
      if (ok) load();
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [drag, cell, tasks, projects, load]);

  async function saveTask(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editTask) return;
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim() || null;
    const startDate = text("startDate");
    const dueDate = text("dueDate");
    if (startDate && dueDate && startDate > dueDate) {
      alert("期限は開始日以降にしてください。");
      return;
    }
    const body = {
      title: text("title"),
      status: text("status") ?? "todo",
      assignee: text("assignee"),
      description: text("description"),
      startDate,
      dueDate,
    };
    setSaving(true);
    const ok = editTask.id
      ? await send("/api/tasks", "PUT", { id: editTask.id, ...body })
      : await send("/api/tasks", "POST", { ...body, developmentId: text("developmentId"), completed: body.status === "done" });
    setSaving(false);
    if (!ok) return;
    setEditTask(null);
    load();
  }

  async function removeTask() {
    if (!editTask?.id || !confirm(`「${editTask.title}」を削除しますか？`)) return;
    if (!(await send(`/api/tasks?id=${editTask.id}`, "DELETE"))) return;
    setEditTask(null);
    load();
  }

  async function saveMilestone(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editMs) return;
    const f = new FormData(e.currentTarget);
    setSaving(true);
    const ok = await send("/api/milestones", "PUT", {
      id: editMs.id,
      title: f.get("title"),
      date: f.get("date"),
      done: f.get("done") === "on",
    });
    setSaving(false);
    if (!ok) return;
    setEditMs(null);
    load();
  }

  async function removeMilestone() {
    if (!editMs || !confirm(`「${editMs.title}」を削除しますか？`)) return;
    if (!(await send(`/api/milestones?id=${editMs.id}`, "DELETE"))) return;
    setEditMs(null);
    load();
  }

  if (error && !projects) return <div className="p-6 text-gray-500">{error}</div>;
  if (!projects) return <div className="p-6 text-gray-400">読み込み中...</div>;

  const focusButtons: { key: Focus; label: string; count: number; on: string }[] = [
    { key: "late", label: "遅れ", count: n.late, on: "border-red-600 bg-red-600 text-white" },
    { key: "week", label: "今週まで", count: n.week, on: "border-blue-600 bg-blue-600 text-white" },
    { key: "unassigned", label: "担当 未定", count: n.unassigned, on: "border-gray-800 bg-gray-800 text-white" },
  ];
  const openProjects = projects.filter((p) => p.status === "active" || p.status === "paused");
  const newTask = (developmentId: string | null) => setEditTask({ developmentId, status: "todo", assignee: null });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-2xl font-bold">ガントチャート</h2>
        <Button size="sm" onClick={() => newTask(openProjects[0]?.id ?? null)} disabled={!openProjects.length}>
          <Plus className="mr-1 size-4" /> やることを追加
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {focusButtons.map((b) => (
          <button
            key={b.key}
            onClick={() => setFocus(focus === b.key ? "all" : b.key)}
            aria-pressed={focus === b.key}
            className={cn(
              "rounded-md border bg-white px-3 py-1.5 text-sm",
              focus === b.key ? b.on : b.key === "late" && b.count > 0 ? "border-red-300 text-red-700" : "text-gray-700"
            )}
          >
            {b.label} <b className="ml-1">{b.count}</b>
          </button>
        ))}
        <select
          value={person}
          onChange={(e) => setPerson(e.target.value)}
          aria-label="担当で絞り込む"
          className="rounded-md border bg-white px-2 py-1.5 text-sm"
        >
          <option value={EVERYONE}>全員</option>
          {me && <option value={me}>自分（{me}）</option>}
          {people.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <label className="flex items-center gap-1 text-sm text-gray-600">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
          完了も表示
        </label>
        <div className="ml-auto hidden overflow-hidden rounded-md border md:inline-flex">
          {(["month", "day"] as const).map((s) => (
            <button
              key={s}
              onClick={() => setScale(s)}
              className={cn("px-3 py-1.5 text-sm", scale === s ? "bg-primary text-primary-foreground" : "bg-white text-gray-600")}
            >
              {s === "month" ? "半年" : "日ごと"}
            </button>
          ))}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-xl border bg-white py-10 text-center text-sm text-gray-500">
          {openProjects.length === 0 ? (
            <>進行中のプロジェクトがありません。<Link href="/development" className="text-blue-600 hover:underline">プロジェクトを追加</Link></>
          ) : (
            "あてはまるやることはありません"
          )}
        </div>
      ) : (
        <>
          <PhoneList rows={rows} today={today} onOpen={setEditTask} onAdd={newTask} />

          <div ref={scroller} className="hidden max-h-[calc(100vh-170px)] overflow-auto rounded-xl border bg-white shadow-sm md:block">
            <div className="relative" style={{ width: LEFT + width }}>
              {/* 見出し（月・日） */}
              <div className="sticky top-0 z-30 flex border-b bg-gray-50">
                <div className="sticky left-0 z-10 flex shrink-0 items-center border-r bg-gray-50 px-3 text-xs text-gray-500" style={{ width: LEFT }}>
                  プロジェクト／やること・担当
                </div>
                <div className="relative" style={{ width, height: scale === "day" ? 48 : 32 }}>
                  {months.map((m) => (
                    <div key={m.key} className="absolute top-0 h-full border-l px-1.5 pt-1.5 text-xs font-medium text-gray-600" style={{ left: m.from * cell, width: m.span * cell }}>
                      {m.span * cell > 28 && m.label}
                    </div>
                  ))}
                  {scale === "day" &&
                    Array.from({ length: range.days }, (_, i) => {
                      const d = addDays(range.start, i);
                      const off = weekday(d) === 0 || weekday(d) === 6;
                      return (
                        <div key={d} className={cn("absolute bottom-0 text-center text-[11px]", d === today ? "font-bold text-red-600" : off ? "text-gray-400" : "text-gray-600")} style={{ left: i * cell, width: cell }}>
                          {Number(d.slice(8))}
                        </div>
                      );
                    })}
                  <span className="absolute bottom-0 -translate-x-1/2 rounded-t bg-red-600 px-1 text-[10px] text-white" style={{ left: x(today) + cell / 2 }}>今日</span>
                </div>
              </div>

              {/* 背景の線（月の区切り・今日） */}
              <div className="pointer-events-none absolute inset-y-0" style={{ left: LEFT, width }}>
                {months.map((m) => <div key={m.key} className="absolute inset-y-0 border-l border-gray-200" style={{ left: m.from * cell }} />)}
                <div className="absolute inset-y-0 z-10 w-px bg-red-500" style={{ left: x(today) + cell / 2 }} />
              </div>

              {rows.map((r) => {
                const open = !collapsed.has(r.project.id);
                return (
                  <div key={r.project.id}>
                    <div className="flex h-10 border-b bg-gray-50/80">
                      <div className="sticky left-0 z-20 flex shrink-0 items-center gap-1.5 border-r bg-gray-50 px-2" style={{ width: LEFT }}>
                        <button onClick={() => toggle(r.project.id)} aria-label={open ? "閉じる" : "開く"} className="rounded p-0.5 text-gray-500 hover:bg-gray-200">
                          {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                        </button>
                        <Link href={`/development/${r.project.id}`} className="min-w-0 truncate text-sm font-bold hover:underline">{r.project.title}</Link>
                        {r.project.status === "paused" && <span className="shrink-0 text-[11px] text-yellow-700">一時停止</span>}
                        <span className="ml-auto flex shrink-0 items-center gap-1.5 text-[11px] text-gray-500">
                          {r.late > 0 && <span className="rounded bg-red-600 px-1.5 py-0.5 font-medium text-white">遅れ {r.late}</span>}
                          {r.total > 0 ? `${r.done}/${r.total} 完了` : "やることが未登録"}
                          <button onClick={() => newTask(r.project.id)} aria-label={`${r.project.title}にやることを追加`} className="rounded p-0.5 text-gray-500 hover:bg-gray-200">
                            <Plus className="size-4" />
                          </button>
                        </span>
                      </div>
                      <div className="relative" style={{ width }}>
                        {r.span && (
                          <div className="absolute top-[17px] h-1.5 rounded-full bg-gray-300" style={{ left: Math.max(x(r.span.start), 0), width: Math.max(x(r.span.end) + cell - Math.max(x(r.span.start), 0), cell) }} />
                        )}
                        {r.project.milestones.map((m) => {
                          const date = toYmd(m.date);
                          if (!date || x(date) < 0) return null;
                          const shift = drag?.kind === "milestone" && drag.id === m.id ? moved : 0;
                          return (
                            <button
                              key={m.id}
                              className="absolute top-2 z-10 flex items-center gap-1 whitespace-nowrap text-[11px] font-medium"
                              style={{ left: x(date) + shift * cell + cell / 2 - 6 }}
                              title={`${m.title}（${md(date)}）`}
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setDrag({ kind: "milestone", id: m.id, mode: "move", x: e.clientX, span: { start: date, end: date } });
                              }}
                            >
                              <span className={cn("m-1 size-2.5 rotate-45", m.done ? "bg-green-600" : "bg-amber-500")} />
                              {md(date)} {m.title}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {open &&
                      (farOpen.has(r.project.id) ? [...r.tasks, ...r.far] : r.tasks).map((t) => {
                        const st = taskState(t, today);
                        const base = taskSpan(t);
                        const dragging = drag?.kind === "task" && drag.id === t.id ? drag : null;
                        const span = base && dragging ? shiftSpan(dragging.span, dragging.mode, moved) : base;
                        const grab = (mode: "move" | "start" | "end") => (e: React.MouseEvent) => {
                          if (!base) return;
                          e.preventDefault();
                          e.stopPropagation();
                          setDrag({ kind: "task", id: t.id, mode, x: e.clientX, span: base });
                        };
                        const left = span ? Math.max(x(span.start), 0) : 0;
                        return (
                          <div key={t.id} className="flex h-9 border-b hover:bg-blue-50/40">
                            <button onClick={() => setEditTask(t)} className="sticky left-0 z-20 flex shrink-0 items-center gap-2 border-r bg-white pl-8 pr-2 text-left text-sm" style={{ width: LEFT }} title={t.title}>
                              <span className={cn("min-w-0 flex-1 truncate", st === "done" && "text-gray-400 line-through")}>{t.title}</span>
                              <Assignee name={t.assignee} />
                            </button>
                            <div className="relative" style={{ width }}>
                              {span && x(span.end) >= 0 ? (
                                <>
                                  <div
                                    onMouseDown={grab("move")}
                                    title={`${t.title}｜${TASK_STATE[st].label}｜${md(span.start)}〜${md(span.end)}`}
                                    className={cn("group absolute top-2 h-5 cursor-grab rounded", dragging && "ring-2 ring-blue-400")}
                                    style={{ left, width: Math.max(x(span.end) + cell - left, 6), backgroundColor: TASK_STATE[st].bar }}
                                  >
                                    <span onMouseDown={grab("start")} className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize rounded-l bg-white/60 opacity-0 group-hover:opacity-100" />
                                    <span onMouseDown={grab("end")} className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize rounded-r bg-white/60 opacity-0 group-hover:opacity-100" />
                                  </div>
                                  <span className={cn("pointer-events-none absolute top-2 whitespace-nowrap pl-1.5 text-[11px] leading-5", st === "late" ? "font-medium text-red-600" : "text-gray-600")} style={{ left: x(span.end) + cell }}>
                                    {st === "late" ? `${md(span.end)} 期限・遅れ` : `〜${md(span.end)}`}
                                  </span>
                                </>
                              ) : (
                                !span && <span className="absolute top-2 text-[11px] leading-5 text-gray-400" style={{ left: x(today) + cell + 4 }}>期限なし</span>
                              )}
                            </div>
                          </div>
                        );
                      })}

                    {open && r.far.length > 0 && (
                      <div className="flex h-8 border-b">
                        <button
                          onClick={() => setFarOpen((prev) => {
                            const next = new Set(prev);
                            if (next.has(r.project.id)) next.delete(r.project.id);
                            else next.add(r.project.id);
                            return next;
                          })}
                          className="sticky left-0 z-20 shrink-0 border-r bg-white pl-8 text-left text-xs text-blue-600 hover:underline"
                          style={{ width: LEFT }}
                        >
                          {farOpen.has(r.project.id) ? "まだ先のものを閉じる" : `まだ先の${r.far.length}件を見る`}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="hidden flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500 md:flex">
            {(["late", "in_progress", "waiting", "todo", "done"] as const).map((k) => (
              <span key={k} className="flex items-center gap-1"><span className="h-2.5 w-4 rounded-sm" style={{ backgroundColor: TASK_STATE[k].bar }} />{TASK_STATE[k].label}</span>
            ))}
            <span>押すと編集、バーを引っぱると日付が変わります。</span>
          </div>
        </>
      )}

      {/* やることの追加・編集 */}
      <Dialog open={!!editTask} onOpenChange={(o) => !o && setEditTask(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editTask?.id ? "やること" : "やることを追加"}</DialogTitle>
          </DialogHeader>
          {editTask && (
            <form key={editTask.id ?? "new"} onSubmit={saveTask} className="space-y-3">
              {editTask.id ? (
                <p className="text-xs text-gray-500">{projects.find((p) => p.id === editTask.developmentId)?.title}</p>
              ) : (
                <div>
                  <label className="text-xs text-gray-500">プロジェクト *</label>
                  <select name="developmentId" required defaultValue={editTask.developmentId ?? ""} className="w-full rounded-md border px-3 py-2 text-sm">
                    {openProjects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label className="text-xs text-gray-500">やること *</label>
                <Input name="title" required defaultValue={editTask.title ?? ""} />
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {TASK_STATUSES.map((s) => (
                  <label key={s.id} className="cursor-pointer rounded-md border py-2 text-center text-xs has-[:checked]:border-gray-900 has-[:checked]:bg-gray-900 has-[:checked]:text-white">
                    <input type="radio" name="status" value={s.id} defaultChecked={(editTask.status ?? "todo") === s.id} className="sr-only" />
                    {s.label}
                  </label>
                ))}
              </div>
              <div>
                <label className="text-xs text-gray-500">担当（2人のときは「・」でつなぐ）</label>
                <Input name="assignee" list="gantt-people" defaultValue={editTask.assignee ?? ""} placeholder="未定" />
                <datalist id="gantt-people">
                  {[me, ...people].filter(Boolean).map((p) => <option key={p} value={p} />)}
                </datalist>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-gray-500">開始</label>
                  <Input name="startDate" type="date" defaultValue={toYmd(editTask.startDate) ?? ""} />
                </div>
                <div>
                  <label className="text-xs text-gray-500">期限</label>
                  <Input name="dueDate" type="date" defaultValue={toYmd(editTask.dueDate) ?? ""} />
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-500">メモ（止まっている理由・待っていること）</label>
                <textarea name="description" rows={2} defaultValue={editTask.description ?? ""} className="w-full resize-y rounded-md border px-3 py-2 text-sm" />
              </div>
              <div className="flex gap-2">
                <Button type="submit" className="flex-1" disabled={saving}>{saving ? "保存中..." : "保存"}</Button>
                {editTask.id && (
                  <Button type="button" variant="outline" onClick={removeTask} className="text-red-600" aria-label="削除"><Trash2 className="size-4" /></Button>
                )}
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* 節目（◆）の編集 */}
      <Dialog open={!!editMs} onOpenChange={(o) => !o && setEditMs(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>節目</DialogTitle>
          </DialogHeader>
          {editMs && (
            <form key={editMs.id} onSubmit={saveMilestone} className="space-y-3">
              <div>
                <label className="text-xs text-gray-500">名称 *</label>
                <Input name="title" required defaultValue={editMs.title} />
              </div>
              <div>
                <label className="text-xs text-gray-500">日付 *</label>
                <Input name="date" type="date" required defaultValue={toYmd(editMs.date) ?? ""} />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="done" defaultChecked={editMs.done} />
                達成済み
              </label>
              <div className="flex gap-2">
                <Button type="submit" className="flex-1" disabled={saving}>{saving ? "保存中..." : "保存"}</Button>
                <Button type="button" variant="outline" onClick={removeMilestone} className="text-red-600" aria-label="削除"><Trash2 className="size-4" /></Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// スマホ：横長の表は見づらいので、急ぐ順の一覧で出す
function PhoneList({ rows, today, onOpen, onAdd }: {
  rows: ProjectRow[];
  today: string;
  onOpen: (t: GanttTask) => void;
  onAdd: (projectId: string) => void;
}) {
  const groups = phoneGroups(rows, today);
  const empty = rows.filter((r) => r.total === 0);
  const [far, setFar] = useState(false);
  return (
    <div className="space-y-4 md:hidden">
      {groups.map((g) => (
        <section key={g.key}>
          <h3 className={cn("mb-1 flex items-center justify-between text-sm font-bold", g.key === "late" && "text-red-600")}>
            {g.label} {g.items.length}
            {g.key === "far" && (
              <button onClick={() => setFar(!far)} className="px-2 py-1 text-xs font-normal text-blue-600">{far ? "閉じる" : "見る"}</button>
            )}
          </h3>
          <div className={cn("divide-y rounded-xl border bg-white", g.key === "far" && !far && "hidden")}>
            {g.items.map(({ task, project }) => {
              const st = taskState(task, today);
              const due = toYmd(task.dueDate);
              return (
                <button key={task.id} onClick={() => onOpen(task)} className="block w-full px-3 py-2.5 text-left">
                  <span className="flex items-start gap-2">
                    <span className={cn("min-w-0 flex-1 text-sm font-medium", st === "done" && "text-gray-400 line-through")}>{task.title}</span>
                    <span className={cn("shrink-0 text-xs", st === "late" ? "font-bold text-red-600" : isDueThisWeek(task, today) ? "font-bold" : "text-gray-500")}>
                      {due ? `${md(due)}まで` : ""}
                    </span>
                  </span>
                  <span className="mt-1 flex items-center gap-1.5">
                    <Assignee name={task.assignee} />
                    <span className={cn("shrink-0 rounded px-1.5 py-0.5 text-[11px]", TASK_STATE[st].chip)}>{TASK_STATE[st].label}</span>
                    <span className="min-w-0 truncate text-[11px] text-gray-500">{project.title}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
      {empty.length > 0 && (
        <section>
          <h3 className="mb-1 text-sm font-bold">やることが未登録のプロジェクト</h3>
          <div className="divide-y rounded-xl border bg-white">
            {empty.map((r) => (
              <button key={r.project.id} onClick={() => onAdd(r.project.id)} className="flex w-full items-center justify-between px-3 py-2.5 text-left text-sm">
                {r.project.title}
                <span className="text-xs text-blue-600">追加する</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
