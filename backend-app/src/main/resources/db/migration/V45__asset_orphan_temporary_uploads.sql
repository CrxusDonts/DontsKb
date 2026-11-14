-- 上传先固定原操作；补偿PUT后、临时账本提交前的崩溃窗口，仅索引本功能临时目的地。
CREATE INDEX asset_orphan_temporary_uploads ON asset_upload_requests(created_at,asset_id)
 WHERE prepared->>'objectKey' LIKE 'agent/%/conversations/%/tasks/%/runs/%'
    OR prepared->>'objectKey' LIKE 'agent/%/conversations/%/tasks/%/snapshots/%';
