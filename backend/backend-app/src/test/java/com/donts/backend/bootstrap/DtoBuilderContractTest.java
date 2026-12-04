package com.donts.backend.bootstrap;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.domain.task.model.DeliveryKind;
import com.donts.backend.agent.domain.task.model.DeliveryStatus;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.capture.domain.model.CaptureCreationInput;
import com.donts.backend.capture.domain.model.ClientSnapshotDraft;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.RecordComponent;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

/** 长参数record的命名构造必须保留原始字段、构造校验及JSON形状。 */
class DtoBuilderContractTest {
  static Stream<String> records() {
    return Stream.of(
        "com.donts.backend.capture.api.CaptureAiEnricher$EnrichmentRequest",
        "com.donts.backend.capture.api.CaptureAiEnricher$EnrichmentResult",
        "com.donts.backend.capture.api.CaptureAgentApi$Snapshot",
        "com.donts.backend.capture.api.CaptureSearchApi$SearchHit",
        "com.donts.backend.capture.application.dto.CaptureCardView",
        "com.donts.backend.capture.application.dto.CaptureDetailView",
        "com.donts.backend.capture.application.dto.CaptureSnapshotSummaryView",
        "com.donts.backend.capture.application.dto.CaptureSnapshotDetailView",
        "com.donts.backend.capture.application.dto.CaptureEnrichmentView",
        "com.donts.backend.capture.domain.model.ClientSnapshotDraft",
        "com.donts.backend.capture.domain.model.CaptureCreationInput",
        "com.donts.backend.capture.domain.snapshot.model.CaptureSnapshot",
        "com.donts.backend.capture.domain.snapshot.model.ExtractedWebPage",
        "com.donts.backend.capture.domain.snapshot.model.SnapshotJob",
        "com.donts.backend.capture.domain.enrichment.model.CaptureEnrichment",
        "com.donts.backend.identity.application.device.dto.DeviceGrant",
        "com.donts.backend.asset.api.AssetApi$AssetView",
        "com.donts.backend.application.search.dto.SearchQuery",
        "com.donts.backend.application.search.dto.SearchItem",
        "com.donts.backend.agent.infrastructure.persistence.material.MaterialRow",
        "com.donts.backend.agent.infrastructure.persistence.conversation.EventRow",
        "com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMessageRow",
        "com.donts.backend.agent.infrastructure.persistence.conversation.ConversationReferenceRow",
        "com.donts.backend.agent.infrastructure.persistence.conversation.ConversationCompactionRow",
        "com.donts.backend.agent.infrastructure.persistence.task.TaskDeliveryRow",
        "com.donts.backend.agent.application.conversation.dto.AgentEventView",
        "com.donts.backend.agent.application.conversation.dto.ConversationCompactionRecord",
        "com.donts.backend.agent.application.conversation.dto.ConversationCompactionView",
        "com.donts.backend.agent.application.conversation.dto.ConversationContextUsage",
        "com.donts.backend.agent.application.conversation.dto.ConversationSnapshot",
        "com.donts.backend.agent.application.conversation.dto.SaveConversationCompactionCommand",
        "com.donts.backend.agent.application.conversation.dto.ConversationMessageView",
        "com.donts.backend.agent.application.conversation.dto.ConversationView",
        "com.donts.backend.agent.application.conversation.dto.EventPayload",
        "com.donts.backend.agent.application.conversation.dto.VisibleWorkRef",
        "com.donts.backend.agent.application.conversation.dto.WorkRefSummary",
        "com.donts.backend.agent.application.approval.dto.OperationReceipt",
        "com.donts.backend.agent.application.approval.dto.ProposalSummary",
        "com.donts.backend.agent.application.approval.dto.ProposalDetail",
        "com.donts.backend.agent.application.material.dto.MaterialView",
        "com.donts.backend.agent.application.task.dto.RunLease",
        "com.donts.backend.agent.application.task.dto.TaskView",
        "com.donts.backend.agent.application.task.dto.DelegatedTaskView",
        "com.donts.backend.agent.application.task.dto.DelegatedTaskStepView",
        "com.donts.backend.agent.application.task.dto.DelegatedTaskMaterialView",
        "com.donts.backend.agent.application.task.dto.DelegatedTaskDetailView",
        "com.donts.backend.agent.application.task.dto.DelegatedTaskOutcome",
        "com.donts.backend.agent.domain.task.model.DeliveryItem",
        "com.donts.backend.agent.application.mcp.dto.McpConnectionData",
        "com.donts.backend.agent.application.mcp.dto.ExternalActionLease",
        "com.donts.backend.agent.application.mcp.dto.McpActionContent",
        "com.donts.backend.agent.application.mcp.dto.McpConnectionView",
        "com.donts.backend.agent.application.memory.dto.PersonalMemory",
        "com.donts.backend.agent.application.capture.dto.CaptureGrantView",
        "com.donts.backend.blog.domain.model.PublicationSnapshot",
        "com.donts.backend.blog.infrastructure.persistence.PublishingMapper$PostRow",
        "com.donts.backend.blog.application.dto.PublicBlogPostSummary",
        "com.donts.backend.blog.application.dto.PublicBlogSite",
        "com.donts.backend.knowledge.api.KnowledgeSearchApi$Query",
        "com.donts.backend.knowledge.api.KnowledgeSearchApi$SearchHit",
        "com.donts.backend.knowledge.application.exchange.dto.ImportDocument",
        "com.donts.backend.knowledge.api.KnowledgeApi$DocumentSnapshot",
        "com.donts.backend.knowledge.api.KnowledgeEditApi$EditReceipt",
        "com.donts.backend.knowledge.interfaces.http.navigationstate.dto.NavigationItemResponse",
        "com.donts.backend.knowledge.infrastructure.persistence.trash.TrashRow",
        "com.donts.backend.knowledge.application.exchange.dto.ImportReceipt",
        "com.donts.backend.knowledge.application.contentread.dto.ContentReadResult",
        "com.donts.backend.knowledge.api.edit.ContentEditPreview");
  }

