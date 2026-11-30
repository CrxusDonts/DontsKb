package com.donts.backend.agent.application.memory.port;

import com.donts.backend.agent.application.memory.dto.EpisodeMemoryHit;
import java.util.List;
import java.util.UUID;

public interface EpisodeMemoryStore {
  List<EpisodeMemoryHit> search(UUID ownerId, UUID conversationId, List<String> terms);
}
