package com.donts.backend.agent.infrastructure.persistence.task;

import java.util.Map;

/**
 * 同一任务目标下持久化的进度。
 *
 * @param step 当前步骤
 * @param data 后续步骤所需的已完成结果
 */
record DocumentWorkflowCheckpoint(String step, Map<String, String> data) {
  DocumentWorkflowCheckpoint {
    data = data == null ? Map.of() : Map.copyOf(data);
  }
}
