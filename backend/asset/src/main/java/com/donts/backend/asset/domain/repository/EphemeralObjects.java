package com.donts.backend.asset.domain.repository;

import com.donts.backend.asset.domain.model.EphemeralObject;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.Set;

/** 仅临时对象行操作，外部字节I/O由应用层管理。 */
public interface EphemeralObjects {
  default void deferExpiration(String owner, String id, Instant retryAt) {}

  default List<EphemeralObject> expiredDue(Instant now, int limit) {
    return List.of();
  }

  default Set<String> filterStoredIds(String owner, Collection<String> ids, Instant now) {
    return Set.of();
  }

  Optional<EphemeralObject> find(String owner, String id);

  void publish(EphemeralObject object);

  void reserveExpiration(String owner, String operation, String id);

  void expired(String owner, String id, String operation, Instant now);
}
