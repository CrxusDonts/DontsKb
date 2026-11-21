package com.donts.backend.agent.skill;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.skill.port.SkillUrlFetcher;
import com.donts.backend.agent.infrastructure.skill.AgentSkillProperties;
import com.donts.backend.agent.infrastructure.skill.PinnedSkillUrlFetcher;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayOutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.Test;

class PinnedSkillUrlFetcherTest {
  @Test
  void resolvesGitHubRepoShorthandTreeBlobAndDirectUrls() {
    PinnedSkillUrlFetcher.ResolvedUrlTarget shorthand =
        PinnedSkillUrlFetcher.resolveTarget("cathrynlavery/diagram-design");
    assertThat(shorthand.sourceType()).isEqualTo("github_repo");
    assertThat(shorthand.archive()).isTrue();
    assertThat(shorthand.canonicalUrl())
        .isEqualTo("https://github.com/cathrynlavery/diagram-design");
    assertThat(shorthand.fetchUrl())
        .isEqualTo("https://codeload.github.com/cathrynlavery/diagram-design/zip/HEAD");
    assertThat(shorthand.subpathFilter()).isEmpty();

    PinnedSkillUrlFetcher.ResolvedUrlTarget repoUrl =
        PinnedSkillUrlFetcher.resolveTarget(
            "https://github.com/cathrynlavery/diagram-design.git/?tab=readme-ov-file#top");
    assertThat(repoUrl.fetchUrl())
        .isEqualTo("https://codeload.github.com/cathrynlavery/diagram-design/zip/HEAD");
    assertThat(repoUrl.canonicalUrl()).isEqualTo("https://github.com/cathrynlavery/diagram-design");

    PinnedSkillUrlFetcher.ResolvedUrlTarget treeUrl =
        PinnedSkillUrlFetcher.resolveTarget(
            "https://github.com/anthropics/skills/tree/main/skills/pdf/");
    assertThat(treeUrl.archive()).isTrue();
    assertThat(treeUrl.fetchUrl())
        .isEqualTo("https://codeload.github.com/anthropics/skills/zip/main");
    assertThat(treeUrl.subpathFilter()).isEqualTo("skills/pdf");

    PinnedSkillUrlFetcher.ResolvedUrlTarget skillBlobUrl =
        PinnedSkillUrlFetcher.resolveTarget(
            "https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/SKILL.md");
    assertThat(skillBlobUrl.archive()).isTrue();
    assertThat(skillBlobUrl.fetchUrl())
        .isEqualTo("https://codeload.github.com/cathrynlavery/diagram-design/zip/main");
    assertThat(skillBlobUrl.subpathFilter()).isEqualTo("skills/diagram-design");

    PinnedSkillUrlFetcher.ResolvedUrlTarget nonSkillBlob =
        PinnedSkillUrlFetcher.resolveTarget(
            "https://github.com/acme/skills/blob/main/docs/custom.md");
    assertThat(nonSkillBlob.archive()).isFalse();
    assertThat(nonSkillBlob.fetchUrl())
        .isEqualTo("https://raw.githubusercontent.com/acme/skills/main/docs/custom.md");

    PinnedSkillUrlFetcher.ResolvedUrlTarget directZip =
        PinnedSkillUrlFetcher.resolveTarget("https://example.com/packs/demo.zip");
    assertThat(directZip.sourceType()).isEqualTo("zip_url");
    assertThat(directZip.archive()).isTrue();
  }

