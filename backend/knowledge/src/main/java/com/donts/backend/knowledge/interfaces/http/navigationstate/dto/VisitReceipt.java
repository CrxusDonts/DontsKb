package com.donts.backend.knowledge.interfaces.http.navigationstate.dto;

import java.time.Instant;

/**
 * 访问确认。
 *
 * @param documentId 目标文档
 * @param visitedAt  服务端本次访问时刻
 */
public record VisitReceipt(String documentId, Instant visitedAt) {}
