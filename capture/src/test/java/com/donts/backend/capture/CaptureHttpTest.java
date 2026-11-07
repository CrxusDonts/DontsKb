package com.donts.backend.capture;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.capture.application.CaptureService;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureInput;
import com.donts.backend.capture.domain.model.CaptureKind;
import com.donts.backend.capture.domain.model.CaptureQuery;
import com.donts.backend.capture.domain.model.CaptureSource;
import com.donts.backend.capture.domain.model.OrganizationState;
import com.donts.backend.capture.domain.preview.repository.PreviewRepository;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.capture.interfaces.http.CaptureController;
import com.donts.backend.capture.interfaces.http.dto.EditRequest;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.api.KnowledgeApi;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class CaptureHttpTest {
  /**
   * 外部持久化边界；HTTP、领域与业务流程执行真实实现。
   */
  private final CaptureRepository repository = mock(CaptureRepository.class);

  /**
   * 可信会话身份。
   */
  private final CurrentActor actor = mock(CurrentActor.class);

  /**
   * 知识模块公共边界替身。
   */
  private final KnowledgeApi knowledge = mock(KnowledgeApi.class);

  /**
   * 可选的私有资源公共入口。
   */
  @SuppressWarnings("unchecked")
  private final ObjectProvider<AssetApi> assets = mock(ObjectProvider.class);

  /**
   * 确定的业务时刻。
   */
  private final Instant now = Instant.parse("2026-11-07T08:00:00Z");

  /**
   * 实际 HTTP 路由，使用应用统一严格 JSON 配置。
   */
  private final MockMvc mvc =
      MockMvcBuilders.standaloneSetup(
              new CaptureController(
                  new CaptureService(
                      repository,
                      assets,
                      knowledge,
                      Clock.fixed(now, ZoneOffset.UTC),
                      mock(PreviewRepository.class)),
                  actor))
          .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonUtils.sharedMapper()))
          .build();

  @Test
  void createsWithDefaultSourceAndPrivateEnvelopeAndLocation() throws Exception {
    when(actor.requireUserId()).thenReturn("alice");
    when(repository.lockOwner("alice")).thenReturn(true);
    when(repository.findCreation("alice", operation())).thenReturn(Optional.empty());

    mvc.perform(
            post("/api/v1/captures")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"clientOperationId\":\"" + operation() + "\",\"rawText\":\"我的想法\"}"))
        .andExpect(status().isCreated())
        .andExpect(header().exists("Location"))
        .andExpect(jsonPath("$.code").value("success"))
        .andExpect(jsonPath("$.data.kind").value("note"))
        .andExpect(jsonPath("$.data.source").value("web"))
        .andExpect(jsonPath("$.data.organizationState").value("pending"))
        .andExpect(jsonPath("$.data.ownerId").doesNotExist())
        .andExpect(jsonPath("$.data.sourceUrl").value((Object) null))
        .andExpect(jsonPath("$.data.trashedAt").value((Object) null));
  }

  @Test
  void partialEditDistinguishesOmittedTitleFromExplicitNullNote() throws Exception {
    Capture original = prepare();
    when(repository.update(any(Capture.class), anyLong())).thenReturn(true);

    mvc.perform(
            patch("/api/v1/captures/" + original.id())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"baseRevision\":1,\"note\":null}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.userTitle").value("原标题"))
        .andExpect(jsonPath("$.data.note").value((Object) null))
        .andExpect(jsonPath("$.data.rawText").value("原始材料"))
        .andExpect(jsonPath("$.data.revision").value(2));
  }

  @Test
  void listBindsActualFilterAndPageAndReturnsRealTotal() throws Exception {
    when(actor.requireUserId()).thenReturn("alice");
    CaptureQuery query =
        new CaptureQuery(
            OrganizationState.ARCHIVED, true, CaptureKind.NOTE, CaptureSource.WEB, "%_", 2, 5);
    when(repository.countOwned("alice", query)).thenReturn(8L);
    when(repository.listOwned("alice", query)).thenReturn(List.of());

    mvc.perform(
            get("/api/v1/captures")
                .param("organizationState", "archived")
                .param("trashed", "true")
                .param("kind", "note")
                .param("source", "web")
                .param("q", "%_")
                .param("page", "2")
                .param("pageSize", "5"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.items").isEmpty())
        .andExpect(jsonPath("$.data.total").value(8))
        .andExpect(jsonPath("$.data.page").value(2))
        .andExpect(jsonPath("$.data.pageSize").value(5));
  }

  @Test
  void archiveAndTrashAreSeparateHttpOperations() throws Exception {
    Capture original = prepare();
    when(repository.update(any(Capture.class), anyLong())).thenReturn(true);
    mvc.perform(
            post("/api/v1/captures/" + original.id() + "/archive")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"baseRevision\":1}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.organizationState").value("archived"))
        .andExpect(jsonPath("$.data.archivedFrom").value("pending"))
        .andExpect(jsonPath("$.data.trashedAt").value((Object) null));
    mvc.perform(
            post("/api/v1/captures/" + original.id() + "/trash")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"baseRevision\":1}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.organizationState").value("pending"))
        .andExpect(jsonPath("$.data.trashedAt").value("2026-11-07T08:00:00Z"));
  }

  @Test
  void linksReturnPublicDocumentReferenceWithoutWritingPageContent() throws Exception {
    Capture original = prepare();
    String document = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    KnowledgeApi.DocumentReference reference =
        new KnowledgeApi.DocumentReference(document, "关联页", 4, false);
    when(knowledge.requireActiveDocuments("alice", List.of(document)))
        .thenReturn(List.of(reference));
    when(knowledge.listOwnedDocuments("alice", List.of(document))).thenReturn(List.of(reference));
    when(repository.update(any(Capture.class), anyLong())).thenReturn(true);

    mvc.perform(
            put("/api/v1/captures/" + original.id() + "/document-links")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"baseRevision\":1,\"documentIds\":[\"" + document + "\"]}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.organizationState").value("organized"))
        .andExpect(jsonPath("$.data.linkedDocuments[0].id").value(document))
        .andExpect(jsonPath("$.data.linkedDocuments[0].revision").value(4));
  }

  @Test
  void strictJsonRejectsUnknownPrivateFlagsAndImmutableFieldsAndWrongScalars() throws Exception {
    String id = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    for (String body :
        List.of(
            "{\"baseRevision\":1,\"rawText\":\"覆盖原文\"}",
            "{\"baseRevision\":1,\"userTitleProvided\":true}",
            "{\"baseRevision\":1,\"noteProvided\":true}",
            "{\"baseRevision\":null,\"note\":\"备注\"}",
            "{\"baseRevision\":1.2,\"note\":\"备注\"}",
            "{\"baseRevision\":\"1\",\"note\":\"备注\"}",
            "{\"baseRevision\":1,\"note\":false}")) {
      mvc.perform(
              patch("/api/v1/captures/" + id).contentType(MediaType.APPLICATION_JSON).content(body))
          .andExpect(status().isBadRequest());
    }
    assertThat(
            JsonUtils.fromJson("{\"baseRevision\":1,\"note\":null}", EditRequest.class)
                .noteProvided())
        .isTrue();
    for (String body :
        List.of("{}", "{\"baseRevision\":1}", "{\"baseRevision\":1,\"documentIds\":null}")) {
      mvc.perform(
              put("/api/v1/captures/" + id + "/document-links")
                  .contentType(MediaType.APPLICATION_JSON)
                  .content(body))
          .andExpect(status().isBadRequest());
    }
  }

  private Capture prepare() {
    when(actor.requireUserId()).thenReturn("alice");
    Capture capture =
        Capture.create(
            "alice",
            new CaptureInput(operation(), "原始材料", CaptureSource.WEB, null, "原标题", "原备注", List.of()),
            now);
    when(repository.lockOwner("alice")).thenReturn(true);
    when(repository.findOwned("alice", capture.id())).thenReturn(Optional.of(capture));
    return capture;
  }

  private String operation() {
    return "cccccccc-cccc-cccc-cccc-cccccccccccc";
  }
}