  @ParameterizedTest(name = "{0}")
  @MethodSource("records")
  void namedConstructionMatchesCanonicalAndWireShape(String name) throws Exception {
    Class<?> type = Class.forName(name);
    RecordComponent[] fields = type.getRecordComponents();
    Object[] arguments = arguments(type, fields);
    Class<?>[] types = Stream.of(fields).map(RecordComponent::getType).toArray(Class<?>[]::new);
    Object original = type.getDeclaredConstructor(types).newInstance(arguments);
    assertThatCode(() -> type.getMethod("builder")).doesNotThrowAnyException();
    Object builder = type.getMethod("builder").invoke(null);
    for (int i = 0; i < fields.length; i++) {
      builder.getClass().getMethod(fields[i].getName(), types[i]).invoke(builder, arguments[i]);
    }
    Object built = builder.getClass().getMethod("build").invoke(builder);
    assertThat(built).isEqualTo(original);
    assertThat(JsonUtils.toJson(built)).isEqualTo(JsonUtils.toJson(original));
    // 构造后源列表发生变化时，Builder必须与既有复制或引用语义一致。
    for (Object argument : arguments) {
      if (argument instanceof ArrayList<?> list) list.clear();
    }
    assertThat(built).isEqualTo(original);
    assertThat(JsonUtils.toJson(built)).isEqualTo(JsonUtils.toJson(original));
  }

  @ParameterizedTest(name = "遗漏字段: {0}")
  @MethodSource("records")
  void omittedFieldsRetainCanonicalDefaultsValidationAndJson(String name) throws Exception {
    Class<?> type = Class.forName(name);
    RecordComponent[] fields = type.getRecordComponents();
    Class<?>[] types = Stream.of(fields).map(RecordComponent::getType).toArray(Class<?>[]::new);
    for (int omitted = 0; omitted < fields.length; omitted++) {
      Object[] values = arguments(type, fields);
      Class<?> omittedType = types[omitted];
      values[omitted] = null;
      if (omittedType == long.class) values[omitted] = 0L;
      else if (omittedType == int.class) values[omitted] = 0;
      else if (omittedType == boolean.class) values[omitted] = false;
      Object builder = type.getMethod("builder").invoke(null);
      for (int index = 0; index < fields.length; index++) {
        if (index != omitted) {
          builder
              .getClass()
              .getMethod(fields[index].getName(), types[index])
              .invoke(builder, values[index]);
        }
      }
      Object original;
      try {
        original = type.getDeclaredConstructor(types).newInstance(values);
      } catch (InvocationTargetException expected) {
        Method build = builder.getClass().getMethod("build");
        assertThatThrownBy(() -> build.invoke(builder))
            .hasCauseInstanceOf(expected.getCause().getClass())
            .cause()
            .hasMessage(expected.getCause().getMessage());
        continue;
      }
      Object built = builder.getClass().getMethod("build").invoke(builder);
      assertThat(built).as("%s遗漏%s", name, fields[omitted].getName()).isEqualTo(original);
      assertThat(JsonUtils.toJson(built)).isEqualTo(JsonUtils.toJson(original));
    }
  }

