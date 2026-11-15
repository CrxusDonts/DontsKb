package com.donts.backend.common.dto;

import java.time.Instant;

/**
 * 搜索下一页使用的排序位置，不含凭据或查询内容。
 *
 * @param score     匹配优先级，标题3、标签或备注2、正文1
 * @param updatedAt 上条结果更新时间，倒序
 * @param id        上条结果的标识，正序
 * @param type      document或capture，标识相同时用于确定顺序
 */
public record SearchAfter(int score, Instant updatedAt, String id, String type) {}
