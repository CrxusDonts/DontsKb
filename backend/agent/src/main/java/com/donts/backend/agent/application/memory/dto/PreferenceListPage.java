package com.donts.backend.agent.application.memory.dto;

import java.util.List;

/**
 * 前台记忆检索/分页结果，供模型在记忆条数超出首屏注入预算时按需查阅其余条目。
 *
 * @param total 账号当前命中的生效记忆总数
 * @param offset 本页起始偏移量
 * @param items 当前页返回的记忆摘要条目
 */
public record PreferenceListPage(int total, int offset, List<PreferenceCandidate> items) {
  @Override
  public String toString() {
    return "PreferenceListPage[total="
        + total
        + ",offset="
        + offset
        + ",shown="
        + items.size()
        + "]";
  }
}