  @Test
  void builderRetainsRequiredAndConditionalValidation() throws Exception {
    Object builder = CaptureCreationInput.class.getMethod("builder").invoke(null);
    builder
        .getClass()
        .getMethod("clientOperationId", String.class)
        .invoke(builder, "00000000-0000-4000-8000-000000000001");
    builder.getClass().getMethod("title", String.class).invoke(builder, "只有标题没有内容");
    // rawText、sourceUrl 与 assetIds 全为空时仍必须校验失败。
    Method build = builder.getClass().getMethod("build");
    assertThatThrownBy(() -> build.invoke(builder)).hasRootCauseInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                new CaptureCreationInput(
                    "00000000-0000-4000-8000-000000000001",
                    "",
                    null,
                    "只有标题没有内容",
                    null,
                    List.of(),
                    List.of(),
                    null))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void secretRecordBuildersNeverExposeCredentials() throws Exception {
    for (String name :
        List.of(
            "com.donts.backend.identity.application.device.dto.DeviceGrant",
            "com.donts.backend.agent.application.mcp.dto.McpConnectionData")) {
      Class<?> type = Class.forName(name);
      Object builder = type.getMethod("builder").invoke(null);
      String field = name.endsWith("DeviceGrant") ? "deviceCode" : "credential";
      builder.getClass().getMethod(field, String.class).invoke(builder, "builder-secret-canary");
      assertThat(builder.toString()).doesNotContain("builder-secret-canary");
    }
  }

  private Object[] arguments(Class<?> type, RecordComponent[] fields) {
    Object[] result = new Object[fields.length];
    for (int i = 0; i < fields.length; i++) {
      RecordComponent field = fields[i];
      Class<?> valueType = field.getType();
      if (valueType == String.class) {
        if ("clientOperationId".equals(field.getName())) {
          result[i] = "00000000-0000-4000-8000-000000000001";
        } else if ("sourceUrl".equals(field.getName()) || "coverImageUrl".equals(field.getName())) {
          result[i] = "https://example.com/" + field.getName();
        } else if ("kind".equals(field.getName())
            && "com.donts.backend.agent.domain.task.model.DeliveryItem".equals(type.getName())) {
          result[i] = DeliveryKind.ANSWER.getCode();
        } else if ("status".equals(field.getName())
            && "com.donts.backend.agent.domain.task.model.DeliveryItem".equals(type.getName())) {
          result[i] = DeliveryStatus.PENDING.getCode();
        } else {
          result[i] = field.getName() + "-value";
        }
      } else if (valueType == long.class || valueType == Long.class) result[i] = (long) i + 1;
      else if (valueType == int.class || valueType == Integer.class) result[i] = i + 1;
      else if (valueType == boolean.class || valueType == Boolean.class) result[i] = i % 2 == 0;
      else if (valueType == Instant.class)
        result[i] = Instant.parse("2026-11-08T00:00:00Z").plusSeconds(i);
      else if (valueType == List.class) result[i] = new ArrayList<>(List.of());
      else if (valueType == Map.class) result[i] = Map.of("input", "approved");
      else if (valueType == HistoryWindow.class) result[i] = HistoryWindow.freeze(List.of());
      else if (valueType == WorkRef.class) result[i] = new DocumentRef("doc-1", 1L);
      else if (valueType == ClientSnapshotDraft.class) result[i] = null;
      else if (valueType.isEnum()) result[i] = valueType.getEnumConstants()[0];
      else result[i] = null;
    }
    for (int i = 0; i < fields.length; i++) {
      if (List.of("assetIds", "changedBlockIds", "uploadedAssetIds", "attachmentIds")
          .contains(fields[i].getName())) {
        result[i] = new ArrayList<>(List.of("00000000-0000-4000-8000-000000000003"));
      }
    }
    return result;
  }
}
