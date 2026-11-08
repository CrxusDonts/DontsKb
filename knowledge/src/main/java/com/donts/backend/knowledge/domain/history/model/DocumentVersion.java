package com.donts.backend.knowledge.domain.history.model;

import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.time.Instant;

/**
 * 文档某次成功保存时的不可变快照，恢复时作为新修订的输入。
 *
 * @param documentId 文档标识
 * @param revision   快照对应的修订号，从 1 开始
 * @param title      此次修订的标题
 * @param content    此次修订的完整正文
 * @param savedAt    此次修订保存的时刻
 */
public record DocumentVersion(
    String documentId, long revision, String title, DocumentContent content, Instant savedAt) {}
