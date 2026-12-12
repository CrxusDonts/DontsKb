package com.donts.backend.agent.infrastructure.engine.contentedit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.content.DocumentAuthoringService;
import com.donts.backend.agent.application.conversation.ConversationDocumentReads;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.infrastructure.engine.context.ImageDownscaler;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.layout.CalloutAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.layout.CalloutNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.ColumnNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.ColumnsAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.layout.ColumnsNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.DetailsContentNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.DetailsNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.DetailsSummaryNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.BulletListNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.ListItemNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AttachmentAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.AttachmentNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.DiagramAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.DiagramNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.HtmlEmbedAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.HtmlEmbedNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.CellAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableCellNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableHeaderNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableRowNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.BlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HorizontalRuleNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextBlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import io.agentscope.core.message.Base64Source;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Supplier;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

class DocumentReadHandlerTest {
  private static final String OWNER_ID = "owner-1";
  private static final String DOC_ID = "doc-1";
  private static final String HTML_ASSET_ID = "00000000-0000-4000-8000-000000000101";
  private static final String DIAGRAM_SRC_ASSET_ID = "00000000-0000-4000-8000-000000000201";
  private static final String DIAGRAM_PREV_ASSET_ID = "00000000-0000-4000-8000-000000000202";
  private static final String ATTACHMENT_ASSET_ID = "00000000-0000-4000-8000-000000000301";
  private static final String IMAGE_ASSET_ID = "00000000-0000-4000-8000-000000000401";

  private static final RunLease LEASE =
      RunLease.builder()
          .ownerId(OWNER_ID)
          .conversationId("conv-1")
          .taskId("task-1")
          .runId("run-1")
          .goalRevision(1)
          .fencing(1)
          .build();

  @Test
  void shortHandlesSelectRevisionScopedSectionsWithoutReadingTheWholeDocument() {
    var root =
        new DocNode(
            List.of(
                new HeadingNode("h1", 2, List.of(new TextNode("重复标题", null))),
                    paragraph("p1", "正文首段"),
                new HeadingNode("h2", 3, List.of(new TextNode("子标题", null))),
                    paragraph("p2", "包含 Pi-AI 的嵌套段落"),
                new HeadingNode("h3", 2, List.of(new TextNode("重复标题", null))),
                    paragraph("p3", "文末".repeat(1200))));
    var knowledge = mockKnowledge(root);
    var reads = mock(ConversationDocumentReads.class);
    when(reads.resolve(LEASE, "d1")).thenReturn(Optional.of(new DocumentRef(DOC_ID, 5L)));
    when(reads.record(LEASE, DOC_ID, "综合文档", 5L)).thenReturn("d1");
    when(knowledge.renderMarkdown(any()))
        .thenAnswer(
            invocation -> {
              DocumentContent section = invocation.getArgument(0);
              return new KnowledgeApi.MarkdownText(section.plainText(), List.of());
            });
    var toc =
        parseJson(
            DocumentReadHandler.execute(
                knowledge,
                reads,
                null,
                LEASE,
                false,
                callParam(Map.of("documentId", "d1", "mode", "toc", "limit", 2))));
    assertThat(toc).containsEntry("nextOffset", 2).containsEntry("handle", "d1");
    assertThat(toc.toString()).contains("s1", "s2").doesNotContain("s3", "正文首段");
    var empty =
        parseJson(
            DocumentReadHandler.execute(
                knowledge,
                reads,
                null,
                LEASE,
                false,
                callParam(Map.of("documentId", "d1", "mode", "matches", "query", "缺失"))));
    assertThat(empty).containsEntry("matches", List.of());
    verify(reads, never()).record(any(), any(), any(), org.mockito.ArgumentMatchers.anyLong());
    var overview =
        parseJson(
            DocumentReadHandler.execute(
                knowledge, reads, null, LEASE, false, callParam(Map.of("documentId", "d1"))));
    assertThat(overview).containsEntry("mode", "overview");
    assertThat(overview.toString()).contains("正文首段", "s3").doesNotContain("文末".repeat(100));
    var matches =
        parseJson(
            DocumentReadHandler.execute(
                knowledge,
                reads,
                null,
                LEASE,
                false,
                callParam(Map.of("documentId", "d1", "mode", "matches", "query", "pi-ai"))));
    assertThat(matches.toString()).contains("s2", "Pi-AI").doesNotContain("正文首段", "文末");
    verify(knowledge, never()).renderMarkdown(any());
    var section =
        parseJson(
            DocumentReadHandler.execute(
                knowledge,
                reads,
                null,
                LEASE,
                false,
                callParam(Map.of("documentId", "d1", "mode", "section", "section", "s1"))));
    assertThat(section.get("content").toString())
        .contains("正文首段", "子标题", "Pi-AI")
        .doesNotContain("文末");
    verify(reads, org.mockito.Mockito.times(3)).record(LEASE, DOC_ID, "综合文档", 5L);
  }

  @Test
  void missingForeignAndStaleHandlesCannotCreateEvidence() {
    var knowledge = mockKnowledge(richDocument());
    var reads = mock(ConversationDocumentReads.class);
    when(reads.resolve(LEASE, "d1")).thenReturn(Optional.of(new DocumentRef(DOC_ID, 4)));
    for (String handle : List.of("d1", "c2", "d999")) {
      var result =
          DocumentReadHandler.execute(
              knowledge, reads, null, LEASE, false, callParam(Map.of("documentId", handle)));
      assertThat(result.getState()).isEqualTo(ToolResultState.ERROR);
    }
    verify(knowledge).readSnapshot(OWNER_ID, DOC_ID);
    verify(reads, never()).record(any(), any(), any(), org.mockito.ArgumentMatchers.anyLong());
  }

