package com.donts.backend.knowledge.exchange;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownExportResult;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportPlan;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportResult;
import com.donts.backend.knowledge.application.exchange.markdown.MarkdownExchangeService;
import com.donts.backend.knowledge.application.exchange.port.MarkdownCodec;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.infrastructure.content.markdown.CommonMarkMarkdownCodec;
import com.donts.backend.knowledge.interfaces.http.exchange.MarkdownExchangeController;
import com.donts.backend.knowledge.interfaces.http.exchange.dto.MarkdownPreviewRequest;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class MarkdownExchangeFlowTest {
  /**
   * 模拟 Markdown 转换；语法规则另有测试。
   */
  private final MarkdownCodec codec = mock(MarkdownCodec.class);

  /**
   * 模拟可选附件元数据服务。
   */
  @SuppressWarnings("unchecked")
  private final ObjectProvider<AssetApi> assets = mock(ObjectProvider.class);

  /**
   * 模拟文档读取；预览不应调用文档服务。
   */
  private final DocumentService documents = mock(DocumentService.class);

  /**
   * 模拟会话身份，不从请求参数读取账号。
   */
  private final CurrentActor actor = mock(CurrentActor.class);

  /**
   * 组合测试预览、导出与 HTTP 控制器。
   */
  private final MarkdownExchangeController controller =
      new MarkdownExchangeController(new MarkdownExchangeService(codec, documents, assets), actor);

  /**
   * 使用项目 JSON 配置测试 MVC 路由和绑定。
   */
  private final MockMvc mvc =
      MockMvcBuilders.standaloneSetup(controller)
          .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonUtils.sharedMapper()))
          .build();

  private static MarkdownImportPlan plan(MarkdownImportResult result) {
    return new MarkdownImportPlan() {
      @Override
      public List<String> assetIds() {
        return List.of();
      }

      @Override
      public MarkdownImportResult resolve(Map<String, AssetView> metadata) {
        return result;
      }
    };
  }

  private static DocumentContent content() {
    return new DocumentContent(4, new DocNode(List.of(new ParagraphNode("paragraph", List.of()))));
  }

  @Test
  void authenticatedPreviewPreservesConversionWarningsWithoutReadingOrWritingDocuments()
      throws Exception {
    when(actor.requireUserId()).thenReturn("alice");
    when(codec.prepare("# 原文"))
        .thenReturn(
            plan(
                new MarkdownImportResult(
                    content(), List.of(new MarkdownWarning("html_as_text", "HTML 已保留为文字")))));

    mvc.perform(
            post("/api/v1/documents/markdown/preview")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"markdown\":\"# 原文\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("success"))
        .andExpect(jsonPath("$.data.content.schemaVersion").value(4))
        .andExpect(jsonPath("$.data.warnings[0].code").value("html_as_text"))
        .andExpect(jsonPath("$.data.warnings[0].desc").value("HTML 已保留为文字"));
    InOrder order = inOrder(actor, codec);
    order.verify(actor).requireUserId();
    order.verify(codec).prepare("# 原文");
    verifyNoInteractions(documents);
  }

  @Test
  void emptyMarkdownIsAValidAuthenticatedPreview() throws Exception {
    when(actor.requireUserId()).thenReturn("alice");
    when(codec.prepare("")).thenReturn(plan(new MarkdownImportResult(content(), List.of())));

    mvc.perform(
            post("/api/v1/documents/markdown/preview")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"markdown\":\"\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.warnings").isEmpty());
    verify(codec).prepare("");
    verifyNoInteractions(documents);
  }

  @Test
  void missingNullNonStringAndUnknownPreviewFieldsAreBadRequestsBeforeConversion()
      throws Exception {
    for (String input :
        List.of(
            "{}",
            "{\"markdown\":null}",
            "null",
            "{\"markdown\":123}",
            "{\"markdown\":\"text\",\"ownerId\":\"bob\"}")) {
      mvc.perform(
              post("/api/v1/documents/markdown/preview")
                  .contentType(MediaType.APPLICATION_JSON)
                  .content(input))
          .andExpect(status().isBadRequest());
    }
    verifyNoInteractions(codec, documents);
  }

  @Test
  void deniedIdentityCannotReachPreviewAndDirectNullBodyIsRejected() {
    when(actor.requireUserId())
        .thenThrow(new BusinessException(ErrorCode.UNAUTHENTICATED))
        .thenReturn("alice");
    assertThatThrownBy(() -> controller.preview(new MarkdownPreviewRequest("text")))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.UNAUTHENTICATED));
    verifyNoInteractions(codec, documents);

    assertThatThrownBy(() -> controller.preview(null))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    verifyNoInteractions(codec, documents);
  }

  @Test
  void exportsTrustedOwnedDocumentWithItsTitleRevisionAndWarnings() throws Exception {
    DocumentContent content = content();
    Instant now = Instant.parse("2026-11-07T00:00:00Z");
    Document document = new Document("document-1", "alice", "文档标题", content, 7, now, now);
    when(actor.requireUserId()).thenReturn("alice");
    when(documents.get("alice", "document-1")).thenReturn(document);
    when(codec.render(content))
        .thenReturn(
            new MarkdownExportResult(
                "导出文本\n", List.of(new MarkdownWarning("representation_loss", "需要核对表示差异"))));

    mvc.perform(get("/api/v1/documents/document-1/markdown"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("success"))
        .andExpect(jsonPath("$.data.documentId").value("document-1"))
        .andExpect(jsonPath("$.data.title").value("文档标题"))
        .andExpect(jsonPath("$.data.revision").value(7))
        .andExpect(jsonPath("$.data.markdown").value("导出文本\n"))
        .andExpect(jsonPath("$.data.warnings[0].code").value("representation_loss"));
    InOrder order = inOrder(actor, documents, codec);
    order.verify(actor).requireUserId();
    order.verify(documents).get("alice", "document-1");
    order.verify(codec).render(content);
  }

  @Test
  void unavailableOrTrashedDocumentKeepsNotFoundAndNeverReachesRenderer() {
    when(actor.requireUserId()).thenReturn("alice");
    when(documents.get("alice", "unavailable"))
        .thenThrow(new BusinessException(ErrorCode.NOT_FOUND));

    assertThatThrownBy(() -> controller.export("unavailable"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    verifyNoInteractions(codec);
  }

  @Test
  void resourcePreviewUsesOneTrustedOwnedMetadataBatchWithoutReadingBytesOrWritingDocuments() {
    String id = "11111111-1111-4111-8111-111111111111";
    AssetApi api = mock(AssetApi.class);
    when(assets.getIfAvailable()).thenReturn(api);
    when(api.requireOwned("alice", List.of(id)))
        .thenReturn(
            Map.of(
                id,
                AssetView.builder()
                    .id(id)
                    .fileName("image.png")
                    .contentType("image/png")
                    .size(3)
                    .sha256("a".repeat(64))
                    .createdAt(Instant.parse("2026-11-07T00:00:00Z"))
                    .build()));
    MarkdownExchangeService service =
        new MarkdownExchangeService(new CommonMarkMarkdownCodec(), documents, assets);
    MarkdownImportResult result = service.preview("alice", "![说明](asset:" + id + ")");
    assertThat(result.content().schemaVersion()).isEqualTo(4);
    assertThat(
            TiptapNodes.attributes(result.content().editor().children().getFirst()).get("filename"))
        .isEqualTo("image.png");
    verify(api).requireOwned("alice", List.of(id));
    verifyNoInteractions(documents);
    when(api.requireOwned("bob", List.of(id)))
        .thenThrow(new BusinessException(ErrorCode.NOT_FOUND));
    assertThatThrownBy(() -> service.preview("bob", "![说明](asset:" + id + ")"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            failure -> assertThat(failure.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    when(assets.getIfAvailable()).thenReturn(null);
    assertThatThrownBy(() -> service.preview("alice", "![说明](asset:" + id + ")"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            failure -> assertThat(failure.getCode()).isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE));
  }
}
