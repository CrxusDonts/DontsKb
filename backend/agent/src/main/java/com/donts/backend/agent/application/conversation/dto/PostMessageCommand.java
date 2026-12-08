package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowInput;
import com.donts.backend.agent.domain.task.model.WorkRef;
import java.util.List;
import lombok.Builder;

/**
 * 统一会话消息入口的应用层受理命令，承载自动或显式路由、目标对象引用与任务输入参数。
 *
 * @param conversationId 所属会话标识
 * @param operationId 客户端生成的 UUID 幂等操作标识
 * @param content 用户消息正文（仅 resume / status_query 允许为空）
 * @param action 显式或自动路由动作，为空时默认 AUTO
 * @param targetTaskId 显式引导、恢复或查询指向的目标任务标识，可为空
 * @param expectedGoalRevision 显式引导或恢复锁定的目标修订号，可为空
 * @param targetRef 对已完成产物或文档发起关联修改时指定的精确版本引用，可为空
 * @param rework 是否属于用户明确要求的质量返工（区分于正常追加需求）
 * @param contextRefs 本轮显式选中的强类型工作对象引用列表（最多 10 项）
 * @param executionInputs 沙箱与本地上传输入文件选项
 * @param skillIds 用户显式钉选的技能标识列表（最多 5 项）
 * @param expectedSelectionRevision 调用方确认的会话模型选择修订号，可为空
 * @param expectedApprovalMode 调用方确认的会话审批模式，可为空
 * @param documentDraft 用户明确请求的文章草稿交付
 * @param workflow 显式文档工作流输入，普通对话消息为 null
 * @param replaceTaskId 可选待原地替换的最近一轮任务标识，可为空
 * @param replaceTaskRevision 可选待替换旧任务的预期目标修订号，可为空
 */
@Builder(toBuilder = true)
public record PostMessageCommand(
    String conversationId,
    String operationId,
    String content,
    ConversationMessageAction action,
    String targetTaskId,
    Long expectedGoalRevision,
    WorkRef targetRef,
    boolean rework,
    List<WorkRef> contextRefs,
    ExecutionInputs executionInputs,
    List<String> skillIds,
    Long expectedSelectionRevision,
    String expectedApprovalMode,
    DocumentWorkflowInput workflow,
    DocumentDraftRequest documentDraft,
    String replaceTaskId,
    Long replaceTaskRevision) {
  public PostMessageCommand {
    contextRefs = contextRefs == null ? List.of() : List.copyOf(contextRefs);
    skillIds = skillIds == null ? List.of() : List.copyOf(skillIds);
  }
}
