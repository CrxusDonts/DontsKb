package com.donts.backend.capture.infrastructure.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.capture.application.CaptureQueryService;
import com.donts.backend.capture.application.port.CaptureWorkerSignal;
import com.donts.backend.capture.application.snapshot.CaptureSnapshotService;
import com.donts.backend.capture.application.snapshot.port.WebPageFetcher;
import com.donts.backend.capture.application.snapshot.port.WebPageFetcher.FetchedImage;
import com.donts.backend.capture.application.snapshot.port.WebPageFetcher.FetchedPage;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureKind;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.capture.domain.snapshot.model.CaptureSnapshot;
import com.donts.backend.capture.domain.snapshot.model.PublicWebTarget;
import com.donts.backend.capture.domain.snapshot.model.SnapshotError;
import com.donts.backend.capture.domain.snapshot.model.SnapshotFailure;
import com.donts.backend.capture.domain.snapshot.model.SnapshotJob;
import com.donts.backend.capture.domain.snapshot.model.SnapshotOrigin;
import com.donts.backend.capture.domain.snapshot.model.SnapshotStatus;
import com.donts.backend.capture.domain.snapshot.repository.CaptureSnapshotRepository;
import com.donts.backend.capture.infrastructure.media.ImageInspector;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.net.OutboundProxyConfig;
import com.donts.backend.common.net.OutboundProxyResolver;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.InetAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;

class WebMetadataAndSnapshotFlowTest {
  private static final Instant NOW = Instant.parse("2026-11-21T12:00:00Z");

  @Test
  void publicWebTargetRejectsPrivateHostsAndStripsFragment() {
    for (String unsafe :
        List.of(
            "ftp://example.com/a",
            "https://user:pass@example.com/",
            "https://example.com:8443/",
            "http://localhost/admin",
            "http://127.0.0.1/a",
            "http://10.0.0.5/a",
            "http://100.64.0.1/a",
            "http://172.16.0.1/a",
            "http://192.168.1.1/a",
            "http://198.18.0.1/a",
            "http://169.254.169.254/latest/meta-data",
            "http://internal.service.local/",
            "http://metadata.internal/",
            "http://host.invalid/",
            "http://1.0.0.127.in-addr.arpa/",
            "http://[::1]/",
            "http://[fc00::1]/",
            "http://[fe80::1]/",
            "http://[3ffe::1]/",
            "http://[3fff::1]/",
            "http://0177.0.0.1/")) {
      assertThatThrownBy(() -> PublicWebTarget.parse(unsafe))
          .as("unsafe target %s", unsafe)
          .isInstanceOfSatisfying(
              SnapshotFailure.class,
              err -> assertThat(err.getReason()).isEqualTo(SnapshotError.BLOCKED_TARGET));
    }

    assertThat(PublicWebTarget.parse("https://example.com/a?x=1#section").toString())
        .isEqualTo("https://example.com/a?x=1");
    assertThat(PublicWebTarget.parse("https://93.184.216.34/doc").toString())
        .isEqualTo("https://93.184.216.34/doc");
  }

