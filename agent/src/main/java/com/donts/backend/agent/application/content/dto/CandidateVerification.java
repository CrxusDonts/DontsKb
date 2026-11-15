package com.donts.backend.agent.application.content.dto;

import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import lombok.Builder;

/**
 * 由冻结候选生成的核对证据；完整原生正文超界时返回摘录及明确遗漏范围。
 * @param nodeCounts 候选真实原生节点类型统计
 * @param changedBlocks 最多20个真实变化块，包含删除身份
 * @param changedBlockCount 权威变化总数
 * @param before 完整且可内联的冻结原文，新建为空
 * @param after 完整且可内联的原生候选，保持v2既有形状
 * @param beforeSummary 原文标题、修订及大小
 * @param afterSummary 候选标题和大小，不伪造已保存修订
 * @param complete 本次证据是否完整覆盖候选及变化范围
 * @param omitted 未能完整提供的范围
 */
@Builder
public record CandidateVerification(
    Map<String, Integer> nodeCounts,
    List<VerifiedCandidateBlock> changedBlocks,
    int changedBlockCount,
    DocumentContent before,
    DocumentContent after,
    CandidateContentSummary beforeSummary,
    CandidateContentSummary afterSummary,
    boolean complete,
    List<String> omitted) {
  public CandidateVerification {
    nodeCounts = Collections.unmodifiableMap(new TreeMap<>(nodeCounts));
    changedBlocks = List.copyOf(changedBlocks);
    omitted = List.copyOf(omitted);
  }
}
