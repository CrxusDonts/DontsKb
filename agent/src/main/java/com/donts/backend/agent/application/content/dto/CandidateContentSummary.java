package com.donts.backend.agent.application.content.dto;

/**
 * 冻结正文的标题、来源修订与实际编码大小；候选没有已保存修订。
 * @param title 冻结标题
 * @param savedRevision 已保存原文修订，未提交候选为空
 * @param utf8Bytes 原生正文JSON的UTF-8字节数
 */
public record CandidateContentSummary(String title, Long savedRevision, int utf8Bytes) {}