  @Test
  @SuppressWarnings("unchecked")
  void readDocDefinitionExposesParentBlockIdAndLimitParameters() {
    ToolBase.Builder def = DocumentReadHandler.definition();
    ToolBase tool =
        new ToolBase(def) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            return Mono.empty();
          }
        };
    assertThat(tool.isReadOnly()).isTrue();
    assertThat(tool.isConcurrencySafe()).isTrue();
    Map<String, Object> properties = (Map<String, Object>) tool.getParameters().get("properties");
    assertThat(properties)
        .containsKeys("documentId", "mode", "blockId", "parentBlockId", "offset", "limit");
  }

  @Test
  void invalidArgumentsDoNotLoadOrRegisterADocument() {
    var knowledge = mock(KnowledgeApi.class);
    var reads = mock(ConversationDocumentReads.class);
    for (Map<String, Object> args :
        List.<Map<String, Object>>of(
            Map.of("mode", "preview"),
            Map.of("mode", "matches"),
            Map.of("mode", "section", "section", "s0"),
            Map.of("mode", "toc", "query", "keyword"),
            Map.of("mode", "block"),
            Map.of("mode", "outline", "limit", 129),
            Map.of("mode", "outline", "blockId", "b"),
            Map.of("limit", 1),
            Map.of("offset", 0.75),
            Map.of("offset", 1L << 32),
            Map.of("offset", "0"),
            Map.of("typo", "ignored"))) {
      var input = new HashMap<>(args);
      input.put("documentId", DOC_ID);
      var result =
          DocumentReadHandler.execute(knowledge, reads, null, LEASE, false, callParam(input));
      assertThat(result.getState()).as("%s", args).isEqualTo(ToolResultState.ERROR);
      assertThat(parseJson(result).get("code")).isEqualTo("invalid_argument");
    }
    verifyNoInteractions(knowledge, reads);
  }

  @Test
  void emptyPagesAreNotReadingEvidence() {
    var knowledge = mockKnowledge(new DocNode(List.of(paragraph("p1", "正文"))));
    var reads = mock(ConversationDocumentReads.class);
    when(knowledge.renderMarkdown(any()))
        .thenReturn(new KnowledgeApi.MarkdownText("正文", List.of()));
    for (String mode : List.of("outline", "block", "markdown", "toc")) {
      var args =
          new java.util.HashMap<String, Object>(
              Map.of("documentId", DOC_ID, "mode", mode, "offset", 9999));
      if ("block".equals(mode)) args.put("blockId", "p1");
      var result =
          DocumentReadHandler.execute(knowledge, reads, null, LEASE, false, callParam(args));
      assertThat(parseJson(result)).containsEntry("mode", mode);
    }
    verifyNoInteractions(reads);
  }

  @Test
  void onlyASuccessfulViewCanCreateAReadReference() {
    var knowledge = mockKnowledge(richDocument());
    var reads = mock(ConversationDocumentReads.class);
    for (String mode : List.of("block", "outline")) {
      String field = mode.equals("block") ? "blockId" : "parentBlockId";
      var failed =
          DocumentReadHandler.execute(
              knowledge,
              reads,
              null,
              LEASE,
              false,
              callParam(Map.of("documentId", DOC_ID, "mode", mode, field, "missing")));
      assertThat(parseJson(failed).get("code")).isEqualTo("not_found");
    }
    verifyNoInteractions(reads);
    when(reads.record(LEASE, DOC_ID, "综合文档", 5L)).thenReturn("d1");
    var success =
        DocumentReadHandler.execute(
            knowledge,
            reads,
            null,
            LEASE,
            false,
            callParam(Map.of("documentId", DOC_ID, "mode", "outline")));
    assertThat(parseJson(success)).containsEntry("handle", "d1");
    verify(reads).record(LEASE, DOC_ID, "综合文档", 5L);
  }

  @Test
  @SuppressWarnings("unchecked")
  void outlineDefaultReturnsOnlyTopLevelBlocksWithRichMetadataAndChildCount() {
    KnowledgeApi knowledge = mockKnowledge(richDocument());
    ToolResultBlock result =
        DocumentReadHandler.execute(
            knowledge,
            null,
            null,
            LEASE,
            false,
            callParam(Map.of("documentId", DOC_ID, "mode", "outline")));

    assertThat(result.getState()).isEqualTo(ToolResultState.SUCCESS);
    Map<String, Object> payload = parseJson(result);
    assertThat(payload.get("totalBlocks")).isEqualTo(13);
    assertThat(payload.get("returned")).isEqualTo(13);
    assertThat(payload.get("truncated")).isEqualTo(false);
    assertThat(payload).doesNotContainKey("nextOffset").doesNotContainKey("parentBlockId");

    List<Map<String, Object>> blocks = (List<Map<String, Object>>) payload.get("blocks");
    assertThat(blocks)
        .extracting(b -> b.get("blockId"))
        .containsExactly(
            "blk-h1",
            "blk-p1",
            "blk-table",
            "blk-list",
            "blk-callout",
            "blk-details",
            "blk-cols",
            "blk-mermaid",
            "blk-hr",
            "blk-html",
            "blk-diagram",
            "blk-attach",
            "blk-img");

    Map<String, Map<String, Object>> byId = indexByBlockId(blocks);
    assertThat(byId.get("blk-h1")).containsEntry("type", "heading").containsEntry("level", 2);
    assertThat(byId.get("blk-h1")).doesNotContainKey("childCount");
    assertThat(byId.get("blk-p1")).doesNotContainKey("childCount");
    assertThat(byId.get("blk-table")).containsEntry("childCount", 2);
    assertThat(byId.get("blk-list")).containsEntry("childCount", 2);
    assertThat(byId.get("blk-callout")).containsEntry("kind", "tip").containsEntry("childCount", 1);
    assertThat(byId.get("blk-details")).containsEntry("childCount", 2);
    assertThat(byId.get("blk-cols")).containsEntry("childCount", 2);
    assertThat(byId.get("blk-mermaid"))
        .containsEntry("language", "mermaid")
        .doesNotContainKey("childCount");
    assertThat(byId.get("blk-hr")).containsEntry("excerpt", "---");

    assertThat(byId.get("blk-html"))
        .containsEntry("type", "htmlEmbed")
        .containsEntry("title", "交互看板")
        .containsEntry("caption", "季度趋势")
        .doesNotContainKey("childCount");
    assertThat(String.valueOf(byId.get("blk-html").get("excerpt")))
        .contains("HTML", "交互看板", "季度趋势");

    assertThat(byId.get("blk-diagram"))
        .containsEntry("type", "diagram")
        .containsEntry("kind", "drawio")
        .containsEntry("title", "系统架构图");
    assertThat(String.valueOf(byId.get("blk-diagram").get("excerpt"))).contains("系统架构图");

    assertThat(byId.get("blk-attach"))
        .containsEntry("type", "attachment")
        .containsEntry("filename", "config.json")
        .containsEntry("mimeType", "application/json")
        .containsEntry("size", 128);

    assertThat(byId.get("blk-img"))
        .containsEntry("type", "assetImage")
        .containsEntry("alt", "架构截图")
        .containsEntry("filename", "arch.png")
        .containsEntry("mimeType", "image/png");
  }

  @Test
  @SuppressWarnings("unchecked")
  void outlineDrillsDownWithParentBlockIdSupportsPaginationAndRejectsUnknownParent() {
    KnowledgeApi knowledge = mockKnowledge(richDocument());

    // 1. 下钻表格 -> 直接返回 2 个 tableRow（而非扁平单元格）
    ToolResultBlock rowsResult =
        DocumentReadHandler.execute(
            knowledge,
            null,
            null,
            LEASE,
            false,
            callParam(
                Map.of("documentId", DOC_ID, "mode", "outline", "parentBlockId", "blk-table")));
    Map<String, Object> rowsPayload = parseJson(rowsResult);
    assertThat(rowsPayload.get("parentBlockId")).isEqualTo("blk-table");
    assertThat(rowsPayload.get("totalBlocks")).isEqualTo(2);
    assertThat(rowsPayload.get("returned")).isEqualTo(2);
    List<Map<String, Object>> rows = (List<Map<String, Object>>) rowsPayload.get("blocks");
    assertThat(rows).extracting(b -> b.get("blockId")).containsExactly("blk-row-1", "blk-row-2");
    assertThat(rows.getFirst()).containsEntry("type", "tableRow").containsEntry("childCount", 2);

    // 2. 继续下钻 tableRow -> tableHeader -> paragraph
    ToolResultBlock cellsResult =
        DocumentReadHandler.execute(
            knowledge,
            null,
            null,
            LEASE,
            false,
            callParam(
                Map.of("documentId", DOC_ID, "mode", "outline", "parentBlockId", "blk-row-1")));
    List<Map<String, Object>> cells =
        (List<Map<String, Object>>) parseJson(cellsResult).get("blocks");
    assertThat(cells).extracting(b -> b.get("blockId")).containsExactly("blk-th-1", "blk-th-2");

    ToolResultBlock cellChildrenResult =
        DocumentReadHandler.execute(
            knowledge,
            null,
            null,
            LEASE,
            false,
            callParam(
                Map.of("documentId", DOC_ID, "mode", "outline", "parentBlockId", "blk-th-1")));
    List<Map<String, Object>> cellChildren =
        (List<Map<String, Object>>) parseJson(cellChildrenResult).get("blocks");
    assertThat(cellChildren).extracting(b -> b.get("blockId")).containsExactly("blk-th-1-p");

    // 3. 验证分页 limit + offset
    ToolResultBlock page1 =
        DocumentReadHandler.execute(
            knowledge,
            null,
            null,
            LEASE,
            false,
            callParam(Map.of("documentId", DOC_ID, "mode", "outline", "offset", 0, "limit", 3)));
    Map<String, Object> page1Payload = parseJson(page1);
    assertThat(page1Payload.get("totalBlocks")).isEqualTo(13);
    assertThat(page1Payload.get("returned")).isEqualTo(3);
    assertThat(page1Payload.get("truncated")).isEqualTo(true);
    assertThat(page1Payload.get("nextOffset")).isEqualTo(3);

    // 4. 非法 limit 与不存在的 parentBlockId 返回清晰错误
    ToolResultBlock badLimit =
        DocumentReadHandler.execute(
            knowledge,
            null,
            null,
            LEASE,
            false,
            callParam(Map.of("documentId", DOC_ID, "mode", "outline", "limit", 0)));
    assertThat(badLimit.getState()).isEqualTo(ToolResultState.ERROR);
    assertThat(parseJson(badLimit).get("code")).isEqualTo("invalid_argument");

    ToolResultBlock missingParent =
        DocumentReadHandler.execute(
            knowledge,
            null,
            null,
            LEASE,
            false,
            callParam(
                Map.of("documentId", DOC_ID, "mode", "outline", "parentBlockId", "blk-absent")));
    assertThat(missingParent.getState()).isEqualTo(ToolResultState.ERROR);
    assertThat(parseJson(missingParent).get("code")).isEqualTo("not_found");
  }

  @Test
  void blockModeLoadsAndPaginatesHtmlEmbedSourceViaAssetApi() {
    String longHtml =
        "<!doctype html><html><body>" + "<div>段落内容</div>".repeat(1200) + "</body></html>";
    byte[] htmlBytes = longHtml.getBytes(StandardCharsets.UTF_8);
    HtmlEmbedNode htmlNode = htmlEmbedNode("blk-html", HTML_ASSET_ID, htmlBytes.length);
    KnowledgeApi knowledge = mockKnowledge(new DocNode(List.of(htmlNode)));

    AssetApi assets = mock(AssetApi.class);
    AssetApi.AssetView view =
        assetView(HTML_ASSET_ID, "widget.html", "text/html", htmlBytes.length);
    when(assets.get(OWNER_ID, HTML_ASSET_ID)).thenReturn(view);
    when(assets.read(OWNER_ID, HTML_ASSET_ID))
        .thenReturn(new AssetApi.AssetDownload(view, htmlBytes));

    ToolResultBlock first =
        DocumentReadHandler.execute(
            knowledge,
            null,
            assets,
            LEASE,
            false,
            callParam(Map.of("documentId", DOC_ID, "mode", "block", "blockId", "blk-html")));
    assertThat(first.getState()).isEqualTo(ToolResultState.SUCCESS);
    Map<String, Object> firstPayload = parseJson(first);
    assertThat(firstPayload.get("blockId")).isEqualTo("blk-html");
    assertThat(firstPayload.get("type")).isEqualTo("htmlEmbed");
    assertThat(firstPayload.get("sourceContentType")).isEqualTo("text/html");
    assertThat(firstPayload.get("sourceTotalChars")).isEqualTo(longHtml.length());
    assertThat(firstPayload.get("sourceTruncated")).isEqualTo(true);
    assertThat(String.valueOf(firstPayload.get("content"))).contains(HTML_ASSET_ID);
    int nextOffset = ((Number) firstPayload.get("sourceNextOffset")).intValue();
    StringBuilder reassembled = new StringBuilder(String.valueOf(firstPayload.get("source")));

    int cursor = nextOffset;
    while (true) {
      ToolResultBlock next =
          DocumentReadHandler.execute(
              knowledge,
              null,
              assets,
              LEASE,
              false,
              callParam(
                  Map.of(
                      "documentId",
                      DOC_ID,
                      "mode",
                      "block",
                      "blockId",
                      "blk-html",
                      "offset",
                      cursor)));
      Map<String, Object> nextPayload = parseJson(next);
      assertThat(String.valueOf(nextPayload.get("content"))).contains(HTML_ASSET_ID);
      reassembled.append(String.valueOf(nextPayload.get("source")));
      if (!Boolean.TRUE.equals(nextPayload.get("sourceTruncated"))) {
        assertThat(nextPayload).doesNotContainKey("sourceNextOffset");
        break;
      }
      cursor = ((Number) nextPayload.get("sourceNextOffset")).intValue();
    }
    assertThat(reassembled.toString()).isEqualTo(longHtml);
  }

  @Test
  void blockModeLoadsDrawioDiagramSourceAndHandlesEmptyDiagramOrInlineMermaid() {
    String xml =
        "<mxfile><diagram name=\"Page-1\">"
            + "<mxCell id=\"1\"/>".repeat(1200)
            + "</diagram></mxfile>";
    byte[] xmlBytes = xml.getBytes(StandardCharsets.UTF_8);
    DiagramNode drawio = diagramNode("blk-drawio", DIAGRAM_SRC_ASSET_ID, DIAGRAM_PREV_ASSET_ID);
    DiagramNode emptyDiagram = diagramNode("blk-empty-diag", null, null);
    CodeBlockNode mermaid = mermaidCodeBlock("blk-mermaid", "graph TD\n  A-->B");
    KnowledgeApi knowledge = mockKnowledge(new DocNode(List.of(drawio, emptyDiagram, mermaid)));

    AssetApi assets = mock(AssetApi.class);
    AssetApi.AssetView view =
        assetView(DIAGRAM_SRC_ASSET_ID, "diagram.drawio", "application/xml", xmlBytes.length);
    when(assets.get(OWNER_ID, DIAGRAM_SRC_ASSET_ID)).thenReturn(view);
    when(assets.read(OWNER_ID, DIAGRAM_SRC_ASSET_ID))
        .thenReturn(new AssetApi.AssetDownload(view, xmlBytes));

    ToolResultBlock drawioPage1 =
        DocumentReadHandler.execute(
            knowledge,
            null,
            assets,
            LEASE,
            false,
            callParam(Map.of("documentId", DOC_ID, "mode", "block", "blockId", "blk-drawio")));
    Map<String, Object> p1 = parseJson(drawioPage1);
    assertThat(p1.get("sourceContentType")).isEqualTo("application/xml");
    assertThat(p1.get("sourceTotalChars")).isEqualTo(xml.length());
    assertThat(p1.get("sourceTruncated")).isEqualTo(true);
    int nextOffset = ((Number) p1.get("sourceNextOffset")).intValue();

    ToolResultBlock drawioPage2 =
        DocumentReadHandler.execute(
            knowledge,
            null,
            assets,
            LEASE,
            false,
            callParam(
                Map.of(
                    "documentId",
                    DOC_ID,
                    "mode",
                    "block",
                    "blockId",
                    "blk-drawio",
                    "offset",
                    nextOffset)));
    Map<String, Object> p2 = parseJson(drawioPage2);
    assertThat(p2.get("sourceTruncated")).isEqualTo(false);
    assertThat(String.valueOf(p1.get("source")) + String.valueOf(p2.get("source"))).isEqualTo(xml);

    // 未绑定资产的空图表块不调用 AssetApi，返回清晰说明
    ToolResultBlock emptyRes =
        DocumentReadHandler.execute(
            knowledge,
            null,
            assets,
            LEASE,
            false,
            callParam(Map.of("documentId", DOC_ID, "mode", "block", "blockId", "blk-empty-diag")));
    assertThat(parseJson(emptyRes)).containsKey("assetNote").doesNotContainKey("source");

    // 内联 Mermaid 代码块保留完整源码在 content 字段中
    ToolResultBlock mermaidRes =
        DocumentReadHandler.execute(
            knowledge,
            null,
            assets,
            LEASE,
            false,
            callParam(Map.of("documentId", DOC_ID, "mode", "block", "blockId", "blk-mermaid")));
    assertThat(String.valueOf(parseJson(mermaidRes).get("content"))).contains("graph TD");
  }

  @Test
  void blockModeHandlesTextBinaryOversizedAndInvalidUtf8Attachments() {
    String jsonAssetId = "00000000-0000-4000-8000-000000000311";
    String octetCsvAssetId = "00000000-0000-4000-8000-000000000312";
    String pdfAssetId = "00000000-0000-4000-8000-000000000313";
    String hugeTextAssetId = "00000000-0000-4000-8000-000000000314";
    String badUtf8AssetId = "00000000-0000-4000-8000-000000000315";

    String jsonBody = "{\"name\":\"dontskb\",\"ok\":true}";
    String csvBody = "col1,col2\n1,2\n";
    byte[] invalidUtf8 = new byte[] {(byte) 0xFF, (byte) 0xFE, 0x00, 0x01};

    DocNode doc =
        new DocNode(
            List.of(
                attachmentNode(
                    "blk-json", jsonAssetId, "config.json", "application/json", jsonBody.length()),
                attachmentNode(
                    "blk-csv",
                    octetCsvAssetId,
                    "metrics.csv",
                    "application/octet-stream",
                    csvBody.length()),
                attachmentNode("blk-pdf", pdfAssetId, "report.pdf", "application/pdf", 512_000L),
                attachmentNode(
                    "blk-huge", hugeTextAssetId, "dump.log", "text/plain", 3L * 1024 * 1024),
                attachmentNode(
                    "blk-bad-utf8",
                    badUtf8AssetId,
                    "broken.txt",
                    "text/plain",
                    invalidUtf8.length)));
    KnowledgeApi knowledge = mockKnowledge(doc);
    AssetApi assets = mock(AssetApi.class);

    AssetApi.AssetView jsonView =
        assetView(jsonAssetId, "config.json", "application/json", jsonBody.length());
    when(assets.get(OWNER_ID, jsonAssetId)).thenReturn(jsonView);
    when(assets.read(OWNER_ID, jsonAssetId))
        .thenReturn(
            new AssetApi.AssetDownload(jsonView, jsonBody.getBytes(StandardCharsets.UTF_8)));

    AssetApi.AssetView csvView =
        assetView(octetCsvAssetId, "metrics.csv", "application/octet-stream", csvBody.length());
    when(assets.get(OWNER_ID, octetCsvAssetId)).thenReturn(csvView);
    when(assets.read(OWNER_ID, octetCsvAssetId))
        .thenReturn(new AssetApi.AssetDownload(csvView, csvBody.getBytes(StandardCharsets.UTF_8)));

    AssetApi.AssetView badUtf8View =
        assetView(badUtf8AssetId, "broken.txt", "text/plain", invalidUtf8.length);
    when(assets.get(OWNER_ID, badUtf8AssetId)).thenReturn(badUtf8View);
    when(assets.read(OWNER_ID, badUtf8AssetId))
        .thenReturn(new AssetApi.AssetDownload(badUtf8View, invalidUtf8));

    // 1. JSON 文本附件加载成功
    Map<String, Object> jsonPayload =
        parseJson(
            DocumentReadHandler.execute(
                knowledge,
                null,
                assets,
                LEASE,
                false,
                callParam(Map.of("documentId", DOC_ID, "mode", "block", "blockId", "blk-json"))));
    assertThat(jsonPayload)
        .containsEntry("binary", false)
        .containsEntry("source", jsonBody)
        .containsEntry("sourceContentType", "application/json")
        .containsEntry("sourceTruncated", false);

    // 2. application/octet-stream + .csv 扩展名回退读取成功
    Map<String, Object> csvPayload =
        parseJson(
            DocumentReadHandler.execute(
                knowledge,
                null,
                assets,
                LEASE,
                false,
                callParam(Map.of("documentId", DOC_ID, "mode", "block", "blockId", "blk-csv"))));
    assertThat(csvPayload).containsEntry("binary", false).containsEntry("source", csvBody);

    // 3. 二进制 PDF 附件不调用 AssetApi.read，仅返回元数据与二进制标记
    Map<String, Object> pdfPayload =
        parseJson(
            DocumentReadHandler.execute(
                knowledge,
                null,
                assets,
                LEASE,
                false,
                callParam(Map.of("documentId", DOC_ID, "mode", "block", "blockId", "blk-pdf"))));
    assertThat(pdfPayload)
        .containsEntry("binary", true)
        .containsEntry("filename", "report.pdf")
        .containsEntry("mimeType", "application/pdf")
        .containsEntry("assetId", pdfAssetId)
        .containsKey("sourceOmittedReason")
        .doesNotContainKey("source");
    verify(assets, never()).read(anyString(), eq(pdfAssetId));

    // 4. 超过 2 MiB 的文本附件直接省略内联加载，不下载字节
    Map<String, Object> hugePayload =
        parseJson(
            DocumentReadHandler.execute(
                knowledge,
                null,
                assets,
                LEASE,
                false,
                callParam(Map.of("documentId", DOC_ID, "mode", "block", "blockId", "blk-huge"))));
    assertThat(hugePayload).containsKey("sourceOmittedReason").doesNotContainKey("source");
    verify(assets, never()).read(anyString(), eq(hugeTextAssetId));

    // 5. 声明 text/plain 但字节非合法 UTF-8 时安全回退为 binary=true
    Map<String, Object> badPayload =
        parseJson(
            DocumentReadHandler.execute(
                knowledge,
                null,
                assets,
                LEASE,
                false,
                callParam(
                    Map.of("documentId", DOC_ID, "mode", "block", "blockId", "blk-bad-utf8"))));
    assertThat(badPayload)
        .containsEntry("binary", true)
        .containsKey("sourceOmittedReason")
        .doesNotContainKey("source");
  }

  @Test
  void blockModeAttachesDownscaledImageBlockWhenVisionSupportedAndOmitsWhenDisabled()
      throws Exception {
    byte[] rawPng = samplePng(1600, 1000);
    AssetImageNode imgNode =
        assetImageNode("blk-img", IMAGE_ASSET_ID, "arch.png", "image/png", rawPng.length, "系统架构");
    KnowledgeApi knowledge = mockKnowledge(new DocNode(List.of(imgNode)));
    AssetApi assets = mock(AssetApi.class);
    AssetApi.AssetView view = assetView(IMAGE_ASSET_ID, "arch.png", "image/png", rawPng.length);
    when(assets.get(OWNER_ID, IMAGE_ASSET_ID)).thenReturn(view);
    when(assets.read(OWNER_ID, IMAGE_ASSET_ID))
        .thenReturn(new AssetApi.AssetDownload(view, rawPng));

    TaskFence fence = mock(TaskFence.class);
    when(fence.fenced(any(), any())).thenAnswer(i -> ((Supplier<?>) i.getArgument(1)).get());
    DocumentAuthoringTools tools =
        new DocumentAuthoringTools(
            mock(DocumentAuthoringService.class),
            knowledge,
            fence,
            null,
            Schedulers.immediate(),
            providerOf(assets));

    // 1. visionSupported=true：返回 [TextBlock, ImageBlock]，且图片已经 ImageDownscaler 压缩
    Toolkit visionToolkit =
        tools.toolkit(LEASE, () -> true, ApprovalMode.DEFAULT, null, null, () -> true);
    ToolResultBlock withVision =
        visionToolkit
            .getTool(AgentToolNames.READ_DOC)
            .callAsync(
                callParam(Map.of("documentId", DOC_ID, "mode", "block", "blockId", "blk-img")))
            .block();
    assertThat(withVision).isNotNull();
    assertThat(withVision.getState()).isEqualTo(ToolResultState.SUCCESS);
    assertThat(withVision.getOutput()).hasSize(2);
    Map<String, Object> visionPayload = parseJson(withVision);
    assertThat(visionPayload)
        .containsEntry("imageAttached", true)
        .containsEntry("assetId", IMAGE_ASSET_ID)
        .containsEntry("filename", "arch.png")
        .containsEntry("alt", "系统架构");
    assertThat(((Number) visionPayload.get("imageWidth")).intValue())
        .isLessThanOrEqualTo(ImageDownscaler.MAX_EDGE);
    ImageBlock imageBlock =
        withVision.getOutput().stream()
            .filter(ImageBlock.class::isInstance)
            .map(ImageBlock.class::cast)
            .findFirst()
            .orElseThrow();
    Base64Source base64 = (Base64Source) imageBlock.getSource();
    byte[] decoded = Base64.getDecoder().decode(base64.getData());
    assertThat(decoded.length).isLessThanOrEqualTo(ImageDownscaler.TARGET_MAX_BYTES);
    BufferedImage parsed = ImageIO.read(new ByteArrayInputStream(decoded));
    assertThat(parsed).isNotNull();
    assertThat(Math.max(parsed.getWidth(), parsed.getHeight()))
        .isLessThanOrEqualTo(ImageDownscaler.MAX_EDGE);

    // 2. readOnlyToolkit(visionSupported=true) 同样透传视觉能力
    Toolkit delegatedVisionToolkit = tools.readOnlyToolkit(LEASE, () -> true, () -> true);
    ToolResultBlock delegatedVision =
        delegatedVisionToolkit
            .getTool(AgentToolNames.READ_DOC)
            .callAsync(
                callParam(Map.of("documentId", DOC_ID, "mode", "block", "blockId", "blk-img")))
            .block();
    assertThat(delegatedVision).isNotNull();
    assertThat(delegatedVision.getOutput()).anyMatch(ImageBlock.class::isInstance);

    // 3. visionSupported=false（含 5 参默认重载）：仅返回元数据 TextBlock，不附带 ImageBlock
    AssetApi unusedAssets = mock(AssetApi.class);
    DocumentAuthoringTools noVisionTools =
        new DocumentAuthoringTools(
            mock(DocumentAuthoringService.class),
            knowledge,
            fence,
            null,
            Schedulers.immediate(),
            providerOf(unusedAssets));
    Toolkit defaultToolkit =
        noVisionTools.toolkit(LEASE, () -> true, ApprovalMode.DEFAULT, null, null);
    ToolResultBlock noVision =
        defaultToolkit
            .getTool(AgentToolNames.READ_DOC)
            .callAsync(
                callParam(Map.of("documentId", DOC_ID, "mode", "block", "blockId", "blk-img")))
            .block();
    assertThat(noVision).isNotNull();
    assertThat(noVision.getState()).isEqualTo(ToolResultState.SUCCESS);
    assertThat(noVision.getOutput()).hasSize(1);
    assertThat(noVision.getOutput()).noneMatch(ImageBlock.class::isInstance);
    Map<String, Object> noVisionPayload = parseJson(noVision);
    assertThat(noVisionPayload)
        .containsEntry("imageAttached", false)
        .containsEntry("assetId", IMAGE_ASSET_ID)
        .containsKey("assetNote");
    verify(unusedAssets, never()).read(anyString(), anyString());
  }

  @Test
  void blockModeGracefullyDegradesOnMissingOwnedAssetUnavailableServiceOrCorruptImage() {
    HtmlEmbedNode html = htmlEmbedNode("blk-html", HTML_ASSET_ID, 256);
    AssetImageNode img =
        assetImageNode("blk-img", IMAGE_ASSET_ID, "broken.png", "image/png", 16, "坏图");
    KnowledgeApi knowledge = mockKnowledge(new DocNode(List.of(html, img)));

    // 1. AssetApi 抛出 NOT_FOUND（非本人归属或资产缺失）时不崩溃，返回块元数据 + assetError
    AssetApi missingAssets = mock(AssetApi.class);
    when(missingAssets.get(OWNER_ID, HTML_ASSET_ID))
        .thenThrow(new BusinessException(ErrorCode.NOT_FOUND));
    ToolResultBlock missingResult =
        DocumentReadHandler.execute(
            knowledge,
            null,
            missingAssets,
            LEASE,
            false,
            callParam(Map.of("documentId", DOC_ID, "mode", "block", "blockId", "blk-html")));
    assertThat(missingResult.getState()).isEqualTo(ToolResultState.SUCCESS);
    Map<String, Object> missingPayload = parseJson(missingResult);
    assertThat(missingPayload)
        .containsEntry("blockId", "blk-html")
        .containsKey("content")
        .containsKey("assetError")
        .doesNotContainKey("source");

    // 2. AssetApi 为空（服务未注入）时优雅降级返回 assetNote
    ToolResultBlock unavailableResult =
        DocumentReadHandler.execute(
            knowledge,
            null,
            null,
            LEASE,
            false,
            callParam(Map.of("documentId", DOC_ID, "mode", "block", "blockId", "blk-html")));
    assertThat(unavailableResult.getState()).isEqualTo(ToolResultState.SUCCESS);
    assertThat(parseJson(unavailableResult)).containsKey("assetNote").doesNotContainKey("source");

    // 3. 损坏 PNG 字节在视觉模式下不崩溃、不附带非法 ImageBlock
    AssetApi corruptAssets = mock(AssetApi.class);
    byte[] corrupt = "not-a-valid-png!".getBytes(StandardCharsets.UTF_8);
    AssetApi.AssetView corruptView =
        assetView(IMAGE_ASSET_ID, "broken.png", "image/png", corrupt.length);
    when(corruptAssets.get(OWNER_ID, IMAGE_ASSET_ID)).thenReturn(corruptView);
    when(corruptAssets.read(OWNER_ID, IMAGE_ASSET_ID))
        .thenReturn(new AssetApi.AssetDownload(corruptView, corrupt));
    ToolResultBlock corruptResult =
        DocumentReadHandler.execute(
            knowledge,
            null,
            corruptAssets,
            LEASE,
            true,
            callParam(Map.of("documentId", DOC_ID, "mode", "block", "blockId", "blk-img")));
    assertThat(corruptResult.getState()).isEqualTo(ToolResultState.SUCCESS);
    assertThat(corruptResult.getOutput()).hasSize(1);
    assertThat(parseJson(corruptResult))
        .containsEntry("imageAttached", false)
        .containsKey("assetError");
  }

  private static DocNode richDocument() {
    HeadingNode heading = new HeadingNode("blk-h1", 2, List.of(new TextNode("总览章节", null)));
    ParagraphNode paragraph = paragraph("blk-p1", "顶层正文段落");

    TableRowNode headerRow =
        new TableRowNode(
            blockAttrs("blk-row-1"),
            null,
            List.of(
                new TableHeaderNode(
                    defaultCellAttrs("blk-th-1"),
                    null,
                    List.of(paragraph("blk-th-1-p", "指标")),
                    null),
                new TableHeaderNode(
                    defaultCellAttrs("blk-th-2"),
                    null,
                    List.of(paragraph("blk-th-2-p", "数值")),
                    null)),
            null);
    TableRowNode dataRow =
        new TableRowNode(
            blockAttrs("blk-row-2"),
            null,
            List.of(
                new TableCellNode(
                    defaultCellAttrs("blk-td-1"),
                    null,
                    List.of(paragraph("blk-td-1-p", "延迟")),
                    null),
                new TableCellNode(
                    defaultCellAttrs("blk-td-2"),
                    null,
                    List.of(paragraph("blk-td-2-p", "12ms")),
                    null)),
            null);
    TableNode table =
        new TableNode(blockAttrs("blk-table"), null, List.of(headerRow, dataRow), null);

    BulletListNode bulletList =
        new BulletListNode(
            blockAttrs("blk-list"),
            null,
            List.of(
                new ListItemNode(
                    blockAttrs("blk-li-1"), null, List.of(paragraph("blk-li-1-p", "要点一")), null),
                new ListItemNode(
                    blockAttrs("blk-li-2"), null, List.of(paragraph("blk-li-2-p", "要点二")), null)),
            null);

    CalloutNode callout =
        new CalloutNode(
            new CalloutAttributes(FieldValue.of("blk-callout"), FieldValue.of("tip")),
            null,
            List.of(paragraph("blk-callout-p", "注意事项")),
            null);

    DetailsNode details =
        new DetailsNode(
            blockAttrs("blk-details"),
            null,
            List.of(
                new DetailsSummaryNode(
                    new TextBlockAttributes(FieldValue.of("blk-ds"), FieldValue.absent()),
                    null,
                    List.of(new TextNode("展开详情", null)),
                    null),
                new DetailsContentNode(
                    blockAttrs("blk-dc"), null, List.of(paragraph("blk-dc-p", "隐藏内容")), null)),
            null);

    ColumnsNode columns =
        new ColumnsNode(
            new ColumnsAttributes(FieldValue.of("blk-cols"), FieldValue.of(List.of(50, 50))),
            null,
            List.of(
                new ColumnNode(
                    blockAttrs("blk-col-1"), null, List.of(paragraph("blk-col-1-p", "左栏")), null),
                new ColumnNode(
                    blockAttrs("blk-col-2"), null, List.of(paragraph("blk-col-2-p", "右栏")), null)),
            null);

    CodeBlockNode mermaid = mermaidCodeBlock("blk-mermaid", "graph LR\n  A-->B");
    HorizontalRuleNode hr = new HorizontalRuleNode(blockAttrs("blk-hr"), null, null, null);
    HtmlEmbedNode html = htmlEmbedNode("blk-html", HTML_ASSET_ID, 2048);
    DiagramNode diagram = diagramNode("blk-diagram", DIAGRAM_SRC_ASSET_ID, DIAGRAM_PREV_ASSET_ID);
    AttachmentNode attachment =
        attachmentNode("blk-attach", ATTACHMENT_ASSET_ID, "config.json", "application/json", 128);
    AssetImageNode image =
        assetImageNode("blk-img", IMAGE_ASSET_ID, "arch.png", "image/png", 4096, "架构截图");

    return new DocNode(
        List.of(
            heading,
            paragraph,
            table,
            bulletList,
            callout,
            details,
            columns,
            mermaid,
            hr,
            html,
            diagram,
            attachment,
            image));
  }

  private static KnowledgeApi mockKnowledge(DocNode doc) {
    KnowledgeApi knowledge = mock(KnowledgeApi.class);
    DocumentContent content = new DocumentContent(4, doc);
    KnowledgeApi.DocumentSnapshot snapshot =
        KnowledgeApi.DocumentSnapshot.builder()
            .id(DOC_ID)
            .title("综合文档")
            .revision(5L)
            .updatedAt(Instant.EPOCH)
            .tags(List.of())
            .content(content)
            .build();
    when(knowledge.readSnapshot(OWNER_ID, DOC_ID)).thenReturn(snapshot);
    return knowledge;
  }

  private static ParagraphNode paragraph(String blockId, String text) {
    return new ParagraphNode(blockId, List.of(new TextNode(text, null)));
  }

  private static BlockAttributes blockAttrs(String blockId) {
    return new BlockAttributes(FieldValue.of(blockId));
  }

  private static CellAttributes defaultCellAttrs(String blockId) {
    return new CellAttributes(
        FieldValue.of(blockId),
        FieldValue.absent(),
        FieldValue.absent(),
        FieldValue.absent(),
        FieldValue.absent());
  }

  private static CodeBlockNode mermaidCodeBlock(String blockId, String code) {
    CodeBlockAttributes attrs =
        new CodeBlockAttributes(
            FieldValue.of(blockId),
            FieldValue.of("mermaid"),
            FieldValue.absent(),
            FieldValue.absent(),
            FieldValue.absent());
    return new CodeBlockNode(attrs, null, List.of(new TextNode(code, null)), null);
  }

  private static HtmlEmbedNode htmlEmbedNode(String blockId, String assetId, long size) {
    HtmlEmbedAttributes attrs =
        new HtmlEmbedAttributes(
            FieldValue.of(blockId),
            FieldValue.of(assetId),
            FieldValue.of("dashboard.html"),
            FieldValue.of("text/html"),
            FieldValue.of(size),
            FieldValue.of("交互看板"),
            FieldValue.of("季度趋势"),
            FieldValue.of(480),
            FieldValue.of(false),
            FieldValue.absent(),
            FieldValue.absent(),
            FieldValue.absent());
    return new HtmlEmbedNode(attrs, null, null, null);
  }

  private static DiagramNode diagramNode(String blockId, String sourceAssetId, String previewId) {
    DiagramAttributes attrs =
        new DiagramAttributes(
            FieldValue.of(blockId),
            sourceAssetId == null ? FieldValue.absent() : FieldValue.of(sourceAssetId),
            previewId == null ? FieldValue.absent() : FieldValue.of(previewId),
            FieldValue.of("系统架构图"),
            FieldValue.absent(),
            FieldValue.absent(),
            FieldValue.absent());
    return new DiagramNode(attrs, null, null, null);
  }

  private static AttachmentNode attachmentNode(
      String blockId, String assetId, String filename, String mimeType, long size) {
    AttachmentAttributes attrs =
        new AttachmentAttributes(
            FieldValue.of(blockId),
            FieldValue.of(assetId),
            FieldValue.of(filename),
            FieldValue.of(mimeType),
            FieldValue.of(size),
            FieldValue.absent());
    return new AttachmentNode(attrs, null, null, null);
  }

  private static AssetImageNode assetImageNode(
      String blockId, String assetId, String filename, String mimeType, long size, String alt) {
    AssetImageAttributes attrs =
        new AssetImageAttributes(
            FieldValue.of(blockId),
            FieldValue.of(assetId),
            FieldValue.of(filename),
            FieldValue.of(mimeType),
            FieldValue.of(size),
            alt == null ? FieldValue.absent() : FieldValue.of(alt),
            FieldValue.absent(),
            FieldValue.absent(),
            FieldValue.absent());
    return new AssetImageNode(attrs, null, null, null);
  }

  private static AssetApi.AssetView assetView(
      String id, String fileName, String contentType, long size) {
    return AssetApi.AssetView.builder()
        .id(id)
        .fileName(fileName)
        .contentType(contentType)
        .size(size)
        .sha256("0".repeat(64))
        .createdAt(Instant.EPOCH)
        .build();
  }

  private static ToolCallParam callParam(Map<String, Object> input) {
    ToolUseBlock use =
        ToolUseBlock.builder().id("call-read-1").name(AgentToolNames.READ_DOC).input(input).build();
    return ToolCallParam.builder().toolUseBlock(use).input(input).build();
  }

  @SuppressWarnings("unchecked")
  private static Map<String, Object> parseJson(ToolResultBlock result) {
    TextBlock text =
        result.getOutput().stream()
            .filter(TextBlock.class::isInstance)
            .map(TextBlock.class::cast)
            .findFirst()
            .orElseThrow();
    return JsonUtils.fromJson(text.getText(), Map.class);
  }

  private static Map<String, Map<String, Object>> indexByBlockId(List<Map<String, Object>> blocks) {
    Map<String, Map<String, Object>> index = new LinkedHashMap<>();
    for (Map<String, Object> block : blocks) {
      index.put(String.valueOf(block.get("blockId")), block);
    }
    return index;
  }

  private static byte[] samplePng(int width, int height) throws Exception {
    BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
    Graphics2D g = image.createGraphics();
    g.setColor(Color.WHITE);
    g.fillRect(0, 0, width, height);
    g.setColor(new Color(40, 110, 210));
    g.fillRect(width / 10, height / 10, width / 2, height / 2);
    g.dispose();
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    ImageIO.write(image, "png", out);
    return out.toByteArray();
  }

  @SuppressWarnings("unchecked")
  private static <T> ObjectProvider<T> providerOf(T instance) {
    ObjectProvider<T> provider = mock(ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(instance);
    return provider;
  }
}
