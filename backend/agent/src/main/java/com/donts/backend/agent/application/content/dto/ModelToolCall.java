package com.donts.backend.agent.application.content.dto;

/**
 * 原始模型调用的工具名和规范化输入摘要。
 * @param toolName 模型工具名称
 * @param inputHash 规范输入的 SHA-256 摘要
 */
public record ModelToolCall(String toolName, String inputHash) {}
