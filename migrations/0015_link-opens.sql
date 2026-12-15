-- 2026-12-15 사장님 결정 = 밖으로 나가는 앱 링크 = 열릴 때마다 어떤 화면인지 1줄 (정본 C-1 링크 열림 기록)
CREATE TABLE IF NOT EXISTS link_opens (
  id serial PRIMARY KEY,
  screen text NOT NULL,
  opened_at timestamptz NOT NULL DEFAULT now()
);
