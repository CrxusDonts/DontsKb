package com.donts.backend.capture;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.capture.application.CaptureRelatedService;
import com.donts.backend.capture.application.CaptureService;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureCreationReceipt;
import com.donts.backend.capture.domain.model.CaptureInput;
import com.donts.backend.capture.domain.model.CaptureKind;
import com.donts.backend.capture.domain.model.CaptureQuery;
import com.donts.backend.capture.domain.model.CaptureSource;
import com.donts.backend.capture.domain.model.CaptureTagCount;
import com.donts.backend.capture.domain.model.DuplicateCaptureSummary;
import com.donts.backend.capture.domain.model.OrganizationState;
import com.donts.backend.capture.domain.preview.repository.PreviewRepository;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.capture.interfaces.http.CaptureController;
import com.donts.backend.capture.interfaces.http.CaptureRelatedController;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import com.donts.backend.knowledge.api.KnowledgeSearchApi.SearchHit;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class CaptureTagAndRelatedTest {
  private static final String OP_ID = "cccccccc-cccc-cccc-cccc-cccccccccccc";
  private static final String DOC_LINKED = "11111111-1111-1111-1111-111111111111";
  private static final String DOC_BEST = "22222222-2222-2222-2222-222222222222";
  private static final String DOC_OTHER = "33333333-3333-3333-3333-333333333333";

  private final CaptureRepository repository = mock(CaptureRepository.class);
  private final PreviewRepository previews = mock(PreviewRepository.class);
  private final KnowledgeApi knowledge = mock(KnowledgeApi.class);
  private final KnowledgeSearchApi knowledgeSearch = mock(KnowledgeSearchApi.class);
  private final CurrentActor actor = mock(CurrentActor.class);

  @SuppressWarnings("unchecked")
  private final ObjectProvider<AssetApi> assets = mock(ObjectProvider.class);

  @SuppressWarnings("unchecked")
  private final ObjectProvider<KnowledgeSearchApi> searchProvider = mock(ObjectProvider.class);

  private final Instant now = Instant.parse("2026-11-21T08:00:00Z");
  private final CaptureService service =
      new CaptureService(repository, assets, knowledge, Clock.fixed(now, ZoneOffset.UTC), previews);
  private final CaptureRelatedService relatedService =
      new CaptureRelatedService(repository, previews, searchProvider);

  private final MockMvc mvc =
      MockMvcBuilders.standaloneSetup(
              new CaptureController(service, actor),
              new CaptureRelatedController(relatedService, actor))
          .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonUtils.sharedMapper()))
          .build();

  @Test
  void normalizesDeduplicatesAndRejectsInvalidTags() {
    assertThat(CaptureInput.normalizeTags(List.of(" PostgreSQL ", "postgresql", "架构")))
        .containsExactly("PostgreSQL", "架构");

    assertThatThrownBy(() -> CaptureInput.normalizeTags(List.of("has space")))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.INVALID_INPUT);

    assertThatThrownBy(() -> CaptureInput.normalizeTags(List.of("a".repeat(51))))
        .isInstanceOf(BusinessException.class);

    List<String> tooMany = IntStream.range(0, 21).mapToObj(i -> "tag" + i).toList();
    assertThatThrownBy(() -> CaptureInput.normalizeTags(tooMany))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void createsAndEditsTagsWithIdempotencyConflictCheckAndListsTags() throws Exception {
    when(actor.requireUserId()).thenReturn("alice");
    when(repository.lockOwner("alice")).thenReturn(true);
    when(repository.findCreation("alice", OP_ID)).thenReturn(Optional.empty());
    when(repository.replaceTags(eq("alice"), any(), eq(List.of("PostgreSQL", "架构")), eq(now)))
        .thenReturn(List.of("PostgreSQL", "架构"));

    mvc.perform(
            post("/api/v1/captures")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"clientOperationId\":\""
                        + OP_ID
                        + "\",\"rawText\":\"锁等待笔记\",\"tags\":[\"PostgreSQL\",\"postgresql\",\"架构\"]}"))
        .andExpect(status().isCreated())
        .andExpect(jsonPath("$.data.tags[0]").value("PostgreSQL"))
        .andExpect(jsonPath("$.data.tags[1]").value("架构"));

    ArgumentCaptor<String> digest = ArgumentCaptor.forClass(String.class);
    ArgumentCaptor<Capture> saved = ArgumentCaptor.forClass(Capture.class);
    verify(repository).recordCreation(eq("alice"), eq(OP_ID), digest.capture(), saved.capture());

    when(repository.findCreation("alice", OP_ID))
        .thenReturn(Optional.of(new CaptureCreationReceipt(digest.getValue(), saved.getValue())));
    assertThatThrownBy(
            () ->
                service.create(
                    "alice",
                    new CaptureInput(
                        OP_ID,
                        "锁等待笔记",
                        CaptureSource.WEB,
                        null,
                        null,
                        null,
                        List.of(),
                        List.of("不同标签"))))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.OPERATION_CONFLICT);

    when(repository.findOwned("alice", saved.getValue().id()))
        .thenReturn(Optional.of(saved.getValue()));
    when(repository.update(any(Capture.class), anyLong())).thenReturn(true);
    when(repository.replaceTags(eq("alice"), eq(saved.getValue().id()), eq(List.of("新标签")), any()))
        .thenReturn(List.of("新标签"));

    mvc.perform(
            patch("/api/v1/captures/" + saved.getValue().id())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"baseRevision\":1,\"tags\":[\"新标签\"]}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.revision").value(2))
        .andExpect(jsonPath("$.data.tags[0]").value("新标签"));

    mvc.perform(
            patch("/api/v1/captures/" + saved.getValue().id())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"baseRevision\":2,\"tags\":null}"))
        .andExpect(status().isBadRequest());

    when(repository.listTagCounts("alice", 200))
        .thenReturn(List.of(new CaptureTagCount("PostgreSQL", 5), new CaptureTagCount("架构", 2)));
    mvc.perform(get("/api/v1/captures/tags"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.items[0].name").value("PostgreSQL"))
        .andExpect(jsonPath("$.data.items[0].count").value(5));

    CaptureQuery expectedQuery =
        new CaptureQuery(OrganizationState.PENDING, false, null, null, "PostgreSQL", "", 1, 20);
    when(repository.countOwned("alice", expectedQuery)).thenReturn(1L);
    when(repository.listOwned("alice", expectedQuery)).thenReturn(List.of(saved.getValue()));
    mvc.perform(
            get("/api/v1/captures")
                .param("organizationState", "pending")
                .param("tag", "PostgreSQL"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.total").value(1));
  }

  @Test
  void recommendsRelatedDocumentsExcludingLinkedAndReturnsDuplicates() throws Exception {
    when(actor.requireUserId()).thenReturn("alice");
    when(searchProvider.getIfAvailable()).thenReturn(knowledgeSearch);
    Capture card =
        Capture.create(
                "alice",
                new CaptureInput(
                    OP_ID,
                    "https://postgrespro.com/blog/mvcc",
                    CaptureSource.EXTENSION,
                    "https://postgrespro.com/blog/mvcc",
                    "PostgreSQL MVCC 详解",
                    null,
                    List.of(),
                    List.of("postgresql")),
                now)
            .withDocuments(1, List.of(DOC_LINKED), now);

    when(repository.findOwned("alice", card.id())).thenReturn(Optional.of(card));
    when(previews.listOwned(eq("alice"), any())).thenReturn(List.of());
    when(repository.listDuplicateCapturesByUrl(
            "alice", "https://postgrespro.com/blog/mvcc", card.id(), 5))
        .thenReturn(
            List.of(
                new DuplicateCaptureSummary(
                    "99999999-9999-9999-9999-999999999999",
                    CaptureKind.LINK,
                    "https://postgrespro.com/blog/mvcc",
                    "https://postgrespro.com/blog/mvcc",
                    "早前存的 MVCC 文章",
                    OrganizationState.PENDING,
                    now.minusSeconds(3600))));
    when(knowledgeSearch.search(eq("alice"), any()))
        .thenAnswer(
            invocation -> {
              KnowledgeSearchApi.Query q = invocation.getArgument(1);
              if ("postgresql".equalsIgnoreCase(q.q())) {
                return List.of(
                    new SearchHit(DOC_LINKED, "已关联页面", "", null, "tag", 2, now),
                    new SearchHit(DOC_BEST, "PostgreSQL 索引与锁排查", "", null, "title", 3, now));
              }
              return List.of(new SearchHit(DOC_OTHER, "MVCC 机制笔记", "", null, "body", 1, now));
            });

    mvc.perform(get("/api/v1/captures/" + card.id() + "/related-documents").param("limit", "3"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.items.length()").value(2))
        .andExpect(jsonPath("$.data.items[0].documentId").value(DOC_BEST))
        .andExpect(jsonPath("$.data.items[0].reason").value("匹配标签 #postgresql"))
        .andExpect(jsonPath("$.data.duplicateCaptures.length()").value(1))
        .andExpect(jsonPath("$.data.duplicateCaptures[0].displayTitle").value("早前存的 MVCC 文章"));
    verify(previews).listOwned("alice", List.of("99999999-9999-9999-9999-999999999999", card.id()));

    assertThatThrownBy(() -> relatedService.related("alice", card.id(), 0))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.INVALID_INPUT);

    Capture archived =
        card.transition(2, com.donts.backend.capture.domain.model.CaptureAction.ARCHIVE, now);
    when(repository.findOwned("alice", archived.id())).thenReturn(Optional.of(archived));
    assertThat(relatedService.related("alice", archived.id(), 3).items()).isEmpty();
  }
}
