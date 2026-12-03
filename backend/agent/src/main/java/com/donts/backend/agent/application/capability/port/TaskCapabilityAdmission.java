package com.donts.backend.agent.application.capability.port;

import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;

/** 任务准入阶段的能力快照冻结端口（单一 V2 通用契约，不再区分 TaskKind）。 */
public interface TaskCapabilityAdmission {
  /**
   * 冻结任务可执行能力快照（无显式置顶技能时使用默认空列表）。
   *
   * @param session 可信设备会话引用
   * @param taskId 任务标识
   * @param inputs 冻结的执行输入与附件清单
   * @param template 沙箱模板标识
   */
  default void freeze(
      SessionReference session, String taskId, ExecutionInputs inputs, String template) {
    freeze(session, taskId, inputs, template, List.of(), List.of(), null, false);
  }

  /**
   * 冻结任务可执行能力快照，同步记录可用工具、审批边界、MCP 授权、沙箱与技能清单。
   *
   * @param session 可信设备会话引用
   * @param taskId 任务标识
   * @param inputs 冻结的执行输入与附件清单
   * @param template 沙箱模板标识
   * @param requestedSkillIds 用户显式置顶的技能标识列表
   * @param inputOutputs 用户选中的精确产物版本
   * @param documentDraft 用户明确指定的文章草稿交付
   * @param scheduled 是否由定时计划触发
   */
  default void freeze(
      SessionReference session,
      String taskId,
      ExecutionInputs inputs,
      String template,
      List<String> requestedSkillIds,
      List<OutputRef> inputOutputs,
      DocumentDraftRequest documentDraft,
      boolean scheduled) {
    freeze(
        session,
        taskId,
        inputs,
        template,
        requestedSkillIds,
        inputOutputs,
        documentDraft,
        scheduled,
        ApprovalMode.DEFAULT);
  }

  /**
   * 冻结任务可执行能力快照，同步记录可用工具、审批边界、审批模式、MCP 授权、沙箱与技能清单。
   */
  void freeze(
      SessionReference session,
      String taskId,
      ExecutionInputs inputs,
      String template,
      List<String> requestedSkillIds,
      List<OutputRef> inputOutputs,
      DocumentDraftRequest documentDraft,
      boolean scheduled,
      ApprovalMode approvalMode);

  /**
   * 返回任务准入时显式指定的技能标识（按字典序排序），用于幂等操作核对。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @return 排序后的显式置顶技能标识列表
   */
  default List<String> pinnedSkillIds(String ownerId, String taskId) {
    return List.of();
  }
}
