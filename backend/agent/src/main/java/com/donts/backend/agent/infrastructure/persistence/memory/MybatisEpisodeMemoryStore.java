package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.EpisodeMemoryHit;
import com.donts.backend.agent.application.memory.port.EpisodeMemoryStore;
import java.util.List;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisEpisodeMemoryStore implements EpisodeMemoryStore {
  /** 负责查询、归属过滤与排序的 MyBatis 入口。 */
  private final EpisodeMemoryMapper mapper;

  @Override
  public List<EpisodeMemoryHit> search(UUID ownerId, UUID conversationId, List<String> terms) {
    return mapper.search(ownerId.toString(), conversationId.toString(), terms).stream()
        .map(EpisodeMemoryRow::hit)
        .toList();
  }
}
