package com.donts.backend.agent.application.conversation.dto;

import lombok.Builder;

/**
 * 单条个人长期记忆变更回执项，用于会话内轻量提示胶囊与一键撤销。
 *
 * @param id 个人长期记忆标识
 * @param topic 记忆主题词（最多 80 字）
 * @param content 记忆规则正文（遗忘动作时可能为空串）
 * @param revision 变更后的最新修订号
 * @param action 变更动作编码：{@code saved} | {@code updated} | {@code forgotten}
 * @param revoked 当前是否已被用户撤销（仅快照回填时按最新表状态填充，实时事件默认为 false）
 */
@Builder(toBuilder = true)
public record MemoryUpdateItem(
    String id, String topic, String content, long revision, String action, Boolean revoked) {
  /** 动作编码：新建并生效一条个人记忆。 */
  public static final String ACTION_SAVED = "saved";

  /** 动作编码：更新/合并既有个人记忆。 */
  public static final String ACTION_UPDATED = "updated";

  /** 动作编码：撤回/遗忘既有个人记忆。 */
  public static final String ACTION_FORGOTTEN = "forgotten";
}
