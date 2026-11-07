package com.donts.backend.capture.preview;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.capture.application.preview.CapturePreviewService;
import com.donts.backend.capture.application.preview.port.WebMetadataParser;
import com.donts.backend.capture.application.preview.port.WebPageFetcher;
import com.donts.backend.capture.application.preview.port.WebPageFetcher.FetchedPage;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureAction;
import com.donts.backend.capture.domain.model.CaptureInput;
import com.donts.backend.capture.domain.model.CaptureSource;
import com.donts.backend.capture.domain.preview.model.CapturePreview;
import com.donts.backend.capture.domain.preview.model.PreviewError;
import com.donts.backend.capture.domain.preview.model.PreviewFailure;
import com.donts.backend.capture.domain.preview.model.PreviewJob;
import com.donts.backend.capture.domain.preview.model.WebMetadata;
import com.donts.backend.capture.domain.preview.repository.PreviewRepository;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.common.error.BusinessException;
import java.net.URI;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class CapturePreviewFlowTest {
  /**
   * 原卡片端口不允许元数据用例改写内容。
   */
  private final CaptureRepository captures = mock(CaptureRepository.class);

  /**
   * 数据库任务租约外部边界。
   */
  private final PreviewRepository previews = mock(PreviewRepository.class);

  /**
   * 单独覆盖真实HTTP的有界fetcher在此模拟确定性结果。
   */
  private final WebPageFetcher fetcher = mock(WebPageFetcher.class);

  /**
   * 纯解析器在独立真实HTML场景覆盖。
   */
  private final WebMetadataParser parser = mock(WebMetadataParser.class);

  /**
   * 统一业务时钟。
   */
  private final Clock clock = Clock.fixed(Instant.parse("2026-11-07T00:00:00Z"), ZoneOffset.UTC);

  /**
   * 实际认领/完成与归属流程。
   */
  private final CapturePreviewService service =
      new CapturePreviewService(captures, previews, fetcher, parser, clock);

  @Test
  void completesRealMetadataWithLeaseWithoutChangingMaterialOrRevision() {
    PreviewJob job =
        new PreviewJob(UUID.randomUUID().toString(), "owner", "https://example.test/", "lease");
    when(previews.claim(anyString(), any(), any())).thenReturn(Optional.of(job));
    byte[] bytes = new byte[] {1};
    when(fetcher.fetch(job.sourceUrl()))
        .thenReturn(new FetchedPage(URI.create(job.sourceUrl()), "text/html", bytes));
    WebMetadata metadata = new WebMetadata("网页标题", "真实说明", null, null);
    when(parser.parse(any(), anyString(), any())).thenReturn(metadata);
    assertThat(service.runOne()).isTrue();
    ArgumentCaptor<CapturePreview> result = ArgumentCaptor.forClass(CapturePreview.class);
    verify(previews).complete(org.mockito.ArgumentMatchers.eq(job), result.capture());
    assertThat(result.getValue().status()).isEqualTo("ready");
    assertThat(result.getValue().metadata()).isEqualTo(metadata);
    verify(captures, never()).update(any(), org.mockito.ArgumentMatchers.anyLong());
  }

  @Test
  void blockedNetworkBecomesUnavailableWithoutInventedTitleOrAutomaticRetry() {
    PreviewJob job =
        new PreviewJob(UUID.randomUUID().toString(), "owner", "http://127.0.0.1/", "lease");
    when(previews.claim(anyString(), any(), any())).thenReturn(Optional.of(job));
    when(fetcher.fetch(job.sourceUrl())).thenThrow(new PreviewFailure(PreviewError.BLOCKED_TARGET));
    service.runOne();
    ArgumentCaptor<CapturePreview> result = ArgumentCaptor.forClass(CapturePreview.class);
    verify(previews).complete(org.mockito.ArgumentMatchers.eq(job), result.capture());
    assertThat(result.getValue().status()).isEqualTo("unavailable");
    assertThat(result.getValue().metadata()).isNull();
    assertThat(result.getValue().errorCode()).isEqualTo("blocked_target");
    verify(parser, never()).parse(any(), anyString(), any());
  }

  @Test
  void foreignAndTrashedCapturesCannotReadOrRetryAndBusyLeaseConflicts() {
    String foreign = UUID.randomUUID().toString();
    when(captures.findOwned("other", foreign)).thenReturn(Optional.empty());
    assertThatThrownBy(() -> service.get("other", foreign)).isInstanceOf(BusinessException.class);
    Capture capture =
        Capture.create(
            "owner",
            new CaptureInput(
                UUID.randomUUID().toString(),
                "https://example.test/",
                CaptureSource.WEB,
                "https://example.test/",
                null,
                null,
                List.of()),
            clock.instant());
    String id = capture.id();
    String captureId = id;
    when(captures.lockOwner("owner")).thenReturn(true);
    when(captures.findOwned("owner", id)).thenReturn(Optional.of(capture));
    when(previews.retry("owner", id, clock.instant())).thenReturn(false);
    assertThatThrownBy(() -> service.retry("owner", captureId))
        .isInstanceOf(BusinessException.class);
    Capture trashed = capture.transition(1, CaptureAction.TRASH, clock.instant());
    when(captures.findOwned("owner", id)).thenReturn(Optional.of(trashed));
    assertThatThrownBy(() -> service.get("owner", captureId)).isInstanceOf(BusinessException.class);
  }
}
