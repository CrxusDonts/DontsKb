package com.donts.backend.knowledge.interfaces.http.navigationstate.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import lombok.Builder;

/**
 * 导航条目，根与未访问字段固定显式为 null。
 *
 * @param id        文档标识
 * @param title     标题
 * @param revision  正文修订
 * @param updatedAt 正文更新时间
 * @param parentId  父文档，null 表示根
 * @param position  同级零基位置
 * @param visitedAt 最近访问时刻，null 表示未访问
 */
@Builder
public record NavigationItemResponse(
    String id,
    String title,
    long revision,
    Instant updatedAt,
    @JsonInclude(JsonInclude.Include.ALWAYS) String parentId,
    int position,
    @JsonInclude(JsonInclude.Include.ALWAYS) Instant visitedAt) {}
