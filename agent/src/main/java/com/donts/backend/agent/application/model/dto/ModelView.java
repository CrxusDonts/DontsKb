package com.donts.backend.agent.application.model.dto;

/**
 * 服务端提供的模型目录项。
 *
 * @param id        服务端配置的模型标识
 * @param name      供用户识别的名称
 * @param version   服务端绑定的模型部署版本
 * @param apiStyle  固定的模型服务协议，chat 或 responses
 * @param available 当前模型配置是否可用于接纳新任务
 */
public record ModelView(
    String id, String name, String version, boolean available, String apiStyle) {}
