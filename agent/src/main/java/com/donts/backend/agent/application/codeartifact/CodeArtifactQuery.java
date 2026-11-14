package com.donts.backend.agent.application.codeartifact;

import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.codeartifact.port.CodeArtifactStore;
import com.donts.backend.common.error.*;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/**
 * 本人已发布作品的有界查询；所有输入版本都固定，永不隐式跳到latest。
 */
@Service
@RequiredArgsConstructor
public class CodeArtifactQuery {
  /**
   * 所有SQL按可信owner过滤。
   */
  private final CodeArtifactStore store;

  /**
   * 已发布版本校验。
   */
  private final CodeArtifacts code;

  public CodeArtifactPage list(String owner, String query, String cursor, int limit) {
    bounded(limit);
    String q = query == null ? "" : query.strip();
    if (q.length() > 200) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String after = cursor == null ? "" : cursor;
    if (!after.isEmpty()) {
      after = uuid(after);
    }
    List<CodeArtifactVersion> found = store.list(owner, q, after, limit + 1);
    List<CodeArtifactSummary> items =
        found.stream().limit(limit).map(CodeArtifactSummary::of).toList();
    String next = found.size() > limit ? items.getLast().artifactId() : null;
    return new CodeArtifactPage(items, next);
  }

  public CodeArtifactSummary get(String owner, String artifact, int version) {
    return CodeArtifactSummary.of(code.get(owner, new CodeArtifactRef(uuid(artifact), version)));
  }

  public CodeArtifactPage versions(String owner, String artifact, String cursor, int limit) {
    bounded(limit);
    String id = uuid(artifact);
    if (store.header(owner, id, false).isEmpty()) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    int after = 0;
    try {
      if (cursor != null) {
        if (!cursor.matches("[0-9]{1,9}")) {
          throw new IllegalArgumentException();
        }
        after = Integer.parseInt(cursor);
      }
    } catch (IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    List<CodeArtifactVersion> found = store.versions(owner, id, after, limit + 1);
    List<CodeArtifactSummary> items =
        found.stream().limit(limit).map(CodeArtifactSummary::of).toList();
    String next = found.size() > limit ? Integer.toString(items.getLast().version()) : null;
    return new CodeArtifactPage(items, next);
  }

  private String uuid(String id) {
    try {
      return UUID.fromString(id).toString();
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private void bounded(int limit) {
    if (limit < 1 || limit > 50) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
