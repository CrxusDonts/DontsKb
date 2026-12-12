-- 未发布的运行文件和检查点共用同一轮询队列。已结算的上传不进入索引。
CREATE INDEX asset_pending_temporary_uploads
    ON public.asset_upload_requests (temporary_after, asset_id)
    WHERE managed_state = 'pending' AND temporary_area IN ('runs', 'snapshots');

-- 新索引覆盖原有的 runs 队列，避免每次状态切换维护两个近似索引。
DROP INDEX IF EXISTS public.asset_unsettled_run_uploads;
