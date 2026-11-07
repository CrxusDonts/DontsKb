package com.donts.backend.knowledge.navigationstate;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.application.navigationstate.NavigationStateService;
import com.donts.backend.knowledge.domain.navigationstate.model.NavigationStateEntry;
import com.donts.backend.knowledge.domain.navigationstate.repository.NavigationStateRepository;
import com.donts.backend.knowledge.interfaces.http.navigationstate.NavigationStateController;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class NavigationStateHttpTest {
  /**
   * 仅替换外部存储，HTTP 绑定、状态业务和树位置规范化均真实执行。
   */
  private final NavigationStateRepository repository = mock(NavigationStateRepository.class);

  /**
   * 已通过认证的会话账号。
   */
  private final CurrentActor actor = mock(CurrentActor.class);

  /**
   * 确定性的服务端访问时刻。
   */
  private final Instant now = Instant.parse("2026-11-07T08:00:00Z");

  /**
   * 采用统一严格 JSON 的真实 HTTP 控制器。
   */
  private final MockMvc mvc =
      MockMvcBuilders.standaloneSetup(
              new NavigationStateController(
                  new NavigationStateService(repository, Clock.fixed(now, ZoneOffset.UTC)), actor))
          .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonUtils.sharedMapper()))
          .build();

  @Test
  void listUsesEnvelopeAndExplicitNullRootAndUnvisitedTimestamp() throws Exception {
    when(actor.requireUserId()).thenReturn("alice");
    when(repository.listActive("alice", 10_001))
        .thenReturn(List.of(new NavigationStateEntry("doc", "标题", 3, now, null, null, now, null)));

    mvc.perform(get("/api/v1/navigation"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("success"))
        .andExpect(jsonPath("$.data.favorites[0].id").value("doc"))
        .andExpect(jsonPath("$.data.favorites[0].revision").value(3))
        .andExpect(jsonPath("$.data.favorites[0].parentId").value((Object) null))
        .andExpect(jsonPath("$.data.favorites[0].visitedAt").value((Object) null))
        .andExpect(jsonPath("$.data.favorites[0].position").value(0))
        .andExpect(jsonPath("$.data.recent").isEmpty());
  }

  @Test
  void favoriteAndVisitReturnHttp200ReceiptsAndTrustedScope() throws Exception {
    when(actor.requireUserId()).thenReturn("alice");
    when(repository.lockOwner("alice")).thenReturn(true);
    when(repository.favorite("alice", "doc", now)).thenReturn(true);
    when(repository.visit("alice", "doc", now)).thenReturn(true);

    mvc.perform(
            put("/api/v1/documents/doc/favorite")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"favorite\":true}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.documentId").value("doc"))
        .andExpect(jsonPath("$.data.favorite").value(true));
    mvc.perform(post("/api/v1/documents/doc/visit"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.documentId").value("doc"))
        .andExpect(jsonPath("$.data.visitedAt").value("2026-11-07T08:00:00Z"));
    verify(repository).favorite("alice", "doc", now);
    verify(repository).visit("alice", "doc", now);
  }

  @Test
  void favoriteRejectsMissingNullWrongScalarAndUnknownFields() throws Exception {
    for (String input :
        List.of(
            "{}",
            "{\"favorite\":null}",
            "{\"favorite\":1}",
            "{\"favorite\":\"true\"}",
            "{\"favorite\":true,\"ownerId\":\"bob\"}")) {
      mvc.perform(
              put("/api/v1/documents/doc/favorite")
                  .contentType(MediaType.APPLICATION_JSON)
                  .content(input))
          .andExpect(status().isBadRequest());
    }
  }
}
