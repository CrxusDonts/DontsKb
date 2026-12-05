package com.donts.backend.agent.interfaces.http.conversation.dto;

import com.donts.backend.agent.application.model.dto.ModelSelection;

/**
 * 创建会话的幂等输入。
 *
 * @param operationId 客户端生成的 UUID 操作标识，重试复用原值
 * @param initialModelSelection 可选初始模型确认，和会话创建原子提交
 * @param initialApprovalMode 可选初始审批模式（default | bypass），空时继承账号默认设置
 * @param initialReasoningEffort 可选初始会话级思考强度覆盖，空时跟随生效模型默认配置
 */
public record CreateConversationRequest(
    String operationId,
    ModelSelection initialModelSelection,
    String initialApprovalMode,
    String initialReasoningEffort) {}
