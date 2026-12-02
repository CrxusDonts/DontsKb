package com.donts.backend.agent.application.content.artifact.port;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.task.dto.RunLease;
import java.util.*;

/**
 * 本任务作品账本；修改由应用 fenced 事务保护。
 */
public interface DocumentArtifactStore {
  Optional<DocumentArtifact> find(RunLease lease, String id);

  Optional<DocumentArtifact> findVersion(RunLease lease, String id, int version);

  Optional<DocumentArtifact> call(RunLease lease, String call);

  List<DocumentArtifact> list(RunLease lease);

  boolean unresolvedBinding(RunLease lease, String id, int version);

  void save(DocumentArtifact artifact);

  void alias(RunLease lease, String id, int version, String call, String inputHash);

  void reserve(RunLease lease, long bytes, boolean correction, int maximumRepairs);

  void release(RunLease lease, long bytes);

  void link(RunLease lease, String proposal, List<String> artifactIds);

  List<DocumentArtifact> proposal(String owner, String proposal);

  void bind(String owner, String proposal);
}