  @Test
  void safeWebFetcherRejectsMixedDnsBlocksPrivateRedirectAndEnforcesHopLimit() throws Exception {
    WebTransport transport = mock(WebTransport.class);
    InetAddress pubIp =
        InetAddress.getByAddress("example.com", new byte[] {93, (byte) 184, (byte) 216, 34});
    InetAddress privIp = InetAddress.getByAddress("example.com", new byte[] {10, 0, 0, 1});

    ObjectProvider<OutboundProxyResolver> emptyProxy =
        new org.springframework.beans.factory.support.StaticListableBeanFactory()
            .getBeanProvider(OutboundProxyResolver.class);

    SafeWebFetcher mixedDnsFetcher =
        new SafeWebFetcher(transport, emptyProxy) {
          @Override
          List<InetAddress> resolveHost(String host) {
            return List.of(pubIp, privIp);
          }

          @Override
          Duration totalTimeout() {
            return Duration.ofSeconds(5);
          }
        };
    assertThatThrownBy(() -> mixedDnsFetcher.fetch("https://example.com/article"))
        .isInstanceOfSatisfying(
            SnapshotFailure.class,
            err -> assertThat(err.getReason()).isEqualTo(SnapshotError.BLOCKED_TARGET));
    verify(transport, never()).send(any(), any(), any(), any());

    SafeWebFetcher redirectToLoopback =
        new SafeWebFetcher(transport, emptyProxy) {
          @Override
          List<InetAddress> resolveHost(String host) {
            return List.of(pubIp);
          }

          @Override
          Duration totalTimeout() {
            return Duration.ofSeconds(5);
          }
        };
    when(transport.send(eq(URI.create("https://example.com/start")), any(), any(), any()))
        .thenReturn(new WebTransport.Response(302, null, "http://127.0.0.1/secret", new byte[0]));
    assertThatThrownBy(() -> redirectToLoopback.fetch("https://example.com/start"))
        .isInstanceOfSatisfying(
            SnapshotFailure.class,
            err -> assertThat(err.getReason()).isEqualTo(SnapshotError.BLOCKED_TARGET));

    AtomicInteger hops = new AtomicInteger();
    SafeWebFetcher tooManyRedirects =
        new SafeWebFetcher(
            (uri, addrs, deadline, spec) ->
                new WebTransport.Response(302, null, "/hop-" + hops.incrementAndGet(), new byte[0]),
            emptyProxy) {
          @Override
          List<InetAddress> resolveHost(String host) {
            return List.of(pubIp);
          }

          @Override
          Duration totalTimeout() {
            return Duration.ofSeconds(5);
          }
        };
    assertThatThrownBy(() -> tooManyRedirects.fetch("https://example.com/start"))
        .isInstanceOfSatisfying(
            SnapshotFailure.class,
            err -> assertThat(err.getReason()).isEqualTo(SnapshotError.TOO_MANY_REDIRECTS));
  }

  @Test
  void snapshotServiceServerCrawlUploadsCoverAndWakesEnrichment() throws Exception {
    CaptureRepository captures = mock(CaptureRepository.class);
    CaptureSnapshotRepository snapshots = mock(CaptureSnapshotRepository.class);
    CaptureQueryService queries = mock(CaptureQueryService.class);
    WebPageFetcher fetcher = mock(WebPageFetcher.class);
    AssetApi assetApi = mock(AssetApi.class);
    @SuppressWarnings("unchecked")
    ObjectProvider<AssetApi> assetProvider = mock(ObjectProvider.class);
    when(assetProvider.getIfAvailable()).thenReturn(assetApi);
    CaptureWorkerSignal signal = mock(CaptureWorkerSignal.class);

    CaptureSnapshotService service =
        new CaptureSnapshotService(
            captures,
            snapshots,
            queries,
            fetcher,
            new JsoupReadableExtractor(),
            new ImageInspector(),
            assetProvider,
            signal,
            Clock.fixed(NOW, ZoneOffset.UTC));

    String captureId = "00000000-0000-4000-8000-000000000001";
    String ownerId = "00000000-0000-4000-8000-000000000099";
    SnapshotJob job =
        SnapshotJob.builder()
            .captureId(captureId)
            .ownerId(ownerId)
            .sourceUrl("https://example.com/post")
            .origin(SnapshotOrigin.SERVER)
            .attempts(1)
            .leaseOwner("worker-1")
            .build();
    when(snapshots.claim(any(), eq(NOW), any())).thenReturn(Optional.of(job));

    String html =
        """
        <html><head>
          <meta property="og:title" content="收集引擎设计" />
          <meta property="og:image" content="https://cdn.example.com/cover.png" />
        </head><body><article><p>完整网页正文段落内容，超过二十个字并带标点。</p></article></body></html>
        """;
    when(fetcher.fetch(ownerId, "https://example.com/post"))
        .thenReturn(
            new FetchedPage(
                URI.create("https://example.com/post"),
                "text/html; charset=utf-8",
                html.getBytes(StandardCharsets.UTF_8)));

    BufferedImage coverImg = new BufferedImage(300, 150, BufferedImage.TYPE_INT_RGB);
    ByteArrayOutputStream coverBytesOut = new ByteArrayOutputStream();
    ImageIO.write(coverImg, "png", coverBytesOut);
    byte[] coverBytes = coverBytesOut.toByteArray();
    when(fetcher.fetchImage(ownerId, "https://cdn.example.com/cover.png"))
        .thenReturn(
            new FetchedImage(
                URI.create("https://cdn.example.com/cover.png"), "image/png", coverBytes));
    String coverAssetId = "00000000-0000-4000-8000-000000000777";
    when(assetApi.upload(eq(ownerId), any(), eq("image/png"), eq(coverBytes)))
        .thenReturn(
            AssetView.builder()
                .id(coverAssetId)
                .fileName("capture-cover.png")
                .contentType("image/png")
                .size(coverBytes.length)
                .createdAt(NOW)
                .build());
    when(snapshots.complete(eq(job), any())).thenReturn(true);

    assertThat(service.runOne()).isTrue();

    ArgumentCaptor<CaptureSnapshot> savedCaptor = ArgumentCaptor.forClass(CaptureSnapshot.class);
    verify(snapshots).complete(eq(job), savedCaptor.capture());
    CaptureSnapshot saved = savedCaptor.getValue();
    assertThat(saved.status()).isEqualTo(SnapshotStatus.READY);
    assertThat(saved.origin()).isEqualTo(SnapshotOrigin.SERVER);
    assertThat(saved.title()).isEqualTo("收集引擎设计");
    assertThat(saved.coverAssetId()).isEqualTo(coverAssetId);
    assertThat(saved.coverWidth()).isEqualTo(300);
    assertThat(saved.coverHeight()).isEqualTo(150);
    assertThat(saved.coverImageUrl()).isNull();
    assertThat(saved.readableMarkdown()).contains("完整网页正文段落内容");
    verify(signal).signalEnrichment();
  }

