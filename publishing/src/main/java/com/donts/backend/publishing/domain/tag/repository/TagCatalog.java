package com.donts.backend.publishing.domain.tag.repository;

import com.donts.backend.publishing.domain.repository.PublishingRepository.Page;
import com.donts.backend.publishing.domain.tag.model.ManagementTag;

public interface TagCatalog {
  Page<ManagementTag> list(String owner, String query, int page, int pageSize);
}
