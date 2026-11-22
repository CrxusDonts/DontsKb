package com.donts.backend.http;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.interfaces.http.conversation.dto.CreateTaskRequest;
import com.donts.backend.capture.application.dto.CaptureAssetView;
import com.donts.backend.capture.application.dto.CaptureCardView;
import com.donts.backend.capture.application.dto.CaptureCreateResult;
import com.donts.backend.capture.application.dto.CaptureDetailView;
import com.donts.backend.capture.application.dto.CaptureEnrichmentView;
import com.donts.backend.capture.application.dto.CaptureEntryView;
import com.donts.backend.capture.application.dto.CaptureListPage;
import com.donts.backend.capture.application.dto.CapturePromoteResult;
import com.donts.backend.capture.application.dto.CaptureSnapshotDetailView;
import com.donts.backend.capture.application.dto.CaptureSnapshotSummaryView;
import com.donts.backend.capture.application.dto.CaptureStatsView;
import com.donts.backend.capture.application.dto.CaptureTagListView;
import com.donts.backend.capture.application.dto.CaptureTagSummary;
import com.donts.backend.capture.application.dto.CaptureTagView;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.io.InputStream;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;

class OpenApiContractTest {
  @Test
  void outcomeSchemaMatchesActualNonNullSerialization() throws Exception {
    var success =
        new com.donts.backend.agent.application.task.dto.AgentExecutionOutcome("完成", true, null);
    var absent =
        new com.donts.backend.agent.application.task.dto.AgentExecutionOutcome(null, false, null);
    Map<?, ?> successJson = JsonUtils.fromJson(JsonUtils.toJson(success), Map.class);
    Map<?, ?> absentJson = JsonUtils.fromJson(JsonUtils.toJson(absent), Map.class);
    assertThat(successJson.get("goalSatisfied")).isEqualTo(true);
    assertThat(successJson.containsKey("blocker")).isFalse();
    assertThat(absentJson.keySet()).extracting(Object::toString).containsExactly("goalSatisfied");
    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      Map<?, ?> schemas = (Map<?, ?>) ((Map<?, ?>) api.get("components")).get("schemas");
      Map<?, ?> task = (Map<?, ?>) schemas.get("AgentTask");
      assertThat((List<?>) task.get("required"))
          .extracting(Object::toString)
          .doesNotContain("outcome");
      Map<?, ?> outcome = (Map<?, ?>) ((Map<?, ?>) task.get("properties")).get("outcome");
      assertThat((List<?>) outcome.get("required"))
          .extracting(Object::toString)
          .containsExactly("goalSatisfied");
      assertThat(successJson.keySet().containsAll((List<?>) outcome.get("required"))).isTrue();
      assertThat(absentJson.keySet().containsAll((List<?>) outcome.get("required"))).isTrue();
    }
  }

  @Test
  void proposalArtifactReportsExposeCompletePagesWithoutExecutionIdentity() throws Exception {
    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      Map<?, ?> schemas = (Map<?, ?>) ((Map<?, ?>) api.get("components")).get("schemas");
      Map<?, ?> detail = (Map<?, ?>) schemas.get("AgentProposalDetail");
      assertThat(((Map<?, ?>) detail.get("properties")).containsKey("artifacts")).isTrue();
      Map<?, ?> report = (Map<?, ?>) schemas.get("AgentArtifactReport");
      assertThat(report).isNotNull();
      assertThat(((Map<?, ?>) report.get("properties")).keySet())
          .extracting(Object::toString)
          .contains("pages", "sourceAssetId", "sourceHash", "rendererVersion", "warnings")
          .doesNotContain("ownerId", "runId", "fencing", "source");
    }
  }

  @Test
  void modelProfilesContractIsVersionedAndNeverReturnsSecrets() throws Exception {
    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      Map<?, ?> path =
          (Map<?, ?>) ((Map<?, ?>) api.get("paths")).get("/api/v1/agent/model-profiles");
      assertThat(path).isNotNull();
      assertThat(path.keySet()).extracting(Object::toString).contains("get", "post");
      Map<?, ?> schemas = (Map<?, ?>) ((Map<?, ?>) api.get("components")).get("schemas");
      Map<?, ?> read = (Map<?, ?>) ((Map<?, ?>) schemas.get("AgentModelProfile")).get("properties");
      assertThat(read.keySet())
          .extracting(Object::toString)
          .contains(
              "revision", "configurationVersionId", "baseUrl", "modelName", "hasApiKey", "options")
          .doesNotContain("apiKey", "credential", "ownerId");
      Map<?, ?> write =
          (Map<?, ?>) ((Map<?, ?>) schemas.get("AgentModelProfileMutation")).get("properties");
      assertThat(((Map<?, ?>) write.get("apiKey")).get("writeOnly")).isEqualTo(true);
      Map<?, ?> mutation = (Map<?, ?>) schemas.get("AgentModelProfileMutation");
      assertThat((List<?>) mutation.get("required"))
          .extracting(Object::toString)
          .contains("operationId", "baseRevision", "name", "baseUrl", "modelName", "enabled");
    }
  }

  @Test
  void modelBindingPublishesApiStyleWithoutConnectionSecrets() throws Exception {
    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      Map<?, ?> schemas = (Map<?, ?>) ((Map<?, ?>) api.get("components")).get("schemas");
      Map<?, ?> model = (Map<?, ?>) schemas.get("AgentModel");
      assertThat((List<?>) model.get("required")).extracting(Object::toString).contains("apiStyle");
      Map<?, ?> properties = (Map<?, ?>) model.get("properties");
      assertThat((List<?>) ((Map<?, ?>) properties.get("apiStyle")).get("enum"))
          .extracting(Object::toString)
          .containsExactly("responses");
      for (String style : List.of("responses")) {
        var binding =
            new com.donts.backend.agent.application.model.dto.ModelView(
                "profile", "name", "immutable-version", true, style);
        Map<?, ?> json = JsonUtils.fromJson(JsonUtils.toJson(binding), Map.class);
        assertThat(json.keySet())
            .extracting(Object::toString)
            .containsExactlyInAnyOrder("id", "name", "version", "available", "apiStyle");
        assertThat(json.get("apiStyle")).isEqualTo(style);
        assertThat(JsonUtils.toJson(json)).doesNotContain("synthetic-secret");
      }
    }
  }

  @Test
  void unifiedTaskSubmissionAndHistoricalEventsMatchPublicJsonContract() throws Exception {
    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      Map<?, ?> schemas = (Map<?, ?>) ((Map<?, ?>) api.get("components")).get("schemas");
      assertThat(schemas.containsKey("AgentRubric")).isFalse();
      Map<?, ?> createSchema = (Map<?, ?>) schemas.get("AgentCreateTask");
      assertThat((List<?>) createSchema.get("required"))
          .extracting(Object::toString)
          .doesNotContain("kind");
      Map<?, ?> createProperties = (Map<?, ?>) createSchema.get("properties");
      assertThat(createProperties.containsKey("kind")).isFalse();
      assertThatThrownBy(
              () ->
                  JsonUtils.fromJson(
                      "{\"operationId\":\"00000000-0000-4000-8000-000000000001\",\"goal\":\"任务\",\"kind\":\"agent\"}",
                      CreateTaskRequest.class))
          .isInstanceOf(RuntimeException.class);
      Map<?, ?> taskProperties =
          (Map<?, ?>) ((Map<?, ?>) schemas.get("AgentTask")).get("properties");
      assertThat((List<?>) ((Map<?, ?>) taskProperties.get("kind")).get("enum"))
          .extracting(Object::toString)
          .containsExactly("agent");
      assertThat(taskProperties.keySet())
          .extracting(Object::toString)
          .doesNotContain("requestedKind", "rubric");
      Map<?, ?> taskSchema = (Map<?, ?>) schemas.get("AgentTask");
      assertThat((List<?>) taskSchema.get("required"))
          .extracting(Object::toString)
          .doesNotContain("requestedKind");
      var task = TaskView.builder().kind("agent").build();
      Map<?, ?> json = JsonUtils.fromJson(JsonUtils.toJson(task), Map.class);
      assertThat(json.get("kind")).isEqualTo("agent");
      assertThat(json.containsKey("requestedKind")).isFalse();
      assertThat(JsonUtils.fromJson("{\"text\":\"旧事件\"}", EventPayload.class).text())
          .isEqualTo("旧事件");
      assertThatThrownBy(
              () ->
                  JsonUtils.fromJson(
                      "{\"kind\":\"edit\",\"reason\":\"修改文章\",\"fallback\":false}",
                      EventPayload.class))
          .isInstanceOf(RuntimeException.class);
      Map<?, ?> eventProperties =
          (Map<?, ?>) ((Map<?, ?>) schemas.get("AgentEvent")).get("properties");
      assertThat((List<?>) ((Map<?, ?>) eventProperties.get("kind")).get("enum"))
          .extracting(Object::toString)
          .contains("thinking_delta", "message_delta", "activity")
          .doesNotContain("kind_resolved", "code_artifact_ready", "code_artifact_failed");
      var thinking = new EventPayload(null, "思考增量", null);
      assertThat(JsonUtils.toJson(thinking)).isEqualTo("{\"text\":\"思考增量\"}");
      assertThat(JsonUtils.fromJson(JsonUtils.toJson(thinking), EventPayload.class))
          .isEqualTo(thinking);
      Map<?, ?> payloadProperties =
          (Map<?, ?>) ((Map<?, ?>) schemas.get("AgentEventPayload")).get("properties");
      assertThat(payloadProperties.keySet())
          .extracting(Object::toString)
          .doesNotContain("kind", "reason", "fallback");
    }
  }

  @Test
  void publishedContractContainsEveryBusinessCodeAndResolvesItsCompleteReferenceGraph()
      throws Exception {
    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      assertThat(source).isNotNull();
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      Map<?, ?> components = (Map<?, ?>) api.get("components");
      Map<?, ?> schemas = (Map<?, ?>) components.get("schemas");
      Map<?, ?> error = (Map<?, ?>) schemas.get("Error");
      Map<?, ?> properties = (Map<?, ?>) error.get("properties");
      Map<?, ?> code = (Map<?, ?>) properties.get("code");
      assertThat((List<?>) code.get("enum"))
          .extracting(Object::toString)
          .containsExactlyInAnyOrderElementsOf(
              Arrays.stream(ErrorCode.values()).map(ErrorCode::getCode).toList());

      // 完整扫描引用，不能只检查已被某个生成客户端实际触达的分支。
      Deque<Object> remaining = new ArrayDeque<>();
      remaining.add(api);
      Set<String> operations = new HashSet<>();
      while (!remaining.isEmpty()) {
        Object current = remaining.removeFirst();
        if (current instanceof Map<?, ?> map) {
          if (map.get("$ref") instanceof String reference) {
            assertThat(reference).startsWith("#/");
            Object target = api;
            for (String segment : reference.substring(2).split("/")) {
              assertThat(target).isInstanceOf(Map.class);
              target = ((Map<?, ?>) target).get(segment.replace("~1", "/").replace("~0", "~"));
              assertThat(target).as("reference %s", reference).isNotNull();
            }
          }
          if (map.get("operationId") instanceof String operation) {
            assertThat(operation).isNotBlank();
            assertThat(operations.add(operation)).as("unique operation %s", operation).isTrue();
          }
          map.values().stream().filter(Objects::nonNull).forEach(remaining::addLast);
        } else if (current instanceof List<?> list) {
          list.stream().filter(Objects::nonNull).forEach(remaining::addLast);
        }
      }
      assertThat(operations).isNotEmpty();
    }
  }

  @Test
  void materialCardSchemaMatchesActualSerializationAndHistoricalNullRows() throws Exception {
    var item =
        new com.donts.backend.agent.application.material.dto.MaterialCardItem(
            "PiAgent Architecture",
            "https://gist.github.com/dabit3/example",
            null,
            "PiAgent uses modular runtime.");
    var card =
        new com.donts.backend.agent.application.material.dto.MaterialCard(
            com.donts.backend.agent.application.material.dto.MaterialCardKind.WEB_SEARCH,
            "gist.github.com · 共 1 条来源",
            "PiAgent uses modular runtime.",
            "https://gist.github.com/dabit3/example",
            List.of(item));
    var material =
        com.donts.backend.agent.application.material.dto.MaterialView.builder()
            .id("00000000-0000-4000-8000-000000000001")
            .title("Tavily 搜索 · PiAgent")
            .revision(1)
            .sha256("a".repeat(64))
            .characters(12)
            .readCharacters(12)
            .byteSize(12)
            .externalSource("tavily:search:abc")
            .card(card)
            .build();
    var page =
        new com.donts.backend.agent.application.material.dto.MaterialPage(
            material, 0, "正文内容", null, card);
    var legacyMaterial =
        com.donts.backend.agent.application.material.dto.MaterialView.builder()
            .id("00000000-0000-4000-8000-000000000002")
            .title("历史旧材料")
            .revision(2)
            .sha256("b".repeat(64))
            .characters(5)
            .readCharacters(5)
            .byteSize(5)
            .build();
    var legacyPage =
        new com.donts.backend.agent.application.material.dto.MaterialPage(
            legacyMaterial, 0, "旧正文", null);

    Map<?, ?> materialJson = JsonUtils.fromJson(JsonUtils.toJson(material), Map.class);
    Map<?, ?> cardJson = (Map<?, ?>) materialJson.get("card");
    assertThat(cardJson.get("kind")).isEqualTo("web_search");
    assertThat(cardJson.get("subtitle")).isEqualTo("gist.github.com · 共 1 条来源");
    assertThat(cardJson.get("summary")).isEqualTo("PiAgent uses modular runtime.");
    assertThat(cardJson.get("url")).isEqualTo("https://gist.github.com/dabit3/example");
    assertThat((List<?>) cardJson.get("items")).hasSize(1);
    Map<?, ?> pageJson = JsonUtils.fromJson(JsonUtils.toJson(page), Map.class);
    assertThat(pageJson.get("card")).isEqualTo(cardJson);
    Map<?, ?> legacyMaterialJson = JsonUtils.fromJson(JsonUtils.toJson(legacyMaterial), Map.class);
    assertThat(legacyMaterialJson.get("card")).isNull();
    Map<?, ?> legacyPageJson = JsonUtils.fromJson(JsonUtils.toJson(legacyPage), Map.class);
    assertThat(legacyPageJson.containsKey("card")).isFalse();

    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      Map<?, ?> schemas = (Map<?, ?>) ((Map<?, ?>) api.get("components")).get("schemas");
      Map<?, ?> kindSchema = (Map<?, ?>) schemas.get("AgentMaterialCardKind");
      assertThat((List<?>) kindSchema.get("enum"))
          .extracting(Object::toString)
          .containsExactly("document", "capture", "web_search", "web_page", "mcp", "text");
      Map<?, ?> itemSchema = (Map<?, ?>) schemas.get("AgentMaterialCardItem");
      assertThat(((Map<?, ?>) itemSchema.get("properties")).keySet())
          .extracting(Object::toString)
          .containsExactlyInAnyOrder("title", "url", "domain", "snippet");
      Map<?, ?> cardSchema = (Map<?, ?>) schemas.get("AgentMaterialCard");
      assertThat((List<?>) cardSchema.get("required"))
          .extracting(Object::toString)
          .containsExactlyInAnyOrder("kind", "items");
      assertThat(((Map<?, ?>) cardSchema.get("properties")).keySet())
          .extracting(Object::toString)
          .containsExactlyInAnyOrder("kind", "subtitle", "summary", "url", "items");
      Map<?, ?> materialSchema = (Map<?, ?>) schemas.get("AgentMaterial");
      assertThat(((Map<?, ?>) materialSchema.get("properties")).containsKey("card")).isTrue();
      assertThat((List<?>) materialSchema.get("required"))
          .extracting(Object::toString)
          .doesNotContain("card");
      Map<?, ?> pageSchema = (Map<?, ?>) schemas.get("AgentMaterialPage");
      assertThat(((Map<?, ?>) pageSchema.get("properties")).containsKey("card")).isTrue();
      assertThat((List<?>) pageSchema.get("required"))
          .extracting(Object::toString)
          .doesNotContain("card");
    }
  }

  @Test
  void anonymousOperationsExplicitlyOverrideGlobalBearerSecurity() throws Exception {
    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      Map<?, ?> paths = (Map<?, ?>) api.get("paths");
      for (Map.Entry<?, ?> item : paths.entrySet()) {
        String path = item.getKey().toString();
        boolean anonymous =
            path.startsWith("/health/")
                || path.startsWith("/api/v1/public/")
                || Set.of(
                        "/api/v1/auth/login",
                        "/api/v1/auth/device/authorize",
                        "/api/v1/auth/device/token")
                    .contains(path);
        if (!anonymous) continue;
        for (Object value : ((Map<?, ?>) item.getValue()).values()) {
          if (value instanceof Map<?, ?> operation && operation.containsKey("operationId")) {
            assertThat(operation)
                .as("anonymous operation %s", path)
                .extracting("security")
                .isEqualTo(List.of());
          }
        }
      }
    }
  }

  @Test
  void captureEngineV2OpenApiReferencesAndDtoContractsMatchActualJson() throws Exception {
    Instant now = Instant.parse("2026-11-21T12:00:00Z");
    CaptureAssetView asset =
        new CaptureAssetView("00000000-0000-4000-8000-000000000010", 0, null, null);
    CaptureTagView tag = new CaptureTagView("java", "ai");
    CaptureEntryView entry =
        new CaptureEntryView("00000000-0000-4000-8000-000000000011", "追记一条", now, now);
    CaptureSnapshotSummaryView snapSummary =
        CaptureSnapshotSummaryView.builder()
            .status("pending")
            .origin("server")
            .hasReadableContent(false)
            .build();
    CaptureSnapshotDetailView snapDetail =
        CaptureSnapshotDetailView.builder()
            .status("ready")
            .origin("extension")
            .title("网页标题")
            .readableMarkdown("# 正文")
            .hasReadableContent(true)
            .fetchedAt(now)
            .build();
    CaptureEnrichmentView enrichment = CaptureEnrichmentView.builder().status("skipped").build();
    CaptureCardView card =
        CaptureCardView.builder()
            .id("00000000-0000-4000-8000-000000000001")
            .kind("link")
            .rawText("https://example.com")
            .sourceUrl("https://example.com")
            .sourceHostname("example.com")
            .displayTitle("example.com")
            .pinned(false)
            .archived(false)
            .revision(1L)
            .assets(List.of(asset))
            .tags(List.of(tag))
            .snapshot(snapSummary)
            .enrichment(enrichment)
            .entryCount(1)
            .latestEntry(entry)
            .createdAt(now)
            .updatedAt(now)
            .build();
    CaptureDetailView detail =
        CaptureDetailView.builder()
            .id("00000000-0000-4000-8000-000000000001")
            .kind("link")
            .rawText("https://example.com")
            .sourceUrl("https://example.com")
            .sourceHostname("example.com")
            .displayTitle("网页标题")
            .pinned(false)
            .archived(false)
            .revision(1L)
            .assets(List.of(asset))
            .tags(List.of(tag))
            .snapshot(snapDetail)
            .enrichment(enrichment)
            .entryCount(1)
            .entries(List.of(entry))
            .createdAt(now)
            .updatedAt(now)
            .build();
    CaptureListPage page = new CaptureListPage(List.of(card), null);
    CaptureCreateResult createResult = new CaptureCreateResult(detail.id(), 1L, detail);
    CaptureStatsView stats = new CaptureStatsView(1, 0, 0, 0);
    CaptureTagListView tagList = new CaptureTagListView(List.of(new CaptureTagSummary("java", 1)));
    CapturePromoteResult promote =
        new CapturePromoteResult("00000000-0000-4000-8000-000000000099", "网页标题");

    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      assertAllRefsResolve(api);
      Map<?, ?> paths = (Map<?, ?>) api.get("paths");
      assertThat(paths.keySet())
          .extracting(Object::toString)
          .contains(
              "/api/v1/captures",
              "/api/v1/captures/tags",
              "/api/v1/captures/stats",
              "/api/v1/captures/{id}",
              "/api/v1/captures/{id}/tags",
              "/api/v1/captures/{id}/tags/{name}",
              "/api/v1/captures/{id}/entries",
              "/api/v1/captures/{id}/entries/{entryId}",
              "/api/v1/captures/{id}/trash",
              "/api/v1/captures/{id}/restore",
              "/api/v1/captures/{id}/refresh-snapshot",
              "/api/v1/captures/{id}/re-enrich",
              "/api/v1/captures/{id}/promote-document")
          .doesNotContain(
              "/api/v1/captures/document-previews",
              "/api/v1/captures/batch",
              "/api/v1/captures/{id}/url-preview",
              "/api/v1/captures/{id}/document-links",
              "/api/v1/captures/{id}/related-documents");

      Map<?, ?> schemas = (Map<?, ?>) ((Map<?, ?>) api.get("components")).get("schemas");
      assertThat(schemas.keySet())
          .extracting(Object::toString)
          .doesNotContain(
              "CapturePreview", "CaptureBatchRequest", "CaptureUrlPreview", "CaptureRelated");

      assertMatchesRequired(schemas, "CaptureAsset", asset);
      assertMatchesRequired(schemas, "CaptureTag", tag);
      assertMatchesRequired(schemas, "CaptureEntry", entry);
      assertMatchesRequired(schemas, "CaptureSnapshotSummary", snapSummary);
      assertMatchesRequired(schemas, "CaptureSnapshotDetail", snapDetail);
      assertMatchesRequired(schemas, "CaptureEnrichment", enrichment);
      assertMatchesRequired(schemas, "CaptureCard", card);
      assertMatchesRequired(schemas, "CaptureDetail", detail);
      assertMatchesRequired(schemas, "CaptureListPage", page);
      assertMatchesRequired(schemas, "CaptureCreateResult", createResult);
      assertMatchesRequired(schemas, "CaptureStats", stats);
      assertMatchesRequired(schemas, "CaptureTagList", tagList);
      assertMatchesRequired(schemas, "CapturePromoteResult", promote);
    }
  }

  private static void assertMatchesRequired(Map<?, ?> schemas, String schemaName, Object dto) {
    Map<?, ?> schema = (Map<?, ?>) schemas.get(schemaName);
    assertThat(schema).as("schema %s exists", schemaName).isNotNull();
    List<?> required = (List<?>) schema.get("required");
    Map<?, ?> props = (Map<?, ?>) schema.get("properties");
    Map<?, ?> json = JsonUtils.fromJson(JsonUtils.toJson(dto), Map.class);
    List<String> jsonKeys = json.keySet().stream().map(Object::toString).toList();
    assertThat(jsonKeys)
        .as("serialized %s keys cover required", schemaName)
        .containsAll(required.stream().map(Object::toString).toList());
    assertThat(props.keySet().stream().map(Object::toString).toList())
        .as("schema %s allows every emitted key", schemaName)
        .containsAll(jsonKeys);
  }

  private static void assertAllRefsResolve(Map<?, ?> root) {
    List<String> refs = new ArrayList<>();
    collectRefs(root, refs);
    for (String ref : refs) {
      assertThat(ref).startsWith("#/");
      String[] parts = ref.substring(2).split("/");
      Object current = root;
      for (String raw : parts) {
        String key = raw.replace("~1", "/").replace("~0", "~");
        assertThat(current).as("resolving %s at %s", ref, key).isInstanceOf(Map.class);
        current = ((Map<?, ?>) current).get(key);
        assertThat(current).as("missing ref target %s", ref).isNotNull();
      }
    }
  }

  private static void collectRefs(Object node, List<String> refs) {
    if (node instanceof Map<?, ?> map) {
      Object ref = map.get("$ref");
      if (ref instanceof String str) {
        refs.add(str);
      }
      for (Object value : map.values()) {
        collectRefs(value, refs);
      }
    } else if (node instanceof List<?> list) {
      for (Object item : list) {
        collectRefs(item, refs);
      }
    }
  }

  @Test
  void toolServiceSettingsIncludeOutboundProxyAndSessionsDocumentSlidingExpiry() throws Exception {
    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      Map<?, ?> components = (Map<?, ?>) api.get("components");
      Map<?, ?> headers = (Map<?, ?>) components.get("headers");
      assertThat(headers.containsKey("SessionExpiresAt")).isTrue();
      Map<?, ?> schemas = (Map<?, ?>) components.get("schemas");
      Map<?, ?> settings = (Map<?, ?>) schemas.get("AgentToolServiceSettings");
      Map<?, ?> settingsProps = (Map<?, ?>) settings.get("properties");
      assertThat((List<?>) ((Map<?, ?>) settingsProps.get("provider")).get("enum"))
          .extracting(Object::toString)
          .containsExactlyInAnyOrder("tavily", "e2b", "outbound_proxy");
      assertThat(settingsProps.containsKey("endpointUrl")).isTrue();

      Map<?, ?> mutation = (Map<?, ?>) schemas.get("AgentToolServiceSettingsMutation");
      assertThat(((Map<?, ?>) mutation.get("properties")).containsKey("endpointUrl")).isTrue();

      Map<?, ?> paths = (Map<?, ?>) api.get("paths");
      Map<?, ?> settingsPath = (Map<?, ?>) paths.get("/api/v1/agent/service-settings/{provider}");
      List<?> params = (List<?>) settingsPath.get("parameters");
      Map<?, ?> providerParamSchema = (Map<?, ?>) ((Map<?, ?>) params.getFirst()).get("schema");
      assertThat((List<?>) providerParamSchema.get("enum"))
          .extracting(Object::toString)
          .containsExactlyInAnyOrder("tavily", "e2b", "outbound_proxy");

      Map<?, ?> authMeHeaders =
          (Map<?, ?>)
              ((Map<?, ?>)
                      ((Map<?, ?>)
                              ((Map<?, ?>) ((Map<?, ?>) paths.get("/api/v1/auth/me")).get("get"))
                                  .get("responses"))
                          .get("200"))
                  .get("headers");
      assertThat(authMeHeaders.containsKey("X-Session-Expires-At")).isTrue();
    }
  }

  @Test
  void userInputProposalContractExposesRespondEndpointAndStructuredSchema() throws Exception {
    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      Map<?, ?> paths = (Map<?, ?>) api.get("paths");
      Map<?, ?> respondPath = (Map<?, ?>) paths.get("/api/v1/agent/proposals/{id}/respond");
      assertThat(respondPath).isNotNull();
      assertThat(respondPath.containsKey("post")).isTrue();

      Map<?, ?> schemas = (Map<?, ?>) ((Map<?, ?>) api.get("components")).get("schemas");
      Map<?, ?> proposal = (Map<?, ?>) schemas.get("AgentProposal");
      Map<?, ?> proposalProps = (Map<?, ?>) proposal.get("properties");
      assertThat((List<?>) ((Map<?, ?>) proposalProps.get("kind")).get("enum"))
          .extracting(Object::toString)
          .contains("user_input");

      Map<?, ?> detail = (Map<?, ?>) schemas.get("AgentProposalDetail");
      assertThat(((Map<?, ?>) detail.get("properties")).containsKey("userInput")).isTrue();
      assertThat((List<?>) detail.get("required"))
          .extracting(Object::toString)
          .contains("userInput");

      Map<?, ?> userInputDetail = (Map<?, ?>) schemas.get("AgentUserInputDetail");
      assertThat(userInputDetail).isNotNull();
      assertThat((List<?>) userInputDetail.get("required"))
          .extracting(Object::toString)
          .containsExactlyInAnyOrder("title", "context", "questions", "response");

      Map<?, ?> respondRequest = (Map<?, ?>) schemas.get("AgentProposalRespondRequest");
      assertThat(respondRequest).isNotNull();
      assertThat((List<?>) respondRequest.get("required"))
          .extracting(Object::toString)
          .containsExactlyInAnyOrder("operationId", "digest", "skipped", "answers");
    }
  }
}
