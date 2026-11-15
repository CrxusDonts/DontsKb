package com.donts.backend.agent.application.material.dto;

/** 固定原始 UTF-8 字节的一个完整字符页。
 * @param content 当前页内容
 * @param nextOffset 下一页字节偏移
 * @param complete 是否已到末尾
 * @param totalBytes 原始字节总量
 */
public record ExecutionResultPage(
    String content, int nextOffset, boolean complete, int totalBytes) {}
