package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.conversation.dto.ConversationMessageAction;
import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.conversation.dto.PostMessageCommand;
import com.donts.backend.agent.application.conversation.dto.SentReference;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowInput;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.domain.task.service.TaskPolicy;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import lombok.Builder;

/**
 * 规范化并带请求指纹的内部消息输入。
 *
 * @param conversationId 会话标识
 * @param operationId 规范化 UUID 操作标识
 * @param content 规范化消息正文
 * @param action 规范化路由动作
 * @param targetTaskId 可选目标任务标识
 * @param expectedGoalRevision 可选预期目标修订号
 * @param targetRef 可选目标对象引用
 * @param rework 是否明确质量返工
 * @param contextRefs 显式选中的上下文引用列表
 * @param executionInputs 沙箱执行输入选项
 * @param skillIds 规范化技能标识列表
 * @param expectedSelectionRevision 可选预期模型选择修订号
 * @param expectedApprovalMode 可选预期审批模式
 * @param documentDraft 用户选定的文章草稿交付
 * @param workflow 规范化文档工作流输入
 * @param replaceTaskId 可选规范化待替换最近一轮任务标识
 * @param replaceTaskRevision 可选待替换旧任务的预期目标修订号
 * @param sentReferences 权威校验完成后的发送快照
 * @param fingerprint 规范化请求 SHA-256 指纹
 */
