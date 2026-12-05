package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.MaterialCards;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.dto.MaterialCard;
import com.donts.backend.agent.application.material.dto.MaterialCardItem;
import com.donts.backend.agent.application.material.dto.MaterialCardKind;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialPage;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.infrastructure.persistence.material.MaterialRow;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

class MaterialCardsTest {
  @Test
  void externalResultIsDiscardedWhenAuthorizationIsLostBeforeMaterialCommit() {
    var store = mock(TaskMaterialStore.class);
    var fence = mock(com.donts.backend.agent.application.task.port.TaskFence.class);
    var lease =
        com.donts.backend.agent.application.task.dto.RunLease.builder()
            .runId("run")
            .taskId("task")
            .ownerId("owner")
            .goalRevision(1)
            .build();
    org.mockito.Mockito.when(fence.fenced(org.mockito.Mockito.eq(lease), org.mockito.Mockito.any()))
        .thenAnswer(inv -> ((java.util.function.Supplier<?>) inv.getArgument(1)).get());
    var materials = new KnowledgeMaterials(null, null, null, store, null, fence);
    Runnable revoked =
        () -> {
          throw new com.donts.backend.common.error.BusinessException(
              com.donts.backend.common.error.ErrorCode.OPERATION_CONFLICT);
        };

    assertThatThrownBy(
            () ->
                materials.external(
                    lease, "source", "mcp:connection/tool", "result", "fixture", null, revoked))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    org.mockito.Mockito.verifyNoInteractions(store);
  }

  @Test
  void cardKindRoundTripsThroughStableProtocolCodes() {
    for (MaterialCardKind kind : MaterialCardKind.values()) {
      String encoded = JsonUtils.toJson(kind);
      assertThat(encoded).isEqualTo("\"" + kind.getCode() + "\"");
      assertThat(JsonUtils.fromJson(encoded, MaterialCardKind.class)).isEqualTo(kind);
    }
  }

  @Test
  void documentAndBlockCardsProduceCleanSummariesAndRevisions() {
    MaterialCard docCard =
        MaterialCards.document(
            3,
            """
            # 架构设计
            > 核心原则：**简单可控**
            - 参考 [官方文档](https://example.org/docs)
            ```json
            {"raw": true}
            ```
            """);
    assertThat(docCard.kind()).isEqualTo(MaterialCardKind.DOCUMENT);
    assertThat(docCard.subtitle()).isEqualTo("第 3 版");
    assertThat(docCard.summary()).contains("架构设计", "核心原则：简单可控", "参考 官方文档");
    assertThat(docCard.summary()).doesNotContain("{\"raw\"");
    assertThat(docCard.url()).isNull();
    assertThat(docCard.items()).isEmpty();

    MaterialCard blockCard = MaterialCards.documentBlock("系统图", 5, "{\"nodes\":[1,2,3]}");
    assertThat(blockCard.kind()).isEqualTo(MaterialCardKind.DOCUMENT);
    assertThat(blockCard.subtitle()).isEqualTo("系统图 · 第 5 版");
    assertThat(blockCard.summary()).startsWith("源码片段");
    assertThat(blockCard.summary()).doesNotStartWith("{");
  }

  @Test
  void captureCardSanitizesUrlAndFallsBackToEntries() {
    var linkCapture =
        CaptureAgentApi.Snapshot.builder()
            .id("cap-1")
            .title("链接收藏")
            .text("第一段摘录正文")
            .entries(List.of("补充备注"))
            .revision(2)
            .kind("link")
            .sourceUrl("HTTPS://Gist.GitHub.com/dabit3/example")
            .build();
    MaterialCard linkCard = MaterialCards.capture(linkCapture, linkCapture.text());
    assertThat(linkCard.kind()).isEqualTo(MaterialCardKind.CAPTURE);
    assertThat(linkCard.subtitle()).isEqualTo("gist.github.com · 第 2 版");
    assertThat(linkCard.summary()).isEqualTo("第一段摘录正文");
    assertThat(linkCard.url()).isEqualTo("https://Gist.GitHub.com/dabit3/example");

    var unsafeCapture =
        CaptureAgentApi.Snapshot.builder()
            .id("cap-2")
            .title("笔记")
            .text("   ")
            .entries(List.of("仅保存了备注"))
            .revision(1)
            .kind("note")
            .sourceUrl("javascript:alert(1)")
            .build();
    MaterialCard noteCard = MaterialCards.capture(unsafeCapture, unsafeCapture.text());
    assertThat(noteCard.kind()).isEqualTo(MaterialCardKind.CAPTURE);
    assertThat(noteCard.subtitle()).isEqualTo("笔记卡片 · 第 1 版");
    assertThat(noteCard.summary()).isEqualTo("仅保存了备注");
    assertThat(noteCard.url()).isNull();
  }

