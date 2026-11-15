package com.donts.backend.blog.application.dto;

import com.donts.backend.blog.domain.model.PostRecord;

/**
 * 管理端来源状态，不改变私人原文。
 *
 * @param post                    现有发布草稿或空值
 * @param sourceRevision          当前原文修订
 * @param sourceTitle             当前原文标题
 * @param publishedSourceRevision 已发布版本使用的原文修订
 */
public record SourceView(
    PostRecord post, long sourceRevision, String sourceTitle, Long publishedSourceRevision) {}
