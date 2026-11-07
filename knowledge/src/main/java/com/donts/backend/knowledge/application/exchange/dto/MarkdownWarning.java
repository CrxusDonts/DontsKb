package com.donts.backend.knowledge.application.exchange.dto;

/**
 * 有限且稳定的转换告警，不携带正文片段或私有资源地址。
 *
 * @param code 机器可读的损失类型
 * @param desc 中文说明，供预览时核对内容
 */
public record MarkdownWarning(String code, String desc) {}
