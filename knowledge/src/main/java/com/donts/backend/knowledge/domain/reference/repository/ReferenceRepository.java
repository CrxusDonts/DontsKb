package com.donts.backend.knowledge.domain.reference.repository;

import com.donts.backend.knowledge.domain.reference.model.Backlink;
import java.util.List;

public interface ReferenceRepository {
  List<Backlink> backlinks(String ownerId, String documentId, int limit);
}
