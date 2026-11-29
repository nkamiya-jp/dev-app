// 経営ボードの「予定」は会社カレンダー（CompanyEvent）に「社長のみ」で入れる。サーバー側専用
import { isYmd, textOrNull } from "@/lib/roadmap/portal";

// アーティファクト形式 {title, kind, start, end, place, note, approx} も、会社カレンダー形式 {title, category, startDate, endDate, detail} も受ける
export function eventFromBoard(b: Record<string, unknown>) {
  const startDate = String(b.startDate ?? b.start ?? "");
  const endRaw = textOrNull(b.endDate ?? b.end);
  const title = String(b.title ?? "").trim();
  if (!isYmd(startDate)) return { error: "開始日（YYYY-MM-DD）がありません。" };
  if (endRaw && (!isYmd(endRaw) || endRaw < startDate)) return { error: "終了日は開始日以降にしてください。" };
  if (!title) return { error: "タイトルがありません。" };
  const detail =
    textOrNull(b.detail) ??
    textOrNull(
      [b.approx ? "（日付は目安）" : "", textOrNull(b.place) ? `場所：${String(b.place).trim()}` : "", textOrNull(b.note) ?? ""]
        .filter(Boolean)
        .join("\n"),
    );
  const visibility = b.visibility === "全員" ? "全員" : "社長のみ";
  return {
    data: {
      startDate,
      endDate: endRaw && endRaw !== startDate ? endRaw : null,
      title,
      category: textOrNull(b.category ?? b.kind),
      detail,
      visibility,
    },
  };
}
