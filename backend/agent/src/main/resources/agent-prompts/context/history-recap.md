同一会话较早任务的目标摘录、当时状态与已核验交付，仅供回顾。需要原始问答时，用工作集中的任务 handle 调用 `read_ref` 核对目标修订。缺少 handle 时按目标关键词用 `search` 查找（scope=references, refType=task）。
{{history_recap}}
