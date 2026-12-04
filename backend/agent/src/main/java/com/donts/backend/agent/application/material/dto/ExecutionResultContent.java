package com.donts.backend.agent.application.material.dto;

/**
 * 按账号归属回读执行结果正文前缀时的返回值。
 *
 * @param content 读取到的 UTF-8 完整文本内容
 * @param truncated 原始结果总字节数是否超过本次读取上限
 */
public record ExecutionResultContent(String content, boolean truncated) {}
