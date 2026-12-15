// ⚠️ 수정금지(승인필요) 2026-12-15 사장님 결정 = 밖으로 나가는 앱 링크 = 열릴 때마다 어떤 화면인지 1줄 (정본 C-1 링크 열림 기록)
import { sql } from "drizzle-orm";
import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const linkOpens = pgTable("link_opens", {
  id: serial("id").primaryKey(),
  screen: text("screen").notNull(),
  openedAt: timestamp("opened_at", { withTimezone: true })
    .default(sql`now()`)
    .notNull(),
});
