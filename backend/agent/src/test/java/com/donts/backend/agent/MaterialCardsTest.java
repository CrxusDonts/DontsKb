package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import com.donts.backend.agent.application.material.MaterialCards;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.dto.MaterialCard;
import com.donts.backend.agent.application.material.dto.MaterialCardItem;
import com.donts.backend.agent.application.material.dto.MaterialCardKind;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialPage;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.infrastructure.persistence.material.MaterialRow;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

class MaterialCardsTest {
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
  void captureCardSanitizesUrlAndFallsBackToNote() {
    var linkCapture =
        new CaptureAgentApi.Snapshot(
            "cap-1",
            "链接收藏",
            "第一段摘录正文",
            "补充备注",
            2,
            "link",
            "HTTPS://Gist.GitHub.com/dabit3/example");
    MaterialCard linkCard = MaterialCards.capture(linkCapture, linkCapture.text());
    assertThat(linkCard.kind()).isEqualTo(MaterialCardKind.CAPTURE);
    assertThat(linkCard.subtitle()).isEqualTo("gist.github.com · 第 2 版");
    assertThat(linkCard.summary()).isEqualTo("第一段摘录正文");
    assertThat(linkCard.url()).isEqualTo("https://Gist.GitHub.com/dabit3/example");

    var unsafeCapture =
        new CaptureAgentApi.Snapshot(
            "cap-2", "笔记", "   ", "仅保存了备注", 1, "note", "javascript:alert(1)");
    MaterialCard noteCard = MaterialCards.capture(unsafeCapture, unsafeCapture.text());
    assertThat(noteCard.kind()).isEqualTo(MaterialCardKind.CAPTURE);
    assertThat(noteCard.subtitle()).isEqualTo("笔记卡片 · 第 1 版");
    assertThat(noteCard.summary()).isEqualTo("仅保存了备注");
    assertThat(noteCard.url()).isNull();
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
    MaterialContentReader reader = new MaterialContentReader(assets);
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
