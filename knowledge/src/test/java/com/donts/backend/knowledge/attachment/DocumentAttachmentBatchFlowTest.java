package com.donts.backend.knowledge.attachment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.knowledge.application.attachment.DocumentAttachmentService;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.domain.attachment.model.DocumentAttachment;
import com.donts.backend.knowledge.domain.attachment.repository.DocumentAttachmentRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class DocumentAttachmentBatchFlowTest {
  @Test
  void validatesWholeResourceUnionOnceAndPreservesManualOrderWithoutBodyWrites() {
    DocumentService documents = mock(DocumentService.class);
    AssetApi assets = mock(AssetApi.class);
    DocumentAttachmentRepository repository = mock(DocumentAttachmentRepository.class);
    when(repository.lockOwner("owner")).thenReturn(true);
    String first = UUID.randomUUID().toString();
    String second = UUID.randomUUID().toString();
    when(assets.listOwned("owner", List.of(first, second)))
        .thenReturn(List.of(asset(first), asset(second)));
    DocumentAttachmentService service =
        new DocumentAttachmentService(
            documents, assets, repository, Clock.fixed(Instant.EPOCH, ZoneOffset.UTC));
    Map<String, List<String>> requested = new LinkedHashMap<>();
    requested.put("page-a", List.of(first, second));
    requested.put("page-b", List.of(first));
    service.bindBatch("owner", requested);
    ArgumentCaptor<DocumentAttachment> links = ArgumentCaptor.forClass(DocumentAttachment.class);
    verify(repository, times(3)).bind(links.capture());
    assertThat(links.getAllValues())
        .extracting(DocumentAttachment::assetId)
        .containsExactly(first, second, first);
    assertThat(links.getAllValues().get(1).createdAt())
        .isAfter(links.getAllValues().getFirst().createdAt());
    verify(assets).listOwned("owner", List.of(first, second));
    verify(assets, never()).get(anyString(), anyString());
    verify(documents, never()).save(anyString(), anyString(), anyLong(), anyString(), any());
  }

  @Test
  void missingLastResourceRejectsBeforeAnyManualLinkIsWritten() {
    DocumentService documents = mock(DocumentService.class);
    AssetApi assets = mock(AssetApi.class);
    DocumentAttachmentRepository repository = mock(DocumentAttachmentRepository.class);
    when(repository.lockOwner("owner")).thenReturn(true);
    String first = UUID.randomUUID().toString();
    String second = UUID.randomUUID().toString();
    when(assets.listOwned(anyString(), anyList())).thenReturn(List.of(asset(first)));
    DocumentAttachmentService service =
        new DocumentAttachmentService(documents, assets, repository, Clock.systemUTC());
    assertThatThrownBy(
            () ->
                service.bindBatch(
                    "owner", Map.of("page-a", List.of(first), "page-b", List.of(second))))
        .isInstanceOf(BusinessException.class);
    verify(repository, never()).bind(any());
  }

  private static AssetView asset(String id) {
    return new AssetView(id, "file.txt", "text/plain", 1, "0".repeat(64), Instant.EPOCH);
  }
}
