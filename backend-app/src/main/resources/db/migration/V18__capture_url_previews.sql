CREATE TABLE capture_url_previews (
 capture_id varchar(36) NOT NULL,
 owner_id varchar(36) NOT NULL,
 status varchar(16) NOT NULL CHECK(status IN ('pending','ready','unavailable')),
 metadata jsonb,
 error_code varchar(40),
 checked_at timestamptz,
 queued_at timestamptz NOT NULL,
 lease_id varchar(36),
 lease_until timestamptz,
 PRIMARY KEY(capture_id,owner_id),
 FOREIGN KEY(capture_id,owner_id) REFERENCES captures(id,owner_id),
 CHECK((lease_id IS NULL)=(lease_until IS NULL)),
 CHECK(metadata IS NULL OR jsonb_typeof(metadata)='object'),
 CHECK((status='pending' AND checked_at IS NULL AND metadata IS NULL AND error_code IS NULL)
 OR (status='ready' AND checked_at IS NOT NULL AND metadata IS NOT NULL AND error_code IS NULL)
 OR (status='unavailable' AND checked_at IS NOT NULL AND metadata IS NULL AND error_code IS NOT NULL))
);
CREATE INDEX capture_previews_pending_idx ON capture_url_previews(queued_at,capture_id) WHERE status='pending';
INSERT INTO capture_url_previews(capture_id,owner_id,status,queued_at)
 SELECT id,owner_id,'pending',created_at FROM captures WHERE source_url IS NOT NULL AND trashed_at IS NULL;
COMMENT ON TABLE capture_url_previews IS '非AI网页声明元数据；独立状态和租约不改变卡片原文/修订，不保存HTML或图片';
