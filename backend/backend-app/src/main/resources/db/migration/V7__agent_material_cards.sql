-- 增量迁移 V7：为任务冻结材料增加后端驱动的统一展示卡片契约字段 card_json。
-- 绝不修改 V1__initial_schema.sql 及已应用迁移 V2–V6；不改写历史旧行数据。

ALTER TABLE public.agent_task_materials
    ADD COLUMN card_json jsonb;
