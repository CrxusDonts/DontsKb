package com.donts.backend.agent.application.memory.dto;

/** 受控记忆工具的执行回执，不包含原话或候选正文。 */
public enum PreferenceOutcome {
  /** 已记录一次待复核观察。 */
  OBSERVED,
  /** 已保存新的有效条目或更正现有条目。 */
  SAVED,
  /** 同一主题已有有效条目，未产生写入。 */
  UNCHANGED,
  /** 已撤回所指定条目。 */
  FORGOTTEN,
  /** 账号当前关闭个人记忆。 */
  DISABLED,
  /** 提供的来源、范围或目标不足以完成操作。 */
  REJECTED
}
