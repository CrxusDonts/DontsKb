package com.donts.backend.agent.application.memory.port;

import com.donts.backend.agent.application.memory.dto.MemorySettings;
import com.donts.backend.agent.application.memory.dto.PersonalMemory;
import java.util.List;

public interface PersonalMemoryStore {
  List<PersonalMemory> list(String owner);

  PersonalMemory save(
      String owner,
      String operation,
      String id,
      long revision,
      String content,
      String sourceConversation);

  PersonalMemory revoke(String owner, String operation, String id, long revision);

  int clear(String owner, String operation);

  MemorySettings settings(String owner);

  MemorySettings settings(String owner, String operation, long revision, boolean enabled);

  String context(String owner);
}
