// ⚠️ 수정금지(승인필요) 2026-12-15 사장님 결정 = 밖으로 나가는 앱 링크 = 열릴 때마다 어떤 화면인지 1줄 (정본 C-1 링크 열림 기록)
import type { Express } from "express";
import * as schema from "../shared/schema";
import type { OpenDb } from "./db-types";

const SCREEN = /^[A-Za-z0-9=&_-]{1,128}$/;

export function registerLinkOpenRoutes(app: Express, openDb: OpenDb): void {
  app.post("/api/link-open", async (req, res) => {
    const screen = String((req.body || {}).screen ?? "");
    if (!SCREEN.test(screen)) return res.status(400).json({ ok: false });
    const { db, close } = openDb();
    try {
      await db.insert(schema.linkOpens).values({ screen });
      res.json({ ok: true });
    } catch (e) {
      console.error("[link-open] 저장 실패:", (e as Error)?.message || e);
      res.status(500).json({ ok: false });
    } finally {
      close();
    }
  });
}
