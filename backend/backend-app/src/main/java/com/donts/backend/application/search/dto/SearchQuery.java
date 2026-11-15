package com.donts.backend.application.search.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 一次跨业务搜索的客户端条件；可信账号由应用入口单独传入，不允许客户端指定归属。
 *
 * @param q              待校验与归一化的查询文本
 * @param scope          检索范围的稳定编码
 * @param tag            可选的完整标签名
 * @param rootDocumentId 可选的文档子树根标识
 * @param updatedAfter   可选的更新时间下界
 * @param limit          当前页命中上限，应用校验为1..100
 * @param cursor         可选的不透明分页游标，必须绑定相同账号与查询条件
 */
@Builder
public record SearchQuery(
    String q,
    String scope,
    String tag,
    String rootDocumentId,
    Instant updatedAfter,
    int limit,
    String cursor) {}
