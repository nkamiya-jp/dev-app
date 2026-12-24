// ガントチャート（全プロジェクトの進み）の計算。画面から使う。DBには触らない。
// 日付はすべて「日本時間の YYYY-MM-DD」の文字列で扱う（Date の時差で1日ずれるのを防ぐ）。

export interface GanttTask {
  id: string;
  title: string;
  description?: string | null;
  status: string; // todo | in_progress | waiting | done（task-status.ts）
  assignee: string | null;
  startDate: string | null;
  dueDate: string | null;
  createdAt: string;
  updatedAt?: string;
  developmentId: string | null;
}

export interface GanttMilestone {
  id: string;
  title: string;
  date: string;
  done: boolean;
}

export interface GanttProject {
  id: string;
  title: string;
  status: string; // active | paused | released | abandoned
  startDate: string | null;
  releasedDate: string | null;
  createdAt: string;
  milestones: GanttMilestone[];
}

export const DAY = 86400000;

// 日付欄は「UTCの0時」で保存されているのでそのまま切り出す。作成日時などの時刻つきは日本時間に直す
export function toYmd(v: string | null | undefined): string | null {
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  if (d.getTime() % DAY === 0) return d.toISOString().slice(0, 10);
  return new Date(d.getTime() + 9 * 3600000).toISOString().slice(0, 10);
}

export function todayYmd(now: Date = new Date()): string {
  return new Date(now.getTime() + 9 * 3600000).toISOString().slice(0, 10);
}

