package com.donts.backend.agent.infrastructure.persistence.task;

/**
 * 批量读取多个任务最新流式文本时使用的行投影。
 *
 * @param taskId 任务唯一标识
 * @param goalRevision 流消息所属目标修订号
 * @param content 该目标修订下最新一条非空流式消息文本
 */
public record LatestStreamTextRow(String taskId, long goalRevision, String content) {}
