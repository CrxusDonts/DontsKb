package com.donts.backend.agent.interfaces.http.conversation.dto;

/**
 * 对尚未开始执行的排队任务执行目标编辑（PATCH /api/v1/agent/tasks/{id}）。
 *
 * @param operationId 本次动作的 UUID 幂等标识，重试不得重新生成
 * @param baseRevision 调用方已读取的目标修订号，用于并发保护
 * @param instruction 替换后的排队任务目标正文
 */
public record TaskActionRequest(String operationId, long baseRevision, String instruction) {}
