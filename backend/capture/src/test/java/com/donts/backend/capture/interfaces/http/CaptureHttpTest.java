package com.donts.backend.capture.interfaces.http;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.donts.backend.capture.support.InMemoryCaptureHarness;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

class CaptureHttpTest {
  private final InMemoryCaptureHarness harness = new InMemoryCaptureHarness();
  private final MockMvc mvc =
      MockMvcBuilders.standaloneSetup(harness.controller)
          .setControllerAdvice(new TestErrorAdvice())
          .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonUtils.sharedMapper()))
          .build();

  @Test
  void coversFullV2CaptureHttpLifecycleWithStrictJsonValidation() throws Exception {
    String opId = "00000000-0000-4000-8000-000000000501";
    String createJson =
        """
        {
          "clientOperationId": "%s",
          "rawText": "阅读分布式系统章节",
          "sourceUrl": "https://example.com/distributed",
          "title": "初始标题",
          "entry": "先记一笔想法",
          "tags": ["系统设计"],
          "clientSnapshot": {
            "siteName": "ExampleBlog",
            "author": "Bob",
            "readableMarkdown": "# 正文\\n\\n这是快照中的完整正文段落。"
          }
        }
        """
            .formatted(opId);

    MvcResult createRes =
        mvc.perform(
                post("/api/v1/captures")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(createJson))
            .andExpect(status().isCreated())
            .andExpect(header().exists(HttpHeaders.LOCATION))
            .andExpect(jsonPath("$.code").value("success"))
            .andExpect(jsonPath("$.data.revision").value(1))
            .andExpect(jsonPath("$.data.capture.kind").value("quote"))
            .andExpect(jsonPath("$.data.capture.snapshot.status").value("ready"))
            .andExpect(jsonPath("$.data.capture.snapshot.origin").value("extension"))
            .andExpect(jsonPath("$.data.capture.entries[0].body").value("先记一笔想法"))
            .andReturn();

    Map<?, ?> createBody =
        JsonUtils.fromJson(createRes.getResponse().getContentAsString(), Map.class);
    String captureId = ((Map<?, ?>) createBody.get("data")).get("id").toString();

    // List omits heavy readableMarkdown in card summary
    mvc.perform(get("/api/v1/captures").param("view", "all").param("limit", "24"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.items[0].id").value(captureId))
        .andExpect(jsonPath("$.data.items[0].snapshot.hasReadableContent").value(true))
        .andExpect(jsonPath("$.data.items[0].snapshot.readableMarkdown").doesNotExist())
        .andExpect(jsonPath("$.data.items[0].entryCount").value(1));

    // Patch pin/archive & clearTitle
    mvc.perform(
            patch("/api/v1/captures/{id}", captureId)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"pinned\": true, \"clearTitle\": true}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.pinned").value(true))
        .andExpect(jsonPath("$.data.title").value(org.hamcrest.Matchers.nullValue()));

    // Tags add/remove & tags listing
    mvc.perform(
            post("/api/v1/captures/{id}/tags", captureId)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\": \"架构\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.tags[?(@.name=='架构')].origin").value("user"));
    mvc.perform(get("/api/v1/captures/tags"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.items.length()").value(2));
    mvc.perform(delete("/api/v1/captures/{id}/tags/{name}", captureId, "架构"))
        .andExpect(status().isOk());

    // Entries create/update/delete
    MvcResult addEntryRes =
        mvc.perform(
                post("/api/v1/captures/{id}/entries", captureId)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"body\": \"第二条追记\"}"))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.data.entryCount").value(2))
            .andReturn();
    Map<?, ?> addEntryBody =
        JsonUtils.fromJson(addEntryRes.getResponse().getContentAsString(), Map.class);
    List<?> entryList = (List<?>) ((Map<?, ?>) addEntryBody.get("data")).get("entries");
    String secondEntryId = ((Map<?, ?>) entryList.get(1)).get("id").toString();

    mvc.perform(
            patch("/api/v1/captures/{id}/entries/{entryId}", captureId, secondEntryId)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"body\": \"第二条修订\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.entries[1].body").value("第二条修订"));

    mvc.perform(delete("/api/v1/captures/{id}/entries/{entryId}", captureId, secondEntryId))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.entryCount").value(1));

    // Refresh snapshot, re-enrich & promote document
    mvc.perform(post("/api/v1/captures/{id}/refresh-snapshot", captureId))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.snapshot.status").value("pending"));
    mvc.perform(post("/api/v1/captures/{id}/re-enrich", captureId))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.enrichment.status").value("pending"));
    mvc.perform(post("/api/v1/captures/{id}/promote-document", captureId))
        .andExpect(status().isCreated())
        .andExpect(header().exists(HttpHeaders.LOCATION))
        .andExpect(jsonPath("$.data.documentId").isNotEmpty());

    // Stats, trash, restore, permanent delete
    mvc.perform(get("/api/v1/captures/stats"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.total").value(1));
    mvc.perform(post("/api/v1/captures/{id}/trash", captureId))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.trashedAt").isNotEmpty());
    mvc.perform(post("/api/v1/captures/{id}/restore", captureId))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.trashedAt").value(org.hamcrest.Matchers.nullValue()));
    mvc.perform(post("/api/v1/captures/{id}/trash", captureId)).andExpect(status().isOk());
    mvc.perform(delete("/api/v1/captures/{id}", captureId))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data").value(org.hamcrest.Matchers.nullValue()));
    mvc.perform(get("/api/v1/captures/{id}", captureId)).andExpect(status().isNotFound());
  }

  @Test
  void rejectsUnknownPropertiesNullScalarsCoercionsAndConflictingClearTitle() throws Exception {
    mvc.perform(
            post("/api/v1/captures")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "clientOperationId": "00000000-0000-4000-8000-000000000599",
                      "rawText": "test",
                      "source": "agent"
                    }
                    """))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("invalid_input"));

    mvc.perform(
            post("/api/v1/captures")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "clientOperationId": "00000000-0000-4000-8000-000000000598",
                      "rawText": "test",
                      "tags": [null]
                    }
                    """))
        .andExpect(status().isBadRequest());

    mvc.perform(
            patch("/api/v1/captures/00000000-0000-4000-8000-000000000501")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"pinned\": \"true\"}"))
        .andExpect(status().isBadRequest());

    mvc.perform(
            patch("/api/v1/captures/00000000-0000-4000-8000-000000000501")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\": \"冲突\", \"clearTitle\": true}"))
        .andExpect(status().isBadRequest());
  }

  @Test
  void rejectsNullRequestBodiesWithInvalidInput() {
    String id = "00000000-0000-4000-8000-000000000501";
    String entryId = "00000000-0000-4000-8000-000000000502";
    org.springframework.mock.web.MockHttpServletResponse response =
        new org.springframework.mock.web.MockHttpServletResponse();
    assertInvalidInput(() -> harness.controller.create(null, response));
    assertInvalidInput(() -> harness.controller.patch(id, null));
    assertInvalidInput(() -> harness.controller.addTag(id, null));
    assertInvalidInput(() -> harness.controller.addEntry(id, null));
    assertInvalidInput(() -> harness.controller.updateEntry(id, entryId, null));
  }

  private static void assertInvalidInput(Runnable call) {
    assertThatThrownBy(call::run)
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
  }

  @RestControllerAdvice
  static final class TestErrorAdvice {
    @ExceptionHandler(BusinessException.class)
    ResponseEntity<ApiResponse<Void>> handleBusiness(BusinessException ex) {
      return ResponseEntity.status(ex.getCode().getStatus())
          .body(ApiResponse.failure(ex.getCode()));
    }

    @ExceptionHandler({
      HttpMessageNotReadableException.class,
      MethodArgumentTypeMismatchException.class
    })
    ResponseEntity<ApiResponse<Void>> handleBadJson() {
      return ResponseEntity.badRequest().body(ApiResponse.failure(ErrorCode.INVALID_INPUT));
    }
  }
}
