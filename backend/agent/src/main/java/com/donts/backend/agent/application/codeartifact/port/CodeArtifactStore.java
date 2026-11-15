package com.donts.backend.agent.application.codeartifact.port;

import com.donts.backend.agent.application.codeartifact.dto.*;
import java.util.*;

/**
 * 产品作品元数据与操作行；调用方在fenced短事务中决策。
 */
public interface CodeArtifactStore {
  Optional<CodeArtifactHeader> header(String owner, String id, boolean lock);

  void create(CodeArtifactHeader artifact);

  int allocate(String owner, String id);

  Optional<CodeArtifactVersion> find(String owner, String id);

  Optional<CodeArtifactVersion> version(String owner, CodeArtifactRef ref);

  Optional<CodeArtifactVersion> active(String owner, String task, long revision);

  Optional<CodeArtifactVersion> operation(String owner, String task, String operation);

  void bindOperation(String owner, String task, String operation, String hash, String draft);

  String operationHash(String owner, String task, String operation);

  void insert(CodeArtifactVersion version);

  void save(CodeArtifactVersion version);

  boolean advance(String owner, String artifact, int base, int version, String title);

  void file(String owner, String draft, CodeArtifactFile file);

  List<CodeArtifactVersion> list(String owner, String query, String after, int limit);

  List<CodeArtifactVersion> versions(String owner, String artifact, int after, int limit);

  List<CodeArtifactVersion> task(String owner, String task);
}
