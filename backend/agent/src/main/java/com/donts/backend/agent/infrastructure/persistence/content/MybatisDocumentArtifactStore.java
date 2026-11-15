package com.donts.backend.agent.infrastructure.persistence.content;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.artifact.port.DocumentArtifactStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/**
 * 仅持久化作品，不在数据库事务里渲染或上传。
 */
@Repository
@RequiredArgsConstructor
public class MybatisDocumentArtifactStore implements DocumentArtifactStore {
  /**
   * 版本与预算SQL。
   */
  private final DocumentArtifactMapper mapper;

  private static Optional<DocumentArtifact> decode(String json) {
    return Optional.ofNullable(json).map(MybatisDocumentArtifactStore::read);
  }

  private static DocumentArtifact read(String json) {
    return JsonUtils.fromJson(json, DocumentArtifact.class);
  }

  @Override
  public Optional<DocumentArtifact> find(ExecutionLease lease, String id) {
    return decode(mapper.find(lease, id));
  }

  @Override
  public Optional<DocumentArtifact> call(ExecutionLease lease, String call) {
    return decode(mapper.call(lease, call));
  }

  @Override
  public List<DocumentArtifact> list(ExecutionLease lease) {
    return mapper.list(lease).stream().map(MybatisDocumentArtifactStore::read).toList();
  }

  @Override
  public boolean unresolvedBinding(ExecutionLease lease, String id, int version) {
    return mapper.unresolvedBinding(lease, id, version);
  }

  @Override
  public void save(DocumentArtifact artifact) {
    if (mapper.save(artifact, JsonUtils.toJson(artifact)) != 1) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  @Override
  public void alias(ExecutionLease lease, String id, int version, String call, String hash) {
    if (mapper.alias(lease, id, version, call, hash) != 1) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  @Override
  public void reserve(ExecutionLease lease, long bytes, boolean correction) {
    if (mapper.reserve(lease, bytes, correction ? 1 : 0) != 1) {
      throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
    }
  }

  @Override
  public void reserveV2(ExecutionLease lease, long bytes, boolean correction, int maximumRepairs) {
    if (mapper.reserveV2(lease, bytes, correction ? 1 : 0, maximumRepairs) != 1) {
      throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
    }
  }

  @Override
  public void release(ExecutionLease lease, long bytes) {
    if (mapper.release(lease, bytes) != 1) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  @Override
  public void link(ExecutionLease lease, String proposal, List<String> ids) {
    for (String id : ids) {
      if (mapper.link(lease, proposal, id) != 1) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
    }
  }

  @Override
  public List<DocumentArtifact> proposal(String owner, String proposal) {
    return mapper.proposal(owner, proposal).stream()
        .map(MybatisDocumentArtifactStore::read)
        .toList();
  }

  @Override
  public void bind(String owner, String proposal) {
    List<DocumentArtifact> list = proposal(owner, proposal);
    if (list.stream().anyMatch(a -> a.state() != ArtifactState.READY)
        || mapper.bind(owner, proposal) != list.size()) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }
}
