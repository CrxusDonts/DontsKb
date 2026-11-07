package com.donts.backend.blog.domain.tag.repository;

import com.donts.backend.blog.domain.repository.PublishingRepository.Page;
import com.donts.backend.blog.domain.tag.model.ManagementTag;

public interface TagCatalog {
  Page<ManagementTag> list(String owner, String query, int page, int pageSize);
}
