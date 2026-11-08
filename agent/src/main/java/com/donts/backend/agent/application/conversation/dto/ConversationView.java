package com.donts.backend.agent.application.conversation.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 会话列表及详情共享的公开状态。
 *
 * @param id               会话稳定标识
 * @param title            供用户阅读的标题
 * @param sequence         会话内单调递增的事件序号，用于增量同步
 * @param createdAt        创建时刻，对外采用 ISO 8601 UTC 字符串
 * @param updatedAt        最近更新时刻，对外采用 ISO 8601 UTC 字符串
 * @param activeTasks      queued、running 或 stopping 状态的任务数量
 * @param pendingApprovals pending、executing 或 unknown 状态的待处理提案数量
 * @param completedTasks   已完成的任务数量
 */
@Builder
public record ConversationView(
    String id,
    String title,
    long sequence,
    Instant createdAt,
    Instant updatedAt,
    long activeTasks,
    long pendingApprovals,
    long completedTasks) {}
