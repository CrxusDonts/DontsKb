package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.sandbox.SandboxRuns;
import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.*;
import com.donts.backend.agent.application.serviceconfig.ToolServiceSettings;
import com.donts.backend.agent.application.serviceconfig.dto.*;
import com.donts.backend.agent.application.serviceconfig.port.*;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.sandbox.E2bRunSession;
import com.donts.backend.agent.infrastructure.sandbox.E2bSessionBridge;
import com.donts.backend.agent.infrastructure.sandbox.FencedSandbox;
import com.donts.backend.agent.infrastructure.sandbox.SandboxStateVault;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bCreatePolicy;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bExecutionSession;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bRuntime;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxProperties;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetDownload;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import okhttp3.*;
import okio.Buffer;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;

class SandboxWorkspaceEvolutionTest {
  static final String OWNER = "00000000-0000-4000-8000-000000000001";
  static final String CONV = "00000000-0000-4000-8000-000000000002";
  static final String TASK_1 = "00000000-0000-4000-8000-000000000003";
  static final String TASK_2 = "00000000-0000-4000-8000-000000000004";
  static final String RUN_1 = "00000000-0000-4000-8000-000000000005";
  static final String RUN_2 = "00000000-0000-4000-8000-000000000006";

  @Test
  void e2bCreatePolicyTogglesOutboundInternetWhileKeepingPublicTrafficDisabled() throws Exception {
    Map<String, Object> offlinePayload =
        interceptCreateBody(
            new E2bCreatePolicy("op-1", true, Instant.now().plusSeconds(300), false));
    assertThat(offlinePayload)
        .containsEntry("allow_internet_access", false)
        .containsEntry("secure", true);
    @SuppressWarnings("unchecked")
    Map<String, Object> offlineNet = (Map<String, Object>) offlinePayload.get("network");
    assertThat(offlineNet)
        .containsEntry("allowPublicTraffic", false)
        .containsEntry("denyOut", List.of("0.0.0.0/0"));

    Map<String, Object> onlinePayload =
        interceptCreateBody(
            new E2bCreatePolicy("op-2", true, Instant.now().plusSeconds(300), true));
    assertThat(onlinePayload)
        .containsEntry("allow_internet_access", true)
        .containsEntry("secure", true);
    @SuppressWarnings("unchecked")
    Map<String, Object> onlineNet = (Map<String, Object>) onlinePayload.get("network");
    assertThat(onlineNet).containsEntry("allowPublicTraffic", false).doesNotContainKey("denyOut");
  }

  @Test
  void toolServiceSettingsAllowsInternetOnlyForE2bAndRejectsForTavily() {
    var store = mock(ToolServiceSettingsStore.class);
    var credentials = mock(ToolServiceCredentials.class);
    var identity = mock(ExecutionIdentity.class);
    when(identity.isActive(any())).thenReturn(true);
    when(store.lock(OWNER, ToolServiceProvider.E2B)).thenReturn(0L);
    when(store.lock(OWNER, ToolServiceProvider.TAVILY)).thenReturn(0L);
    when(store.operation(any(), any(), any())).thenReturn(Optional.empty());
    when(store.current(any(), any())).thenReturn(Optional.empty());
    when(credentials.available()).thenReturn(true);
    when(credentials.encrypt(anyString(), any(), anyString(), anyString()))
        .thenReturn("sealed-key");
    var savedVersion = new AtomicReference<ToolServiceVersion>();
    doAnswer(
            inv -> {
              savedVersion.set(inv.getArgument(0));
              return null;
            })
        .when(store)
        .save(any(), anyLong());
    var service =
        new ToolServiceSettings(
            store,
            credentials,
            identity,
            new com.donts.backend.agent.infrastructure.serviceconfig.McpOutboundProxyEndpointPolicy(
                new com.donts.backend.agent.infrastructure.skill.AgentSkillProperties()));
    var session = new ExecutionIdentity.SessionReference(OWNER, "digest");

    var tavilyCmd =
        ToolServiceSettingsCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(0)
            .enabled(true)
            .apiKey("tvly-key")
            .allowInternet(true)
            .build();
    assertThatThrownBy(() -> service.save(session, "tavily", tavilyCmd))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.INVALID_INPUT);

