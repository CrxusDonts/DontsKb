package com.donts.backend.capture.workflow;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.capture.application.workflow.CaptureWorkflowService;
import com.donts.backend.capture.application.workflow.CaptureWorkflowStore;
import com.donts.backend.capture.application.workflow.CaptureWorkflowStore.ConfirmationReplay;
import com.donts.backend.capture.application.workflow.dto.ConfirmationReceipt;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureInput;
import com.donts.backend.capture.domain.model.CaptureSource;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.capture.interfaces.http.workflow.CaptureWorkflowController;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class CaptureWorkflowHttpTest {
  /**
   * 外部卡片存储边界，领域与工作流用例真实执行。
   */
  private final CaptureRepository cards = mock(CaptureRepository.class);

  /**
   * 冻结预览与幂等回执的外部边界。
   */
  private final CaptureWorkflowStore store = mock(CaptureWorkflowStore.class);

  /**
   * 公开资源模块，可选启用。
   */
  @SuppressWarnings("unchecked")
  private final ObjectProvider<AssetApi> assets = mock(ObjectProvider.class);

  /**
   * 公开知识事务能力。
   */
  private final KnowledgeApi knowledge = mock(KnowledgeApi.class);

  /**
   * 当前已认证会话。
   */
  private final CurrentActor actor = mock(CurrentActor.class);

  /**
   * 固定业务时刻。
   */
  private final Instant now = Instant.parse("2026-11-07T08:00:00Z");

  /**
   * 统一严格 JSON 和实际 HTTP 控制器，不替换工作流业务。
   */
  private final MockMvc mvc =
      MockMvcBuilders.standaloneSetup(
              new CaptureWorkflowController(
                  new CaptureWorkflowService(
                      cards, store, assets, knowledge, Clock.fixed(now, ZoneOffset.UTC)),
                  actor))
          .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonUtils.sharedMapper()))
          .build();

  @Test
  void createPreviewReturnsActualNativeTreeAndThirtyMinuteExpiry() throws Exception {
    Capture card = prepare();
    mvc.perform(
            post("/api/v1/captures/document-previews")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"clientOperationId\":\""
                        + operation()
                        + "\",\"items\":[{\"id\":\""
                        + card.id()
                        + "\",\"baseRevision\":1}],\"title\":\"整理文章\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("success"))
        .andExpect(jsonPath("$.data.id").value(operation()))
        .andExpect(jsonPath("$.data.mode").value("create"))
        .andExpect(jsonPath("$.data.content.schemaVersion").value(4))
        .andExpect(jsonPath("$.data.content.editor.type").value("doc"))
        .andExpect(jsonPath("$.data.parentId").value((Object) null))
        .andExpect(jsonPath("$.data.targetDocumentId").value((Object) null))
        .andExpect(jsonPath("$.data.expiresAt").value("2026-11-07T08:30:00Z"));
  }

  @Test
  void appendPreviewKeepsOriginalBlockAndTargetTitle() throws Exception {
    Capture card = prepare();
    EditorNode paragraph =
        TiptapNodes.node(
            "paragraph",
            Map.of("blockId", "original"),
            null,
            List.of(TiptapNodes.node("text", null, "原正文", null, null)),
            null);
    DocumentContent original =
        new DocumentContent(4, TiptapNodes.node("doc", null, null, List.of(paragraph), null));
    when(knowledge.readSnapshot("alice", target()))
        .thenReturn(
            DocumentSnapshot.builder()
                .id(target())
                .title("目标原标题")
                .content(original)
                .revision(5)
                .updatedAt(now)
                .tags(List.of())
                .build());
    mvc.perform(
            post("/api/v1/captures/document-previews")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"clientOperationId\":\""
                        + operation()
                        + "\",\"mode\":\"append\",\"items\":[{\"id\":\""
                        + card.id()
                        + "\",\"baseRevision\":1}],\"targetDocumentId\":\""
                        + target()
                        + "\",\"targetBaseRevision\":5}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.title").value("目标原标题"))
        .andExpect(jsonPath("$.data.targetBaseRevision").value(5))
        .andExpect(jsonPath("$.data.content.editor.content[0].attrs.blockId").value("original"));
  }

  @Test
  void confirmReturnsStoredSuccessReceiptWithoutRequiringUnexpiredPreview() throws Exception {
    prepare();
    when(store.findConfirmation("alice", operation()))
        .thenReturn(
            Optional.of(
                new ConfirmationReplay(
                    "a".repeat(64), new ConfirmationReceipt(target(), 6, List.of()))));
    mvc.perform(
            post("/api/v1/captures/document-previews/" + operation() + "/confirm")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"digest\":\"" + "a".repeat(64) + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.documentId").value(target()))
        .andExpect(jsonPath("$.data.revision").value(6));
  }

  @Test
  void batchRouteUsesRealStateTransitionAndUnifiedReceipt() throws Exception {
    Capture card = prepare();
    when(cards.update(any(Capture.class), anyLong())).thenReturn(true);
    mvc.perform(
            post("/api/v1/captures/batch")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"clientOperationId\":\""
                        + operation()
                        + "\",\"action\":\"archive\",\"items\":[{\"id\":\""
                        + card.id()
                        + "\",\"baseRevision\":1}]}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.action").value("archive"))
        .andExpect(jsonPath("$.data.items[0].revision").value(2))
        .andExpect(jsonPath("$.data.items[0].organizationState").value("archived"));
  }

  @Test
  void rejectsUnknownInternalFlagsAndWrongScalarOrMissingSelectionRevision() throws Exception {
    for (String body :
        List.of(
            "{\"providedFields\":[]}",
            "{\"mode\":null}",
            "{\"items\":null}",
            "{\"items\":[{\"id\":\"" + target() + "\"}]}",
            "{\"items\":[{\"id\":\"" + target() + "\",\"baseRevision\":\"1\"}]}")) {
      mvc.perform(
              post("/api/v1/captures/document-previews")
                  .contentType(MediaType.APPLICATION_JSON)
                  .content(body))
          .andExpect(status().isBadRequest());
    }
    for (String body :
        List.of(
            "{}", "{\"digest\":null}", "{\"digest\":123}", "{\"digest\":\"a\",\"content\":{}}")) {
      mvc.perform(
              post("/api/v1/captures/document-previews/" + operation() + "/confirm")
                  .contentType(MediaType.APPLICATION_JSON)
                  .content(body))
          .andExpect(status().isBadRequest());
    }
    mvc.perform(
            post("/api/v1/captures/batch")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"documentIdsProvided\":true}"))
        .andExpect(status().isBadRequest());
  }

  @Test
  void mutuallyExclusiveModeFieldsAreNotSilentlyIgnored() {
    prepare();
    String body =
        "{\"mode\":\"append\",\"parentId\":null,\"targetDocumentId\":\""
            + target()
            + "\",\"targetBaseRevision\":1}";
    assertThatThrownBy(
            () ->
                mvc.perform(
                    post("/api/v1/captures/document-previews")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body)))
        .hasRootCauseInstanceOf(BusinessException.class);
  }

  private Capture prepare() {
    Capture capture =
        Capture.create(
            "alice",
            new CaptureInput(
                operation(), "待整理原始文字", CaptureSource.WEB, null, null, null, List.of()),
            now);
    when(actor.requireUserId()).thenReturn("alice");
    when(cards.lockOwner("alice")).thenReturn(true);
    when(cards.findOwned("alice", capture.id())).thenReturn(Optional.of(capture));
    return capture;
  }

  private String operation() {
    return "cccccccc-cccc-cccc-cccc-cccccccccccc";
  }

  private String target() {
    return "dddddddd-dddd-dddd-dddd-dddddddddddd";
  }
}
