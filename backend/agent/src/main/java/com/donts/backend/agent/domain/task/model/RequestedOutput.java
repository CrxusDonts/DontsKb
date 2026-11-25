package com.donts.backend.agent.domain.task.model;

/**
 * 当前用户请求中的单个文件交付声明。
 * @param expectedPath 期望文件名或相对路径，可为空
 * @param expectedExtension 未指定路径时的文件扩展名，可为空
 */
public record RequestedOutput(String expectedPath, String expectedExtension) {}
