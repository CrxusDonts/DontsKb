package com.donts.backend.knowledge.importexport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.importexport.planning.ImportPlanner;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.HtmlEmbedNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.importexport.model.ArchiveManifest;
import com.donts.backend.knowledge.domain.importexport.model.ExchangeLimits;
import com.donts.backend.knowledge.domain.importexport.model.ImportPlan;
import com.donts.backend.knowledge.domain.importexport.model.SourceFile;
import com.donts.backend.knowledge.infrastructure.importexport.archive.ZipArchives;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class ExchangeFlowTest {
  /**
   * 转换公开边界；外部资源端口不参与预览。
   */
  private final KnowledgeApi knowledge = mock(KnowledgeApi.class);

  /**
   * 真实归档读取和规划被测对象。
   */
  private ImportPlanner planner;

  @BeforeEach
  void setUp() {
    when(knowledge.parseMarkdown(anyString(), anyList()))
        .thenAnswer(
            invocation ->
                new KnowledgeApi.MarkdownConversion(text(invocation.getArgument(0)), List.of()));
    planner = new ImportPlanner(knowledge);
  }

  @Test
  void plainFilesAreNewPagesAndDigestBindsExactBytesWithoutCallingStorage() {
    List<SourceFile> files = List.of(file("a.md", "# A"), file("b.md", "# B"));
    ImportPlan first = planner.plan(files);
    ImportPlan second = planner.plan(files);
    assertThat(first.digest()).isEqualTo(second.digest());
    assertThat(first.documents()).hasSize(2);
    assertThat(first.assets()).isEmpty();
    assertThat(first.documents().getFirst().id()).isNotEqualTo(second.documents().getFirst().id());
    assertThat(planner.plan(List.of(file("a.md", "# Changed"))).digest())
        .isNotEqualTo(first.digest());
  }

  @Test
  void localLinksAndReferencedAssetsResolveWithHierarchyAndIgnoreUnusedBytes() {
    Map<String, byte[]> entries = new LinkedHashMap<>();
    entries.put(
        "notes/one.md", "[第二页](two.md)\n\n![图](../pic.png)".getBytes(StandardCharsets.UTF_8));
    entries.put("notes/two.md", "正文".getBytes(StandardCharsets.UTF_8));
    entries.put("pic.png", new byte[] {1, 2});
    entries.put("unused.txt", new byte[] {3});
    ImportPlan plan =
        planner.plan(List.of(new SourceFile("notes.zip", ZipArchives.write(entries))));
    assertThat(plan.documents()).hasSize(3);
    assertThat(plan.assets()).hasSize(1);
    assertThat(
            plan.documents().stream()
                .filter(d -> d.path().equals("notes/one.md"))
                .findFirst()
                .orElseThrow()
                .parentId())
        .isNotNull();
    assertThat(plan.warnings()).extracting(ImportPlan.Warning::code).contains("unused_asset");
    verify(knowledge).parseMarkdown(contains("asset:"), anyList());
  }

  @Test
  void nativeManifestRoundTripsFullTreeAndRekeysDocumentsBlocksAndAssets() {
    String old = UUID.randomUUID().toString();
    String resource = UUID.randomUUID().toString();
    Map<String, Object> attrs = new LinkedHashMap<>();
    attrs.put("blockId", "image-original");
    attrs.put("assetId", resource);
    attrs.put("filename", "pic.png");
    attrs.put("mimeType", "image/png");
    attrs.put("size", 2);
    DocumentContent nativeContent =
        new DocumentContent(
            4,
            TiptapNodes.node(
                "doc",
                null,
                null,
                List.of(TiptapNodes.node("assetImage", attrs, null, null, null)),
                null));
    ArchiveManifest manifest =
        new ArchiveManifest(
            2,
            List.of(
                new ArchiveManifest.Page(
                    old, "页面", null, 0, List.of("标签"), "documents/page.md", nativeContent)),
            List.of(
                new ArchiveManifest.Resource(
                    resource,
                    "pic.png",
                    "image/png",
                    "assets/pic.png",
                    2,
                    ImportPlanner.sha256(new byte[] {1, 2}))));
    ImportPlan plan =
        planner.plan(
            List.of(
                new SourceFile(
                    "roundtrip.zip",
                    ZipArchives.write(
                        Map.of(
                            "manifest.json",
                            JsonUtils.toJson(manifest).getBytes(StandardCharsets.UTF_8),
                            "documents/page.md",
                            "readable".getBytes(StandardCharsets.UTF_8),
                            "assets/pic.png",
                            new byte[] {1, 2})))));
    assertThat(plan.documents()).hasSize(1);
    assertThat(plan.documents().getFirst().id()).isNotEqualTo(old);
    EditorNode image = plan.documents().getFirst().content().editor().children().getFirst();
    assertThat(image).isInstanceOf(AssetImageNode.class);
    assertThat(((AssetImageNode) image).attributes().assetId().value())
        .isEqualTo(plan.assets().getFirst().id())
        .isNotEqualTo(resource);
    assertThat(image.blockId()).isNotEqualTo("image-original");
    assertThat(plan.documents().getFirst().tags()).containsExactly("标签");
  }

  @Test
  void nativeLinkMarksAndBlockTargetsRekeyAndManualOnlyResourcesRemainInThePlan() {
    String a = UUID.randomUUID().toString();
    String b = UUID.randomUUID().toString();
    String outside = UUID.randomUUID().toString();
    String asset = UUID.randomUUID().toString();
    EditorNode marked =
        TiptapNodes.node(
            "text",
            null,
            "选中目标",
            null,
            List.of(
                new EditorMark("bold", null),
                new EditorMark("link", Map.of("href", "/documents/" + b + "?block=target-block"))));
    EditorNode external =
        TiptapNodes.node(
            "text",
            null,
            "未选目标",
            null,
            List.of(new EditorMark("link", Map.of("href", "/documents/" + outside))));
    DocumentContent first =
        new DocumentContent(
            4,
            TiptapNodes.node(
                "doc",
                null,
                null,
                List.of(
                    TiptapNodes.node(
                        "paragraph",
                        Map.of("blockId", "source-block"),
                        null,
                        List.of(marked, external),
                        null)),
                null));
    DocumentContent second =
        new DocumentContent(
            4,
            TiptapNodes.node(
                "doc",
                null,
                null,
                List.of(
                    TiptapNodes.node(
                        "paragraph", Map.of("blockId", "target-block"), null, null, null)),
                null));
    ArchiveManifest manifest =
        new ArchiveManifest(
            2,
            List.of(
                new ArchiveManifest.Page(a, "a", null, 0, List.of(), "a.md", first, List.of(asset)),
                new ArchiveManifest.Page(b, "b", null, 1, List.of(), "b.md", second, List.of())),
            List.of(
                new ArchiveManifest.Resource(
                    asset,
                    "manual.txt",
                    "text/plain",
                    "manual.txt",
                    2,
                    ImportPlanner.sha256(new byte[] {1, 2}))));
    ImportPlan plan =
        planner.plan(
            List.of(
                new SourceFile(
                    "native.zip",
                    ZipArchives.write(
                        Map.of(
                            "manifest.json",
                            JsonUtils.toJson(manifest).getBytes(StandardCharsets.UTF_8),
                            "a.md",
                            new byte[] {1},
                            "b.md",
                            new byte[] {2},
                            "manual.txt",
                            new byte[] {1, 2})))));
    String newTarget = plan.documents().get(1).id();
    String newBlock = plan.documents().get(1).content().editor().children().getFirst().blockId();
    List<EditorNode> text =
        plan.documents().getFirst().content().editor().children().getFirst().children();
    assertThat(text.getFirst().styles().get(1).attrs().get("href"))
        .isEqualTo("/documents/" + newTarget + "?block=" + newBlock);
    assertThat(text.getFirst().styles().getFirst().type()).isEqualTo("bold");
    assertThat(text.get(1).styles()).isEmpty();
    assertThat(plan.assets()).hasSize(1);
    assertThat(plan.documents().getFirst().attachmentIds())
        .containsExactly(plan.assets().getFirst().id());
    assertThat(plan.warnings())
        .extracting(ImportPlan.Warning::code)
        .contains("unselected_link_as_text");
  }

  @Test
  void htmlIsPreservedAsPrivateResourceAndNeverFetchedOrExecuted() {
    String html =
        "<html><head><title>作品</title></head><body><script>alert(1)</script><img"
            + " src='https://invalid.example/image.png'></body></html>";
    ImportPlan plan = planner.plan(List.of(file("work.html", html)));
    assertThat(plan.assets()).hasSize(1);
    assertThat(plan.assets().getFirst().bytes()).isEqualTo(html.getBytes(StandardCharsets.UTF_8));
    EditorNode embed = plan.documents().getFirst().content().editor().children().getFirst();
    assertThat(embed.type()).isEqualTo(EditorNodeType.HTML_EMBED);
    assertThat(embed).isInstanceOf(HtmlEmbedNode.class);
    assertThat(((HtmlEmbedNode) embed).attributes().externalResources().value()).isFalse();
    assertThat(plan.warnings())
        .extracting(ImportPlan.Warning::code)
        .contains("html_external_resources_disabled");
    verify(knowledge, never()).parseMarkdown(anyString(), anyList());
  }

  @Test
  void malformedArchivesPathsDuplicatesMissingReferencesAndInvalidUtf8RejectBeforeConversion() {
    for (String path : List.of("../escape.md", "/root.md", "a\\b.md", "C:/bad.md", "a/./b.md")) {
      assertThatThrownBy(() -> ExchangeLimits.path(path)).isInstanceOf(BusinessException.class);
    }
    assertThatThrownBy(() -> planner.plan(List.of(new SourceFile("bad.zip", new byte[] {1, 2, 3}))))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> planner.plan(List.of(file("a.md", "x"), file("a.md", "y"))))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> planner.plan(List.of(file("a.md", "![x](missing.png)"))))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () -> planner.plan(List.of(new SourceFile("a.md", new byte[] {(byte) 0xc3, 0x28}))))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void manifestIntegrityAndParentCyclesRejectWholeBatch() {
    String id = UUID.randomUUID().toString();
    ArchiveManifest cycle =
        new ArchiveManifest(
            2,
            List.of(new ArchiveManifest.Page(id, "cycle", id, 0, List.of(), "page.md", text("x"))),
            List.of());
    assertThatThrownBy(
            () ->
                planner.plan(
                    List.of(
                        new SourceFile(
                            "a.zip",
                            ZipArchives.write(
                                Map.of(
                                    "manifest.json",
                                    JsonUtils.toJson(cycle).getBytes(StandardCharsets.UTF_8),
                                    "page.md",
                                    new byte[] {1}))))))
        .isInstanceOf(BusinessException.class);
  }

  private static SourceFile file(String name, String value) {
    return new SourceFile(name, value.getBytes(StandardCharsets.UTF_8));
  }

  private static DocumentContent text(String value) {
    return new DocumentContent(
        4,
        TiptapNodes.node(
            "doc",
            null,
            null,
            List.of(
                TiptapNodes.node(
                    "paragraph",
                    Map.of("blockId", UUID.randomUUID().toString()),
                    null,
                    List.of(TiptapNodes.node("text", null, value, null, null)),
                    null)),
            null));
  }
}
