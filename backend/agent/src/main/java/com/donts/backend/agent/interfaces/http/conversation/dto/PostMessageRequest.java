package com.donts.backend.agent.interfaces.http.conversation.dto;

import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowInput;
import com.donts.backend.agent.domain.task.model.WorkRef;
import java.util.List;
import lombok.Builder;

/**
 * 统一会话消息入口（POST /api/v1/agent/conversations/{id}/messages）的 HTTP 请求体。
 *
 * @param operationId 客户端生成的 UUID 幂等操作标识，重试复用原值
 * @param content 用户消息正文（1..18000 字符；仅 resume 与 status_query 可省略）
 * @param action 显式或自动路由动作编码（auto | new_task | steer | resume | status_query），默认 auto
 * @param targetTaskId 显式引导、恢复或状态查询指向的目标任务 UUID
 * @param expectedGoalRevision 显式引导或恢复锁定的目标修订号
 * @param targetRef 对已完成产物或文档发起关联修改时指定的精确版本引用
 * @param rework 是否属于用户明确要求的质量返工，默认 false
 * @param contextRefs 本轮显式选中的强类型工作对象引用列表，最多 10 项
 * @param executionInputs 可选沙箱与本地上传输入文件选项
 * @param skillIds 可选显式指定本次任务优先挂载的技能 ID，最多 5 项
 * @param expectedSelectionRevision 可选用户确认的会话模型选择修订号
 * @param expectedApprovalMode 可选用户确认的会话审批模式（default | bypass）
 * @param documentDraft 用户明确请求的文章草稿交付
 * @param workflow 可选显式文档工作流目标
 * @param replaceTaskId 可选待原地替换的最近一轮任务 UUID（须与 replaceTaskRevision 成对传入）
 * @param replaceTaskRevision 可选待替换旧任务的预期目标修订号（>= 1）
 */
@Builder
public record PostMessageRequest(
    String operationId,
    String content,
    String action,
    String targetTaskId,
    Long expectedGoalRevision,
    WorkRef targetRef,
    Boolean rework,
    List<WorkRef> contextRefs,
    ExecutionInputs executionInputs,
    List<String> skillIds,
    Long expectedSelectionRevision,
    String expectedApprovalMode,
    DocumentWorkflowInput workflow,
    DocumentDraftRequest documentDraft,
    String replaceTaskId,
    Long replaceTaskRevision) {}
