package com.donts.backend.agent.application.task.dto;

/**
 * 当前执行策略使用的不可变数据。
 * @param request request 的值
 * @param result result 的值
 */
public record ExecutionSettingsReceipt(String request, ExecutionSettingsView result) {}