  @Test
  void extensionDraftWithCoverDownloadsOnlyImageAndToleratesCoverFailure() {
    CaptureRepository captures = mock(CaptureRepository.class);
    CaptureSnapshotRepository snapshots = mock(CaptureSnapshotRepository.class);
    CaptureQueryService queries = mock(CaptureQueryService.class);
    WebPageFetcher fetcher = mock(WebPageFetcher.class);
    @SuppressWarnings("unchecked")
    ObjectProvider<AssetApi> assetProvider = mock(ObjectProvider.class);
    CaptureWorkerSignal signal = mock(CaptureWorkerSignal.class);

    CaptureSnapshotService service =
        new CaptureSnapshotService(
            captures,
            snapshots,
            queries,
            fetcher,
            new JsoupReadableExtractor(),
            new ImageInspector(),
            assetProvider,
            signal,
            Clock.fixed(NOW, ZoneOffset.UTC));

    SnapshotJob job =
        SnapshotJob.builder()
            .captureId("00000000-0000-4000-8000-000000000002")
            .ownerId("owner-1")
            .sourceUrl("https://example.com/ext")
            .origin(SnapshotOrigin.EXTENSION)
            .title("扩展正文标题")
            .coverImageUrl("https://cdn.example.com/bad-cover.png")
            .readableMarkdown("扩展端已提取的正文 Markdown")
            .attempts(1)
            .leaseOwner("worker-1")
            .build();
    when(snapshots.claim(any(), eq(NOW), any())).thenReturn(Optional.of(job));
    when(fetcher.fetchImage("owner-1", "https://cdn.example.com/bad-cover.png"))
        .thenThrow(new SnapshotFailure(SnapshotError.INVALID_IMAGE));
    when(snapshots.complete(eq(job), any())).thenReturn(true);

    assertThat(service.runOne()).isTrue();
    verify(fetcher, never()).fetch(any());
    verify(fetcher, never()).fetch(any(), any());
    ArgumentCaptor<CaptureSnapshot> savedCaptor = ArgumentCaptor.forClass(CaptureSnapshot.class);
    verify(snapshots).complete(eq(job), savedCaptor.capture());
    assertThat(savedCaptor.getValue().status()).isEqualTo(SnapshotStatus.READY);
    assertThat(savedCaptor.getValue().origin()).isEqualTo(SnapshotOrigin.EXTENSION);
    assertThat(savedCaptor.getValue().readableMarkdown()).isEqualTo("扩展端已提取的正文 Markdown");
    assertThat(savedCaptor.getValue().coverAssetId()).isNull();
    verify(signal).signalEnrichment();
  }

