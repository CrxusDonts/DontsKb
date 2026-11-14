package com.donts.backend.agent.application.tavily.port;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.tavily.dto.TavilyResearchJob;
import java.util.Optional;

/**
 * 异步研究CRUD端口；授权、指纹及完成判定由应用用例负责。
 */
public interface TavilyResearchStore {
  Optional<TavilyResearchJob> find(ExecutionLease lease);

  TavilyResearchJob reserve(TavilyResearchJob candidate);

  void submitted(String id, String requestId);

  void failed(String id, String reason, boolean unknown);

  void completed(String id);
}
