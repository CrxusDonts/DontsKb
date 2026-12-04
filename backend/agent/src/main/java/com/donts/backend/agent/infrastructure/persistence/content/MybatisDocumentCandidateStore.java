package com.donts.backend.agent.infrastructure.persistence.content;

import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.content.port.DocumentCandidateStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/**
 * 纯候选持久化适配；调用方必须持有 fenced 事务和会话锁。
 */
@Repository
@RequiredArgsConstructor
public class MybatisDocumentCandidateStore implements DocumentCandidateStore {
  /**
   * 当前头、版本和账本的SQL入口。
   */
  private final DocumentCandidateMapper mapper;

  private static Optional<DocumentCandidate> decode(String json) {
    return json == null
        ? Optional.empty()
        : Optional.of(JsonUtils.fromJson(json, DocumentCandidate.class));
  }

  @Override
  public Optional<DocumentCandidate> find(RunLease lease, String id) {
    return decode(mapper.find(lease, id));
  }

  @Override
  public Optional<DocumentCandidate> findVersion(RunLease lease, String id, int version) {
    return decode(mapper.findVersion(lease, id, version));
  }

  @Override
  public Optional<DocumentCandidate> active(RunLease lease, String target) {
    return decode(mapper.active(lease, target));
  }

  @Override
  public List<DocumentCandidate> list(RunLease lease) {
    return mapper.list(lease).stream()
        .map(json -> JsonUtils.fromJson(json, DocumentCandidate.class))
        .toList();
  }

  @Override
  public List<ReviewableEdit> reviewableEdits(RunLease lease) {
    return mapper.reviewableEdits(lease);
  }

  @Override
  public void save(DocumentCandidate candidate) {
    String json = JsonUtils.toJson(candidate);
    if (mapper.save(candidate, json) != 1) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    mapper.version(candidate.id(), candidate.version(), json);
  }

  @Override
  public void renewExpiredProposal(
      RunLease lease, String id, int version, String expired, String replacement) {
    if (mapper.renewExpiredProposal(lease, id, version, expired, replacement) != 1) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  @Override
  public Optional<CandidateCall> call(RunLease lease, String id) {
    return Optional.ofNullable(mapper.call(lease, id));
  }

  @Override
  public void record(RunLease lease, String id, CandidateCall call) {
    mapper.record(lease, id, call);
    CandidateCall saved = mapper.call(lease, id);
    if (saved == null || !saved.inputHash().equals(call.inputHash())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  @Override
  public int failures(RunLease lease, String hash) {
    return mapper.failures(lease, hash);
  }

  @Override
  public int repairs(RunLease lease) {
    return mapper.repairs(lease);
  }

  @Override
  public void reserveRepair(RunLease lease, int maximum) {
    if (mapper.reserveRepair(lease, maximum) != 1) {
      throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
    }
  }

  @Override
  public Map<String, String> systemDecisions(RunLease lease) {
    Map<String, String> result = new LinkedHashMap<>();
    for (CandidateDecisionRow row : mapper.decisions(lease)) {
      result.put(row.callId(), row.reason());
    }
    return Map.copyOf(result);
  }

  @Override
  public void systemDecision(RunLease lease, String call, String reason) {
    mapper.decision(lease, call, reason);
  }
}
