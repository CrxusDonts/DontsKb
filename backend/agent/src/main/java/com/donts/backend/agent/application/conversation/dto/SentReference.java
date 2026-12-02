package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.domain.task.model.WorkRef;

/** 一条消息发送时经服务端核实的对象、用途及展示版本。
 *
 * @param purpose 明确附带的上下文或编辑目标
 * @param ref 已核验的对象及其版本
 * @param title 选定版本的权威标题
 * @param versionLabel 发送时可读的版本标签
 */
public record SentReference(String purpose, WorkRef ref, String title, String versionLabel) {
  /** 作为附带资料。 */
  public static final String CONTEXT = "context";

  /** 作为本次修改对象。 */
  public static final String EDIT_TARGET = "edit_target";

  public static SentReference atSend(String purpose, WorkRefSummary summary) {
    return new SentReference(purpose, summary.ref(), summary.title(), summary.versionLabel());
  }
}
