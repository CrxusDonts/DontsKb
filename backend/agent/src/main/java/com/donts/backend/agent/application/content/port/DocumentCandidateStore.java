package com.donts.backend.agent.application.content.port;

import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.task.dto.RunLease;
import java.util.*;

/**
 * 候选、不可变版本、调用与累计修复账本；所有写入由应用持有 fenced 事务。
 */
public interface DocumentCandidateStore {
  Optional<DocumentCandidate> find(RunLease lease, String id);

  Optional<DocumentCandidate> findVersion(RunLease lease, String id, int version);

  Optional<DocumentCandidate> active(RunLease lease, String target);

  List<DocumentCandidate> list(RunLease lease);

  List<ReviewableEdit> reviewableEdits(RunLease lease);

  void save(DocumentCandidate candidate);

  void renewExpiredProposal(
      RunLease lease, String id, int version, String expired, String replacement);

  Optional<CandidateCall> call(RunLease lease, String id);

  void record(RunLease lease, String id, CandidateCall call);

  int repairs(RunLease lease);

  int failures(RunLease lease, String inputHash);

  void reserveRepair(RunLease lease, int maximum);

  default void reserveRepair(RunLease lease) {
    reserveRepair(lease, 6);
  }

  Map<String, String> systemDecisions(RunLease lease);

  void systemDecision(RunLease lease, String call, String reason);
}
