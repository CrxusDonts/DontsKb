package com.donts.backend.knowledge.history;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.history.HistoryPage;
import com.donts.backend.knowledge.application.history.HistoryService;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.history.model.DocumentVersion;
import com.donts.backend.knowledge.domain.history.model.HistoryEntry;
import com.donts.backend.knowledge.interfaces.http.history.HistoryController;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class HistoryHttpTest {
  /**
   * 已完成业务回归的历史用例边界，此处验证真实路由与JSON契约。
   */
  private final HistoryService history = mock(HistoryService.class);

  /**
   * 当前会话提供的可信所属账号。
   */
  private final CurrentActor actor = mock(CurrentActor.class);

  /**
   * 实际历史控制器，不启动数据库或缓存。
   */
  private final MockMvc mvc =
      MockMvcBuilders.standaloneSetup(new HistoryController(history, actor)).build();

  @Test
  void listWrapsOrderedSummariesAndUsesDefaultLimit() throws Exception {
    when(actor.requireUserId()).thenReturn("alice");
    when(history.page("alice", "document-1", 20, null))
        .thenReturn(
            new HistoryPage(
                List.of(
                    new HistoryEntry(
                        3, "标题", Instant.parse("2026-11-07T00:00:00Z"), 1, null, null)),
                null));
    mvc.perform(get("/api/v1/documents/document-1/versions"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("success"))
        .andExpect(jsonPath("$.data.items[0].revision").value(3))
        .andExpect(jsonPath("$.data.items[0].title").value("标题"));
  }

  @Test
  void readsSnapshotWithStructuredContent() throws Exception {
    when(actor.requireUserId()).thenReturn("alice");
    when(history.get("alice", "document-1", 1))
        .thenReturn(
            new DocumentVersion(
                "document-1", 1, "历史标题", content(), Instant.parse("2026-11-07T00:00:00Z")));
    mvc.perform(get("/api/v1/documents/document-1/versions/1"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.documentId").value("document-1"))
        .andExpect(jsonPath("$.data.content.schemaVersion").value(4));
  }

  @Test
  void restoreReturnsNewCurrentDocumentInsideEnvelope() throws Exception {
    when(actor.requireUserId()).thenReturn("alice");
    Instant now = Instant.parse("2026-11-07T00:00:00Z");
    when(history.restore("alice", "document-1", 1, 3))
        .thenReturn(new Document("document-1", "alice", "历史标题", content(), 4, now, now));
    mvc.perform(
            post("/api/v1/documents/document-1/versions/1/restore")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"baseRevision\":3}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("success"))
        .andExpect(jsonPath("$.data.revision").value(4));
  }

  @Test
  void missingBaseRevisionIsRejectedByJsonBinding() throws Exception {
    mvc.perform(
            post("/api/v1/documents/document-1/versions/1/restore")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"))
        .andExpect(status().isBadRequest());
  }

  private static DocumentContent content() {
    EditorNode paragraph =
        TiptapNodes.node("paragraph", Map.of("blockId", "p"), null, List.of(), null);
    return new DocumentContent(4, TiptapNodes.node("doc", null, null, List.of(paragraph), null));
  }
}
