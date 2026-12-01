package com.donts.backend.capture.application.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import lombok.Builder;

/**
 * 收集卡片后台 AI 理解状态与产出视图。
 *
 * @param status       理解状态（pending / ready / skipped / failed）
 * @param summary      结构化摘要，未产出时为 null
 * @param imageCaption 多模态图片说明，未产出时为 null
 * @param basis        已记录的摘要材料来源，未知时为空
 * @param modelName    实际使用的模型名称，未调用时为 null
 * @param errorCode    失败时的受控错误编码，非失败时为 null
 * @param enrichedAt   理解完成时刻，未完成时为 null
 */
@Builder
public record CaptureEnrichmentView(
    String status,
    @JsonInclude(JsonInclude.Include.ALWAYS) String summary,
    @JsonInclude(JsonInclude.Include.ALWAYS) String imageCaption,
    @JsonInclude(JsonInclude.Include.ALWAYS) String modelName,
    String basis,
    @JsonInclude(JsonInclude.Include.ALWAYS) String errorCode,
    @JsonInclude(JsonInclude.Include.ALWAYS) Instant enrichedAt) {}