  @Test
  void enrichedCaptureCardAndFrozenMaterialExposeSummaryOcrSnapshotTagsAndEntriesWithinBudget() {
    var enrichedLink =
        CaptureAgentApi.Snapshot.builder()
            .id("cap-rich-1")
            .title("分布式事务文章")
            .text("https://docs.example.org/tx")
            .revision(4)
            .kind("link")
            .sourceUrl("https://docs.example.org/tx")
            .summary("深度对比分布式事务模式及工程落地方案。")
            .imageCaption("流程图展示了协调者与参与者状态机。")
            .readableMarkdown("# 分布式事务\n" + "详细正文段落。".repeat(8000))
            .tags(List.of("架构", "分布式", "Java", "微服务"))
            .entries(List.of("重点对比 Saga 与 TCC", "补充超时补偿检查"))
            .build();

    MaterialCard richCard = MaterialCards.capture(enrichedLink, enrichedLink.text());
    assertThat(richCard.subtitle()).isEqualTo("docs.example.org · 第 4 版 · #架构 #分布式 #Java");
    assertThat(richCard.summary()).contains("深度对比分布式事务模式及工程落地方案。", "图片：流程图展示了协调者与参与者状态机。");
    assertThat(richCard.url()).isEqualTo("https://docs.example.org/tx");

    var unenrichedSnapshotLink =
        CaptureAgentApi.Snapshot.builder()
            .id("cap-snap-only")
            .title("链接")
            .text("https://docs.example.org/snap")
            .revision(1)
            .kind("link")
            .sourceUrl("https://docs.example.org/snap")
            .readableMarkdown("# 快照标题\n正文首段说明")
            .build();
    MaterialCard snapCard =
        MaterialCards.capture(unenrichedSnapshotLink, unenrichedSnapshotLink.text());
    assertThat(snapCard.summary()).isEqualTo("快照标题 正文首段说明");

    var imageOnlyCapture =
        CaptureAgentApi.Snapshot.builder()
            .id("cap-img")
            .title("报错截图")
            .text("")
            .revision(1)
            .kind("image")
            .imageCaption("控制台报错 ERR_CONNECTION_REFUSED")
            .build();
    MaterialCard imgCard = MaterialCards.capture(imageOnlyCapture, imageOnlyCapture.text());
    assertThat(imgCard.subtitle()).isEqualTo("图片卡片 · 第 1 版");
    assertThat(imgCard.summary()).isEqualTo("控制台报错 ERR_CONNECTION_REFUSED");

    CaptureAgentApi captures = mock(CaptureAgentApi.class);
    org.mockito.Mockito.when(captures.read("owner-1", "cap-rich-1")).thenReturn(enrichedLink);
    @SuppressWarnings("unchecked")
    ObjectProvider<AssetApi> assets = mock(ObjectProvider.class);
    @SuppressWarnings("unchecked")
    ObjectProvider<AssetUploadApi> uploads = mock(ObjectProvider.class);
    KnowledgeMaterials materials =
        new KnowledgeMaterials(
            mock(KnowledgeApi.class),
            captures,
            new MaterialContentReader(assets, null),
            mock(TaskMaterialStore.class),
            uploads,
            null);

    MaterialContent frozen = materials.freeze("owner-1", "capture:cap-rich-1");
    assertThat(frozen.metadata().byteSize()).isLessThanOrEqualTo(65_536);
    assertThat(frozen.body())
        .contains(
            "来源链接：https://docs.example.org/tx",
            "标签：架构、分布式、Java、微服务",
            "## AI 摘要",
            "深度对比分布式事务模式及工程落地方案。",
            "## 图片说明与文字识别",
            "流程图展示了协调者与参与者状态机。",
            "## 原始内容",
            "https://docs.example.org/tx",
            "## 追记",
            "- 重点对比 Saga 与 TCC",
            "- 补充超时补偿检查",
            "## 网页正文快照",
            "# 分布式事务",
            "...(内容已截断)");
  }

