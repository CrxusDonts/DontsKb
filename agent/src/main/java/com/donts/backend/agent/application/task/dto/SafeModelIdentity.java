package com.donts.backend.agent.application.task.dto;

/** 无秘密模型身份。
 * @param id 模型身份
 * @param name 模型显示名
 * @param version 不透明模型版本
 */
public record SafeModelIdentity(String id, String name, String version) {}
