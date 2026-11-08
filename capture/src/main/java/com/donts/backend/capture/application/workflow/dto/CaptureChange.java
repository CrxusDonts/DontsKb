package com.donts.backend.capture.application.workflow.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;

/**
 * 已提交卡片变化的有界摘要，不含原始材料或账号。
 *
 * @param id                卡片标识
 * @param revision          本次确认的新修订
 * @param organizationState 已提交整理状态编码
 * @param trashedAt         回收时刻，非回收固定显式 null
 */
public record CaptureChange(
    String id,
    long revision,
    String organizationState,
    @JsonInclude(JsonInclude.Include.ALWAYS) Instant trashedAt) {}
