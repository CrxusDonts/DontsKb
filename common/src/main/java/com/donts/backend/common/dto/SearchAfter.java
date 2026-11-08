package com.donts.backend.common.dto;

import java.time.Instant;

/**
 * 跨业务搜索共用的稳定排序边界，不含凭据或查询正文。
 *
 * @param score     匹配优先级，标题3、标签或备注2、正文1
 * @param updatedAt 上条结果更新时间，倒序
 * @param id        上条结果真实业务标识，正序
 * @param type      document或capture，标识相同时用于稳定打破平局
 */
public record SearchAfter(int score, Instant updatedAt, String id, String type) {}
