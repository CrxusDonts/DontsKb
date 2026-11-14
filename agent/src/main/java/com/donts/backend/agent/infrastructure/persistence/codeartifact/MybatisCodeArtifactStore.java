package com.donts.backend.agent.infrastructure.persistence.codeartifact;

import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.codeartifact.port.CodeArtifactStore;
import com.donts.backend.common.json.JsonUtils;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/**
 * 作品纯持久化适配；发布规则由CodeArtifacts承担。
 */
@Repository
@RequiredArgsConstructor
public class MybatisCodeArtifactStore implements CodeArtifactStore {
  /**
   * SQL与行锁。
   */
  private final CodeArtifactMapper mapper;

  public Optional<CodeArtifactHeader> header(String owner, String id, boolean lock) {
    return Optional.ofNullable(lock ? mapper.lockHeader(owner, id) : mapper.header(owner, id))
        .map(s -> JsonUtils.fromJson(s, CodeArtifactHeader.class));
  }

  public void create(CodeArtifactHeader h) {
    mapper.create(h.ownerId(), h.id(), h.title());
  }

  public int allocate(String owner, String id) {
    return mapper.allocate(owner, id);
  }

  public Optional<CodeArtifactVersion> find(String owner, String id) {
    return read(mapper.find(owner, id));
  }

  public Optional<CodeArtifactVersion> version(String owner, CodeArtifactRef ref) {
    return read(mapper.version(owner, ref.artifactId(), ref.version()));
  }

  public Optional<CodeArtifactVersion> active(String owner, String task, long revision) {
    return read(mapper.active(owner, task, revision));
  }

  public Optional<CodeArtifactVersion> operation(String owner, String task, String operation) {
    return read(mapper.operation(owner, task, operation));
  }

  public void bindOperation(
      String owner, String task, String operation, String hash, String draft) {
    mapper.bindOperation(owner, task, operation, hash, draft);
  }

  public String operationHash(String owner, String task, String operation) {
    return mapper.operationHash(owner, task, operation);
  }

  public void insert(CodeArtifactVersion v) {
    mapper.insert(
        v.id(),
        v.ownerId(),
        v.taskId(),
        v.artifactId(),
        v.version(),
        v.goalRevision(),
        v.state(),
        JsonUtils.toJson(v));
  }

  public void save(CodeArtifactVersion v) {
    mapper.save(v.ownerId(), v.id(), v.state(), JsonUtils.toJson(v));
  }

  public boolean advance(String owner, String artifact, int base, int version, String title) {
    return mapper.advance(owner, artifact, base, version, title) == 1;
  }

  public void file(String owner, String draft, CodeArtifactFile file) {
    mapper.file(owner, draft, file.workspacePath(), file.asset().id());
  }

  public List<CodeArtifactVersion> list(String owner, String query, String after, int limit) {
    return decode(mapper.list(owner, query, after, limit));
  }

  public List<CodeArtifactVersion> versions(String owner, String artifact, int after, int limit) {
    return decode(mapper.versions(owner, artifact, after, limit));
  }

  public List<CodeArtifactVersion> task(String owner, String task) {
    return decode(mapper.task(owner, task));
  }

  private Optional<CodeArtifactVersion> read(String value) {
    return Optional.ofNullable(value).map(s -> JsonUtils.fromJson(s, CodeArtifactVersion.class));
  }

  private List<CodeArtifactVersion> decode(List<String> rows) {
    return rows.stream().map(s -> JsonUtils.fromJson(s, CodeArtifactVersion.class)).toList();
  }
}