  @Test
  void snapshotRetryableVsPermanentErrorsAndRefreshConflicts() {
    CaptureRepository captures = mock(CaptureRepository.class);
    CaptureSnapshotRepository snapshots = mock(CaptureSnapshotRepository.class);
    CaptureQueryService queries = mock(CaptureQueryService.class);
    WebPageFetcher fetcher = mock(WebPageFetcher.class);
    @SuppressWarnings("unchecked")
    ObjectProvider<AssetApi> assetProvider = mock(ObjectProvider.class);
    CaptureWorkerSignal signal = mock(CaptureWorkerSignal.class);

    CaptureSnapshotService service =
        new CaptureSnapshotService(
            captures,
            snapshots,
            queries,
            fetcher,
            new JsoupReadableExtractor(),
            new ImageInspector(),
            assetProvider,
            signal,
            Clock.fixed(NOW, ZoneOffset.UTC));

    SnapshotJob retryJob =
        SnapshotJob.builder()
            .captureId("00000000-0000-4000-8000-000000000003")
            .ownerId("owner-1")
            .sourceUrl("https://example.com/flaky")
            .origin(SnapshotOrigin.SERVER)
            .attempts(1)
            .leaseOwner("worker-1")
            .build();
    when(snapshots.claim(any(), eq(NOW), any())).thenReturn(Optional.of(retryJob));
    when(fetcher.fetch("owner-1", "https://example.com/flaky"))
        .thenThrow(new SnapshotFailure(SnapshotError.HTTP_5XX));

    assertThat(service.runOne()).isTrue();
    verify(snapshots).scheduleRetry(eq(retryJob), eq("http_5xx"), any(), eq(NOW));
    verify(signal, never()).signalEnrichment();

    SnapshotJob permanentJob =
        SnapshotJob.builder()
            .captureId("00000000-0000-4000-8000-000000000004")
            .ownerId("owner-1")
            .sourceUrl("http://127.0.0.1/blocked")
            .origin(SnapshotOrigin.SERVER)
            .attempts(1)
            .leaseOwner("worker-1")
            .build();
    when(snapshots.claim(any(), eq(NOW), any())).thenReturn(Optional.of(permanentJob));
    when(fetcher.fetch("owner-1", "http://127.0.0.1/blocked"))
        .thenThrow(new SnapshotFailure(SnapshotError.BLOCKED_TARGET));
    when(snapshots.complete(eq(permanentJob), any())).thenReturn(true);

    assertThat(service.runOne()).isTrue();
    verify(snapshots, times(1)).complete(eq(permanentJob), any());
    verify(signal, times(1)).signalEnrichment();

    String id = "00000000-0000-4000-8000-000000000005";
    when(captures.lockOwner("owner-1")).thenReturn(true);
    when(captures.findOwned("owner-1", id))
        .thenReturn(
            Optional.of(
                new Capture(
                    id,
                    "owner-1",
                    CaptureKind.LINK,
                    "https://example.com",
                    "https://example.com",
                    "example.com",
                    null,
                    false,
                    false,
                    1L,
                    null,
                    NOW,
                    NOW,
                    List.of(),
                    List.of())));
    when(snapshots.scheduleRefresh("owner-1", id, NOW)).thenReturn(false);

    assertThatThrownBy(() -> service.refreshSnapshot("owner-1", id))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
    verify(signal, never()).signalSnapshotAfterCommit();

    when(snapshots.scheduleRefresh("owner-1", id, NOW)).thenReturn(true);
    service.refreshSnapshot("owner-1", id);
    verify(signal).signalSnapshotAfterCommit();
  }

