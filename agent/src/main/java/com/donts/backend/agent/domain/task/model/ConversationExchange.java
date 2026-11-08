package com.donts.backend.agent.domain.task.model;

/**
 * 一轮完整且已完成的历史问答。
 *
 * @param taskId   所属任务标识
 * @param question 该轮完整用户目标
 * @param answer   该轮已完成的完整回答
 */
public record ConversationExchange(String taskId, String question, String answer) {}
