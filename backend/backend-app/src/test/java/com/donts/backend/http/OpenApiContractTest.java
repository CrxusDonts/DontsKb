package com.donts.backend.http;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.conversation.dto.AgentEventView;
import com.donts.backend.agent.application.conversation.dto.ConversationCompactionMeta;
import com.donts.backend.agent.application.conversation.dto.ConversationCompactionView;
import com.donts.backend.agent.application.conversation.dto.ConversationContextBreakdown;
import com.donts.backend.agent.application.conversation.dto.ConversationContextUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.ConversationLastCompactionView;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageRole;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.conversation.dto.MessageAcceptedView;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.embedding.dto.EmbeddingIndexStatus;
import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsView;
import com.donts.backend.agent.application.embedding.dto.EmbeddingTestResult;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemKind;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.skill.dto.AgentSkillDetail;
import com.donts.backend.agent.application.skill.dto.AgentSkillFile;
import com.donts.backend.agent.application.skill.dto.AgentSkillFileSummary;
import com.donts.backend.agent.application.task.dto.DelegatedTaskDetailView;
import com.donts.backend.agent.application.task.dto.DelegatedTaskMaterialView;
import com.donts.backend.agent.application.task.dto.DelegatedTaskStepView;
import com.donts.backend.agent.application.task.dto.DelegatedTaskView;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DeliveryKind;
import com.donts.backend.agent.domain.task.model.DeliveryStatus;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.ProposalRef;
import com.donts.backend.agent.domain.task.model.TaskRef;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.agent.interfaces.http.conversation.dto.CompactConversationRequest;
import com.donts.backend.agent.interfaces.http.conversation.dto.PostMessageRequest;
import com.donts.backend.agent.interfaces.http.embedding.dto.SaveEmbeddingSettingsRequest;
import com.donts.backend.agent.interfaces.http.embedding.dto.TestEmbeddingSettingsRequest;
import com.donts.backend.agent.interfaces.http.skill.dto.UpdateAgentSkillRequest;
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
  void deliveryItemsAndTypedWorkRefsMatchActualSerialization() throws Exception {
    Instant now = Instant.parse("2026-11-24T12:00:00Z");
    List<WorkRef> refs =
        List.of(
            new MaterialRef(
                "00000000-0000-4000-8000-000000000001",
                "00000000-0000-4000-8000-000000000002",
                "a".repeat(64)),
            new DocumentRef("00000000-0000-4000-8000-000000000003", 4L),
            new CaptureRef("00000000-0000-4000-8000-000000000004", 2L),
            new OutputRef(
                "00000000-0000-4000-8000-000000000001",
                "00000000-0000-4000-8000-000000000005",
                2,
                "b".repeat(64),
                "outputs/report.md"),
            new ProposalRef(
                "00000000-0000-4000-8000-000000000006",
                "document_edit",
                "00000000-0000-4000-8000-000000000003"),
            new TaskRef("00000000-0000-4000-8000-000000000001", 3L));
    for (WorkRef ref : refs) {
      String encoded = JsonUtils.toJson(ref);
      WorkRef decoded = JsonUtils.fromJson(encoded, WorkRef.class);
      assertThat(decoded).isEqualTo(ref);
      Map<?, ?> json = JsonUtils.fromJson(encoded, Map.class);
      assertThat(json.get("refType")).isEqualTo(ref.refType());
    }

    DeliveryItem delivery =
        DeliveryItem.builder()
            .deliveryId("del-1")
            .kind(DeliveryKind.OUTPUT.getCode())
            .label("生成总结文档")
            .required(true)
            .status(DeliveryStatus.DELIVERED.getCode())
            .ref(refs.get(3))
            .build();
    WorkRefSummary summary =
        WorkRefSummary.builder()
            .ref(refs.get(3))
            .title("report.md")
            .versionLabel("v2")
            .status("output")
            .sourceTaskId("00000000-0000-4000-8000-000000000001")
            .goalRevision(1L)
            .touchedAt(now)
            .build();
    ConversationMessageView userMsg =
        ConversationMessageView.builder()
            .id("00000000-0000-4000-8000-000000000010")
            .conversationId("00000000-0000-4000-8000-000000000011")
            .role("user")
            .kind("user_input")
            .content("到哪了")
            .action("status_query")
            .references(List.of(refs.get(3)))
            .createdAt(now)
            .build();
    ConversationMessageView replyMsg =
        ConversationMessageView.builder()
            .id("00000000-0000-4000-8000-000000000012")
            .conversationId("00000000-0000-4000-8000-000000000011")
            .role("assistant")
            .kind("status_reply")
            .content("已完成第一份报告")
            .references(List.of(refs.get(3)))
            .createdAt(now)
            .build();
    MessageAcceptedView accepted = new MessageAcceptedView("replied", userMsg, replyMsg, null, 7L);

    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      Map<?, ?> schemas = (Map<?, ?>) ((Map<?, ?>) api.get("components")).get("schemas");
      assertMatchesRequired(schemas, "AgentDeliveryItem", delivery);
      assertMatchesRequired(schemas, "AgentWorkRefSummary", summary);
      assertMatchesRequired(schemas, "AgentConversationMessage", userMsg);
      assertMatchesRequired(schemas, "AgentMessageAccepted", accepted);

      Map<?, ?> task = (Map<?, ?>) schemas.get("AgentTask");
      assertThat((List<?>) task.get("required"))
          .extracting(Object::toString)
          .contains("deliveries")
          .doesNotContain("outcome", "kind");
      Map<?, ?> taskProps = (Map<?, ?>) task.get("properties");
      assertThat(taskProps.keySet())
          .extracting(Object::toString)
          .contains("deliveries", "triggerMessageId", "parentTaskId", "sourceRef", "reworkOfTaskId")
          .doesNotContain("outcome", "kind");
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
          .contains("revision", "configurationVersionId", "providerId", "modelName", "options")
          .doesNotContain("apiKey", "credential", "ownerId", "baseUrl", "hasApiKey");
      Map<?, ?> write =
          (Map<?, ?>) ((Map<?, ?>) schemas.get("AgentModelProfileMutation")).get("properties");
      assertThat(write.keySet()).extracting(Object::toString).doesNotContain("apiKey", "baseUrl");
      Map<?, ?> providerWrite =
          (Map<?, ?>) ((Map<?, ?>) schemas.get("AgentModelProviderMutation")).get("properties");
      assertThat(((Map<?, ?>) providerWrite.get("apiKey")).get("writeOnly")).isEqualTo(true);
      Map<?, ?> mutation = (Map<?, ?>) schemas.get("AgentModelProfileMutation");
      assertThat((List<?>) mutation.get("required"))
          .extracting(Object::toString)
          .contains("operationId", "baseRevision", "name", "providerId", "modelName", "enabled");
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
          .containsExactly("responses", "gemini");
      for (String style : List.of("responses", "gemini")) {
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
  void unifiedConversationMessagesAndV2EventsMatchPublicJsonContract() throws Exception {
    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      Map<?, ?> paths = (Map<?, ?>) api.get("paths");
      assertThat(paths.keySet())
          .extracting(Object::toString)
          .contains(
              "/api/v1/agent/conversations/{id}/messages",
              "/api/v1/agent/conversations/{id}/references",
              "/api/v1/agent/tasks/{id}",
              "/api/v1/agent/tasks/{id}/cancel")
          .doesNotContain(
              "/api/v1/agent/conversations/{id}/tasks",
              "/api/v1/agent/tasks/{id}/steer",
              "/api/v1/agent/tasks/{id}/resume");

      Map<?, ?> schemas = (Map<?, ?>) ((Map<?, ?>) api.get("components")).get("schemas");
      assertThat(schemas.keySet())
          .extracting(Object::toString)
          .contains(
              "AgentPostMessageRequest",
              "AgentMessageAccepted",
              "AgentConversationMessage",
              "AgentWorkRef",
              "AgentWorkRefSummary",
              "AgentDeliveryItem")
          .doesNotContain("AgentRubric", "AgentCreateTask", "AgentSteer", "AgentResume");

      assertThatThrownBy(
              () ->
                  JsonUtils.fromJson(
                      "{\"operationId\":\"00000000-0000-4000-8000-000000000001\",\"content\":\"任务\",\"kind\":\"agent\"}",
                      PostMessageRequest.class))
          .isInstanceOf(RuntimeException.class);

      Map<?, ?> snapshotSchema = (Map<?, ?>) schemas.get("AgentSnapshot");
      assertThat((List<?>) snapshotSchema.get("required"))
          .extracting(Object::toString)
          .containsExactlyInAnyOrder("conversation", "messages", "tasks", "references", "sequence");

      TaskView task = TaskView.builder().id("t-1").conversationId("c-1").goal("目标").build();
      Map<?, ?> taskJson = JsonUtils.fromJson(JsonUtils.toJson(task), Map.class);
      assertThat(taskJson.containsKey("kind")).isFalse();
      assertThat(taskJson.containsKey("outcome")).isFalse();
      assertThat(taskJson.containsKey("deliveries")).isTrue();

      Map<?, ?> eventSchema = (Map<?, ?>) schemas.get("AgentEvent");
      assertThat((List<?>) eventSchema.get("required"))
          .extracting(Object::toString)
          .doesNotContain("taskId");
      Map<?, ?> eventProperties = (Map<?, ?>) eventSchema.get("properties");
      assertThat(((Map<?, ?>) eventProperties.get("schemaVersion")).get("const")).isEqualTo(2);
      assertThat((List<?>) ((Map<?, ?>) eventProperties.get("kind")).get("enum"))
          .extracting(Object::toString)
          .contains("message", "delivery", "thinking_delta", "message_delta", "activity")
          .doesNotContain("kind_resolved", "code_artifact_ready", "code_artifact_failed");

      ConversationMessageView standalone =
          ConversationMessageView.builder()
              .id("00000000-0000-4000-8000-000000000021")
              .conversationId("00000000-0000-4000-8000-000000000022")
              .role("assistant")
              .kind("status_reply")
              .content("仍在运行中")
              .createdAt(Instant.parse("2026-11-24T12:00:00Z"))
              .build();
      AgentEventView messageEvent =
          AgentEventView.builder()
              .schemaVersion(AgentEventView.CURRENT_SCHEMA_VERSION)
              .eventId("evt-1")
              .conversationId("00000000-0000-4000-8000-000000000022")
              .taskId(null)
              .sequence(5L)
              .occurredAt(Instant.parse("2026-11-24T12:00:00Z"))
              .kind(ConversationEventKind.MESSAGE.getCode())
              .payload(EventPayload.builder().message(standalone).build())
              .build();
      assertMatchesRequired(schemas, "AgentEvent", messageEvent);

      EventPayload thinking = new EventPayload(null, "思考增量", null);
      assertThat(JsonUtils.toJson(thinking)).isEqualTo("{\"text\":\"思考增量\"}");
      assertThat(JsonUtils.fromJson(JsonUtils.toJson(thinking), EventPayload.class))
          .isEqualTo(thinking);
      Map<?, ?> payloadProperties =
          (Map<?, ?>) ((Map<?, ?>) schemas.get("AgentEventPayload")).get("properties");
      assertThat(payloadProperties.keySet())
          .extracting(Object::toString)
          .contains("message", "deliveries", "reference")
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
      assertThat(((Map<?, ?>) materialSchema.get("properties")).containsKey("sourceUrl")).isTrue();
      assertThat((List<?>) materialSchema.get("required"))
          .extracting(Object::toString)
          .doesNotContain("card", "sourceUrl");
      Map<?, ?> workRefSchema = (Map<?, ?>) schemas.get("AgentWorkRefSummary");
      assertThat(((Map<?, ?>) workRefSchema.get("properties")).containsKey("sourceUrl")).isTrue();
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

  @Test
  void delegatedTaskObservabilityEndpointsAndSchemasMatchActualSerialization() throws Exception {
    Instant now = Instant.parse("2026-12-04T10:30:00Z");
    DelegatedTaskView task =
        DelegatedTaskView.builder()
            .id("00000000-0000-4000-8000-000000000101")
            .goal("比对两份接口文档")
            .role("协议对照")
            .status("succeeded")
            .summary("已完成比对摘要")
            .currentActivity(null)
            .iterationCount(2)
            .maxIterations(12)
            .toolCallCount(1)
            .traceVersion(4)
            .durationMs(1520L)
            .errorCode(null)
            .errorMessage(null)
            .truncated(true)
            .fullResultChars(5200)
            .startedAt(now.minusSeconds(2))
            .finishedAt(now)
            .build();
    DelegatedTaskStepView step =
        DelegatedTaskStepView.builder()
            .id("00000000-0000-4000-8000-000000000102")
            .stepNo(1)
            .kind("tool_call")
            .status("completed")
            .title("读取知识材料")
            .detailSummary("设计文档")
            .inputJson("{\"documentId\":\"00000000-0000-4000-8000-000000000103\"}")
            .outputPreview("已读取 1200 字")
            .materialId("00000000-0000-4000-8000-000000000104")
            .durationMs(85L)
            .startedAt(now.minusSeconds(2))
            .finishedAt(now.minusSeconds(1))
            .build();
    DelegatedTaskMaterialView material =
        DelegatedTaskMaterialView.builder()
            .id("00000000-0000-4000-8000-000000000104")
            .title("设计文档")
            .documentId("00000000-0000-4000-8000-000000000103")
            .captureId(null)
            .revision(3L)
            .characters(1200)
            .build();
    DelegatedTaskDetailView detail =
        DelegatedTaskDetailView.builder()
            .task(task)
            .context("传入上下文")
            .fullOutput("完整未截断正文")
            .outputTruncated(false)
            .fullResultRef("00000000-0000-4000-8000-000000000105")
            .errorDiagnostic(null)
            .steps(List.of(step))
            .materials(List.of(material))
            .build();

    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      Map<?, ?> paths = (Map<?, ?>) api.get("paths");
      assertThat(paths.keySet())
          .extracting(Object::toString)
          .contains(
              "/api/v1/agent/tasks/{id}/delegated/{childId}",
              "/api/v1/agent/tasks/{id}/delegated/{childId}/cancel");

      Map<?, ?> schemas = (Map<?, ?>) ((Map<?, ?>) api.get("components")).get("schemas");
      assertMatchesRequired(schemas, "AgentDelegatedTask", task);
      assertMatchesRequired(schemas, "AgentDelegatedTaskStep", step);
      assertMatchesRequired(schemas, "AgentDelegatedTaskMaterial", material);
      assertMatchesRequired(schemas, "AgentDelegatedTaskDetail", detail);
    }
  }

  @Test
  void contextCompactionSchemasAndEndpointMatchActualSerialization() throws Exception {
    Instant now = Instant.parse("2026-12-04T12:00:00Z");
    ModelExecutionOptions options =
        new ModelExecutionOptions("medium", 8_192, 180, "explicit", 200_000);
    ConversationCompactionMeta meta = new ConversationCompactionMeta(6, 18_400, 1_250, "保留接口决策");
    ConversationMessageView compactionMessage =
        ConversationMessageView.builder()
            .id("00000000-0000-4000-8000-000000000201")
            .conversationId("00000000-0000-4000-8000-000000000202")
            .role(ConversationMessageRole.SYSTEM.getCode())
            .kind(ConversationMessageKind.COMPACTION_SUMMARY.getCode())
            .content("## 交接摘要\n已确认上下文压缩方案。")
            .compactionMeta(meta)
            .createdAt(now)
            .build();
    ConversationCompactionView compactionView =
        ConversationCompactionView.builder()
            .id("00000000-0000-4000-8000-000000000203")
            .conversationId("00000000-0000-4000-8000-000000000202")
            .messageId(compactionMessage.id())
            .anchorTaskId("00000000-0000-4000-8000-000000000204")
            .compactedTurns(6)
            .sourceChars(18_400)
            .summaryChars(1_250)
            .instruction("保留接口决策")
            .summary(compactionMessage.content())
            .createdAt(now)
            .sequence(12L)
            .build();
    ExecutionItem compactionItem =
        ExecutionItem.builder()
            .id("00000000-0000-4000-8000-000000000205")
            .taskId("00000000-0000-4000-8000-000000000204")
            .callId("compaction-1")
            .kind(ExecutionItemKind.COMPACTION.getCode())
            .name("context_compaction")
            .status("completed")
            .preview("释放约 32k tokens · 压缩 5 轮（阈值触发）")
            .outputPreview("交接摘要")
            .durationMillis(950L)
            .startedAt(now.minusSeconds(1))
            .finishedAt(now)
            .revision(1)
            .build();

    assertThatThrownBy(
            () ->
                JsonUtils.fromJson(
                    "{\"operationId\":\"00000000-0000-4000-8000-000000000206\",\"unexpected\":true}",
                    CompactConversationRequest.class))
        .isInstanceOf(RuntimeException.class);

    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      Map<?, ?> paths = (Map<?, ?>) api.get("paths");
      Map<?, ?> compactionPath =
          (Map<?, ?>) paths.get("/api/v1/agent/conversations/{id}/compactions");
      assertThat(compactionPath).isNotNull();
      Map<?, ?> postOp = (Map<?, ?>) compactionPath.get("post");
      Map<?, ?> responses = (Map<?, ?>) postOp.get("responses");
      assertThat(responses.keySet()).extracting(Object::toString).contains("201");

      Map<?, ?> schemas = (Map<?, ?>) ((Map<?, ?>) api.get("components")).get("schemas");
      assertMatchesRequired(schemas, "AgentModelProfileOptions", options);
      assertMatchesRequired(schemas, "AgentConversationCompactionMeta", meta);
      assertMatchesRequired(schemas, "AgentConversationMessage", compactionMessage);
      assertMatchesRequired(schemas, "AgentConversationCompaction", compactionView);
      assertMatchesRequired(schemas, "AgentExecutionItem", compactionItem);

      ConversationContextBreakdown breakdown =
          ConversationContextBreakdown.builder()
              .systemAndTools(2_800)
              .compactionSummary(420)
              .history(1_950)
              .workingSet(120)
              .currentTask(0)
              .build();
      ConversationLastCompactionView lastCompaction =
          ConversationLastCompactionView.builder()
              .compactedAt(now)
              .compactedTurns(6)
              .sourceChars(18_400)
              .summaryChars(1_250)
              .savedTokensEstimate(6_860)
              .build();
      ConversationContextUsage contextUsage =
          ConversationContextUsage.builder()
              .usedTokens(5_290)
              .meterMaxTokens(1_000_000)
              .hardWindowTokens(1_000_000)
              .triggerTokens(160_000)
              .reservedOutputTokens(16_384)
              .windowSource("inferred")
              .estimationMode("estimated")
              .modelName("gemini-2.5-pro")
              .historyTurns(3)
              .historyOmitted(0)
              .compactableTurns(3)
              .canCompact(true)
              .compactDisabledReason(null)
              .breakdown(breakdown)
              .lastCompaction(lastCompaction)
              .build();
      ConversationView conversation =
          ConversationView.builder()
              .id("00000000-0000-4000-8000-000000000202")
              .title("上下文计量测试")
              .sequence(12L)
              .createdAt(now)
              .updatedAt(now)
              .approvalMode("default")
              .attention(List.of())
              .build();
      ConversationSnapshot snapshot =
          ConversationSnapshot.builder()
              .conversation(conversation)
              .messages(List.of(compactionMessage))
              .tasks(List.of())
              .references(List.of())
              .sequence(12L)
              .contextUsage(contextUsage)
              .build();
      assertMatchesRequired(schemas, "AgentConversationContextBreakdown", breakdown);
      assertMatchesRequired(schemas, "AgentConversationLastCompaction", lastCompaction);
      assertMatchesRequired(schemas, "AgentConversationContextUsage", contextUsage);
      assertMatchesRequired(schemas, "AgentSnapshot", snapshot);

      // 校验 Wave 1 新增的服务端权威语义字段与轻量 SSE 载荷契约。
      ExecutionItem enrichedItem =
          ExecutionItem.builder()
              .id("00000000-0000-4000-8000-000000000209")
              .taskId("00000000-0000-4000-8000-000000000204")
              .callId("exec-1")
              .kind(ExecutionItemKind.TOOL.getCode())
              .name("execute")
              .status("completed")
              .preview("python main.py")
              .outputPreview("exit code: 0")
              .durationMillis(240L)
              .startedAt(now.minusSeconds(1))
              .finishedAt(now)
              .revision(2)
              .displayLabel("运行代码")
              .category("terminal")
              .batchable(false)
              .workspacePath("main.py")
              .exitCode(0)
              .build();
      assertMatchesRequired(schemas, "AgentExecutionItem", enrichedItem);
      Map<?, ?> itemProps =
          (Map<?, ?>) ((Map<?, ?>) schemas.get("AgentExecutionItem")).get("properties");
      assertThat(itemProps.keySet())
          .extracting(Object::toString)
          .contains("displayLabel", "category", "batchable", "workspacePath", "exitCode");

      Map<?, ?> taskProps = (Map<?, ?>) ((Map<?, ?>) schemas.get("AgentTask")).get("properties");
      assertThat(taskProps.keySet()).extracting(Object::toString).contains("blockerMessage");

      Map<?, ?> usageProps =
          (Map<?, ?>) ((Map<?, ?>) schemas.get("AgentExecutionUsage")).get("properties");
      assertThat(usageProps.keySet()).extracting(Object::toString).contains("latestInputTokens");

      Map<?, ?> payloadProps =
          (Map<?, ?>) ((Map<?, ?>) schemas.get("AgentEventPayload")).get("properties");
      assertThat(payloadProps.keySet())
          .extracting(Object::toString)
          .contains("currentAction", "contextUsage");

      Map<?, ?> proposalDetailProps =
          (Map<?, ?>) ((Map<?, ?>) schemas.get("AgentProposalDetail")).get("properties");
      assertThat(proposalDetailProps.keySet()).extracting(Object::toString).contains("mcpAction");
      assertThat(schemas.get("AgentMcpActionDetail")).isNotNull();
      com.donts.backend.agent.application.approval.dto.McpActionDetail mcpAction =
          new com.donts.backend.agent.application.approval.dto.McpActionDetail(
              "Linear", "create_issue", "write", Map.of("title", "测试"));
      assertMatchesRequired(schemas, "AgentMcpActionDetail", mcpAction);
    }
  }

  @Test
  void embeddingSettingsEndpointsAndSchemasMatchActualSerializationWithoutSecrets()
      throws Exception {
    EmbeddingIndexStatus disabledStatus =
        EmbeddingIndexStatus.builder()
            .state("disabled")
            .indexedMemories(0)
            .totalMemories(12)
            .indexedEpisodes(0)
            .totalEpisodes(5)
            .activeDimensions(null)
            .lastErrorCode(null)
            .build();
    EmbeddingSettingsView defaultView =
        EmbeddingSettingsView.builder()
            .enabled(false)
            .providerId(null)
            .providerName(null)
            .providerApiStyle(null)
            .providerAvailable(false)
            .modelName(null)
            .dimensions(null)
            .revision(1L)
            .status(disabledStatus)
            .build();
    EmbeddingIndexStatus activeStatus =
        EmbeddingIndexStatus.builder()
            .state("indexing")
            .indexedMemories(8)
            .totalMemories(12)
            .indexedEpisodes(3)
            .totalEpisodes(5)
            .activeDimensions(1536)
            .lastErrorCode(null)
            .build();
    EmbeddingSettingsView activeView =
        EmbeddingSettingsView.builder()
            .enabled(true)
            .providerId("00000000-0000-4000-8000-000000000301")
            .providerName("OpenRouter")
            .providerApiStyle("responses")
            .providerAvailable(true)
            .modelName("openai/text-embedding-3-small")
            .dimensions(1536)
            .revision(2L)
            .status(activeStatus)
            .build();
    SaveEmbeddingSettingsRequest mutation =
        SaveEmbeddingSettingsRequest.builder()
            .operationId("00000000-0000-4000-8000-000000000302")
            .baseRevision(1L)
            .enabled(true)
            .providerId("00000000-0000-4000-8000-000000000301")
            .modelName("openai/text-embedding-3-small")
            .dimensions(1536)
            .build();
    TestEmbeddingSettingsRequest testRequest =
        new TestEmbeddingSettingsRequest(
            "00000000-0000-4000-8000-000000000301", "openai/text-embedding-3-small", 1536);
    EmbeddingTestResult okResult = new EmbeddingTestResult(true, 1536, 142L, null);
    EmbeddingTestResult failResult = new EmbeddingTestResult(false, null, 88L, "auth_failed");

    assertThatThrownBy(
            () ->
                JsonUtils.fromJson(
                    "{\"operationId\":\"00000000-0000-4000-8000-000000000302\",\"baseRevision\":1,\"enabled\":false,\"apiKey\":\"secret\"}",
                    SaveEmbeddingSettingsRequest.class))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(
            () ->
                JsonUtils.fromJson(
                    "{\"providerId\":\"00000000-0000-4000-8000-000000000301\",\"modelName\":\"m\",\"apiKey\":\"secret\"}",
                    TestEmbeddingSettingsRequest.class))
        .isInstanceOf(RuntimeException.class);

    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      Map<?, ?> paths = (Map<?, ?>) api.get("paths");
      Map<?, ?> settingsPath = (Map<?, ?>) paths.get("/api/v1/agent/embedding-settings");
      assertThat(settingsPath).isNotNull();
      assertThat(settingsPath.keySet()).extracting(Object::toString).contains("get", "put");
      Map<?, ?> testPath = (Map<?, ?>) paths.get("/api/v1/agent/embedding-settings/test");
      assertThat(testPath).isNotNull();
      assertThat(testPath.keySet()).extracting(Object::toString).contains("post");

      Map<?, ?> schemas = (Map<?, ?>) ((Map<?, ?>) api.get("components")).get("schemas");
      assertMatchesRequired(schemas, "AgentEmbeddingIndexStatus", disabledStatus);
      assertMatchesRequired(schemas, "AgentEmbeddingIndexStatus", activeStatus);
      assertMatchesRequired(schemas, "AgentEmbeddingSettingsView", defaultView);
      assertMatchesRequired(schemas, "AgentEmbeddingSettingsView", activeView);
      assertMatchesRequired(schemas, "AgentEmbeddingSettingsMutation", mutation);
      assertMatchesRequired(schemas, "AgentEmbeddingTestRequest", testRequest);
      assertMatchesRequired(schemas, "AgentEmbeddingTestResponse", okResult);
      assertMatchesRequired(schemas, "AgentEmbeddingTestResponse", failResult);

      Map<?, ?> viewProps =
          (Map<?, ?>) ((Map<?, ?>) schemas.get("AgentEmbeddingSettingsView")).get("properties");
      assertThat(viewProps.keySet())
          .extracting(Object::toString)
          .doesNotContain("apiKey", "credential", "ownerId", "baseUrl");
    }
  }

  @Test
  void agentSkillDecoupledContractMatchesOpenApiAndStrictJson() throws Exception {
    Instant now = Instant.parse("2026-12-06T12:00:00Z");
    AgentSkillFileSummary summary =
        new AgentSkillFileSummary("references/guide.md", 12L, "a".repeat(64));
    AgentSkillDetail detail =
        AgentSkillDetail.builder()
            .id("00000000-0000-4000-8000-000000000401")
            .name("release-notes")
            .description("发布说明")
            .builtin(false)
            .enabled(true)
            .sourceKind("manual")
            .sourceRef(null)
            .fileCount(1)
            .skillMd("---\nname: release-notes\ndescription: 发布说明\n---\nbody")
            .files(List.of(summary))
            .revision(2L)
            .createdAt(now)
            .updatedAt(now)
            .build();
    AgentSkillFile file =
        new AgentSkillFile("references/guide.md", "# Guide text", 12L, "a".repeat(64));

    // Legacy whole-bundle PUT `files` field and explicit nulls must be rejected strictly
    assertThatThrownBy(
            () ->
                JsonUtils.fromJson(
                    "{\"baseRevision\":1,\"skillMd\":\"x\",\"files\":[]}",
                    UpdateAgentSkillRequest.class))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(
            () ->
                JsonUtils.fromJson(
                    "{\"baseRevision\":1,\"skillMd\":\"x\",\"fileUpserts\":[null]}",
                    UpdateAgentSkillRequest.class))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(
            () ->
                JsonUtils.fromJson(
                    "{\"baseRevision\":1,\"skillMd\":\"x\",\"fileDeletes\":[null]}",
                    UpdateAgentSkillRequest.class))
        .isInstanceOf(RuntimeException.class);

    UpdateAgentSkillRequest validDelta =
        JsonUtils.fromJson(
            "{\"baseRevision\":2,\"skillMd\":\"x\",\"enabled\":false,\"fileUpserts\":[{\"path\":\"references/a.md\",\"content\":\"hi\"}],\"fileDeletes\":[\"references/b.md\"]}",
            UpdateAgentSkillRequest.class);
    assertThat(validDelta.getBaseRevision()).isEqualTo(2L);
    assertThat(validDelta.getFileUpserts()).hasSize(1);
    assertThat(validDelta.getFileDeletes()).containsExactly("references/b.md");

    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      assertAllRefsResolve(api);
      Map<?, ?> paths = (Map<?, ?>) api.get("paths");
      Map<?, ?> filePath = (Map<?, ?>) paths.get("/api/v1/agent/skills/{id}/files");
      assertThat(filePath).isNotNull();
      assertThat(filePath.keySet()).extracting(Object::toString).contains("get");

      Map<?, ?> schemas = (Map<?, ?>) ((Map<?, ?>) api.get("components")).get("schemas");
      assertMatchesRequired(schemas, "AgentSkillDetail", detail);
      assertMatchesRequired(schemas, "AgentSkillFile", file);

      Map<?, ?> detailProps =
          (Map<?, ?>) ((Map<?, ?>) schemas.get("AgentSkillDetail")).get("properties");
      Map<?, ?> detailFilesItems = (Map<?, ?>) ((Map<?, ?>) detailProps.get("files")).get("items");
      assertThat(detailFilesItems.get("$ref"))
          .isEqualTo("#/components/schemas/AgentSkillFileSummary");

      Map<?, ?> updateSchema = (Map<?, ?>) schemas.get("UpdateAgentSkillRequest");
      Map<?, ?> updateProps = (Map<?, ?>) updateSchema.get("properties");
      assertThat(updateProps.keySet())
          .extracting(Object::toString)
          .containsExactlyInAnyOrder(
              "baseRevision", "skillMd", "enabled", "fileUpserts", "fileDeletes")
          .doesNotContain("files");
    }
  }
}