const ms = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`);
export const addDays = (ymd: string, n: number) => new Date(ms(ymd) + n * DAY).toISOString().slice(0, 10);
export const diffDays = (from: string, to: string) => Math.round((ms(to) - ms(from)) / DAY);
export const weekday = (ymd: string) => new Date(ms(ymd)).getUTCDay(); // 0=日
export const mondayOf = (ymd: string) => addDays(ymd, -((weekday(ymd) + 6) % 7));
export const md = (ymd: string | null) => (ymd ? `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}` : "");

// 担当は自由文。「A・B」のように2人入っていることがある
export function assigneeNames(assignee: string | null | undefined): string[] {
  return String(assignee || "")
    .split(/[・、,，/／]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// バーと一覧の色分け。「遅れ」は期限を過ぎて完了していないもの
export type TaskState = "late" | "in_progress" | "waiting" | "todo" | "done";

export const TASK_STATE: Record<TaskState, { label: string; bar: string; chip: string }> = {
  late: { label: "遅れ", bar: "#dc2626", chip: "bg-red-100 text-red-700" },
  in_progress: { label: "進行中", bar: "#2563eb", chip: "bg-blue-100 text-blue-700" },
  waiting: { label: "待ち", bar: "#d97706", chip: "bg-yellow-100 text-yellow-700" },
  todo: { label: "未着手", bar: "#94a3b8", chip: "bg-gray-100 text-gray-700" },
  done: { label: "完了", bar: "#86c5a0", chip: "bg-green-100 text-green-700" },
};

export function taskState(t: Pick<GanttTask, "status" | "dueDate">, today: string): TaskState {
  if (t.status === "done") return "done";
  const due = toYmd(t.dueDate);
  if (due && due < today) return "late";
  if (t.status === "in_progress" || t.status === "waiting") return t.status;
  return "todo";
}

// 今週（日曜まで）に期限が来る、まだ終わっていないもの。遅れは別に数える
export function isDueThisWeek(t: Pick<GanttTask, "status" | "dueDate">, today: string): boolean {
  const due = toYmd(t.dueDate);
  return t.status !== "done" && !!due && due >= today && due <= addDays(mondayOf(today), 6);
}

// バーの開始と終了。開始日が無ければ期限の1週間前から、期限が無ければバーを出さない（勝手な期限を見せない）
export function taskSpan(t: Pick<GanttTask, "startDate" | "dueDate">): { start: string; end: string } | null {
  const start = toYmd(t.startDate);
  const due = toYmd(t.dueDate);
  if (!due) return null;
  if (!start) return { start: addDays(due, -6), end: due };
  return start <= due ? { start, end: due } : { start: due, end: due };
}

export type Focus = "all" | "late" | "week" | "unassigned";
export const EVERYONE = "";

export function matches(t: GanttTask, today: string, focus: Focus, person: string): boolean {
  if (person !== EVERYONE && !assigneeNames(t.assignee).includes(person)) return false;
  if (focus === "late") return taskState(t, today) === "late";
  if (focus === "week") return isDueThisWeek(t, today);
  if (focus === "unassigned") return t.status !== "done" && assigneeNames(t.assignee).length === 0;
  return true;
}

export function counts(tasks: GanttTask[], today: string) {
  let late = 0, week = 0, unassigned = 0;
  for (const t of tasks) {
    if (matches(t, today, "late", EVERYONE)) late++;
    if (matches(t, today, "week", EVERYONE)) week++;
    if (matches(t, today, "unassigned", EVERYONE)) unassigned++;
  }
  return { late, week, unassigned };
}

// 並び：期限が早い順。期限なしは最後、完了は一番下
export function compareTasks(a: GanttTask, b: GanttTask): number {
  const done = Number(a.status === "done") - Number(b.status === "done");
  if (done) return done;
  const ad = toYmd(a.dueDate) ?? "9999-12-31";
  const bd = toYmd(b.dueDate) ?? "9999-12-31";
  if (ad !== bd) return ad < bd ? -1 : 1;
  const as = toYmd(a.startDate) ?? ad;
  const bs = toYmd(b.startDate) ?? bd;
  if (as !== bs) return as < bs ? -1 : 1;
  return a.title.localeCompare(b.title, "ja");
}

export interface ProjectRow {
  project: GanttProject;
  tasks: GanttTask[]; // 絞り込み後に出すもの
  far: GanttTask[]; // まだ先のもの（はじめは畳んでおく）。絞り込み中は畳まず tasks に入れる
  total: number;
  done: number;
  late: number;
  span: { start: string; end: string } | null;
}

// 始まるのが5週間より先のもの。全プロジェクトを1画面で見渡せるよう、はじめは畳む
export const FAR_DAYS = 35;
export function isFar(t: Pick<GanttTask, "status" | "startDate" | "dueDate">, today: string): boolean {
  const s = taskSpan(t);
  return t.status !== "done" && !!s && s.start > addDays(today, FAR_DAYS);
}

// 表示する行を作る。進行中と一時停止のプロジェクトだけ。遅れがあるもの → 次の期限が近いもの → やること未登録 の順
export function buildRows(
  projects: GanttProject[],
  tasks: GanttTask[],
  opt: { today: string; focus: Focus; person: string; showDone: boolean }
): ProjectRow[] {
  const narrowed = opt.focus !== "all" || opt.person !== EVERYONE;
  const rows: (ProjectRow & { next: string })[] = [];
  for (const project of projects) {
    if (project.status !== "active" && project.status !== "paused") continue;
    const own = tasks.filter((t) => t.developmentId === project.id);
    const open = own.filter((t) => t.status !== "done");
    const shown = own
      .filter((t) => (opt.showDone || t.status !== "done") && matches(t, opt.today, opt.focus, opt.person))
      .sort(compareTasks);
    if (narrowed && shown.length === 0) continue;
    const spans = open.map(taskSpan).filter((s): s is { start: string; end: string } => !!s);
    rows.push({
      project,
      tasks: narrowed ? shown : shown.filter((t) => !isFar(t, opt.today)),
      far: narrowed ? [] : shown.filter((t) => isFar(t, opt.today)),
      total: own.length,
      done: own.length - open.length,
      late: own.filter((t) => taskState(t, opt.today) === "late").length,
      span: spans.length
        ? {
            start: spans.reduce((m, s) => (s.start < m ? s.start : m), spans[0].start),
            end: spans.reduce((m, s) => (s.end > m ? s.end : m), spans[0].end),
          }
        : null,
      next: open.map((t) => toYmd(t.dueDate)).filter((d): d is string => !!d).sort()[0] ?? "9999-12-31",
    });
  }
  return rows.sort(
    (a, b) =>
      Number(b.late > 0) - Number(a.late > 0) ||
      (a.next < b.next ? -1 : a.next > b.next ? 1 : 0) ||
      a.project.title.localeCompare(b.project.title, "ja")
  );
}

// 横軸の範囲。今日を必ず含め、終わったものでは過去へ伸ばさない（開いたら半年前、を防ぐ）
export function chartRange(rows: ProjectRow[], today: string, minDays: number): { start: string; days: number } {
  let start = addDays(today, -7);
  let end = addDays(today, minDays);
  const floor = addDays(today, -60);
  for (const r of rows) {
    for (const t of [...r.tasks, ...r.far]) {
      const s = taskSpan(t);
      if (!s) continue;
      if (t.status !== "done" && s.start < start) start = s.start;
      if (s.end > end) end = s.end;
    }
    for (const m of r.project.milestones) {
      const d = toYmd(m.date);
      if (d && !m.done && d > end) end = d;
    }
  }
  if (start < floor) start = floor;
  start = mondayOf(start);
  return { start, days: diffDays(start, end) + 8 };
}

// 月の見出し
export function monthHeaders(start: string, days: number): { key: string; label: string; from: number; span: number }[] {
  const out: { key: string; label: string; from: number; span: number }[] = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(start, i);
    const key = d.slice(0, 7);
    const last = out[out.length - 1];
    if (last?.key === key) last.span++;
    else out.push({ key, label: `${Number(key.slice(5))}月`, from: i, span: 1 });
  }
  return out;
}

// バーをつまんだときの新しい日付（move=移動 / start=開始だけ / end=期限だけ）
export function shiftSpan(
  span: { start: string; end: string },
  mode: "move" | "start" | "end",
  moved: number
): { start: string; end: string } {
  if (mode === "move") return { start: addDays(span.start, moved), end: addDays(span.end, moved) };
  if (mode === "start") {
    const s = addDays(span.start, moved);
    return { start: s > span.end ? span.end : s, end: span.end };
  }
  const e = addDays(span.end, moved);
  return { start: span.start, end: e < span.start ? span.start : e };
}

// スマホの一覧：遅れ → 今週 → 来週から → 期限なし → 完了 → まだ先（畳んでおく）
export function phoneGroups(rows: ProjectRow[], today: string) {
  const groups = [
    { key: "late", label: "遅れ", items: [] as { task: GanttTask; project: GanttProject }[] },
    { key: "week", label: "今週", items: [] as { task: GanttTask; project: GanttProject }[] },
    { key: "later", label: "来週から", items: [] as { task: GanttTask; project: GanttProject }[] },
    { key: "nodue", label: "期限なし", items: [] as { task: GanttTask; project: GanttProject }[] },
    { key: "done", label: "完了", items: [] as { task: GanttTask; project: GanttProject }[] },
    { key: "far", label: "まだ先", items: [] as { task: GanttTask; project: GanttProject }[] },
  ];
  for (const r of rows) {
    for (const task of r.tasks) {
      const st = taskState(task, today);
      const i = st === "done" ? 4 : st === "late" ? 0 : isDueThisWeek(task, today) ? 1 : toYmd(task.dueDate) ? 2 : 3;
      groups[i].items.push({ task, project: r.project });
    }
    for (const task of r.far) groups[5].items.push({ task, project: r.project });
  }
  for (const g of groups) g.items.sort((a, b) => compareTasks(a.task, b.task));
  return groups.filter((g) => g.items.length > 0);
}