  @Test
  void compensatesOrphanCoverAssetWhenCompleteFailsAndReleasesLeaseOnInterrupt() throws Exception {
    CaptureRepository captures = mock(CaptureRepository.class);
    CaptureSnapshotRepository snapshots = mock(CaptureSnapshotRepository.class);
    CaptureQueryService queries = mock(CaptureQueryService.class);
    WebPageFetcher fetcher = mock(WebPageFetcher.class);
    AssetApi assetApi = mock(AssetApi.class);
    @SuppressWarnings("unchecked")
    ObjectProvider<AssetApi> assetProvider = mock(ObjectProvider.class);
    when(assetProvider.getIfAvailable()).thenReturn(assetApi);
    CaptureWorkerSignal signal = mock(CaptureWorkerSignal.class);

    CaptureSnapshotService service =
        new CaptureSnapshotService(
            captures,
            snapshots,
            queries,
            fetcher,
            new JsoupReadableExtractor(),
            new ImageInspector(),
            assetProvider,
            signal,
            Clock.fixed(NOW, ZoneOffset.UTC));

    String captureId1 = "00000000-0000-4000-8000-000000000091";
    SnapshotJob staleLeaseJob =
        SnapshotJob.builder()
            .captureId(captureId1)
            .ownerId("owner-1")
            .sourceUrl("https://example.com/orphan")
            .origin(SnapshotOrigin.SERVER)
            .attempts(1)
            .leaseOwner("worker-1")
            .build();
    when(snapshots.claim(any(), eq(NOW), any())).thenReturn(Optional.of(staleLeaseJob));
    when(fetcher.fetch("owner-1", "https://example.com/orphan"))
        .thenReturn(
            new FetchedPage(
                URI.create("https://example.com/orphan"),
                "text/html; charset=utf-8",
                """
                <html><head><title>Orphan Cover</title>
                <meta property="og:image" content="https://cdn.example.com/cover.png" />
                </head><body><article><p>Hello world</p></article></body></html>
                """
                    .getBytes(StandardCharsets.UTF_8)));
    BufferedImage img = new BufferedImage(8, 8, BufferedImage.TYPE_INT_RGB);
    ByteArrayOutputStream pngOut = new ByteArrayOutputStream();
    ImageIO.write(img, "png", pngOut);
    byte[] png = pngOut.toByteArray();
    when(fetcher.fetchImage("owner-1", "https://cdn.example.com/cover.png"))
        .thenReturn(
            new FetchedImage(URI.create("https://cdn.example.com/cover.png"), "image/png", png));
    when(assetApi.upload(eq("owner-1"), eq("capture-cover.png"), eq("image/png"), any()))
        .thenReturn(
            AssetView.builder()
                .id("orphan-cover-1")
                .fileName("capture-cover.png")
                .contentType("image/png")
                .size(png.length)
                .sha256("a".repeat(64))
                .createdAt(NOW)
                .build());
    when(snapshots.complete(eq(staleLeaseJob), any())).thenReturn(false);

    assertThat(service.runOne()).isTrue();
    verify(assetApi).discardUnreferenced("owner-1", "orphan-cover-1");
    verify(signal, never()).signalEnrichment();

    // 若 snapshots.complete 抛异常（例如卡片已物理删除导致外键异常），仍补偿删除刚上传的孤儿封面。
    String captureId2 = "00000000-0000-4000-8000-000000000092";
    SnapshotJob deletedCaptureJob =
        SnapshotJob.builder()
            .captureId(captureId2)
            .ownerId("owner-1")
            .sourceUrl("https://example.com/deleted")
            .origin(SnapshotOrigin.SERVER)
            .attempts(1)
            .leaseOwner("worker-2")
            .build();
    when(snapshots.claim(any(), eq(NOW), any())).thenReturn(Optional.of(deletedCaptureJob));
    when(fetcher.fetch("owner-1", "https://example.com/deleted"))
        .thenReturn(
            new FetchedPage(
                URI.create("https://example.com/deleted"),
                "text/html; charset=utf-8",
                """
                <html><head><title>Deleted Capture</title>
                <meta property="og:image" content="https://cdn.example.com/cover2.png" />
                </head><body><article><p>Body</p></article></body></html>
                """
                    .getBytes(StandardCharsets.UTF_8)));
    when(fetcher.fetchImage("owner-1", "https://cdn.example.com/cover2.png"))
        .thenReturn(
            new FetchedImage(URI.create("https://cdn.example.com/cover2.png"), "image/png", png));
    when(assetApi.upload(eq("owner-1"), eq("capture-cover.png"), eq("image/png"), any()))
        .thenReturn(
            AssetView.builder()
                .id("orphan-cover-2")
                .fileName("capture-cover.png")
                .contentType("image/png")
                .size(png.length)
                .sha256("b".repeat(64))
                .createdAt(NOW)
                .build());
    when(snapshots.complete(eq(deletedCaptureJob), any()))
        .thenThrow(new IllegalStateException("capture deleted"));

    assertThat(service.runOne()).isTrue();
    verify(assetApi).discardUnreferenced("owner-1", "orphan-cover-2");

    // 停机中断时释放租约回退到 pending，不触发 handleFailure / scheduleRetry。
    String captureId3 = "00000000-0000-4000-8000-000000000093";
    SnapshotJob interruptedJob =
        SnapshotJob.builder()
            .captureId(captureId3)
            .ownerId("owner-1")
            .sourceUrl("https://example.com/slow")
            .origin(SnapshotOrigin.SERVER)
            .attempts(1)
            .leaseOwner("worker-3")
            .build();
    when(snapshots.claim(any(), eq(NOW), any())).thenReturn(Optional.of(interruptedJob));
    when(fetcher.fetch("owner-1", "https://example.com/slow"))
        .thenAnswer(
            inv -> {
              Thread.currentThread().interrupt();
              throw new IllegalStateException(new InterruptedException("shutdown"));
            });
    try {
      assertThat(service.runOne()).isFalse();
      assertThat(Thread.currentThread().isInterrupted()).isTrue();
    } finally {
      Thread.interrupted();
    }
    verify(snapshots).releaseLease(interruptedJob, NOW);
    verify(snapshots, never()).scheduleRetry(eq(interruptedJob), any(), any(), any());
  }