  @Test
  void rewritesGitHubBlobUrlsToRawAndRejectsOversizedOrBlankUrls() {
    assertThat(
            PinnedSkillUrlFetcher.rewriteUrl(
                "https://github.com/acme/skills/blob/main/pack/SKILL.md"))
        .isEqualTo("https://raw.githubusercontent.com/acme/skills/main/pack/SKILL.md");
    assertThat(PinnedSkillUrlFetcher.rewriteUrl("https://example.com/skills/SKILL.md"))
        .isEqualTo("https://example.com/skills/SKILL.md");

    assertThatThrownBy(() -> PinnedSkillUrlFetcher.rewriteUrl("   "))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.INVALID_INPUT);
    assertThatThrownBy(
            () -> PinnedSkillUrlFetcher.rewriteUrl("https://example.com/" + "a".repeat(1024)))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.INVALID_INPUT);
  }

  @Test
  void blocksLoopbackPrivateAndNonHttpsTargetsByDefault() {
    AgentSkillProperties props = new AgentSkillProperties();
    props.setAllowLoopbackHttp(false);
    PinnedSkillUrlFetcher fetcher = new PinnedSkillUrlFetcher(props);

    for (String unsafe :
        List.of(
            "http://127.0.0.1:8080/SKILL.md",
            "https://127.0.0.1/SKILL.md",
            "https://10.0.0.1/SKILL.md",
            "https://169.254.169.254/latest/meta-data",
            "http://example.com/SKILL.md",
            "file:///etc/passwd")) {
      assertThatThrownBy(() -> fetcher.fetch(unsafe))
          .as("Expected SSRF/protocol rejection for %s", unsafe)
          .isInstanceOf(BusinessException.class);
    }
  }

  @Test
  void fetchesUtf8ContentAndEnforcesNoRedirectSizeLimitAndStatusCodes() throws Exception {
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    String validBody = "---\nname: remote-skill\ndescription: 远程导入测试。\n---\n正文";
    server.createContext(
        "/ok/SKILL.md",
        exchange -> {
          byte[] bytes = validBody.getBytes(StandardCharsets.UTF_8);
          exchange.sendResponseHeaders(200, bytes.length);
          try (var out = exchange.getResponseBody()) {
            out.write(bytes);
          }
        });
    server.createContext(
        "/redirect",
        exchange -> {
          exchange.getResponseHeaders().set("Location", "/ok/SKILL.md");
          exchange.sendResponseHeaders(302, -1);
          exchange.close();
        });
    server.createContext(
        "/oversized",
        exchange -> {
          byte[] bytes = "x".repeat(PinnedSkillUrlFetcher.MAX_RESPONSE_BYTES + 1024).getBytes();
          exchange.sendResponseHeaders(200, bytes.length);
          try (var out = exchange.getResponseBody()) {
            out.write(bytes);
          }
        });
    server.createContext(
        "/binary",
        exchange -> {
          byte[] bytes = new byte[] {'a', 0, 'b'};
          exchange.sendResponseHeaders(200, bytes.length);
          try (var out = exchange.getResponseBody()) {
            out.write(bytes);
          }
        });
    server.createContext(
        "/unavailable",
        exchange -> {
          exchange.sendResponseHeaders(503, -1);
          exchange.close();
        });
    ByteArrayOutputStream zipBuffer = new ByteArrayOutputStream();
    try (ZipOutputStream zip = new ZipOutputStream(zipBuffer)) {
      zip.putNextEntry(new ZipEntry("repo-main/skills/remote/SKILL.md"));
      zip.write(validBody.getBytes(StandardCharsets.UTF_8));
      zip.closeEntry();
    }
    byte[] zipBytes = zipBuffer.toByteArray();
    server.createContext(
        "/pack/repo.zip",
        exchange -> {
          exchange.getResponseHeaders().set("Content-Type", "application/zip");
          exchange.sendResponseHeaders(200, zipBytes.length);
          try (var out = exchange.getResponseBody()) {
            out.write(zipBytes);
          }
        });
    server.start();
    try {
      int port = server.getAddress().getPort();
      String base = "http://127.0.0.1:" + port;
      AgentSkillProperties props = new AgentSkillProperties();
      props.setAllowLoopbackHttp(true);
      PinnedSkillUrlFetcher fetcher = new PinnedSkillUrlFetcher(props);

      SkillUrlFetcher.FetchedSkillUrl fetched = fetcher.fetch(base + "/ok/SKILL.md");
      assertThat(fetched.normalizedUrl()).isEqualTo(base + "/ok/SKILL.md");
      assertThat(fetched.content()).isEqualTo(validBody);

      SkillUrlFetcher.FetchedSkillSource archiveSource =
          fetcher.fetchSource(base + "/pack/repo.zip");
      assertThat(archiveSource).isInstanceOf(SkillUrlFetcher.FetchedSkillSource.Archive.class);
      SkillUrlFetcher.FetchedSkillSource.Archive archive =
          (SkillUrlFetcher.FetchedSkillSource.Archive) archiveSource;
      assertThat(archive.sourceType()).isEqualTo("zip_url");
      assertThat(archive.zipBytes()).isEqualTo(zipBytes);

      assertThatThrownBy(() -> fetcher.fetch(base + "/redirect"))
          .isInstanceOf(BusinessException.class)
          .extracting(ex -> ((BusinessException) ex).getCode())
          .isEqualTo(ErrorCode.INVALID_INPUT);

      assertThatThrownBy(() -> fetcher.fetch(base + "/oversized"))
          .isInstanceOf(BusinessException.class)
          .extracting(ex -> ((BusinessException) ex).getCode())
          .isEqualTo(ErrorCode.PAYLOAD_TOO_LARGE);

      assertThatThrownBy(() -> fetcher.fetch(base + "/binary"))
          .isInstanceOf(BusinessException.class)
          .extracting(ex -> ((BusinessException) ex).getCode())
          .isEqualTo(ErrorCode.INVALID_INPUT);

      assertThatThrownBy(() -> fetcher.fetch(base + "/unavailable"))
          .isInstanceOf(BusinessException.class)
          .extracting(ex -> ((BusinessException) ex).getCode())
          .isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE);
    } finally {
      server.stop(0);
    }
  }
}
