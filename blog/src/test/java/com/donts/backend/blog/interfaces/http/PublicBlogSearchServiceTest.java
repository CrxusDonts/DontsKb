package com.donts.backend.blog.interfaces.http;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import com.donts.backend.blog.application.PublicBlogService;
import com.donts.backend.blog.application.PublishingAccess;
import com.donts.backend.blog.domain.repository.PublishingRepository;
import com.donts.backend.common.error.BusinessException;
import org.junit.jupiter.api.Test;

class PublicBlogSearchServiceTest {
  @Test
  void emptyQueryChecksCurrentSiteAndNeverReadsPrivateContent() {
    var store = mock(PublishingRepository.class);
    var service = new PublicBlogService(store, mock(PublishingAccess.class));
    when(store.publicPageExists("site", null)).thenReturn(true);
    assertThat(service.publicSearch("site", "  ", 1, 20).items()).isEmpty();
    assertThat(service.publicSearch("site", "\u2003", 1, 20).items()).isEmpty();
    verify(store, times(2)).publicPageExists("site", null);
    verify(store, never())
        .publicPosts(anyString(), anyString(), anyString(), anyBoolean(), anyInt(), anyInt());
    assertThatThrownBy(() -> service.publicSearch("hidden", "", 1, 20))
        .isInstanceOf(BusinessException.class);
  }
}
