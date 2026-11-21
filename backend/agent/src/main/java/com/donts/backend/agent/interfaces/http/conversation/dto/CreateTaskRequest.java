package com.donts.backend.agent.interfaces.http.conversation.dto;

import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowInput;
import java.util.List;
import lombok.Builder;

/**
 * 向会话提交目标及显式上下文。
 *
 * @param operationId 客户端 UUID 操作标识，用于同会话内精确幂等回放
 * @param goal 本次完整用户目标，由任务策略校验字符预算
 * @param kind 任务编码；省略为 agent，显式传入时仅接受 agent
 * @param contextDocumentIds 显式文章 UUID 列表，null 表示不选文章
 * @param contextCaptureIds 显式收集卡片 UUID 列表，null 表示不选卡片；与文章合计最多五项
 * @param executionInputs 可选执行材料，不决定工具权限
 * @param skillIds 可选显式指定本次任务优先挂载的技能 ID（builtin:<name> 或本人自定义技能 UUID），最多 5 项
 * @param expectedSelectionRevision 可选用户确认的会话模型选择修订
 * @param workflow 可选明确文章目标
 */
@Builder
public record CreateTaskRequest(
    String operationId,
    String goal,
    String kind,
    List<String> contextDocumentIds,
    List<String> contextCaptureIds,
    ExecutionInputs executionInputs,
    List<String> skillIds,
    Long expectedSelectionRevision,
    DocumentWorkflowInput workflow) {}
