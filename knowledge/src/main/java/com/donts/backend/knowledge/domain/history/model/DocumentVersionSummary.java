package com.donts.backend.knowledge.domain.history.model;

import java.time.Instant;

/**
 * 不加载正文的历史列表项。
 *
 * @param revision 快照修订号，从 1 开始
 * @param title    此次修订的标题
 * @param savedAt  此次修订保存的时刻
 */
public record DocumentVersionSummary(long revision, String title, Instant savedAt) {}
