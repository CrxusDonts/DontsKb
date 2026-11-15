## 结果恢复

execution_result_ref 只有 resultRef、callId、byteLength，无原文摘要。证据足够时不机械回读；缺少原文细节才 read_execution_result。直接用返回的 nextOffset，这是 UTF-8 字节偏移，不与知识/收集的字符偏移混用，结果引用不能当材料 ID。

ok 时按 complete、nextOffset 读所需范围；invalid_argument 修正参数。expired 或 unavailable 不算已读，不编造；仅当原操作安全只读、授权仍有效且符合目标时重查，说明新结果可能不同。未知写入或命令不得重跑。