  @Test
  void safeWebFetcherRoutesHttpsThroughOutboundProxyWithPinnedDnsAndKeepsHttpDirect()
      throws Exception {
    InetAddress proxyIp =
        InetAddress.getByAddress("proxy.example.com", new byte[] {104, 21, 10, 20});
    InetAddress originIp =
        InetAddress.getByAddress("plain.example.com", new byte[] {93, (byte) 184, (byte) 216, 34});
    List<String> resolvedHosts = new java.util.ArrayList<>();
    WebTransport transport = mock(WebTransport.class);
    var proxyFactory = new org.springframework.beans.factory.support.StaticListableBeanFactory();
    proxyFactory.addBean(
        "proxyResolver",
        (OutboundProxyResolver)
            owner ->
                "owner-proxy".equals(owner)
                    ? Optional.of(
                        new OutboundProxyConfig("https://proxy.example.com", "secret-proxy-tok"))
                    : Optional.empty());
    SafeWebFetcher fetcher =
        new SafeWebFetcher(transport, proxyFactory.getBeanProvider(OutboundProxyResolver.class)) {
          @Override
          List<InetAddress> resolveHost(String host) {
            resolvedHosts.add(host);
            return "proxy.example.com".equals(host) ? List.of(proxyIp) : List.of(originIp);
          }

          @Override
          Duration totalTimeout() {
            return Duration.ofSeconds(5);
          }
        };

    when(transport.send(
            eq(
                URI.create(
                    "https://proxy.example.com/fetch?url=https%3A%2F%2Fdocs.example.com%2Fp")),
            eq(List.of(proxyIp)),
            any(),
            any()))
        .thenReturn(
            new WebTransport.Response(
                200,
                "text/html; charset=utf-8",
                null,
                "<p>ok</p>".getBytes(StandardCharsets.UTF_8)));

    FetchedPage proxied = fetcher.fetch("owner-proxy", "https://docs.example.com/p#frag");
    assertThat(proxied.url()).isEqualTo(URI.create("https://docs.example.com/p"));
    assertThat(resolvedHosts).containsExactly("proxy.example.com");

    ArgumentCaptor<WebTransport.FetchSpec> specCaptor =
        ArgumentCaptor.forClass(WebTransport.FetchSpec.class);
    verify(transport)
        .send(
            eq(
                URI.create(
                    "https://proxy.example.com/fetch?url=https%3A%2F%2Fdocs.example.com%2Fp")),
            eq(List.of(proxyIp)),
            any(),
            specCaptor.capture());
    assertThat(specCaptor.getValue().authorizationHeader()).isEqualTo("Bearer secret-proxy-tok");
    assertThat(specCaptor.getValue().toString()).doesNotContain("secret-proxy-tok");

    when(transport.send(
            eq(
                URI.create(
                    "https://proxy.example.com/fetch?url=https%3A%2F%2Fcdn.example.com%2Fhuge.png")),
            eq(List.of(proxyIp)),
            any(),
            any()))
        .thenReturn(new WebTransport.Response(413, "application/json", null, new byte[0]));
    assertThatThrownBy(() -> fetcher.fetchImage("owner-proxy", "https://cdn.example.com/huge.png"))
        .isInstanceOfSatisfying(
            SnapshotFailure.class,
            err -> assertThat(err.getReason()).isEqualTo(SnapshotError.TOO_LARGE));

    // HTTP 明文网页即使开启出站代理也保持直连（Worker /fetch 仅接受 https://）。
    when(transport.send(
            eq(URI.create("http://plain.example.com/a")), eq(List.of(originIp)), any(), any()))
        .thenReturn(
            new WebTransport.Response(
                200, "text/html", null, "<p>http</p>".getBytes(StandardCharsets.UTF_8)));
    FetchedPage directHttp = fetcher.fetch("owner-proxy", "http://plain.example.com/a");
    assertThat(directHttp.url()).isEqualTo(URI.create("http://plain.example.com/a"));
    assertThat(resolvedHosts)
        .containsExactly("proxy.example.com", "proxy.example.com", "plain.example.com");
  }
}
