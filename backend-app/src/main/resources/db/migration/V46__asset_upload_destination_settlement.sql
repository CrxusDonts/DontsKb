-- 唯一目的地在PUT前确定；保留历史重复请求作为冲突审计，不删除对象或请求。
ALTER TABLE asset_upload_requests
 ADD COLUMN managed_key varchar(512),
 ADD COLUMN managed_state varchar(16) CHECK(managed_state IN ('pending','stored','expired','conflict')),
 ADD COLUMN temporary_area varchar(16) CHECK(temporary_area IN ('runs','snapshots')),
 ADD COLUMN temporary_deadline timestamptz,
 ADD COLUMN temporary_after timestamptz;

WITH ranked AS (
 SELECT r.owner_id,r.operation_id,r.prepared->>'objectKey' AS key,
   row_number() OVER(PARTITION BY r.prepared->>'objectKey' ORDER BY
     (EXISTS(SELECT 1 FROM assets a WHERE a.id=r.asset_id)
       OR EXISTS(SELECT 1 FROM asset_ephemeral_objects e WHERE e.id=r.asset_id)) DESC,
     r.created_at,r.asset_id) AS position,
   r.prepared->>'objectKey' ~ ('^agent/'||r.owner_id||'/conversations/[a-f0-9-]{36}/tasks/[a-f0-9-]{36}/(runs|snapshots)/[a-f0-9-]{36}/.+$') AS temporary
 FROM asset_upload_requests r WHERE r.prepared->>'objectKey' LIKE 'agent/%'
)
UPDATE asset_upload_requests r SET
 managed_key=CASE WHEN x.position=1 THEN x.key END,
 managed_state=CASE WHEN x.position<>1 THEN 'conflict'
   WHEN EXISTS(SELECT 1 FROM assets a WHERE a.id=r.asset_id) THEN 'stored'
   ELSE COALESCE((SELECT e.state FROM asset_ephemeral_objects e WHERE e.id=r.asset_id),'pending') END,
 temporary_area=CASE WHEN x.temporary THEN split_part(x.key,'/',7) END,
 temporary_deadline=CASE WHEN x.temporary THEN (r.prepared->>'createdAt')::timestamptz+interval '7 days' END,
 temporary_after=CASE WHEN x.temporary THEN (r.prepared->>'createdAt')::timestamptz+interval '7 days' END
FROM ranked x WHERE r.owner_id=x.owner_id AND r.operation_id=x.operation_id;

CREATE UNIQUE INDEX asset_upload_managed_destination ON asset_upload_requests(managed_key) WHERE managed_key IS NOT NULL;
CREATE INDEX asset_unsettled_run_uploads ON asset_upload_requests(temporary_after,asset_id)
 WHERE managed_state='pending' AND temporary_area='runs';
ALTER TABLE asset_ephemeral_objects ADD COLUMN cleanup_after timestamptz;
CREATE INDEX asset_run_cleanup_due ON asset_ephemeral_objects(
 (GREATEST(expires_at,COALESCE(cleanup_after,expires_at))),id)
 WHERE state='stored' AND split_part(object_key,'/',7)='runs';

-- 受控位置是内部纯值协议；保存稳定code而非Java枚举名称。
UPDATE asset_placements SET placement=jsonb_set(placement,'{area}',to_jsonb(lower(placement->>'area')))
 WHERE placement->>'area' IN ('INPUTS','RUNS','SNAPSHOTS','SOURCE','ENVIRONMENT','RESOURCES','OUTPUTS');
