package com.donts.backend.knowledge.contentread;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.contentread.ContentReadProjector;
import com.donts.backend.knowledge.application.contentread.ContentReadService;
import com.donts.backend.knowledge.application.contentread.cursor.ContentReadCursorCodec;
import com.donts.backend.knowledge.application.contentread.dto.ContentReadResult;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.repository.DocumentRepository;
import com.donts.backend.knowledge.infrastructure.content.markdown.CommonMarkMarkdownCodec;
import com.donts.backend.knowledge.interfaces.http.contentread.ContentReadController;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class ContentReadFlowTest {
  /**
   * 唯一模拟的文档持久化边界，读取规则仍使用真实 DocumentService。
   */
  private final DocumentRepository repository = mock(DocumentRepository.class);

  /**
   * 正文读取不会访问附件存储，保留真实文档用例依赖。
   */
  @SuppressWarnings("unchecked")
  private final ObjectProvider<AssetApi> assets = mock(ObjectProvider.class);

  /**
   * 正式游标编码与绑定协作，分页用例复用同一无状态实现。
   */
  private final ContentReadCursorCodec cursors = new ContentReadCursorCodec();

  /**
   * 不访问时钟的只读应用服务，复用正式 Markdown codec。
   */
  private final ContentReadService reads =
      new ContentReadService(
          new DocumentService(
              repository,
              Clock.fixed(Instant.EPOCH, ZoneOffset.UTC),
              new DocumentAssetValidator(assets)),
          cursors,
          new ContentReadProjector(new CommonMarkMarkdownCodec(), cursors));

  @Test
  void boundedPagesKeepSurrogatePairsAndReassembleTheSameProjection() {
    String text = "a".repeat(255) + "😀" + "尾".repeat(400);
    owned("doc", content(text), 7);
    ContentReadResult first = reads.read("alice", "doc", "text", null, 256, null);
    assertThat(first.text()).isEqualTo("a".repeat(255));
    assertThat(first.nextCursor()).isNotBlank();
    StringBuilder assembled = new StringBuilder(first.text());
    String cursor = first.nextCursor();
    while (cursor != null) {
      ContentReadResult page = reads.read("alice", "doc", null, null, null, cursor);
      assertThat(page.text().length()).isLessThanOrEqualTo(256);
      assertThat(StandardCharsets.UTF_8.newEncoder().canEncode(page.text())).isTrue();
      assembled.append(page.text());
      cursor = page.nextCursor();
    }
    assertThat(assembled.toString()).isEqualTo(text);
  }

  @Test
  void cursorRejectsChangedRevisionAndEveryRequestBinding() {
    owned("doc", content("x".repeat(800)), 7);
    owned("other", content("x".repeat(800)), 7);
    String cursor = reads.read("alice", "doc", "text", null, 256, null).nextCursor();
    expectError(
        () -> reads.read("alice", "other", "text", null, 256, cursor), ErrorCode.INVALID_INPUT);
    expectError(
        () -> reads.read("alice", "doc", "outline", null, 256, cursor), ErrorCode.INVALID_INPUT);
    expectError(
        () -> reads.read("alice", "doc", "text", "paragraph", 256, cursor),
        ErrorCode.INVALID_INPUT);
    expectError(
        () -> reads.read("alice", "doc", "text", null, 257, cursor), ErrorCode.INVALID_INPUT);
    owned("doc", content("changed"), 8);
    expectError(
        () -> reads.read("alice", "doc", "text", null, 256, cursor), ErrorCode.REVISION_CONFLICT);
  }

  @Test
  void invalidViewBudgetCursorAndMissingBlockAreRejectedAfterOwnership() {
    owned("doc", content("文字"), 1);
    expectError(() -> reads.read("alice", "doc", "json", null, 256, null), ErrorCode.INVALID_INPUT);
    expectError(() -> reads.read("alice", "doc", "text", null, 255, null), ErrorCode.INVALID_INPUT);
    expectError(
        () -> reads.read("alice", "doc", "text", null, 64001, null), ErrorCode.INVALID_INPUT);
    for (String cursor : List.of("", "!", "A".repeat(10000))) {
      expectError(
          () -> reads.read("alice", "doc", "text", null, 256, cursor), ErrorCode.INVALID_INPUT);
    }
    expectError(
        () -> reads.read("alice", "doc", "text", "missing", 256, null), ErrorCode.INVALID_INPUT);
    expectError(() -> reads.block("alice", "doc", "missing"), ErrorCode.INVALID_INPUT);
    expectError(() -> reads.read("bob", "doc", "json", null, 1, "!"), ErrorCode.NOT_FOUND);
    expectError(() -> reads.block("bob", "doc", "paragraph"), ErrorCode.NOT_FOUND);
  }

  @Test
  void encodedMalformedJsonAndInvalidOffsetsAreBadInputRatherThanServerErrors() {
    owned("doc", content("a".repeat(255) + "😀" + "tail"), 7);
    for (String json :
        List.of(
            "{",
            "false",
            "null",
            "{}",
            "{\"version\":1,\"documentId\":\"doc\",\"revision\":7,\"view\":\"text\",\"limit\":256,\"offset\":0}",
            "{\"version\":1,\"documentId\":\"doc\",\"revision\":7,\"view\":\"text\",\"limit\":256,\"offset\":256}",
            "{\"version\":1,\"documentId\":\"doc\",\"revision\":7,\"view\":\"text\",\"limit\":256,\"offset\":999999}",
            "{\"version\":1,\"documentId\":\"doc\",\"revision\":7,\"view\":\"text\",\"limit\":\"256\",\"offset\":1}")) {
      String token =
          Base64.getUrlEncoder()
              .withoutPadding()
              .encodeToString(json.getBytes(StandardCharsets.UTF_8));
      expectError(
          () -> reads.read("alice", "doc", null, null, null, token), ErrorCode.INVALID_INPUT);
    }
  }

  @Test
  void exactBlockPreservesTypedSubtreeAndImmediateParentWithoutDuplicatingDescendants()
      throws Exception {
    DocumentContent content = nativeFixture();
    owned("doc", content, 3);
    EditorNode nested =
        content.editor().children().stream()
            .filter(
                node -> !node.children().isEmpty() && node.children().getFirst().blockId() != null)
            .findFirst()
            .orElseThrow();
    EditorNode child = nested.children().getFirst();
    assertThat(reads.block("alice", "doc", child.blockId()).node()).isSameAs(child);
    assertThat(reads.block("alice", "doc", child.blockId()).parentBlockId())
        .isEqualTo(nested.blockId());
    assertThat(reads.block("alice", "doc", nested.blockId()).parentBlockId()).isNull();
    assertThat(reads.read("alice", "doc", "text", child.blockId(), 12000, null).text())
        .isNotBlank();
    expectError(
        () -> reads.read("alice", "doc", "markdown", child.blockId(), 12000, null),
        ErrorCode.INVALID_INPUT);
    String outline = reads.read("alice", "doc", "outline", null, 64000, null).text();
    assertThat(outline).contains(nested.blockId(), child.blockId(), child.type().getCode());
  }

  @Test
  void markdownUsesOfficialRenderingAndReportsItsLossWarnings() throws Exception {
    DocumentContent content = nativeFixture();
    owned("doc", content, 1);
    ContentReadResult markdown = reads.read("alice", "doc", "markdown", null, 64000, null);
    assertThat(markdown.text()).isEqualTo(new CommonMarkMarkdownCodec().render(content).markdown());
    assertThat(markdown.warnings()).isNotEmpty();
    owned("simple", content("**保留转义**"), 2);
    assertThat(reads.read("alice", "simple", "markdown", "paragraph", 12000, null).text())
        .isEqualTo(new CommonMarkMarkdownCodec().render(content("**保留转义**")).markdown());
  }

  @Test
  void emptyTextHasNoCursorAndWholeDefaultProjectionIsBounded() {
    DocumentContent empty =
        new DocumentContent(4, new DocNode(List.of(new ParagraphNode("empty", List.of()))));
    owned("empty", empty, 1);
    ContentReadResult emptyResult = reads.read("alice", "empty", null, null, null, null);
    assertThat(emptyResult.text()).isEmpty();
    assertThat(emptyResult.nextCursor()).isNull();
    owned("large", content("字".repeat(13000)), 1);
    ContentReadResult first = reads.read("alice", "large", null, null, null, null);
    assertThat(first.text()).hasSize(12000);
    assertThat(first.nextCursor()).isNotBlank();
    assertThat(reads.read("alice", "large", null, null, null, first.nextCursor()).text())
        .hasSize(1000);
  }

  @Test
  void cursorOnlyContinuationRetainsMarkdownAndSelectedSubtree() {
    owned("doc", content("x".repeat(700)), 1);
    ContentReadResult first = reads.read("alice", "doc", "markdown", "paragraph", 256, null);
    ContentReadResult next = reads.read("alice", "doc", null, null, null, first.nextCursor());
    assertThat(next.view()).isEqualTo("markdown");
    assertThat(next.blockId()).isEqualTo("paragraph");
    assertThat(next.text()).hasSize(256);
  }

  @Test
  void outlineLimitsEachSummaryWithoutRepeatingEntireGiantParagraphs() {
    owned("doc", content("字".repeat(100000)), 1);
    String outline = reads.read("alice", "doc", "outline", null, 64000, null).text();
    assertThat(outline).startsWith("paragraph [paragraph] ");
    assertThat(outline).hasSize("paragraph [paragraph] ".length() + 96 + 1);
  }

  @Test
  void actualHttpDefaultsAndExplicitNullFieldsFollowPublicContract() throws Exception {
    owned("doc", content("正文"), 5);
    CurrentActor actor = mock(CurrentActor.class);
    when(actor.requireUserId()).thenReturn("alice");
    MockMvc mvc =
        MockMvcBuilders.standaloneSetup(new ContentReadController(reads, actor))
            .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonUtils.sharedMapper()))
            .build();
    mvc.perform(get("/api/v1/documents/doc/content"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("success"))
        .andExpect(jsonPath("$.data.documentId").value("doc"))
        .andExpect(jsonPath("$.data.revision").value(5))
        .andExpect(jsonPath("$.data.schemaVersion").value(4))
        .andExpect(jsonPath("$.data.view").value("text"))
        .andExpect(jsonPath("$.data.text").value("正文"))
        .andExpect(jsonPath("$.data.warnings").isEmpty())
        .andExpect(jsonPath("$.data.blockId").value((Object) null))
        .andExpect(jsonPath("$.data.nextCursor").value((Object) null));
    String json = JsonUtils.toJson(reads.read("alice", "doc", "text", null, 12000, null));
    assertThat(json).contains("\"blockId\":null", "\"nextCursor\":null");
    mvc.perform(get("/api/v1/documents/doc/blocks/paragraph"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.node.type").value("paragraph"))
        .andExpect(jsonPath("$.data.node.attrs.blockId").value("paragraph"))
        .andExpect(jsonPath("$.data.node.content[0].text").value("正文"));
    assertThat(JsonUtils.toJson(reads.block("alice", "doc", "paragraph")))
        .contains("\"parentBlockId\":null")
        .doesNotContain("descendants");
  }

  private void owned(String id, DocumentContent content, long revision) {
    Document document =
        new Document(id, "alice", "", content, revision, Instant.EPOCH, Instant.EPOCH);
    when(repository.findOwned("alice", id)).thenReturn(Optional.of(document));
  }

  private static DocumentContent content(String text) {
    return new DocumentContent(
        4, new DocNode(List.of(new ParagraphNode("paragraph", List.of(new TextNode(text, null))))));
  }

  private static DocumentContent nativeFixture() throws Exception {
    try (InputStream input =
        ContentReadFlowTest.class.getResourceAsStream("/fixtures/native-editor/complete.json")) {
      return new DocumentContent(
          4,
          JsonUtils.fromJson(
              new String(input.readAllBytes(), StandardCharsets.UTF_8), EditorNode.class));
    }
  }

  private static void expectError(Runnable action, ErrorCode expected) {
    assertThatThrownBy(action::run)
        .isInstanceOfSatisfying(
            BusinessException.class, error -> assertThat(error.getCode()).isEqualTo(expected));
  }
}
