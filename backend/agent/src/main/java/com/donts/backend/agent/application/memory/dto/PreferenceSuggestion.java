package com.donts.backend.agent.application.memory.dto;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/** 分析器对一句用户原话的建议；带目标的建议必须由服务端再核对归属、时序与授权。
 *
 * @param action 建议的动作
 * @param memoryId 已有记忆标识或待观察分组指纹
 * @param revision 已有记忆的修订号，其他建议为空
 * @param evidence 当前来源消息中的用户证据
 */
public record PreferenceSuggestion(
    Action action, String memoryId, Long revision, PreferenceEvidence evidence) {
  @Getter
  @RequiredArgsConstructor
  public enum Action {
    /** 用户明确要求长期记住的稳定规则，可直接生效保存。 */
    SAVE("save", "保存明确的长期偏好"),
    /** 隐式或日常表态中的潜在偏好，先记录待跨任务印证。 */
    OBSERVE("observe", "观察潜在偏好"),
    /** 重申已生效的同范围偏好。 */
    DUPLICATE("duplicate", "已生效的相同偏好"),
    /** 同方向的独立来源可印证待观察候选。 */
    CONFIRM("confirm", "印证待观察的偏好"),
    /** 用户明确改变已有惯例。 */
    CORRECT("correct", "明确更正一条偏好"),
    /** 用户指明应撤回的既有记忆。 */
    FORGET("forget", "明确撤回一条偏好");

    /** 稳定业务编码。 */
    private final String code;

    /** 建议的中文含义。 */
    private final String desc;
  }

  @Override
  public String toString() {
    return "PreferenceSuggestion[action=" + action + "]";
  }
}