  @Test
  void webCardEnforcesSafeUrlsBoundedSummaryAndEightItemCap() {
    List<MaterialCardItem> rawItems = new ArrayList<>();
    for (int i = 1; i <= 12; i++) {
      String url =
          i == 2
              ? "javascript:alert(1)"
              : i == 3 ? "file:///etc/passwd" : "https://docs.example.org/p/" + i;
      rawItems.add(new MaterialCardItem("条目 " + i, url, null, "摘要 ".repeat(100)));
    }
    MaterialCard card =
        MaterialCards.webSearch(
            "docs.example.org · 共 12 条来源",
            "{\"sources\":[{\"url\":\"https://bad.example\"}]}",
            "data:text/html,boom",
            rawItems);
    assertThat(card.kind()).isEqualTo(MaterialCardKind.WEB_SEARCH);
    assertThat(card.subtitle()).isEqualTo("docs.example.org · 共 12 条来源");
    assertThat(card.url()).isEqualTo("https://docs.example.org/p/1");
    assertThat(card.summary()).isNotNull().doesNotStartWith("{");
    assertThat(card.summary().length()).isLessThanOrEqualTo(240);
    assertThat(card.items()).hasSize(8);
    assertThat(card.items().get(1).url()).isNull();
    assertThat(card.items().get(2).url()).isNull();
    assertThat(card.items().getFirst().domain()).isEqualTo("docs.example.org");
    assertThat(card.items().getFirst().snippet().length()).isLessThanOrEqualTo(240);

    String json = JsonUtils.toJson(card);
    assertThat(JsonUtils.fromJson(json, MaterialCard.class)).isEqualTo(card);
  }

  @Test
  void mcpAndTextCardsNeverExposeRawJsonAsSummary() {
    MaterialCard mcpJson =
        MaterialCards.mcp("Linear", "list_issues", "{\"summary\":\"共有 3 个高优缺陷待处理\",\"total\":3}");
    assertThat(mcpJson.kind()).isEqualTo(MaterialCardKind.MCP);
    assertThat(mcpJson.subtitle()).isEqualTo("Linear · list_issues");
    assertThat(mcpJson.summary()).isEqualTo("共有 3 个高优缺陷待处理");

    MaterialCard mcpList =
        MaterialCards.mcp("Notion", "search", "[{\"title\":\"Q4 路线图\"},{\"title\":\"回顾\"}]");
    assertThat(mcpList.summary()).isEqualTo("共 2 条记录：Q4 路线图");

    MaterialCard fallback = MaterialCards.text("文本说明", "{\"raw\":1}");
    assertThat(fallback.kind()).isEqualTo(MaterialCardKind.TEXT);
    assertThat(fallback.summary()).doesNotStartWith("{");

    MaterialCard rawSummaryRejected =
        new MaterialCard(
            MaterialCardKind.TEXT,
            "直接构造",
            "{\"sources\":[{\"url\":\"https://example.org\"}]}",
            "https://example.org",
            List.of());
    assertThat(rawSummaryRejected.summary()).isNull();
  }

  @Test
  void materialRowAndPagePreserveStructuredCardAndKeepLegacyNullRowsClean() throws Exception {
    String body = "冻结原文";
    byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
    String sha = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    MaterialCard card = MaterialCards.document(2, body);

    MaterialRow rowWithCard =
        MaterialRow.builder()
            .id("m-1")
            .taskId("t-1")
            .ownerId("u-1")
            .documentId("d-1")
            .title("文档")
            .revision(2)
            .sha256(sha)
            .characters(body.length())
            .readCharacters(body.length())
            .byteSize(bytes.length)
            .body(body)
            .cardJson(JsonUtils.toJson(card))
            .build();
    MaterialContent contentWithCard = rowWithCard.content();
    assertThat(contentWithCard.metadata().card()).isEqualTo(card);

    @SuppressWarnings("unchecked")
    ObjectProvider<AssetApi> assets = mock(ObjectProvider.class);
    MaterialContentReader reader = new MaterialContentReader(assets, null);
    MaterialPage pageWithCard = reader.page("u-1", contentWithCard, 0);
    assertThat(pageWithCard.card()).isEqualTo(card);
    assertThat(pageWithCard.material().card()).isEqualTo(card);

    String legacyJsonBody =
        "{\"sources\":[{\"url\":\"https://legacy.example\",\"content\":\"old\"}]}";
    byte[] legacyBytes = legacyJsonBody.getBytes(StandardCharsets.UTF_8);
    String legacySha =
        HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(legacyBytes));
    MaterialRow legacyRow =
        MaterialRow.builder()
            .id("m-legacy")
            .taskId("t-1")
            .ownerId("u-1")
            .title("历史旧材料")
            .revision(1)
            .sha256(legacySha)
            .characters(legacyJsonBody.length())
            .readCharacters(legacyJsonBody.length())
            .byteSize(legacyBytes.length)
            .body(legacyJsonBody)
            .externalSource("tavily:search:legacy")
            .cardJson(null)
            .build();
    MaterialView legacyView = legacyRow.view();
    assertThat(legacyView.card()).isNull();
    MaterialPage legacyPage = reader.page("u-1", legacyRow.content(), 0);
    assertThat(legacyPage.card()).isNull();
    assertThat(legacyPage.text()).isEqualTo(legacyJsonBody);
  }
}
