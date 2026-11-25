package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.domain.task.model.RequestedOutput;
import java.util.List;
import lombok.Builder;

/**
 * 会话回合产生的答复或工作请求。
 *
 * @param decision 由应用层核实并执行的语义动作
 * @param usage 计入发起消息的模型与用量
 * @param selectionRevision 本次生成采用的会话模型修订
 */
public record ConversationTurn(Decision decision, MessageUsageView usage, long selectionRevision) {
  public enum Action {
    /** 直接答复当前消息。 */
    ANSWER,
    /** 从会话读取任务状态。 */
    STATUS,
    /** 请求用户明确指代。 */
    CLARIFY,
    /** 启动独立任务。 */
    START,
    /** 继续指定的原任务。 */
    RESUME,
    /** 修改正在进行的任务。 */
    STEER,
    /** 依据指定交付物建立后续任务。 */
    REVISE
  }

  /**
   * text 是独立答复、澄清问题或交给执行器的第一步。source 指向本轮提供的交付物序号，从 1 开始。
   * statusTaskId 用于用户在同一条消息中同时询问进展和要求后续工作的情形。
   *
   * @param action 应用层将验证的操作
   * @param text 答复、澄清或执行第一步
   * @param taskId 当前操作所指的任务
   * @param goalRevision 模型所见的任务修订
   * @param source 本轮交付物列表中的序号
   * @param rework 用户是否明确要求返工
   * @param statusTaskId 同一消息附带的状态查询目标
   * @param outputs 用户明确要求交付的文件
   */
  @Builder
  public record Decision(
      Action action,
      String text,
      String taskId,
      Long goalRevision,
      Integer source,
      Boolean rework,
      String statusTaskId,
      List<RequestedOutput> outputs) {
    public Decision {
      outputs = outputs == null ? List.of() : List.copyOf(outputs);
      if (outputs.size() > 20) {
        throw new IllegalArgumentException("Too many requested outputs");
      }
    }
  }
}
