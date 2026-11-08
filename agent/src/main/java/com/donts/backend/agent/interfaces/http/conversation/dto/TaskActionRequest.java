package com.donts.backend.agent.interfaces.http.conversation.dto;

/**
 * 对既有目标执行排队编辑、引导或恢复。
 *
 * @param operationId  本次动作的 UUID 幂等标识，重试不得重新生成
 * @param baseRevision 调用方已读取的目标修订号，用于并发保护
 * @param instruction  编辑或引导指令；恢复操作不使用此字段
 */
public record TaskActionRequest(String operationId, long baseRevision, String instruction) {}
