package com.donts.backend.agent.application.tavily.dto;

/**
 * 经受控适配清理的供应商结果，不暴露凭据或任意错误正文。
 *
 * @param requestId 供应商研究请求ID，普通读取可为空
 * @param status    研究状态或读取结果状态
 * @param text      有界证据JSON正文，含来源与截断限制
 */
public record TavilyResponse(String requestId, String status, String text) {}
