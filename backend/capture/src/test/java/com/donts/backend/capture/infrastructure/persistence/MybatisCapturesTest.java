package com.donts.backend.capture.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.capture.domain.model.CaptureEntry;
import com.donts.backend.capture.domain.model.CaptureWithEntries;
import com.donts.backend.identity.api.OwnerLockApi;
import java.util.List;
import org.junit.jupiter.api.Test;

class MybatisCapturesTest {
  @Test
  void onlyLoadsTimelineForOwnedCardWhenRequested() {
    CaptureMapper mapper = mock(CaptureMapper.class);
    MybatisCaptures repository = new MybatisCaptures(mapper, mock(OwnerLockApi.class));
    CaptureRow card = new CaptureRow();
    card.setId("card");
    card.setOwnerId("owner");
    card.setKind("note");
    when(mapper.findCapture("owner", "card")).thenReturn(card);

    assertThat(repository.findOwned("owner", "card")).isPresent();
    verify(mapper, never()).listEntries("owner", "card");
    assertThat(repository.findOwnedWithEntries("other", "card")).isEmpty();
    verify(mapper, never()).listEntries("other", "card");

    CaptureEntryRow entry = new CaptureEntryRow();
    entry.setCaptureId("card");
    entry.setOwnerId("owner");
    entry.setBody("追记正文");
    when(mapper.listEntries("owner", "card")).thenReturn(List.of(entry));
    CaptureWithEntries detail = repository.findOwnedWithEntries("owner", "card").orElseThrow();
    assertThat(detail.capture().id()).isEqualTo("card");
    assertThat(detail.entries()).extracting(CaptureEntry::body).containsExactly("追记正文");
    verify(mapper).listEntries("owner", "card");
  }
}
