package com.donts.backend.agent.application.content.artifact.port;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import java.util.*;

/**
 * 本任务作品账本；修改由应用fenced事务保护。
 */
public interface DocumentArtifactStore {
  Optional<DocumentArtifact> find(ExecutionLease lease, String id);

  Optional<DocumentArtifact> call(ExecutionLease lease, String call);

  List<DocumentArtifact> list(ExecutionLease lease);

  boolean unresolvedBinding(ExecutionLease lease, String id, int version);

  void save(DocumentArtifact artifact);

  void alias(ExecutionLease lease, String id, int version, String call, String inputHash);

  void reserve(ExecutionLease lease, long bytes, boolean correction);

  void reserveV2(ExecutionLease lease, long bytes, boolean correction, int maximumRepairs);

  void release(ExecutionLease lease, long bytes);

  void link(ExecutionLease lease, String proposal, List<String> artifactIds);

  List<DocumentArtifact> proposal(String owner, String proposal);

  void bind(String owner, String proposal);
}
