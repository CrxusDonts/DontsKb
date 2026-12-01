package com.donts.backend.agent.application.schedule.dto;

/**
 * 同一模型调用的不可变回执。
 *
 * @param fingerprint 工具入参指纹
 * @param result 原始计划回执快照
 */
public record ScheduleReceipt(String fingerprint, String result) {}
