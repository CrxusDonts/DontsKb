package com.donts.backend.agent.application.execution.dto;

/**
 * 执行时间线的公开安全投影。
 * @param item 安全摘要
 * @param input 有界脱敏输入
 * @param output 有界脱敏文本返回
 * @param inputTruncated 输入已截断
 * @param outputTruncated 返回已截断
 */
public record ExecutionItemDetail(
    ExecutionItem item,
    String input,
    String output,
    boolean inputTruncated,
    boolean outputTruncated) {}
