package com.donts.backend.knowledge.exchange;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.application.KnowledgeFacade;
import com.donts.backend.knowledge.infrastructure.content.markdown.CommonMarkMarkdownCodec;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class KnowledgeConversionFlowTest {
  @Test
  void sharedBatchMetadataIsFilteredPerRealMarkdownPlanAndRequiredAssetsStayStrict() {
    KnowledgeApi knowledge =
        new KnowledgeFacade(
            null, null, null, null, new CommonMarkMarkdownCodec(), null, null, null);
    AssetView html =
        AssetView.builder()
            .id(UUID.randomUUID().toString())
            .fileName("real.html")
            .contentType("text/html")
            .size(1)
            .sha256("0".repeat(64))
            .createdAt(Instant.EPOCH)
            .build();
    AssetView image =
        AssetView.builder()
            .id(UUID.randomUUID().toString())
            .fileName("pic.png")
            .contentType("image/png")
            .size(1)
            .sha256("1".repeat(64))
            .createdAt(Instant.EPOCH)
            .build();
    assertThat(knowledge.parseMarkdown("# 标题\n\n真实正文", List.of(html)).content().plainText())
        .contains("真实正文");
    assertThat(
            knowledge
                .parseMarkdown("![图](asset:" + image.id() + ")", List.of(html, image))
                .content()
                .assetReferences())
        .hasSize(1);
    assertThatThrownBy(
            () -> knowledge.parseMarkdown("![图](asset:" + image.id() + ")", List.of(html)))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                knowledge.parseMarkdown(
                    "![图](asset:" + image.id() + ")", List.of(image, image, html)))
        .isInstanceOf(BusinessException.class);
  }
}
