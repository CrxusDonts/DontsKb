package com.donts.backend.blog.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.blog.api.PublicBlogPaths;
import com.donts.backend.blog.domain.model.PublishingRules;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.OwnerLockApi;
import org.junit.jupiter.api.Test;

class MybatisPublishingLockTest {
  @Test
  void delegatesOwnerLockToOwnerLockApiWithBlogScope() {
    PublishingMapper mapper = mock(PublishingMapper.class);
    OwnerLockApi ownerLocks = mock(OwnerLockApi.class);
    MybatisPublishing repository = new MybatisPublishing(mapper, ownerLocks);

    when(ownerLocks.lockOwner("blog", "owner-1")).thenReturn(true);
    when(ownerLocks.lockOwner("blog", "missing")).thenReturn(false);

    repository.lockOwner("owner-1");
    verify(ownerLocks).lockOwner("blog", "owner-1");

    assertThatThrownBy(() -> repository.lockOwner("missing"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    verifyNoInteractions(mapper);
  }

  @Test
  void publishingRulesReusePublicBlogPathsContract() {
    assertThat(PublishingRules.PUBLIC_BLOG_PATH_PREFIX)
        .isEqualTo(PublicBlogPaths.PUBLIC_BLOG_PATH_PREFIX)
        .isEqualTo("/blog/");
    assertThat(PublishingRules.PUBLIC_BLOG_API_PREFIX)
        .isEqualTo(PublicBlogPaths.PUBLIC_BLOG_API_PREFIX)
        .isEqualTo("/api/v1/public/blog/");
  }
}
