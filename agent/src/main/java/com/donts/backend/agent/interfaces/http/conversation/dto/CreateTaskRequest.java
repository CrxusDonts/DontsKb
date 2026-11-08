package com.donts.backend.agent.interfaces.http.conversation.dto;

import java.util.List;

/**
 * 向会话提交目标及显式上下文。
 *
 * @param operationId        客户端 UUID 操作标识，用于同会话内精确幂等回放
 * @param goal               本次完整用户目标，由任务策略校验字符预算
 * @param kind               任务稳定编码；省略为 answer，其他为 research/edit/collect/action
 * @param contextDocumentIds 显式文章 UUID 列表，null 表示不选文章
 * @param contextCaptureIds  显式收集卡片 UUID 列表，null 表示不选卡片；与文章合计最多五项
 */
public record CreateTaskRequest(
    String operationId,
    String goal,
    String kind,
    List<String> contextDocumentIds,
    List<String> contextCaptureIds) {}
