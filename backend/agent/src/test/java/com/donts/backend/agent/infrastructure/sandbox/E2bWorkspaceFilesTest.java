package com.donts.backend.agent.infrastructure.sandbox;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.sandbox.SandboxRuns;
import com.donts.backend.agent.application.sandbox.dto.ArchiveRestoreTarget;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.dto.SandboxRun;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceFile;
import com.donts.backend.agent.application.skill.dto.SkillMountTarget;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bFiles;
import com.donts.backend.common.json.JsonUtils;
import com.sun.net.httpserver.HttpServer;
import io.agentscope.harness.agent.sandbox.ExecResult;
import io.agentscope.harness.agent.sandbox.Sandbox;
import io.agentscope.harness.agent.sandbox.SandboxFileTransfer;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermission;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;
import org.apache.commons.compress.archivers.tar.TarArchiveEntry;
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream;
import org.apache.commons.compress.archivers.tar.TarArchiveOutputStream;
import org.apache.commons.compress.archivers.tar.TarConstants;
import org.apache.commons.compress.archivers.zip.UnixStat;
import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipArchiveOutputStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class E2bWorkspaceFilesTest {

  @Test
  void neutralTargetsValidateInputsDefensivelyCopyAndRedactSecrets() {
    String digestUpper = "A".repeat(64);
    String digestLower = "a".repeat(64);
    URI url = URI.create("https://r2.example.invalid/skills/demo.zip?X-Amz-Signature=secret123");
    byte[] rawZip = new byte[] {1, 2, 3, 4};
    String skillMd = "---\nname: demo-skill_1\ndescription: demo\n---\nbody secret-md-body";

    SkillMountTarget.SkillMountTargetBuilder urlBuilder =
        SkillMountTarget.builder()
            .name("demo-skill_1")
            .skillMd(skillMd)
            .bundleAssetId("asset-1")
            .bundleSha256(digestUpper)
            .bundleSize(128)
            .presignedUrl(url);
    assertThat(urlBuilder.toString())
        .isEqualTo("SkillMountTargetBuilder[REDACTED]")
        .doesNotContain("secret123")
        .doesNotContain("r2.example.invalid")
        .doesNotContain("secret-md-body");
    SkillMountTarget urlTarget = urlBuilder.build();
    assertThat(urlTarget.bundleSha256()).isEqualTo(digestLower);
    assertThat(urlTarget.mountDigest())
        .isEqualTo(SkillMountTarget.computeMountDigest(digestLower, skillMd));
    assertThat(urlTarget.hasBundle()).isTrue();
    assertThat(urlTarget.inlineZipBytes()).isNull();
    assertThat(urlTarget.toString())
        .contains("demo-skill_1")
        .contains(digestLower)
        .doesNotContain("secret123")
        .doesNotContain("r2.example.invalid")
        .doesNotContain("secret-md-body");

    SkillMountTarget.SkillMountTargetBuilder inlineBuilder =
        SkillMountTarget.builder()
            .name("inline-skill")
            .skillMd(skillMd)
            .bundleSha256(digestLower)
            .bundleSize(rawZip.length)
            .inlineZipBytes(rawZip);
    assertThat(inlineBuilder.toString())
        .isEqualTo("SkillMountTargetBuilder[REDACTED]")
        .doesNotContain("1, 2, 3")
        .doesNotContain("secret-md-body");
    SkillMountTarget inlineTarget = inlineBuilder.build();
    rawZip[0] = 99;
    assertThat(inlineTarget.inlineZipBytes()).containsExactly(1, 2, 3, 4);
    byte[] copy = inlineTarget.inlineZipBytes();
    copy[1] = 88;
    assertThat(inlineTarget.inlineZipBytes()).containsExactly(1, 2, 3, 4);
    assertThat(inlineTarget.toString())
        .contains("inline-skill")
        .doesNotContain("1, 2, 3")
        .doesNotContain("secret-md-body");

    SkillMountTarget noBundleTarget =
        SkillMountTarget.builder().name("text-only-skill").skillMd(skillMd).build();
    assertThat(noBundleTarget.hasBundle()).isFalse();
    assertThat(noBundleTarget.bundleAssetId()).isNull();
    assertThat(noBundleTarget.bundleSha256()).isNull();
    assertThat(noBundleTarget.bundleSize()).isNull();
    assertThat(noBundleTarget.mountDigest())
        .isEqualTo(SkillMountTarget.computeMountDigest(null, skillMd));
    assertThat(noBundleTarget.toString()).contains("source=none").doesNotContain("secret-md-body");

    assertThatThrownBy(
            () ->
                SkillMountTarget.builder()
                    .name("BadName")
                    .skillMd(skillMd)
                    .bundleSha256(digestLower)
                    .bundleSize(10)
                    .presignedUrl(url)
                    .build())
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                SkillMountTarget.builder()
                    .name("-bad")
                    .skillMd(skillMd)
                    .bundleSha256(digestLower)
                    .bundleSize(10)
                    .presignedUrl(url)
                    .build())
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                SkillMountTarget.builder()
                    .name("a".repeat(65))
                    .skillMd(skillMd)
                    .bundleSha256(digestLower)
                    .bundleSize(10)
                    .presignedUrl(url)
                    .build())
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> SkillMountTarget.builder().name("good").skillMd("   ").build())
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                SkillMountTarget.builder()
                    .name("good")
                    .skillMd(skillMd)
                    .mountDigest("0".repeat(64))
                    .build())
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                SkillMountTarget.builder()
                    .name("good")
                    .skillMd(skillMd)
                    .bundleSha256("not-hex")
                    .bundleSize(10)
                    .presignedUrl(url)
                    .build())
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                SkillMountTarget.builder()
                    .name("good")
                    .skillMd(skillMd)
                    .bundleSha256(digestLower)
                    .bundleSize(1)
                    .presignedUrl(url)
                    .inlineZipBytes(new byte[] {1})
                    .build())
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                SkillMountTarget.builder()
                    .name("good")
                    .skillMd(skillMd)
                    .bundleSha256(digestLower)
                    .bundleSize(10)
                    .build())
        .isInstanceOf(IllegalArgumentException.class);

    URI archiveUrl = URI.create("https://r2.example.invalid/archive.tar?token=top-secret");
    ArchiveRestoreTarget archive = new ArchiveRestoreTarget(archiveUrl, 1024L, digestUpper);
    assertThat(archive.sha256()).isEqualTo(digestLower);
    assertThat(archive.toString())
        .contains("expectedSize=1024")
        .contains(digestLower)
        .doesNotContain("top-secret")
        .doesNotContain("r2.example.invalid");

    assertThatThrownBy(() -> new ArchiveRestoreTarget(null, 1024L, digestLower))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new ArchiveRestoreTarget(archiveUrl, 0L, digestLower))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new ArchiveRestoreTarget(archiveUrl, 6_291_457L, digestLower))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new ArchiveRestoreTarget(archiveUrl, 1024L, "abc"))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void projectReadOnlyBatchPacksDeterministicallyAndSplitsLargeIncompressibleChunks()
      throws Exception {
    Sandbox sandbox = mock(Sandbox.class);
    E2bFiles files = mock(E2bFiles.class);
    Sandbox admin = mock(Sandbox.class);
    when(admin.exec(isNull(), anyString(), eq(60))).thenReturn(new ExecResult(0, "", "", false));
    E2bWorkspaceFiles channel = new E2bWorkspaceFiles(sandbox, files, admin);

    // Empty batch performs zero RPCs
    channel.projectReadOnlyBatch(List.of());
    verifyNoInteractions(files, admin);

    // Invalid batch paths fail before any upload/exec
    assertThatThrownBy(
            () ->
                channel.projectReadOnlyBatch(
                    List.of(new WorkspaceFile("outputs/bad.txt", new byte[] {1}))))
        .isInstanceOfSatisfying(
            SandboxFailure.class,
            failure ->
                assertThat(failure.getCode())
                    .isEqualTo(SandboxFailureCode.WORKSPACE_PROJECTION_INVALID.getCode()));
    verifyNoInteractions(files, admin);

    // Deterministic packing of multiple inputs/skills files into one ZIP
    List<byte[]> uploadedZips = new ArrayList<>();
    List<String> uploadedPaths = new ArrayList<>();
    doAnswer(
            inv -> {
              uploadedPaths.add(inv.getArgument(0));
              uploadedZips.add(inv.getArgument(2));
              return null;
            })
        .when(files)
        .write(anyString(), eq(E2bFiles.ROOT_USER), any(byte[].class));

    List<WorkspaceFile> smallBatch =
        List.of(
            new WorkspaceFile("inputs/b.txt", "second".getBytes(StandardCharsets.UTF_8)),
            new WorkspaceFile("inputs/a.txt", "first".getBytes(StandardCharsets.UTF_8)));
    channel.projectReadOnlyBatch(smallBatch);
    channel.projectReadOnlyBatch(List.of(smallBatch.get(1), smallBatch.get(0)));

    assertThat(uploadedZips).hasSize(2);
    assertThat(uploadedZips.get(0)).isEqualTo(uploadedZips.get(1));
    assertThat(uploadedPaths)
        .allSatisfy(path -> assertThat(path).startsWith("/tmp/dontskb-proj-").endsWith(".zip"));
    assertThat(readZipEntries(uploadedZips.get(0)).keySet())
        .containsExactly("inputs/a.txt", "inputs/b.txt");
    verify(admin, times(2)).exec(isNull(), contains("projection_root"), eq(60));

    // Incompressible files exceeding 4 MiB split into multiple <= 4 MiB chunks
    uploadedZips.clear();
    Random deterministicRandom = new Random(42L);
    byte[] chunkA = new byte[2_500_000];
    byte[] chunkB = new byte[2_500_000];
    deterministicRandom.nextBytes(chunkA);
    deterministicRandom.nextBytes(chunkB);
    channel.projectReadOnlyBatch(
        List.of(
            new WorkspaceFile("inputs/bin-a.dat", chunkA),
            new WorkspaceFile("inputs/bin-b.dat", chunkB)));

    assertThat(uploadedZips).hasSize(2);
    assertThat(uploadedZips.get(0).length).isLessThanOrEqualTo(4 * 1024 * 1024);
    assertThat(uploadedZips.get(1).length).isLessThanOrEqualTo(4 * 1024 * 1024);

    // Single incompressible 4.5 MiB file (<= 6 MiB) still transfers as one ZIP chunk
    uploadedZips.clear();
    byte[] singleLarge = new byte[4_500_000];
    deterministicRandom.nextBytes(singleLarge);
    channel.projectReadOnlyBatch(List.of(new WorkspaceFile("inputs/single.dat", singleLarge)));
    assertThat(uploadedZips).hasSize(1);
    assertThat(uploadedZips.getFirst().length).isLessThanOrEqualTo(6_291_456);
  }

  @Test
  void mountSkillsAndRestoreArchiveWriteSpecsInvokeAdminAndNeverLeakUrls() throws Exception {
    Sandbox sandbox = mock(Sandbox.class);
    E2bFiles files = mock(E2bFiles.class);
    Sandbox admin = mock(Sandbox.class);
    E2bWorkspaceFiles channel = new E2bWorkspaceFiles(sandbox, files, admin);

    // No-op when pruneStale=false and targets empty
    channel.mountSkills(List.of(), Set.of("keep"), false);
    verifyNoInteractions(files, admin);

    // pruneStale=true with empty targets still runs mount_skills.py
    Map<String, byte[]> writes = new LinkedHashMap<>();
    doAnswer(
            inv -> {
              writes.put(inv.getArgument(0), inv.getArgument(2));
              return null;
            })
        .when(files)
        .write(anyString(), eq(E2bFiles.ROOT_USER), any(byte[].class));
    when(admin.exec(isNull(), anyString(), eq(60))).thenReturn(new ExecResult(0, "", "", false));

    channel.mountSkills(List.of(), Set.of("keep-a"), true);
    assertThat(writes.keySet())
        .singleElement()
        .asString()
        .startsWith("/tmp/dontskb-skill-spec-")
        .endsWith(".json");
    Map<?, ?> pruneSpec =
        JsonUtils.fromJson(
            new String(writes.values().iterator().next(), StandardCharsets.UTF_8), Map.class);
    assertThat(pruneSpec.get("pruneStale")).isEqualTo(true);
    assertThat(pruneSpec.get("keepNames")).isEqualTo(List.of("keep-a"));
    assertThat(pruneSpec.get("skills")).isEqualTo(List.of());

    // Mixed presigned URL + inline zip bytes + 0-file skill (no bundle)
    writes.clear();
    URI secretUrl = URI.create("https://r2.invalid/s1.zip?X-Amz-Signature=super-secret-mount");
    byte[] inlineBytes =
        buildZip(Map.of("references/guide.md", "# Guide".getBytes(StandardCharsets.UTF_8)));
    String s1Md = "---\nname: s1\ndescription: d1\n---\nbody1";
    String s2Md = "---\nname: s2\ndescription: d2\n---\nbody2";
    String s3Md = "---\nname: s3\ndescription: d3\n---\nbody3";
    SkillMountTarget t1 =
        SkillMountTarget.builder()
            .name("s1")
            .skillMd(s1Md)
            .bundleAssetId("asset-s1")
            .bundleSha256("a".repeat(64))
            .bundleSize(256)
            .presignedUrl(secretUrl)
            .build();
    SkillMountTarget t2 =
        SkillMountTarget.builder()
            .name("s2")
            .skillMd(s2Md)
            .bundleSha256(ContentDigests.sha256(inlineBytes))
            .bundleSize(inlineBytes.length)
            .inlineZipBytes(inlineBytes)
            .build();
    SkillMountTarget t3 = SkillMountTarget.builder().name("s3").skillMd(s3Md).build();
    channel.mountSkills(List.of(t1, t2, t3), Set.of("s3", "s2", "s1"), true);

    String localZipPath =
        writes.keySet().stream()
            .filter(p -> p.startsWith("/tmp/dontskb-skill-") && p.endsWith(".zip"))
            .findFirst()
            .orElseThrow();
    String specPath =
        writes.keySet().stream()
            .filter(p -> p.startsWith("/tmp/dontskb-skill-spec-") && p.endsWith(".json"))
            .findFirst()
            .orElseThrow();
    assertThat(writes.get(localZipPath)).isEqualTo(inlineBytes);
    Map<?, ?> mountSpec =
        JsonUtils.fromJson(new String(writes.get(specPath), StandardCharsets.UTF_8), Map.class);
    assertThat(mountSpec.get("keepNames")).isEqualTo(List.of("s1", "s2", "s3"));
    @SuppressWarnings("unchecked")
    List<Map<String, Object>> skillEntries = (List<Map<String, Object>>) mountSpec.get("skills");
    assertThat(skillEntries).hasSize(3);
    assertThat(skillEntries.get(0))
        .containsEntry("name", "s1")
        .containsEntry("mountDigest", t1.mountDigest())
        .containsEntry("skillMd", s1Md)
        .containsEntry("bundleSha256", "a".repeat(64))
        .containsEntry("url", secretUrl.toString());
    assertThat(skillEntries.get(1))
        .containsEntry("name", "s2")
        .containsEntry("mountDigest", t2.mountDigest())
        .containsEntry("skillMd", s2Md)
        .containsEntry("bundleSha256", ContentDigests.sha256(inlineBytes))
        .containsEntry("localZip", localZipPath);
    assertThat(skillEntries.get(2))
        .containsEntry("name", "s3")
        .containsEntry("mountDigest", t3.mountDigest())
        .containsEntry("skillMd", s3Md)
        .doesNotContainKeys("bundleSha256", "url", "localZip");

    // Restore archive spec & failure
    writes.clear();
    URI restoreUrl = URI.create("https://r2.invalid/cp.tar?X-Amz-Signature=super-secret-restore");
    ArchiveRestoreTarget restoreTarget =
        new ArchiveRestoreTarget(restoreUrl, 2048L, "b".repeat(64));
    when(admin.exec(isNull(), anyString(), eq(60)))
        .thenReturn(new ExecResult(1, "", "restore_sha256_mismatch", false));
    assertThatThrownBy(() -> channel.restoreArchive(restoreTarget))
        .isInstanceOfSatisfying(
            SandboxFailure.class,
            failure ->
                assertThat(failure.getCode())
                    .isEqualTo(SandboxFailureCode.WORKSPACE_RESTORE_FAILED.getCode()))
        .hasMessageNotContaining("super-secret-restore");
    String restoreSpecPath = writes.keySet().iterator().next();
    assertThat(restoreSpecPath).startsWith("/tmp/dontskb-restore-spec-").endsWith(".json");
    Map<?, ?> restoreSpec =
        JsonUtils.fromJson(
            new String(writes.get(restoreSpecPath), StandardCharsets.UTF_8), Map.class);
    assertThat(restoreSpec.get("url")).isEqualTo(restoreUrl.toString());
    assertThat(((Number) restoreSpec.get("expectedSize")).longValue()).isEqualTo(2048L);
    assertThat(restoreSpec.get("sha256")).isEqualTo("b".repeat(64));
  }

  @Test
  void fencedSandboxExposesAllowInternetAndGuardsNewChannelMethods() throws Exception {
    Sandbox sdk = mock(Sandbox.class);
    SandboxRuns runs = mock(SandboxRuns.class);
    WorkspaceFileChannel channel = mock(WorkspaceFileChannel.class);
    RunLease lease = RunLease.builder().ownerId("owner").taskId("task").build();
    SandboxRun onlineRun =
        SandboxRun.builder()
            .id("run-1")
            .ownerId("owner")
            .credentialVersion("v1")
            .allowInternet(true)
            .deadline(Instant.now().plusSeconds(60))
            .build();
    SandboxRun offlineRun = onlineRun.toBuilder().allowInternet(false).build();

    FencedSandbox online = new FencedSandbox(sdk, lease, onlineRun, runs, channel);
    FencedSandbox offline = new FencedSandbox(sdk, lease, offlineRun, runs, channel);
    assertThat(online.allowInternet()).isTrue();
    assertThat(offline.allowInternet()).isFalse();

    List<WorkspaceFile> batch = List.of(new WorkspaceFile("inputs/a.txt", new byte[] {1, 2}));
    online.projectReadOnlyBatch(batch);
    verify(runs, times(2)).authorize(lease, "run-1");
    verify(channel)
        .projectReadOnlyBatch(
            argThat(
                list ->
                    list.size() == 1
                        && "inputs/a.txt".equals(list.getFirst().relativePath())
                        && Arrays.equals(new byte[] {1, 2}, list.getFirst().bytes())));

    List<SkillMountTarget> targets =
        List.of(
            SkillMountTarget.builder()
                .name("s1")
                .skillMd("---\nname: s1\ndescription: d\n---\nbody")
                .bundleSha256("a".repeat(64))
                .bundleSize(1)
                .inlineZipBytes(new byte[] {1})
                .build());
    online.mountSkills(targets, Set.of("s1"), true);
    verify(runs, times(4)).authorize(lease, "run-1");
    verify(channel).mountSkills(targets, Set.of("s1"), true);

    ArchiveRestoreTarget restore =
        new ArchiveRestoreTarget(
            URI.create("https://example.invalid/a.tar"), 1024L, "b".repeat(64));
    online.restoreArchive(restore);
    verify(runs, times(6)).authorize(lease, "run-1");
    verify(channel).restoreArchive(restore);

    FencedSandbox plainTransfer =
        new FencedSandbox(sdk, lease, onlineRun, runs, mock(SandboxFileTransfer.class));
    assertThatThrownBy(() -> plainTransfer.projectReadOnlyBatch(batch))
        .isInstanceOfSatisfying(
            SandboxFailure.class,
            f ->
                assertThat(f.getCode())
                    .isEqualTo(SandboxFailureCode.WORKSPACE_PROJECTION_UNAVAILABLE.getCode()));
    assertThatThrownBy(() -> plainTransfer.mountSkills(targets, Set.of("s1"), true))
        .isInstanceOfSatisfying(
            SandboxFailure.class,
            f ->
                assertThat(f.getCode())
                    .isEqualTo(SandboxFailureCode.WORKSPACE_PROJECTION_UNAVAILABLE.getCode()));
    assertThatThrownBy(() -> plainTransfer.restoreArchive(restore))
        .isInstanceOfSatisfying(
            SandboxFailure.class,
            f ->
                assertThat(f.getCode())
                    .isEqualTo(SandboxFailureCode.WORKSPACE_PROJECTION_UNAVAILABLE.getCode()));
  }

  @Test
  void mountSkillsPythonScriptMountsVerifiesSealsPrunesAndRedactsUrls(@TempDir Path tempDir)
      throws Exception {
    Path workspace = tempDir.resolve("workspace");
    Files.createDirectories(workspace);
    try {
      // Alpha has a LEGACY ZIP containing stale SKILL.md + companion file; mount_skills.py must
      // skip ZIP's SKILL.md and write authoritative skillMd from spec.
      String alphaMdV1 = "---\nname: alpha\ndescription: v1\n---\nauthoritative alpha v1";
      byte[] skillAlphaLegacyZip =
          buildZip(
              Map.of(
                  "SKILL.md",
                  "---\nname: alpha\ndescription: stale\n---\nSTALE FROM LEGACY ZIP"
                      .getBytes(StandardCharsets.UTF_8),
                  "references/guide.md",
                  "# Guide v1".getBytes(StandardCharsets.UTF_8)));
      String alphaBundleShaV1 = ContentDigests.sha256(skillAlphaLegacyZip);
      String alphaDigestV1 = SkillMountTarget.computeMountDigest(alphaBundleShaV1, alphaMdV1);

      String betaMd = "---\nname: beta\ndescription: b\n---\nbeta text-only";
      String betaDigest = SkillMountTarget.computeMountDigest(null, betaMd);

      String staleMd = "---\nname: stale\ndescription: s\n---\nstale";
      byte[] skillStaleZip =
          buildZip(Map.of("scripts/run.py", "print(1)".getBytes(StandardCharsets.UTF_8)));
      String staleBundleSha = ContentDigests.sha256(skillStaleZip);
      String staleDigest = SkillMountTarget.computeMountDigest(staleBundleSha, staleMd);

      String secretQuery = "X-Amz-Signature=skill-presigned-secret-999";
      HttpServer server =
          HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
      server.createContext(
          "/alpha.zip",
          exchange -> {
            byte[] body = skillAlphaLegacyZip;
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
          });
      server.createContext(
          "/forbidden.zip",
          exchange -> {
            exchange.sendResponseHeaders(403, -1);
            exchange.close();
          });
      server.start();
      try {
        int port = server.getAddress().getPort();
        String alphaUrl = "http://127.0.0.1:" + port + "/alpha.zip?" + secretQuery;
        String forbiddenUrl = "http://127.0.0.1:" + port + "/forbidden.zip?" + secretQuery;

        // 1. Mount alpha via URL (legacy ZIP with SKILL.md), beta with 0 companion files (no ZIP),
        // stale via localZip
        Path staleZip = tempDir.resolve("stale.zip");
        Files.write(staleZip, skillStaleZip);
        Path spec1 = tempDir.resolve("spec1.json");
        Files.writeString(
            spec1,
            JsonUtils.toJson(
                Map.of(
                    "pruneStale",
                    false,
                    "keepNames",
                    List.of("alpha", "beta", "stale"),
                    "skills",
                    List.of(
                        Map.of(
                            "name",
                            "alpha",
                            "mountDigest",
                            alphaDigestV1,
                            "skillMd",
                            alphaMdV1,
                            "bundleSha256",
                            alphaBundleShaV1,
                            "url",
                            alphaUrl),
                        Map.of("name", "beta", "mountDigest", betaDigest, "skillMd", betaMd),
                        Map.of(
                            "name",
                            "stale",
                            "mountDigest",
                            staleDigest,
                            "skillMd",
                            staleMd,
                            "bundleSha256",
                            staleBundleSha,
                            "localZip",
                            staleZip.toString())))));
        PythonResult res1 = runWorkspaceScript("/agent-sandbox/mount_skills.py", workspace, spec1);
        assertThat(res1.exitCode()).as("stderr=%s", res1.stderr()).isZero();
        assertThat(spec1).doesNotExist();
        assertThat(staleZip).doesNotExist();
        // Authoritative skillMd wins over legacy ZIP SKILL.md
        assertThat(workspace.resolve("skills/alpha/SKILL.md")).hasContent(alphaMdV1);
        assertThat(workspace.resolve("skills/alpha/references/guide.md")).hasContent("# Guide v1");
        assertThat(workspace.resolve("skills/beta/SKILL.md")).hasContent(betaMd);
        assertThat(workspace.resolve("skills/stale/scripts/run.py")).hasContent("print(1)");
        assertThat(Files.getPosixFilePermissions(workspace.resolve("skills")))
            .containsExactlyInAnyOrder(
                PosixFilePermission.OWNER_READ,
                PosixFilePermission.OWNER_EXECUTE,
                PosixFilePermission.GROUP_READ,
                PosixFilePermission.GROUP_EXECUTE,
                PosixFilePermission.OTHERS_READ,
                PosixFilePermission.OTHERS_EXECUTE);
        assertThat(Files.getPosixFilePermissions(workspace.resolve("skills/alpha/SKILL.md")))
            .containsExactlyInAnyOrder(
                PosixFilePermission.OWNER_READ,
                PosixFilePermission.GROUP_READ,
                PosixFilePermission.OTHERS_READ);
        assertThat(Files.getPosixFilePermissions(workspace.resolve("skills/beta/SKILL.md")))
            .containsExactlyInAnyOrder(
                PosixFilePermission.OWNER_READ,
                PosixFilePermission.GROUP_READ,
                PosixFilePermission.OTHERS_READ);

        // 2. Hot-reuse cache hit skips download (even with forbidden URL!) and deletes localZip;
        // pruneStale removes stale
        Path alphaCachedZip = tempDir.resolve("alpha-cached.zip");
        Files.write(alphaCachedZip, skillAlphaLegacyZip);
        Path spec2 = tempDir.resolve("spec2.json");
        Files.writeString(
            spec2,
            JsonUtils.toJson(
                Map.of(
                    "pruneStale",
                    true,
                    "keepNames",
                    List.of("alpha", "beta"),
                    "skills",
                    List.of(
                        Map.of(
                            "name",
                            "alpha",
                            "mountDigest",
                            alphaDigestV1,
                            "skillMd",
                            alphaMdV1,
                            "bundleSha256",
                            alphaBundleShaV1,
                            "url",
                            forbiddenUrl),
                        Map.of("name", "beta", "mountDigest", betaDigest, "skillMd", betaMd)))));
        PythonResult res2 = runWorkspaceScript("/agent-sandbox/mount_skills.py", workspace, spec2);
        assertThat(res2.exitCode()).as("stderr=%s", res2.stderr()).isZero();
        Files.deleteIfExists(alphaCachedZip);
        assertThat(workspace.resolve("skills/stale")).doesNotExist();
        assertThat(workspace.resolve("skills/alpha/SKILL.md")).hasContent(alphaMdV1);
        assertThat(workspace.resolve("skills/.manifest.json"))
            .content()
            .doesNotContain("stale")
            .contains(alphaDigestV1)
            .contains(betaDigest);

        // 3. SKILL.md-only edit (same bundleSha256, new skillMd -> new mountDigest) refreshes
        // mounted SKILL.md while preserving companion files!
        String alphaMdV2 = "---\nname: alpha\ndescription: v2\n---\nauthoritative alpha v2";
        String alphaDigestV2 = SkillMountTarget.computeMountDigest(alphaBundleShaV1, alphaMdV2);
        assertThat(alphaDigestV2).isNotEqualTo(alphaDigestV1);
        Path spec3 = tempDir.resolve("spec3.json");
        Files.writeString(
            spec3,
            JsonUtils.toJson(
                Map.of(
                    "pruneStale",
                    true,
                    "keepNames",
                    List.of("alpha", "beta"),
                    "skills",
                    List.of(
                        Map.of(
                            "name",
                            "alpha",
                            "mountDigest",
                            alphaDigestV2,
                            "skillMd",
                            alphaMdV2,
                            "bundleSha256",
                            alphaBundleShaV1,
                            "url",
                            alphaUrl)))));
        PythonResult res3 = runWorkspaceScript("/agent-sandbox/mount_skills.py", workspace, spec3);
        assertThat(res3.exitCode()).as("stderr=%s", res3.stderr()).isZero();
        assertThat(workspace.resolve("skills/alpha/SKILL.md")).hasContent(alphaMdV2);
        assertThat(workspace.resolve("skills/alpha/references/guide.md")).hasContent("# Guide v1");

        // 3b. Transition alpha to 0 companion files (no bundle) removes old companion files!
        String alphaMdV3 = "---\nname: alpha\ndescription: v3\n---\nalpha no files";
        String alphaDigestV3 = SkillMountTarget.computeMountDigest(null, alphaMdV3);
        Path spec3b = tempDir.resolve("spec3b.json");
        Files.writeString(
            spec3b,
            JsonUtils.toJson(
                Map.of(
                    "pruneStale",
                    true,
                    "keepNames",
                    List.of("alpha", "beta"),
                    "skills",
                    List.of(
                        Map.of(
                            "name",
                            "alpha",
                            "mountDigest",
                            alphaDigestV3,
                            "skillMd",
                            alphaMdV3)))));
        PythonResult res3b =
            runWorkspaceScript("/agent-sandbox/mount_skills.py", workspace, spec3b);
        assertThat(res3b.exitCode()).as("stderr=%s", res3b.stderr()).isZero();
        assertThat(workspace.resolve("skills/alpha/SKILL.md")).hasContent(alphaMdV3);
        assertThat(workspace.resolve("skills/alpha/references/guide.md")).doesNotExist();

        // 4. HTTP 403 error must unlink spec and NEVER print presigned URL in stderr
        String gammaMd = "---\nname: gamma\ndescription: g\n---\ngamma";
        String gammaBundleSha = "c".repeat(64);
        Path spec4 = tempDir.resolve("spec4.json");
        Files.writeString(
            spec4,
            JsonUtils.toJson(
                Map.of(
                    "pruneStale",
                    false,
                    "keepNames",
                    List.of("gamma"),
                    "skills",
                    List.of(
                        Map.of(
                            "name",
                            "gamma",
                            "mountDigest",
                            SkillMountTarget.computeMountDigest(gammaBundleSha, gammaMd),
                            "skillMd",
                            gammaMd,
                            "bundleSha256",
                            gammaBundleSha,
                            "url",
                            forbiddenUrl)))));
        PythonResult res4 = runWorkspaceScript("/agent-sandbox/mount_skills.py", workspace, spec4);
        assertThat(res4.exitCode()).isNotZero();
        assertThat(spec4).doesNotExist();
        assertThat(res4.stderr())
            .contains("skill_fetch_http_error:gamma:403")
            .doesNotContain("skill-presigned-secret-999")
            .doesNotContain("forbidden.zip");

        // 5. Security rejections: mountDigest mismatch, bundleSha256 mismatch, symlink zip entry,
        // traversal, secret file, >501 entries
        String badMd = "---\nname: bad-skill\ndescription: bad\n---\nbad";
        byte[] symlinkZip = buildZipWithSymlink("SKILL.md", "bad-link");
        for (byte[] maliciousZip :
            List.of(
                symlinkZip,
                buildZip(Map.of("../escape.md", "bad".getBytes(StandardCharsets.UTF_8))),
                buildZip(Map.of("references/.env", "SECRET=1".getBytes(StandardCharsets.UTF_8))),
                buildZip(Map.of("references/.ssh/id_rsa", "key".getBytes(StandardCharsets.UTF_8))),
                buildZip(
                    Map.of("a/b/c/d/e/f/g/h/too-deep.md", "deep".getBytes(StandardCharsets.UTF_8))),
                buildManyEntriesZip(502),
                buildZip(Map.of("references/huge.txt", new byte[512 * 1024 + 1])))) {
          Path badZip = tempDir.resolve("bad-" + UUID.randomUUID() + ".zip");
          Files.write(badZip, maliciousZip);
          String maliciousSha = ContentDigests.sha256(maliciousZip);
          Path badSpec = tempDir.resolve("bad-spec-" + UUID.randomUUID() + ".json");
          Files.writeString(
              badSpec,
              JsonUtils.toJson(
                  Map.of(
                      "pruneStale",
                      false,
                      "keepNames",
                      List.of("bad-skill"),
                      "skills",
                      List.of(
                          Map.of(
                              "name",
                              "bad-skill",
                              "mountDigest",
                              SkillMountTarget.computeMountDigest(maliciousSha, badMd),
                              "skillMd",
                              badMd,
                              "bundleSha256",
                              maliciousSha,
                              "localZip",
                              badZip.toString())))));
          PythonResult badRes =
              runWorkspaceScript("/agent-sandbox/mount_skills.py", workspace, badSpec);
          assertThat(badRes.exitCode()).isNotZero();
          assertThat(badSpec).doesNotExist();
          assertThat(badZip).doesNotExist();
          assertThat(workspace.resolve("skills/bad-skill")).doesNotExist();
        }
      } finally {
        server.stop(0);
      }
    } finally {
      makeWritable(tempDir);
    }
  }

  @Test
  void restoreArchivePythonScriptRestoresFilesSkipsCachesAndRejectsInvalid(@TempDir Path tempDir)
      throws Exception {
    Path workspace = tempDir.resolve("workspace");
    Files.createDirectories(workspace.resolve("inputs"));
    Files.writeString(workspace.resolve("inputs/existing.txt"), "keep-me");
    try {
      byte[] validTar =
          buildTar(
              List.of(
                  new TarInput("outputs/chart.png", TarConstants.LF_NORMAL, new byte[] {1, 2, 3}),
                  new TarInput(
                      "main.py",
                      TarConstants.LF_NORMAL,
                      "print(1)\n".getBytes(StandardCharsets.UTF_8)),
                  new TarInput(
                      ".cache/pip/noise.bin",
                      TarConstants.LF_NORMAL,
                      "noise".getBytes(StandardCharsets.UTF_8)),
                  new TarInput(
                      "node_modules/pkg/index.js",
                      TarConstants.LF_NORMAL,
                      "noise".getBytes(StandardCharsets.UTF_8))));

      String secretQuery = "X-Amz-Signature=restore-secret-xyz";
      HttpServer server =
          HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
      server.createContext(
          "/ok.tar",
          exchange -> {
            exchange.sendResponseHeaders(200, validTar.length);
            exchange.getResponseBody().write(validTar);
            exchange.close();
          });
      server.createContext(
          "/denied.tar",
          exchange -> {
            exchange.sendResponseHeaders(403, -1);
            exchange.close();
          });
      server.start();
      try {
        int port = server.getAddress().getPort();
        Path specUrl = tempDir.resolve("restore-url.json");
        Files.writeString(
            specUrl,
            JsonUtils.toJson(
                Map.of(
                    "url",
                    "http://127.0.0.1:" + port + "/ok.tar?" + secretQuery,
                    "expectedSize",
                    validTar.length,
                    "sha256",
                    ContentDigests.sha256(validTar))));
        PythonResult okRes =
            runWorkspaceScript("/agent-sandbox/restore_archive.py", workspace, specUrl);
        assertThat(okRes.exitCode()).as("stderr=%s", okRes.stderr()).isZero();
        assertThat(specUrl).doesNotExist();
        assertThat(workspace.resolve("outputs/chart.png")).hasBinaryContent(new byte[] {1, 2, 3});
        assertThat(workspace.resolve("main.py")).hasContent("print(1)\n");
        assertThat(workspace.resolve("inputs/existing.txt")).hasContent("keep-me");
        assertThat(workspace.resolve(".cache")).doesNotExist();
        assertThat(workspace.resolve("node_modules")).doesNotExist();

        // HTTP 403 error must not leak URL
        Path deniedSpec = tempDir.resolve("restore-denied.json");
        Files.writeString(
            deniedSpec,
            JsonUtils.toJson(
                Map.of(
                    "url",
                    "http://127.0.0.1:" + port + "/denied.tar?" + secretQuery,
                    "expectedSize",
                    validTar.length,
                    "sha256",
                    ContentDigests.sha256(validTar))));
        PythonResult deniedRes =
            runWorkspaceScript("/agent-sandbox/restore_archive.py", workspace, deniedSpec);
        assertThat(deniedRes.exitCode()).isNotZero();
        assertThat(deniedSpec).doesNotExist();
        assertThat(deniedRes.stderr())
            .contains("restore_fetch_http_error:403")
            .doesNotContain("restore-secret-xyz")
            .doesNotContain("denied.tar");

        // Invalid tars: symlink, hardlink, inputs/, skills/, .env, >32 files, >128 entries
        List<TarInput> tooManyFiles = new ArrayList<>();
        for (int i = 0; i < 33; i++) {
          tooManyFiles.add(new TarInput("f" + i + ".txt", TarConstants.LF_NORMAL, new byte[] {1}));
        }
        List<TarInput> tooManyEntries = new ArrayList<>();
        for (int i = 0; i < 129; i++) {
          tooManyEntries.add(new TarInput("d" + i, TarConstants.LF_DIR, new byte[0]));
        }
        for (byte[] badTar :
            List.of(
                buildTar(List.of(new TarInput("evil-link", TarConstants.LF_SYMLINK, new byte[0]))),
                buildTar(List.of(new TarInput("evil-hard", TarConstants.LF_LINK, new byte[0]))),
                buildTar(
                    List.of(
                        new TarInput("inputs/hack.txt", TarConstants.LF_NORMAL, new byte[] {1}))),
                buildTar(
                    List.of(
                        new TarInput("skills/hack.txt", TarConstants.LF_NORMAL, new byte[] {1}))),
                buildTar(
                    List.of(new TarInput(".env.local", TarConstants.LF_NORMAL, new byte[] {1}))),
                buildTar(tooManyFiles),
                buildTar(tooManyEntries))) {
          Path localTar = tempDir.resolve("bad-" + UUID.randomUUID() + ".tar");
          Files.write(localTar, badTar);
          Path badSpec = tempDir.resolve("bad-restore-" + UUID.randomUUID() + ".json");
          Files.writeString(
              badSpec,
              JsonUtils.toJson(
                  Map.of(
                      "localTar",
                      localTar.toString(),
                      "expectedSize",
                      badTar.length,
                      "sha256",
                      ContentDigests.sha256(badTar))));
          PythonResult badRes =
              runWorkspaceScript("/agent-sandbox/restore_archive.py", workspace, badSpec);
          assertThat(badRes.exitCode()).isNotZero();
          assertThat(badSpec).doesNotExist();
          assertThat(localTar).doesNotExist();
        }
      } finally {
        server.stop(0);
      }
    } finally {
      makeWritable(tempDir);
    }
  }

  @Test
  void projectReadOnlyZipPythonScriptExtractsSealsSupportsIncrementalAndRejectsUnsafe(
      @TempDir Path tempDir) throws Exception {
    Path workspace = tempDir.resolve("workspace");
    Files.createDirectories(workspace);
    try {
      byte[] firstZip =
          buildZip(
              Map.of(
                  "inputs/documents/doc1.md",
                  "# Doc 1".getBytes(StandardCharsets.UTF_8),
                  "inputs/manifest.json",
                  "[1]".getBytes(StandardCharsets.UTF_8),
                  "skills/demo/SKILL.md",
                  "demo".getBytes(StandardCharsets.UTF_8)));
      Path zip1 = tempDir.resolve("proj1.zip");
      Files.write(zip1, firstZip);
      PythonResult res1 =
          runWorkspaceScript("/agent-sandbox/project_readonly_zip.py", workspace, zip1);
      assertThat(res1.exitCode()).as("stderr=%s", res1.stderr()).isZero();
      assertThat(zip1).doesNotExist();
      assertThat(workspace.resolve("inputs/documents/doc1.md")).hasContent("# Doc 1");
      assertThat(workspace.resolve("inputs/manifest.json")).hasContent("[1]");
      assertThat(workspace.resolve("skills/demo/SKILL.md")).hasContent("demo");
      assertThat(Files.getPosixFilePermissions(workspace.resolve("inputs/documents")))
          .containsExactlyInAnyOrder(
              PosixFilePermission.OWNER_READ,
              PosixFilePermission.OWNER_EXECUTE,
              PosixFilePermission.GROUP_READ,
              PosixFilePermission.GROUP_EXECUTE,
              PosixFilePermission.OTHERS_READ,
              PosixFilePermission.OTHERS_EXECUTE);
      assertThat(Files.getPosixFilePermissions(workspace.resolve("inputs/manifest.json")))
          .containsExactlyInAnyOrder(
              PosixFilePermission.OWNER_READ,
              PosixFilePermission.GROUP_READ,
              PosixFilePermission.OTHERS_READ);

      // Incremental call updates sealed inputs/manifest.json and adds inputs/captures/c1.md
      byte[] secondZip =
          buildZip(
              Map.of(
                  "inputs/captures/c1.md",
                  "# Cap 1".getBytes(StandardCharsets.UTF_8),
                  "inputs/manifest.json",
                  "[1,2]".getBytes(StandardCharsets.UTF_8)));
      Path zip2 = tempDir.resolve("proj2.zip");
      Files.write(zip2, secondZip);
      PythonResult res2 =
          runWorkspaceScript("/agent-sandbox/project_readonly_zip.py", workspace, zip2);
      assertThat(res2.exitCode()).as("stderr=%s", res2.stderr()).isZero();
      assertThat(zip2).doesNotExist();
      assertThat(workspace.resolve("inputs/captures/c1.md")).hasContent("# Cap 1");
      assertThat(workspace.resolve("inputs/manifest.json")).hasContent("[1,2]");

      // Rejections: outside inputs/skills, symlink, traversal, secret
      for (byte[] badBytes :
          List.of(
              buildZip(Map.of("outputs/evil.txt", "x".getBytes(StandardCharsets.UTF_8))),
              buildZip(Map.of("inputs/../escape.txt", "x".getBytes(StandardCharsets.UTF_8))),
              buildZip(Map.of("inputs/.env", "x".getBytes(StandardCharsets.UTF_8))),
              buildZipWithSymlink("inputs/ok.txt", "inputs/sym"))) {
        Path badZip = tempDir.resolve("proj-bad-" + UUID.randomUUID() + ".zip");
        Files.write(badZip, badBytes);
        PythonResult badRes =
            runWorkspaceScript("/agent-sandbox/project_readonly_zip.py", workspace, badZip);
        assertThat(badRes.exitCode()).isNotZero();
        assertThat(badZip).doesNotExist();
      }
    } finally {
      makeWritable(tempDir);
    }
  }

  private static PythonResult runWorkspaceScript(String resource, Path workspace, Path argFile)
      throws Exception {
    return runWorkspaceScript(resource, workspace, argFile.toString());
  }

  private static PythonResult runWorkspaceScript(String resource, Path workspace, String... args)
      throws Exception {
    String script;
    try (InputStream stream = E2bWorkspaceFiles.class.getResourceAsStream(resource)) {
      assertThat(stream).isNotNull();
      script = new String(stream.readAllBytes(), StandardCharsets.UTF_8);
    }
    String patched =
        script.replace(
            "ROOT = Path('/home/user/workspace')",
            "ROOT = Path(" + JsonUtils.toJson(workspace.toString()) + ")");
    List<String> command = new ArrayList<>();
    command.add("python3");
    command.add("-c");
    command.add(patched);
    command.addAll(Arrays.asList(args));
    Process process = new ProcessBuilder(command).redirectErrorStream(false).start();
    String stdout = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
    String stderr = new String(process.getErrorStream().readAllBytes(), StandardCharsets.UTF_8);
    assertThat(process.waitFor(30, TimeUnit.SECONDS)).isTrue();
    return new PythonResult(process.exitValue(), stdout, stderr);
  }

  @Test
  void snapshotIfChangedPythonScriptDetectsUnchangedChangesAndRejectsSymlinks(@TempDir Path tempDir)
      throws Exception {
    Path workspace = tempDir.resolve("workspace");
    Files.createDirectories(workspace.resolve("outputs"));
    Files.writeString(workspace.resolve("outputs/chart.svg"), "<svg/>", StandardCharsets.UTF_8);
    Files.writeString(workspace.resolve("draw.py"), "print('hi')\n", StandardCharsets.UTF_8);
    Files.createDirectories(workspace.resolve("inputs"));
    Files.writeString(workspace.resolve("inputs/ignored.txt"), "secret", StandardCharsets.UTF_8);

    Path initialTar = tempDir.resolve("initial.tar");
    PythonResult first =
        runWorkspaceScript(
            "/agent-sandbox/snapshot_if_changed.py", workspace, initialTar.toString(), "", "0");
    assertThat(first.exitCode()).as("stderr=%s", first.stderr()).isZero();
    String firstOut = first.stdout().strip();
    assertThat(firstOut).startsWith("CHANGED:");
    String fp1 = firstOut.substring("CHANGED:".length());
    assertThat(fp1).matches("[0-9a-f]{64}");
    assertThat(initialTar).exists();

    List<WorkspaceFile> unpacked1 = readTarEntries(Files.readAllBytes(initialTar));
    assertThat(unpacked1)
        .extracting(WorkspaceFile::relativePath)
        .containsExactlyInAnyOrder("draw.py", "outputs/chart.svg");
    assertThat(com.donts.backend.agent.application.sandbox.WorkspaceFingerprint.of(unpacked1))
        .isEqualTo(fp1);

    // Unchanged with matching known_fp and double_scan=1 prints UNCHANGED and skips writing tar
    Path unchangedTar = tempDir.resolve("unchanged.tar");
    PythonResult second =
        runWorkspaceScript(
            "/agent-sandbox/snapshot_if_changed.py", workspace, unchangedTar.toString(), fp1, "1");
    assertThat(second.exitCode()).as("stderr=%s", second.stderr()).isZero();
    assertThat(second.stdout().strip()).isEqualTo("UNCHANGED:" + fp1);
    assertThat(unchangedTar).doesNotExist();

    // Modification triggers CHANGED with new fingerprint and fresh tar
    Files.writeString(
        workspace.resolve("outputs/chart.svg"), "<svg>v2</svg>", StandardCharsets.UTF_8);
    Path changedTar = tempDir.resolve("changed.tar");
    PythonResult third =
        runWorkspaceScript(
            "/agent-sandbox/snapshot_if_changed.py", workspace, changedTar.toString(), fp1, "0");
    assertThat(third.exitCode()).as("stderr=%s", third.stderr()).isZero();
    String thirdOut = third.stdout().strip();
    assertThat(thirdOut).startsWith("CHANGED:");
    String fp2 = thirdOut.substring("CHANGED:".length());
    assertThat(fp2).isNotEqualTo(fp1).matches("[0-9a-f]{64}");
    assertThat(changedTar).exists();
    assertThat(
            com.donts.backend.agent.application.sandbox.WorkspaceFingerprint.of(
                readTarEntries(Files.readAllBytes(changedTar))))
        .isEqualTo(fp2);

    // Symlink in workspace fails cleanly without leaving tar
    Files.createSymbolicLink(workspace.resolve("evil-link"), workspace.resolve("draw.py"));
    Path symlinkTar = tempDir.resolve("symlink.tar");
    PythonResult rejected =
        runWorkspaceScript(
            "/agent-sandbox/snapshot_if_changed.py", workspace, symlinkTar.toString(), fp2, "0");
    assertThat(rejected.exitCode()).isNotZero();
    assertThat(symlinkTar).doesNotExist();
  }

  private static List<WorkspaceFile> readTarEntries(byte[] tarBytes) throws IOException {
    List<WorkspaceFile> entries = new ArrayList<>();
    try (TarArchiveInputStream tar =
        new TarArchiveInputStream(new ByteArrayInputStream(tarBytes))) {
      TarArchiveEntry entry;
      while ((entry = tar.getNextEntry()) != null) {
        if (!entry.isDirectory()) {
          entries.add(new WorkspaceFile(entry.getName(), tar.readAllBytes()));
        }
      }
    }
    return entries;
  }

  private static Map<String, byte[]> readZipEntries(byte[] zipBytes) throws IOException {
    Map<String, byte[]> result = new LinkedHashMap<>();
    try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(zipBytes))) {
      ZipEntry entry;
      while ((entry = zip.getNextEntry()) != null) {
        result.put(entry.getName(), zip.readAllBytes());
      }
    }
    return result;
  }

  private static byte[] buildZip(Map<String, byte[]> files) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    try (ZipOutputStream zip = new ZipOutputStream(out, StandardCharsets.UTF_8)) {
      for (Map.Entry<String, byte[]> entry : files.entrySet()) {
        zip.putNextEntry(new ZipEntry(entry.getKey()));
        zip.write(entry.getValue());
        zip.closeEntry();
      }
    }
    return out.toByteArray();
  }

  private static byte[] buildManyEntriesZip(int count) throws IOException {
    Map<String, byte[]> files = new LinkedHashMap<>();
    for (int i = 0; i < count; i++) {
      files.put("references/f" + i + ".md", new byte[] {1});
    }
    return buildZip(files);
  }

  private static byte[] buildZipWithSymlink(String regularName, String symlinkName)
      throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    try (ZipArchiveOutputStream zip = new ZipArchiveOutputStream(out)) {
      ZipArchiveEntry regular = new ZipArchiveEntry(regularName);
      zip.putArchiveEntry(regular);
      zip.write("ok".getBytes(StandardCharsets.UTF_8));
      zip.closeArchiveEntry();

      ZipArchiveEntry symlink = new ZipArchiveEntry(symlinkName);
      symlink.setUnixMode(UnixStat.LINK_FLAG | 0777);
      zip.putArchiveEntry(symlink);
      zip.write("/etc/passwd".getBytes(StandardCharsets.UTF_8));
      zip.closeArchiveEntry();
    }
    return out.toByteArray();
  }

  private static byte[] buildTar(List<TarInput> entries) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    try (TarArchiveOutputStream tar = new TarArchiveOutputStream(out)) {
      tar.setLongFileMode(TarArchiveOutputStream.LONGFILE_POSIX);
      for (TarInput item : entries) {
        TarArchiveEntry entry = new TarArchiveEntry(item.name(), item.type(), true);
        if (item.type() == TarConstants.LF_NORMAL) {
          entry.setSize(item.bytes().length);
        } else if (item.type() == TarConstants.LF_SYMLINK || item.type() == TarConstants.LF_LINK) {
          entry.setLinkName("/etc/passwd");
        }
        tar.putArchiveEntry(entry);
        if (item.type() == TarConstants.LF_NORMAL && item.bytes().length > 0) {
          tar.write(item.bytes());
        }
        tar.closeArchiveEntry();
      }
    }
    return out.toByteArray();
  }

  private static void makeWritable(Path root) throws IOException {
    if (!Files.exists(root)) {
      return;
    }
    try (var walk = Files.walk(root)) {
      List<Path> paths = walk.sorted(Comparator.reverseOrder()).toList();
      for (Path path : paths) {
        if (Files.isSymbolicLink(path)) {
          continue;
        }
        if (Files.isDirectory(path)) {
          Files.setPosixFilePermissions(
              path,
              EnumSet.of(
                  PosixFilePermission.OWNER_READ,
                  PosixFilePermission.OWNER_WRITE,
                  PosixFilePermission.OWNER_EXECUTE));
        } else {
          Files.setPosixFilePermissions(
              path, EnumSet.of(PosixFilePermission.OWNER_READ, PosixFilePermission.OWNER_WRITE));
        }
      }
    }
  }

  private record PythonResult(int exitCode, String stdout, String stderr) {}

  private record TarInput(String name, byte type, byte[] bytes) {}
}
