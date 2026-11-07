package com.donts.backend.http;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.identity.api.IdentityApi;
import com.donts.backend.identity.interfaces.http.AuthController;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.document.DocumentCreationService;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.interfaces.http.document.DocumentController;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class ResponseContractTest {
  /**
   * 认证用例边界，测试只验证 HTTP 响应而不连接真实会话。
   */
  private final IdentityApi identity = mock(IdentityApi.class);

  /**
   * 文档用例边界，领域正文与 HTTP 序列化仍执行真实实现。
   */
  private final DocumentService documents = mock(DocumentService.class);

  /**
   * 原子创建文档与导航的用例边界。
   */
  private final DocumentCreationService creations = mock(DocumentCreationService.class);

  /**
   * 已通过认证的服务端身份边界。
   */
  private final CurrentActor actor = mock(CurrentActor.class);

  /**
   * 显式使用现有 NON_NULL 策略，验证无数据结果仍包含 data:null。
   */
  private final MockMvc mvc =
      MockMvcBuilders.standaloneSetup(
              new AuthController(identity), new DocumentController(documents, creations, actor))
          .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonUtils.sharedMapper()))
          .setControllerAdvice(new ApiErrors(), new RequestBodyLimit())
          .build();

  @Test
  void loginWrapsCredentialsAndDisablesCaching() throws Exception {
    when(identity.login("alice", "password", "127.0.0.1"))
        .thenReturn(
            new IdentityApi.LoginResult(
                "opaque-token",
                "Bearer",
                Instant.parse("2026-11-08T00:00:00Z"),
                new IdentityApi.UserView("owner", "alice")));
    mvc.perform(
            post("/api/v1/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"alice\",\"password\":\"password\"}"))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.code").value("success"))
        .andExpect(jsonPath("$.desc").value("成功"))
        .andExpect(jsonPath("$.data.token").value("opaque-token"))
        .andExpect(jsonPath("$.data.user.id").value("owner"));
  }

  @Test
  void currentUserUsesSameSuccessEnvelope() throws Exception {
    when(identity.currentUser()).thenReturn(new IdentityApi.UserView("owner", "alice"));
    mvc.perform(get("/api/v1/auth/me"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("success"))
        .andExpect(jsonPath("$.data.id").value("owner"));
  }

  @Test
  void logoutReturnsExplicitNullDataWithHttp200() throws Exception {
    mvc.perform(post("/api/v1/auth/logout"))
        .andExpect(status().isOk())
        .andExpect(content().json("{\"code\":\"success\",\"desc\":\"成功\",\"data\":null}"));
  }

  @Test
  void createdDocumentKeeps201AndLocationInsideEnvelope() throws Exception {
    when(actor.requireUserId()).thenReturn("owner");
    EditorNode paragraph =
        TiptapNodes.node("paragraph", Map.of("blockId", "p"), null, List.of(), null);
    DocumentContent body =
        new DocumentContent(4, TiptapNodes.node("doc", null, null, List.of(paragraph), null));
    Document created = Document.create("owner", "标题", body, Instant.parse("2026-11-07T00:00:00Z"));
    when(creations.create(eq("owner"), any())).thenReturn(created);
    mvc.perform(
            post("/api/v1/documents")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"title\":\"标题\",\"content\":{\"schemaVersion\":4,\"editor\":{\"type\":\"doc\",\"content\":[{\"type\":\"paragraph\",\"attrs\":{\"blockId\":\"p\"}}]}}}"))
        .andExpect(status().isCreated())
        .andExpect(header().string("Location", "/api/v1/documents/" + created.id()))
        .andExpect(jsonPath("$.code").value("success"))
        .andExpect(jsonPath("$.data.id").value(created.id()));
  }

  @Test
  void emptyDocumentListIsAnArrayInsideData() throws Exception {
    when(actor.requireUserId()).thenReturn("owner");
    when(documents.list("owner", 50)).thenReturn(List.of());
    mvc.perform(get("/api/v1/documents"))
        .andExpect(status().isOk())
        .andExpect(content().json("{\"code\":\"success\",\"desc\":\"成功\",\"data\":[]}"));
  }
}