@Builder(toBuilder = true)
record ConversationMessageRequest(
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
    Long replaceTaskRevision,
    List<SentReference> sentReferences,
    String fingerprint) {

  /** 单条消息最多允许显式选中的工作引用数量。 */
  private static final int MAX_CONTEXT_REFS = 10;

  /** 单条消息最多直接上传五份文件。 */
  private static final int MAX_UPLOADED_FILES = 5;

  /** 显式继续执行动作且用户未填正文时的默认落库文案。 */
  private static final String DEFAULT_RESUME_CONTENT = "继续执行";

  /** 显式状态查询动作且用户未填正文时的默认落库文案。 */
  private static final String DEFAULT_STATUS_CONTENT = "查询当前进展";

  static ConversationMessageRequest normalize(PostMessageCommand raw) {
    if (raw == null || raw.conversationId() == null || raw.conversationId().isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String operationId = UuidStrings.require(raw.operationId());
    ConversationMessageAction action =
        raw.action() == null ? ConversationMessageAction.AUTO : raw.action();
    String targetTaskId = optionalUuid(raw.targetTaskId());
    Long expectedRevision = raw.expectedGoalRevision();
    validateActionTarget(action, targetTaskId, expectedRevision);
    String normalizedContent = normalizeContent(action, raw.content());
    if (raw.contextRefs().size() > MAX_CONTEXT_REFS) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ExecutionInputs executionInputs =
        raw.executionInputs() == null ? ExecutionInputs.empty() : raw.executionInputs();
    if (executionInputs.inputAssetIds().size() > MAX_UPLOADED_FILES) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    List<String> skillIds = AgentSkills.normalizeTaskSkillIds(raw.skillIds());
    String expectedApprovalMode =
        raw.expectedApprovalMode() == null || raw.expectedApprovalMode().isBlank()
            ? null
            : ApprovalMode.fromCode(raw.expectedApprovalMode().strip()).getCode();
    DocumentWorkflowInput workflow = raw.workflow() == null ? null : raw.workflow().normalized();
    validateWorkflowCompatibility(workflow, action, raw, executionInputs, skillIds);
    validateConstraints(raw, action, executionInputs, workflow);
    String replaceTaskId = optionalUuid(raw.replaceTaskId());
    Long replaceTaskRevision = raw.replaceTaskRevision();
    validateReplaceRequest(
        action, targetTaskId, expectedRevision, replaceTaskId, replaceTaskRevision, workflow);
    if (raw.documentDraft() != null
        && (workflow != null
            || raw.targetRef() != null
            || raw.rework()
            || (action != ConversationMessageAction.AUTO
                && action != ConversationMessageAction.NEW_TASK))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String fingerprint =
        computeFingerprint(
            action,
            normalizedContent,
            targetTaskId,
            expectedRevision,
            raw,
            executionInputs,
            skillIds,
            expectedApprovalMode,
            workflow,
            replaceTaskId,
            replaceTaskRevision);
    return ConversationMessageRequest.builder()
        .conversationId(raw.conversationId().strip())
        .operationId(operationId)
        .content(normalizedContent)
        .action(action)
        .targetTaskId(targetTaskId)
        .expectedGoalRevision(expectedRevision)
        .targetRef(raw.targetRef())
        .rework(raw.rework())
        .contextRefs(raw.contextRefs())
        .executionInputs(executionInputs)
        .skillIds(skillIds)
        .expectedSelectionRevision(raw.expectedSelectionRevision())
        .expectedApprovalMode(expectedApprovalMode)
        .workflow(workflow)
        .documentDraft(raw.documentDraft())
        .replaceTaskId(replaceTaskId)
        .replaceTaskRevision(replaceTaskRevision)
        .fingerprint(fingerprint)
        .build();
  }

  private static String optionalUuid(String rawId) {
    if (rawId == null || rawId.isBlank()) {
      return null;
    }
    return UuidStrings.require(rawId);
  }

  private static void validateActionTarget(
      ConversationMessageAction action, String targetTaskId, Long expectedRevision) {
    boolean requiresTarget =
        action == ConversationMessageAction.STEER || action == ConversationMessageAction.RESUME;
    if (requiresTarget
        && (targetTaskId == null || expectedRevision == null || expectedRevision < 1)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (expectedRevision != null && expectedRevision < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static String normalizeContent(ConversationMessageAction action, String rawContent) {
    boolean blank = rawContent == null || rawContent.isBlank();
    if (action == ConversationMessageAction.RESUME && blank) {
      return DEFAULT_RESUME_CONTENT;
    }
    if (action == ConversationMessageAction.STATUS_QUERY && blank) {
      return DEFAULT_STATUS_CONTENT;
    }
    return TaskPolicy.goal(rawContent);
  }

  private static void validateWorkflowCompatibility(
      DocumentWorkflowInput workflow,
      ConversationMessageAction action,
      PostMessageCommand raw,
      ExecutionInputs executionInputs,
      List<String> skillIds) {
    if (workflow == null) {
      return;
    }
    boolean actionAllowed =
        action == ConversationMessageAction.AUTO || action == ConversationMessageAction.NEW_TASK;
    if (!actionAllowed
        || !raw.contextRefs().isEmpty()
        || raw.targetRef() != null
        || !executionInputs.inputAssetIds().isEmpty()
        || !skillIds.isEmpty()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static void validateReplaceRequest(
      ConversationMessageAction action,
      String targetTaskId,
      Long expectedRevision,
      String replaceTaskId,
      Long replaceTaskRevision,
      DocumentWorkflowInput workflow) {
    if ((replaceTaskId == null) != (replaceTaskRevision == null)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (replaceTaskId == null) {
      return;
    }
    boolean actionAllowed =
        action == ConversationMessageAction.AUTO || action == ConversationMessageAction.NEW_TASK;
    if (replaceTaskRevision < 1
        || !actionAllowed
        || workflow != null
        || targetTaskId != null
        || expectedRevision != null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static String computeFingerprint(
      ConversationMessageAction action,
      String normalizedContent,
      String targetTaskId,
      Long expectedRevision,
      PostMessageCommand raw,
      ExecutionInputs executionInputs,
      List<String> skillIds,
      String expectedApprovalMode,
      DocumentWorkflowInput workflow,
      String replaceTaskId,
      Long replaceTaskRevision) {
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("action", action.getCode());
    payload.put("content", normalizedContent);
    payload.put("targetTaskId", targetTaskId);
    payload.put("expectedGoalRevision", expectedRevision);
    payload.put("targetRef", raw.targetRef());
    payload.put("rework", raw.rework());
    payload.put("contextRefs", raw.contextRefs());
    payload.put("executionInputs", executionInputs);
    payload.put("skillIds", skillIds);
    payload.put("expectedSelectionRevision", raw.expectedSelectionRevision());
    if (expectedApprovalMode != null) {
      payload.put("expectedApprovalMode", expectedApprovalMode);
    }
    payload.put("workflowDigest", workflow == null ? null : workflow.digest());
    if (raw.documentDraft() != null) {
      payload.put("documentDraft", raw.documentDraft());
    }
    if (replaceTaskId != null) {
      payload.put("replaceTaskId", replaceTaskId);
      payload.put("replaceTaskRevision", replaceTaskRevision);
    }
    return ContentDigests.sha256(JsonUtils.toCanonicalJson(payload));
  }

  private static void validateConstraints(
      PostMessageCommand raw,
      ConversationMessageAction action,
      ExecutionInputs executionInputs,
      DocumentWorkflowInput workflow) {
    if (executionInputs.constrained()
        && (workflow != null
            || raw.documentDraft() != null
            || raw.rework()
            || (action != ConversationMessageAction.AUTO
                && action != ConversationMessageAction.NEW_TASK
                && !(action == ConversationMessageAction.STEER && executionInputs.readOnly())))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
