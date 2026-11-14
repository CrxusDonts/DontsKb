package com.donts.backend.agent.infrastructure.persistence.tavily;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.tavily.dto.TavilyResearchJob;
import com.donts.backend.agent.application.tavily.dto.TavilyResearchState;
import com.donts.backend.agent.application.tavily.port.TavilyResearchStore;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/**
 * 研究作业CRUD适配，授权及派发决策由应用层负责。
 */
@Repository
@RequiredArgsConstructor
public class MybatisTavilyResearchStore implements TavilyResearchStore {
  /**
   * 受唯一键与状态条件保护的持久化入口。
   */
  private final TavilyResearchMapper mapper;

  @Override
  public Optional<TavilyResearchJob> find(ExecutionLease lease) {
    return Optional.ofNullable(mapper.find(lease.ownerId(), lease.taskId(), lease.goalRevision()));
  }

  @Override
  public TavilyResearchJob reserve(TavilyResearchJob candidate) {
    mapper.reserve(candidate);
    return mapper.find(candidate.ownerId(), candidate.taskId(), candidate.goalRevision());
  }

  @Override
  public void submitted(String id, String requestId) {
    mapper.submitted(id, requestId);
  }

  @Override
  public void failed(String id, String reason, boolean unknown) {
    mapper.failed(
        id,
        reason,
        unknown ? TavilyResearchState.UNKNOWN.name() : TavilyResearchState.FAILED.name());
  }

  @Override
  public void completed(String id) {
    mapper.completed(id);
  }
}
