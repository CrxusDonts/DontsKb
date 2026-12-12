package com.donts.backend.agent.application.conversation.dto;

import lombok.Builder;

/**
 * 搜索和最近引用共用的候选条目，仅公开会话句柄。
 *
 * @param handle 会话工作集短句柄（文档用 read_doc，其他用 read_ref）
 * @param kind 候选类别（document / capture / reference:*）
 * @param title 可读标题
 * @param sourceUrl 来源公开 URL（若有）
 * @param snippet 简短命中摘要（若有）
 * @param versionLabel 可读版本标签（若有）
 * @param status 当前状态（若有）
 */
@Builder(toBuilder = true)
public record SearchCandidate(
    String handle,
    String kind,
    String title,
    String sourceUrl,
    String snippet,
    String versionLabel,
    String status) {
  /** 投影会话引用，不公开内部对象标识和来源任务标识。 */
  public static SearchCandidate fromReference(VisibleWorkRef ref) {
    return SearchCandidate.builder()
        .handle(ref.handle())
        .kind("reference:" + ref.ref().type().getCode())
        .title(ref.title())
        .sourceUrl(ref.sourceUrl())
        .versionLabel(ref.versionLabel())
        .status(ref.status())
        .build();
  }
}
