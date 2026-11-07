package com.donts.backend.knowledge.trash;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.trash.TrashService;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.trash.model.TrashSummary;
import com.donts.backend.knowledge.interfaces.http.trash.TrashController;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class TrashHttpTest {
  /**
   * 已单独验证的回收站业务边界，此处只检查路由与真实JSON绑定。
   */
  private final TrashService trash = mock(TrashService.class);

  /**
   * 服务端会话身份，不从请求中接受owner。
   */
  private final CurrentActor actor = mock(CurrentActor.class);

  /**
   * 共用严格JSON配置的真实MVC控制器。
   */
  private final MockMvc mvc =
      MockMvcBuilders.standaloneSetup(new TrashController(trash, actor))
          .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonUtils.sharedMapper()))
          .build();

  @Test
  void listUsesDefaultLimitAndReturnsDeletionTimeInsideEnvelope() throws Exception {
    when(actor.requireUserId()).thenReturn("alice");
    when(trash.page("alice", 1, 20))
        .thenReturn(
            new PageResult<>(
                List.of(new TrashSummary("doc", "标题", 4, Instant.parse("2026-11-07T08:00:00Z"))),
                1,
                1,
                20));
    mvc.perform(get("/api/v1/trash"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("success"))
        .andExpect(jsonPath("$.data.items[0].id").value("doc"))
        .andExpect(jsonPath("$.data.items[0].trashedAt").value("2026-11-07T08:00:00Z"));
  }

  @Test
  void deleteAndRestoreAcceptRevisionAndReturnNewCurrentDocument() throws Exception {
    when(actor.requireUserId()).thenReturn("alice");
    when(trash.trash("alice", "doc", 3)).thenReturn(document(4));
    when(trash.restore("alice", "doc", 4)).thenReturn(document(5));
    mvc.perform(
            post("/api/v1/documents/doc/trash")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"baseRevision\":3}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.revision").value(4));
    mvc.perform(
            post("/api/v1/trash/doc/restore")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"baseRevision\":4}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.revision").value(5));
  }

  @Test
  void rejectsMissingNullFractionStringAndUnknownRevisionInput() throws Exception {
    for (String path : List.of("/api/v1/documents/doc/trash", "/api/v1/trash/doc/restore")) {
      for (String input :
          List.of(
              "{}",
              "{\"baseRevision\":null}",
              "{\"baseRevision\":1.9}",
              "{\"baseRevision\":\"1\"}",
              "{\"baseRevision\":1,\"ownerId\":\"bob\"}")) {
        mvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content(input))
            .andExpect(status().isBadRequest());
      }
    }
  }

  private static Document document(long revision) {
    EditorNode paragraph =
        TiptapNodes.node("paragraph", Map.of("blockId", "p"), null, List.of(), null);
    DocumentContent body =
        new DocumentContent(4, TiptapNodes.node("doc", null, null, List.of(paragraph), null));
    Instant now = Instant.parse("2026-11-07T08:00:00Z");
    return new Document("doc", "alice", "标题", body, revision, now, now);
  }
}
