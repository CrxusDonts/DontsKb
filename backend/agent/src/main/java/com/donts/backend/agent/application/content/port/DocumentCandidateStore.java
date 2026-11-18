package com.donts.backend.agent.application.content.port;

import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import java.util.*;

/**
 * 候选、不可变版本、调用与累计修复账本；所有写入由应用持有fenced事务。
 */
public interface DocumentCandidateStore {
  Optional<DocumentCandidate> find(ExecutionLease lease, String id);

  Optional<DocumentCandidate> findVersion(ExecutionLease lease, String id, int version);

  Optional<DocumentCandidate> active(ExecutionLease lease, String target);

  List<DocumentCandidate> list(ExecutionLease lease);

  void save(DocumentCandidate candidate);

  void renewExpiredProposal(
      ExecutionLease lease, String id, int version, String expired, String replacement);

  Optional<CandidateCall> call(ExecutionLease lease, String id);

  void record(ExecutionLease lease, String id, CandidateCall call);

  int repairs(ExecutionLease lease);

  int failures(ExecutionLease lease, String inputHash);

  void reserveRepair(ExecutionLease lease, int maximum);

  default void reserveRepair(ExecutionLease lease) {
    reserveRepair(lease, 6);
  }

  Map<String, String> systemDecisions(ExecutionLease lease);

  void systemDecision(ExecutionLease lease, String call, String reason);
}