    var e2bCmd =
        ToolServiceSettingsCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(0)
            .enabled(true)
            .apiKey("e2b-key")
            .templateId("dontskb-template")
            .allowInternet(true)
            .build();
    ToolServiceSettingsView saved = service.save(session, "e2b", e2bCmd);
    assertThat(saved.allowInternet()).isTrue();
    assertThat(saved.templateId()).isEqualTo("dontskb-template");
    assertThat(savedVersion.get().allowInternet()).isTrue();
  }

  @Test
  void sandboxRunsReusesSameConversationIdleRunAndEvictsOnIncompatibleSettingsOrExpiry() {
    var store = mock(SandboxStore.class);
    var tasks = mock(TaskFence.class);
    var identity = mock(ExecutionIdentity.class);
    var availability = mock(SandboxAvailability.class);
    var control = mock(SandboxControl.class);
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(identity.isActive(any())).thenReturn(true);
    when(availability.available(OWNER)).thenReturn(true);
    when(availability.credentialVersion(eq(OWNER), any())).thenReturn("cred-v1");
    when(availability.taskAllowInternet(eq(OWNER), any())).thenReturn(false);
    when(store.options(any(), any())).thenReturn(ExecutionInputs.empty());
    when(store.template(any(), any())).thenReturn("tpl-v1");
    when(store.epoch(any(), any())).thenReturn(1);
    when(store.remainingMillis(any(), any())).thenReturn(600_000L);

    Instant base = Instant.parse("2026-11-20T00:00:00Z");
    var byId = new LinkedHashMap<String, SandboxRun>();
    when(store.activeOwner(OWNER))
        .thenAnswer(
            c ->
                byId.values().stream()
                    .filter(r -> !"closed".equals(r.status()) && !"failed".equals(r.status()))
                    .findFirst());
    when(store.find(eq(OWNER), anyString()))
        .thenAnswer(c -> Optional.ofNullable(byId.get(c.getArgument(1))));
    doAnswer(
            c -> {
              SandboxRun run = c.getArgument(0);
              byId.put(run.id(), run);
              return null;
            })
        .when(store)
        .insert(any());
    when(store.save(any(), anyLong()))
        .thenAnswer(
            c -> {
              SandboxRun run = c.getArgument(0);
              byId.put(run.id(), run);
              return true;
            });

    var runs =
        new SandboxRuns(
            tasks, store, identity, availability, control, Clock.fixed(base, ZoneOffset.UTC));
    var lease1 =
        RunLease.builder()
            .ownerId(OWNER)
            .conversationId(CONV)
            .taskId(TASK_1)
            .runId(RUN_1)
            .fencing(1)
            .goalRevision(1)
            .build();
    SandboxRun first = runs.begin(lease1);
    assertThat(first.status()).isEqualTo(SandboxRunStatus.CREATING.getCode());
    assertThat(runs.dispatching(lease1, first.id())).isTrue();
    runs.confirmedConnection(lease1, first.id(), "remote-abc", "sealed-abc", base.plusSeconds(600));
    runs.running(lease1, first.id());
    assertThat(byId.get(first.id()).status()).isEqualTo(SandboxRunStatus.RUNNING.getCode());

    // 1. Park idle for 5 minutes
    when(control.renew(eq(OWNER), eq("cred-v1"), eq("remote-abc"), anyInt()))
        .thenReturn(base.plusSeconds(600));
    assertThat(runs.parkIdle(lease1, first.id(), Duration.ofMinutes(5))).isTrue();
    assertThat(byId.get(first.id()).status()).isEqualTo(SandboxRunStatus.IDLE.getCode());
    assertThat(byId.get(first.id()).idleUntil()).isEqualTo(base.plus(Duration.ofMinutes(5)));

    // 2. Same conversation + compatible settings reuses remoteId without killing!
    var lease2 =
        RunLease.builder()
            .ownerId(OWNER)
            .conversationId(CONV)
            .taskId(TASK_2)
            .runId(RUN_2)
            .fencing(2)
            .goalRevision(1)
            .build();
    SandboxRun reused = runs.begin(lease2);
    assertThat(reused.status()).isEqualTo(SandboxRunStatus.RUNNING.getCode());
    assertThat(reused.remoteId()).isEqualTo("remote-abc");
    assertThat(reused.sealedState()).isEqualTo("sealed-abc");
    assertThat(reused.reusedFromRunId()).isEqualTo(first.id());
    assertThat(byId.get(first.id()).status()).isEqualTo(SandboxRunStatus.CLOSED.getCode());
    assertThat(byId.get(first.id()).outcome())
        .isEqualTo(SandboxFailureCode.REUSED_BY_NEXT_TASK.getCode());
    verify(control, never()).kill(any(), any(), any());

    // 3. Park idle again, then toggle allowInternet -> must evict & kill old remote
    runs.parkIdle(lease2, reused.id(), Duration.ofMinutes(5));
    when(availability.taskAllowInternet(eq(OWNER), eq("task-3"))).thenReturn(true);
    var lease3 = lease2.toBuilder().taskId("task-3").runId("run-3").build();
    SandboxRun fresh = runs.begin(lease3);
    assertThat(fresh.status()).isEqualTo(SandboxRunStatus.CREATING.getCode());
    assertThat(fresh.allowInternet()).isTrue();
    assertThat(fresh.reusedFromRunId()).isNull();
    verify(control, times(1)).kill(OWNER, "cred-v1", "remote-abc");

    // 4. Expired idle run is cleaned up by recoverExpired
    SandboxRun expiredIdle =
        SandboxRun.builder()
            .id("expired-idle")
            .ownerId(OWNER)
            .conversationId(CONV)
            .taskId("task-old")
            .credentialVersion("cred-v1")
            .status(SandboxRunStatus.IDLE.getCode())
            .remoteId("remote-expired")
            .deadline(base.plusSeconds(300))
            .idleUntil(base.minusSeconds(10))
            .revision(3)
            .build();
    byId.put(expiredIdle.id(), expiredIdle);
    when(store.cleanupCandidates()).thenReturn(List.of(expiredIdle));
    when(store.claimCleanup(expiredIdle.id())).thenReturn(OptionalLong.of(1L));
    runs.recoverExpired();
    verify(control).kill(OWNER, "cred-v1", "remote-expired");
    assertThat(byId.get(expiredIdle.id()).status()).isEqualTo(SandboxRunStatus.CLOSED.getCode());
    assertThat(byId.get(expiredIdle.id()).outcome())
        .isEqualTo(SandboxFailureCode.IDLE_EXPIRED.getCode());
  }

  @Test
  void workspaceInputNamingAndFilesProjectReadableInputsDocumentImagesAndIncrementalMaterials()
      throws Exception {
    Set<String> used = new HashSet<>();
    String first = WorkspaceInputNaming.assetSandboxPath("11111111-1111", "Q1 销售报表.xlsx", used);
    String dup = WorkspaceInputNaming.assetSandboxPath("22222222-2222", "Q1 销售报表.xlsx", used);
    String secret = WorkspaceInputNaming.assetSandboxPath("33333333-3333", "../.env", used);
    assertThat(first).startsWith("inputs/files/").endsWith(".xlsx");
    assertThat(dup).startsWith("inputs/files/").endsWith(".xlsx").isNotEqualTo(first);
    assertThat(secret).startsWith("inputs/files/").doesNotContain("..").doesNotContain(".env");

    var sandboxes = mock(SandboxStore.class);
    var fence = mock(TaskFence.class);
    var taskMaterials = mock(TaskMaterialStore.class);
    var materialReader = mock(MaterialContentReader.class);
    var assets = mock(AssetApi.class);
    var knowledge = mock(KnowledgeApi.class);
    when(fence.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    String assetCsvId = "11111111-1111-4111-8111-111111111111";
    String imgId = "22222222-2222-4222-8222-222222222222";
    when(sandboxes.options(OWNER, TASK_1)).thenReturn(new ExecutionInputs(List.of(assetCsvId)));
    when(assets.read(OWNER, assetCsvId))
        .thenReturn(
            new AssetDownload(
                new AssetView(assetCsvId, "sales.csv", "text/csv", 7L, "sha-csv", null),
                "a,b\n1,2".getBytes(StandardCharsets.UTF_8)));
    when(assets.read(OWNER, imgId))
        .thenReturn(
            new AssetDownload(
                new AssetView(imgId, "chart.png", "image/png", 4L, "sha-img", null),
                new byte[] {(byte) 0x89, 0x50, 0x4E, 0x47}));
    when(assets.listOwned(eq(OWNER), eq(List.of(imgId))))
        .thenReturn(List.of(new AssetView(imgId, "chart.png", "image/png", 4L, "sha-img", null)));
    when(assets.listOwned(eq(OWNER), eq(List.of(assetCsvId))))
        .thenReturn(
            List.of(new AssetView(assetCsvId, "sales.csv", "text/csv", 7L, "sha-csv", null)));
    String mat1 = "33333333-3333-4333-8333-333333333333";
    String doc1 = "44444444-4444-4444-8444-444444444444";
    MaterialView docMat =
        MaterialView.builder()
            .id(mat1)
            .documentId(doc1)
            .title("季度复盘")
            .revision(3L)
            .sha256("sha-doc")
            .characters(10)
            .build();
    when(taskMaterials.materialViews(any())).thenReturn(List.of(docMat));
    MaterialContent docContentMat = new MaterialContent(docMat, "# 季度复盘", null);
    when(taskMaterials.readMaterial(OWNER, TASK_1, mat1)).thenReturn(docContentMat);
    when(materialReader.content(OWNER, docContentMat)).thenReturn("# 季度复盘");
    var imageNode =
        TiptapNodes.node(
            "assetImage",
            Map.of(
                "blockId",
                "blk-img",
                "assetId",
                imgId,
                "filename",
                "chart.png",
                "mimeType",
                "image/png",
                "size",
                4L),
            null,
            null,
            null);
    var docNode = TiptapNodes.node("doc", null, null, List.of(imageNode), null);
    when(knowledge.readSnapshot(OWNER, doc1))
        .thenReturn(
            new DocumentSnapshot(
                doc1, "季度复盘", new DocumentContent(4, docNode), 3L, Instant.now(), List.of()));

    var beanFactory = new StaticListableBeanFactory();
    beanFactory.addBean("assetApi", assets);
    beanFactory.addBean("assetUploadApi", mock(AssetUploadApi.class));
    beanFactory.addBean("knowledgeApi", knowledge);
    var workspaceFiles =
        new WorkspaceFiles(
            sandboxes,
            beanFactory.getBeanProvider(AssetApi.class),
            beanFactory.getBeanProvider(AssetUploadApi.class),
            fence,
            taskMaterials,
            materialReader,
            beanFactory.getBeanProvider(KnowledgeApi.class));

    var projected = new LinkedHashMap<String, byte[]>();
    var remote = mock(FencedSandbox.class);
    doAnswer(
            inv -> {
              projected.put(inv.getArgument(0), inv.getArgument(1));
              return null;
            })
        .when(remote)
        .projectReadOnly(anyString(), any());
    doAnswer(
            inv -> {
              List<WorkspaceFile> batch = inv.getArgument(0);
              for (WorkspaceFile file : batch) {
                projected.put(file.relativePath(), file.bytes());
              }
              return null;
            })
        .when(remote)
        .projectReadOnlyBatch(anyList());

    var lease =
        RunLease.builder()
            .ownerId(OWNER)
            .conversationId(CONV)
            .taskId(TASK_1)
            .runId(RUN_1)
            .goalRevision(1)
            .build();
    Set<String> ids = workspaceFiles.importInputs(lease, remote);
    assertThat(ids).containsExactly(mat1);
    assertThat(projected.keySet())
        .anyMatch(p -> p.equals("inputs/files/sales.csv"))
        .anyMatch(p -> p.startsWith("inputs/documents/") && p.endsWith(".md"))
        .anyMatch(p -> p.contains("_assets/") && p.endsWith("chart.png"))
        .contains("inputs/manifest.json");

    // Incremental sync when a new capture material is read mid-task
    String mat2 = "55555555-5555-4555-8555-555555555555";
    String cap1 = "66666666-6666-4666-8666-666666666666";
    MaterialView capMat =
        MaterialView.builder()
            .id(mat2)
            .captureId(cap1)
            .title("灵感卡片")
            .revision(1L)
            .sha256("sha-cap")
            .characters(4)
            .build();
    when(taskMaterials.materialViews(any())).thenReturn(List.of(docMat, capMat));
    MaterialContent capContentMat = new MaterialContent(capMat, "笔记内容", null);
    when(taskMaterials.readMaterial(OWNER, TASK_1, mat2)).thenReturn(capContentMat);
    when(materialReader.content(OWNER, capContentMat)).thenReturn("笔记内容");
    Set<String> trackedIds = new HashSet<>(ids);
    List<Map<String, Object>> synced =
        workspaceFiles.syncMaterials(lease, remote, trackedIds, null);
    assertThat(synced).hasSize(1);
    assertThat((String) synced.getFirst().get("path"))
        .startsWith("inputs/captures/")
        .endsWith(".md");
    // Refreshed manifest.json must preserve embedded document images from prior projection
    String manifestJson = new String(projected.get("inputs/manifest.json"), StandardCharsets.UTF_8);
    assertThat(manifestJson).contains("\"images\"").contains("chart.png");
    Map<?, ?>[] manifest = JsonUtils.fromJson(manifestJson, Map[].class);
    assertThat(manifest)
        .hasSize(3)
        .allSatisfy(item -> assertThat(projected).containsKey((String) item.get("path")));
    String capturePath = (String) synced.getFirst().get("path");
    assertThat(manifest)
        .extracting(item -> (String) item.get("path"))
        .contains("inputs/files/sales.csv", capturePath);
    assertThat(new String(projected.get(capturePath), StandardCharsets.UTF_8)).isEqualTo("笔记内容");
    verify(remote, times(2)).projectReadOnlyBatch(anyList());
    verify(remote, never()).projectReadOnly(anyString(), any());

    // Cumulative 32 MiB budget cannot be bypassed across incremental syncMaterials calls
    String mat3 = "77777777-7777-4777-8777-777777777777";
    MaterialView hugeExisting =
        MaterialView.builder()
            .id(mat1)
            .documentId(doc1)
            .title("季度复盘")
            .revision(3L)
            .sha256("sha-doc")
            .characters(10)
            .byteSize(33_554_000)
            .build();
    MaterialView overflowMat =
        MaterialView.builder()
            .id(mat3)
            .captureId(cap1)
            .title("超预算卡片")
            .revision(1L)
            .sha256("sha-over")
            .characters(1000)
            .byteSize(1000)
            .build();
    when(taskMaterials.materialViews(any())).thenReturn(List.of(hugeExisting, capMat, overflowMat));
    String overText = "a".repeat(1000);
    MaterialContent overflowContent = new MaterialContent(overflowMat, overText, null);
    when(taskMaterials.readMaterial(OWNER, TASK_1, mat3)).thenReturn(overflowContent);
    when(materialReader.content(OWNER, overflowContent)).thenReturn(overText);
    assertThatThrownBy(() -> workspaceFiles.syncMaterials(lease, remote, trackedIds, null))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.PAYLOAD_TOO_LARGE);
  }

  @Test
  void workspaceOutputsAutoScansDeduplicatesAndPublishesExplicitly() {
    var outputStore = mock(WorkspaceOutputStore.class);
    var sandboxes = mock(SandboxStore.class);
    var commandStore = mock(SandboxCommandStore.class);
    var fence = mock(TaskFence.class);
    var history = mock(ExecutionHistoryStore.class);
    var assetApi = mock(AssetApi.class);
    var uploadApi = mock(AssetUploadApi.class);

    when(fence.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    var stored = new LinkedHashMap<String, WorkspaceOutputView>();
    when(outputStore.list(OWNER, TASK_1, 1L)).thenAnswer(c -> List.copyOf(stored.values()));
    when(outputStore.findByPath(eq(OWNER), eq(TASK_1), eq(1L), anyString()))
        .thenAnswer(c -> Optional.ofNullable(stored.get(c.getArgument(3))));
    doAnswer(
            inv -> {
              WorkspaceOutputView view = inv.getArgument(5);
              stored.put(view.relativePath(), view);
              return view;
            })
        .when(outputStore)
        .upsert(any(), any(), any(), anyLong(), any(), any());
    when(uploadApi.uploadOnce(any(), any(), any(), any(), any(), any()))
        .thenAnswer(
            inv -> {
              byte[] bytes = inv.getArgument(5);
              String name = inv.getArgument(3);
              String mime = inv.getArgument(4);
              return new AssetView(
                  UUID.nameUUIDFromBytes(bytes).toString(),
                  name,
                  mime,
                  (long) bytes.length,
                  ContentDigests.sha256(bytes),
                  null);
            });

    var beanFactory = new StaticListableBeanFactory();
    beanFactory.addBean("assetApi", assetApi);
    beanFactory.addBean("uploadApi", uploadApi);
    Instant now = Instant.parse("2026-11-20T01:00:00Z");
    var outputs =
        new WorkspaceOutputs(
            outputStore,
            sandboxes,
            commandStore,
            fence,
            history,
            beanFactory.getBeanProvider(AssetApi.class),
            beanFactory.getBeanProvider(AssetUploadApi.class),
            Clock.fixed(now, ZoneOffset.UTC));

    var lease =
        RunLease.builder()
            .ownerId(OWNER)
            .conversationId(CONV)
            .taskId(TASK_1)
            .runId(RUN_1)
            .goalRevision(1L)
            .build();
    byte[] htmlBytes = "<h1>Report</h1>".getBytes(StandardCharsets.UTF_8);
    byte[] pyBytes = "print('hello')".getBytes(StandardCharsets.UTF_8);
    List<WorkspaceFile> archive =
        List.of(
            new WorkspaceFile("outputs/report.html", htmlBytes),
            new WorkspaceFile("analyze.py", pyBytes),
            new WorkspaceFile("inputs/files/data.csv", "a,b".getBytes(StandardCharsets.UTF_8)),
            new WorkspaceFile(".env", "SECRET=1".getBytes(StandardCharsets.UTF_8)));

    List<WorkspaceOutputView> synced = outputs.syncFromArchive(lease, "srun-1", archive);
    assertThat(synced)
        .extracting(WorkspaceOutputView::relativePath, WorkspaceOutputView::role)
        .containsExactlyInAnyOrder(
            tuple("outputs/report.html", WorkspaceOutputs.ROLE_OUTPUT),
            tuple("analyze.py", WorkspaceOutputs.ROLE_SOURCE));
    verify(history, times(2)).sandboxEvent(eq(lease), any(SandboxEventView.class));

    // Re-syncing identical bytes must deduplicate without re-uploading or re-emitting SSE
    List<WorkspaceOutputView> deduped = outputs.syncFromArchive(lease, "srun-1", archive);
    assertThat(deduped).isEmpty();
    verify(uploadApi, times(2)).uploadOnce(any(), any(), any(), any(), any(), any());

    WorkspaceOutputView scanned = stored.get("analyze.py");
    WorkspaceOutputView published = outputs.publishExplicit(lease, "srun-1", "analyze.py", pyBytes);
    assertThat(published)
        .isEqualTo(
            scanned.toBuilder()
                .role(WorkspaceOutputs.ROLE_OUTPUT)
                .sourceKind(WorkspaceOutputs.SOURCE_EXPLICIT)
                .build());
    assertThat(outputs.publishExplicit(lease, "srun-1", "analyze.py", pyBytes))
        .isEqualTo(published);
    verify(uploadApi, times(2)).uploadOnce(any(), any(), any(), any(), any(), any());
    verify(history, times(3)).sandboxEvent(eq(lease), any(SandboxEventView.class));

    WorkspaceOutputView concurrent =
        published.toBuilder().version(2).sha256("b".repeat(64)).assetId("other-asset").build();
    doAnswer(
            invocation -> {
              stored.put(concurrent.relativePath(), concurrent);
              return ((Supplier<?>) invocation.getArgument(1)).get();
            })
        .when(fence)
        .fenced(eq(lease), any());
    byte[] revisedBytes = "print('revised')".getBytes(StandardCharsets.UTF_8);
    WorkspaceOutputView revised =
        outputs.publishExplicit(lease, "srun-1", "analyze.py", revisedBytes);
    assertThat(revised.id()).isEqualTo(published.id());
    assertThat(revised.version()).isEqualTo(3);
    assertThat(revised.sha256()).isEqualTo(ContentDigests.sha256(revisedBytes));

    doThrow(new BusinessException(ErrorCode.AGENT_LEASE_LOST)).when(fence).fenced(eq(lease), any());
    assertThatThrownBy(() -> outputs.publishExplicit(lease, "srun-1", "analyze.py", revisedBytes))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.AGENT_LEASE_LOST));
    assertThat(stored.get("analyze.py")).isEqualTo(revised);
    verify(history, times(4)).sandboxEvent(eq(lease), any(SandboxEventView.class));

    assertThatThrownBy(
            () -> outputs.publishExplicit(lease, "srun-1", "skills/demo/SKILL.md", htmlBytes))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.INVALID_INPUT);
  }

  @Test
  void readWorkspaceReusesTaskSandboxAndOutputsWithoutRedundantQueries() {
    var outputStore = mock(WorkspaceOutputStore.class);
    var sandboxes = mock(SandboxStore.class);
    var commandStore = mock(SandboxCommandStore.class);
    var fence = mock(TaskFence.class);
    var history = mock(ExecutionHistoryStore.class);
    var beanFactory = new StaticListableBeanFactory();
    Instant now = Instant.parse("2026-11-20T01:00:00Z");
    var outputs =
        new WorkspaceOutputs(
            outputStore,
            sandboxes,
            commandStore,
            fence,
            history,
            beanFactory.getBeanProvider(AssetApi.class),
            beanFactory.getBeanProvider(AssetUploadApi.class),
            Clock.fixed(now, ZoneOffset.UTC));

    SandboxTaskView taskSandbox =
        SandboxTaskView.builder()
            .status(SandboxRunStatus.RUNNING.getCode())
            .executionStatus("running")
            .allowInternet(false)
            .build();
    WorkspaceOutputView report =
        WorkspaceOutputView.builder()
            .id("out-1")
            .relativePath("outputs/report.html")
            .workspacePath("outputs/report.html")
            .fileName("report.html")
            .role(WorkspaceOutputs.ROLE_OUTPUT)
            .contentType("text/html")
            .size(15L)
            .sha256("sha-report")
            .assetId("asset-report")
            .sourceKind(WorkspaceOutputs.SOURCE_AUTO)
            .createdAt(now)
            .updatedAt(now)
            .build();
    WorkspaceOutputView script =
        WorkspaceOutputView.builder()
            .id("out-2")
            .relativePath("analyze.py")
            .workspacePath("analyze.py")
            .fileName("analyze.py")
            .role(WorkspaceOutputs.ROLE_SOURCE)
            .contentType("text/x-python")
            .size(14L)
            .sha256("sha-script")
            .assetId("asset-script")
            .sourceKind(WorkspaceOutputs.SOURCE_AUTO)
            .createdAt(now)
            .updatedAt(now)
            .build();

    TaskView withSandbox =
        TaskView.builder()
            .id(TASK_1)
            .conversationId(CONV)
            .goal("生成报告")
            .goalRevision(2L)
            .sandbox(taskSandbox)
            .workspaceOutputs(List.of(report, script))
            .build();
    when(sandboxes.task(OWNER, TASK_1)).thenReturn(Optional.of(withSandbox));
    when(sandboxes.options(OWNER, TASK_1)).thenReturn(ExecutionInputs.empty());
    when(commandStore.goal(OWNER, TASK_1, 2L, 0)).thenReturn(List.of());

    TaskWorkspaceView view = outputs.readWorkspace(OWNER, TASK_1);
    assertThat(view.sandbox()).isEqualTo(taskSandbox);
    assertThat(view.outputs()).containsExactly(report, script);
    assertThat(view.files())
        .extracting(WorkspaceFileEntryView::relativePath)
        .containsExactly("analyze.py", "outputs/report.html");
    verify(sandboxes, never()).latest(anyString(), anyString());
    verify(outputStore, never()).list(anyString(), anyString(), anyLong());

    // When task.sandbox() is null, falls back to sandboxes.latest() without querying outputStore
    TaskView withoutSandbox =
        TaskView.builder()
            .id(TASK_2)
            .conversationId(CONV)
            .goal("回退")
            .goalRevision(1L)
            .sandbox(null)
            .workspaceOutputs(List.of())
            .build();
    SandboxRun fallbackRun =
        SandboxRun.builder()
            .id("srun-fallback")
            .ownerId(OWNER)
            .conversationId(CONV)
            .taskId(TASK_2)
            .agentRunId(RUN_2)
            .status(SandboxRunStatus.CLOSED.getCode())
            .outcome("completed")
            .executionStatus("succeeded")
            .checkpointId("cp-1")
            .deadline(now.plusSeconds(60))
            .allowInternet(true)
            .revision(1L)
            .build();
    when(sandboxes.task(OWNER, TASK_2)).thenReturn(Optional.of(withoutSandbox));
    when(sandboxes.latest(OWNER, TASK_2)).thenReturn(Optional.of(fallbackRun));
    when(sandboxes.options(OWNER, TASK_2)).thenReturn(ExecutionInputs.empty());
    when(commandStore.goal(OWNER, TASK_2, 1L, 0)).thenReturn(List.of());

    TaskWorkspaceView fallbackView = outputs.readWorkspace(OWNER, TASK_2);
    assertThat(fallbackView.sandbox()).isNotNull();
    assertThat(fallbackView.sandbox().status()).isEqualTo(SandboxRunStatus.CLOSED.getCode());
    assertThat(fallbackView.sandbox().resumable()).isTrue();
    verify(sandboxes, times(1)).latest(OWNER, TASK_2);
    verify(outputStore, never()).list(anyString(), anyString(), anyLong());
  }

  @Test
  void e2bSessionBridgeWarmReuseDecryptsWithPreviousRunIdResealsAndClearsReusedFromRunId()
      throws Exception {
    SandboxProperties props = new SandboxProperties();
    props.setStateMasterKey(Base64.getEncoder().encodeToString(new byte[32]));
    SandboxStateVault vault = new SandboxStateVault(props);

    String oldRunId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    String newRunId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    String plainSdkState = "{\"sandboxId\":\"remote-warm-1\",\"envdAccessToken\":\"tok\"}";
    String sealedUnderOld = vault.seal(OWNER, oldRunId, plainSdkState);

    var runs = mock(SandboxRuns.class);
    var store = mock(SandboxStore.class);
    var commands = mock(com.donts.backend.agent.application.sandbox.SandboxCommands.class);
    var runtime = mock(E2bRuntime.class);

    Instant future = Instant.now().plusSeconds(300);
    SandboxRun handoffRun =
        SandboxRun.builder()
            .id(newRunId)
            .ownerId(OWNER)
            .conversationId(CONV)
            .taskId(TASK_2)
            .agentRunId(RUN_2)
            .credentialVersion("cred-v1")
            .templateId("tpl-v1")
            .operationId("op-warm")
            .status(SandboxRunStatus.RUNNING.getCode())
            .remoteId("remote-warm-1")
            .sealedState(sealedUnderOld)
            .deadline(future)
            .taskDeadline(future)
            .reusedFromRunId(oldRunId)
            .revision(1)
            .build();
    var current = new AtomicReference<>(handoffRun);
    when(runs.begin(any())).thenAnswer(c -> current.get());
    when(runs.confirmedConnection(any(), eq(newRunId), eq("remote-warm-1"), anyString(), any()))
        .thenAnswer(
            inv -> {
              String resealed = inv.getArgument(3);
              SandboxRun next =
                  current.get().toBuilder()
                      .sealedState(resealed)
                      .reusedFromRunId(null)
                      .revision(current.get().revision() + 1)
                      .build();
              current.set(next);
              return next;
            });

    var e2bSession = mock(E2bExecutionSession.class);
    var admin = mock(io.agentscope.harness.agent.sandbox.Sandbox.class);
    var sandbox = mock(io.agentscope.harness.agent.sandbox.Sandbox.class);
    when(e2bSession.remoteId()).thenReturn("remote-warm-1");
    when(e2bSession.serializeState()).thenReturn(plainSdkState);
    when(e2bSession.verifiedEndAt()).thenReturn(future);
    when(e2bSession.projector()).thenReturn(admin);
    when(e2bSession.getSandbox()).thenReturn(sandbox);
    when(admin.exec(isNull(), anyString(), anyInt()))
        .thenReturn(new io.agentscope.harness.agent.sandbox.ExecResult(0, "", "", false));
    when(runtime.prepare(any())).thenReturn(e2bSession);

    var bridge = new E2bSessionBridge(runtime, runs, store, vault, commands);
    var lease =
        RunLease.builder()
            .ownerId(OWNER)
            .conversationId(CONV)
            .taskId(TASK_2)
            .runId(RUN_2)
            .goalRevision(1)
            .fencing(2)
            .build();

    // First open: decrypts with oldRunId AAD, resets inputs/, re-seals with newRunId AAD, clears
    // reusedFromRunId
    E2bRunSession firstOpen = bridge.open(lease);
    assertThat(firstOpen.getRun().reusedFromRunId()).isNull();
    assertThat(vault.open(OWNER, newRunId, current.get().sealedState())).isEqualTo(plainSdkState);
    verify(runtime)
        .prepare(
            argThat(spec -> !spec.mayCreate() && plainSdkState.equals(spec.serializedState())));
    verify(admin, times(1))
        .exec(isNull(), contains("rm -rf /home/user/workspace/inputs"), anyInt());
    firstOpen.detachForIdle(lease, Duration.ofMinutes(5));

    // Second open (reconnect of same run): decrypts with newRunId AAD and does NOT wipe inputs/
    E2bRunSession secondOpen = bridge.open(lease);
    assertThat(secondOpen.getRun().id()).isEqualTo(newRunId);
    verify(admin, times(1))
        .exec(isNull(), contains("rm -rf /home/user/workspace/inputs"), anyInt());
    secondOpen.detachForIdle(lease, Duration.ofMinutes(5));
  }

  @SuppressWarnings("unchecked")
  private static Map<String, Object> interceptCreateBody(E2bCreatePolicy policy)
      throws IOException {
    Request original =
        new Request.Builder()
            .url("https://api.e2b.app/sandboxes")
            .post(
                RequestBody.create("{\"templateID\":\"tpl-1\"}", MediaType.get("application/json")))
            .build();
    var captured = new AtomicReference<Request>();
    Interceptor.Chain chain = mock(Interceptor.Chain.class);
    when(chain.request()).thenReturn(original);
    when(chain.proceed(any()))
        .thenAnswer(
            inv -> {
              Request req = inv.getArgument(0);
              captured.set(req);
              return new Response.Builder()
                  .request(req)
                  .protocol(Protocol.HTTP_1_1)
                  .code(201)
                  .message("Created")
                  .body(ResponseBody.create("{}", MediaType.get("application/json")))
                  .build();
            });
    policy.intercept(chain);
    Buffer buffer = new Buffer();
    captured.get().body().writeTo(buffer);
    return JsonUtils.fromJson(buffer.readUtf8(), Map.class);
  }
}
