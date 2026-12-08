package com.donts.backend.capture.api.dto;

import lombok.Builder;

/**
 * 收集卡片局部更新命令。
 *
 * @param clearTitle   为 true 时清空用户标题，不能与非空 title 同时设置
 * @param title        可选新标题
 * @param pinned       可选置顶状态变更
 * @param archived     可选归档状态变更
 * @param baseRevision 可选乐观并发基准修订号
 */
@Builder
public record UpdateCaptureCommand(
    boolean clearTitle, String title, Boolean pinned, Boolean archived, Long baseRevision) {}
