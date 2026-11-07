package com.donts.backend.knowledge.domain.navigationstate.repository;

import com.donts.backend.knowledge.domain.navigationstate.model.NavigationStateEntry;
import java.time.Instant;
import java.util.List;

public interface NavigationStateRepository {
  boolean lockOwner(String ownerId);

  List<NavigationStateEntry> listActive(String ownerId, int limit);

  boolean favorite(String ownerId, String documentId, Instant favoritedAt);

  boolean visit(String ownerId, String documentId, Instant visitedAt);
}
