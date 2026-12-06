package com.donts.backend.agent.infrastructure.engine.tavily;

import com.donts.backend.agent.application.conversation.MaterialCitationCanonicalizer;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialCard;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.tavily.dto.TavilyCallException;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.application.tavily.dto.TavilyRequest;
import com.donts.backend.agent.application.tavily.dto.TavilyResponse;
import com.donts.backend.agent.application.tavily.dto.TavilyTimeRange;
import com.donts.backend.agent.application.tavily.port.TavilyGateway;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.agent.infrastructure.engine.trace.ToolExecutionTrace;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 精简后的公开联网原语适配：仅暴露 {@code web_search} 与 {@code web_fetch}，产出时按 32 KiB UTF-8
 * 有界截断并冻结为带会话永久短句柄与 {@code sourceUrl} 的任务材料；保留 {@code captureExtract} 供固定收集工作流复用。
 */
@Component
public class TavilyTools {
  /** 搜索查询词字段名。 */
  private static final String QUERY = "query";

  /** 网页提取目标链接数组字段名。 */
  private static final String URLS = "urls";

  /** 证据返回字段：正文内容。 */
  private static final String FIELD_CONTENT = "content";

  /** 证据返回字段：会话短句柄。 */
  private static final String FIELD_HANDLE = "handle";

  /** 证据返回字段：主要来源链接。 */
  private static final String FIELD_SOURCE_URL = "sourceUrl";

  /** 受控供应商 HTTP 端口，不向模型暴露凭据。 */
  private final TavilyGateway gateway;

  /** 复用本人任务的冻结证据、私有附件与引用。 */
  private final KnowledgeMaterials materials;

  /** 执行前后可信会话和租约围栏校验。 */
  private final TaskFence fence;

  /** 任务冻结材料存储端口。 */
  private final TaskMaterialStore materialStore;

  /** 保持 HTTP/JDBC 工具调用离开 Servlet 与 Reactor 事件线程。 */
  private final Scheduler agentBlockingScheduler;

  /** 可选注入的会话存储端口，用于即时返回刚冻结材料的会话级永久短句柄（如 m1/m2）。 */
  private final ObjectProvider<ConversationStore> conversations;

  @Autowired
  public TavilyTools(
      TavilyGateway gateway,
      KnowledgeMaterials materials,
      TaskFence fence,
      TaskMaterialStore materialStore,
      Scheduler agentBlockingScheduler,
      ObjectProvider<ConversationStore> conversations) {
    this.gateway = gateway;
    this.materials = materials;
    this.fence = fence;
    this.materialStore = materialStore;
    this.agentBlockingScheduler = agentBlockingScheduler;
    this.conversations = conversations;
  }

  public TavilyTools(
      TavilyGateway gateway,
      KnowledgeMaterials materials,
      TaskFence fence,
      TaskMaterialStore materialStore,
      Scheduler agentBlockingScheduler) {
    this(gateway, materials, fence, materialStore, agentBlockingScheduler, null);
  }

  /**
   * 构造联网原语工具箱（仅在账号配置 Tavily 时注册 {@code web_search} 与 {@code web_fetch}）。
   *
   * @param lease 当前运行可信租约
   * @param active 取消与活跃状态回调
   * @return 装配好的 Toolkit
   */
  public Toolkit toolkit(RunLease lease, BooleanSupplier active) {
    Toolkit toolkit = new Toolkit();
    if (!gateway.available(lease.ownerId(), lease.taskId())) {
      return toolkit;
    }
    for (TavilyOperation operation : TavilyOperation.values()) {
      ToolBase.Builder definition =
          ToolBase.builder()
              .name(operation.getCode())
              .description(description(operation))
              .readOnly(true)
              .concurrencySafe(true)
              .inputSchema(schema(operation));
      toolkit.registerTool(
          new ToolBase(definition) {
            @Override
            public Mono<ToolResultBlock> callAsync(ToolCallParam parameter) {
              return Mono.fromCallable(() -> invoke(lease, operation, parameter, active))
                  .subscribeOn(agentBlockingScheduler);
            }
          });
    }
    return toolkit;
  }

  /**
   * 读取工作流已冻结的单个公开 URL；成功材料以稳定来源身份复用。
   *
   * @param lease 当前运行租约
   * @param url 目标公开网页链接
   * @param active 活跃状态检查回调
   * @param budgets 任务工具预算端口
   * @param history 执行轨迹存储端口
   * @return 已提取的网页证据文本，账号未配置 Tavily 时返回空
   */
  public Optional<String> captureExtract(
      RunLease lease,
      String url,
      BooleanSupplier active,
      TaskBudgetStore budgets,
      ExecutionHistoryStore history) {
    Map<String, Object> input = Map.of(URLS, List.of(url));
    TavilyRequest request = TavilyRequest.parse(TavilyOperation.EXTRACT, input);
    String source = "tavily:extract:capture:" + ContentDigests.sha256(url);
    Optional<MaterialContent> saved = materialStore.material(lease, source);
    if (saved.isPresent()) {
      authorize(lease, active);
      return Optional.of(materials.content(lease.ownerId(), saved.orElseThrow()));
    }
    if (!gateway.available(lease.ownerId(), lease.taskId())) {
      return Optional.empty();
    }
    authorize(lease, active);
    String tool = TavilyOperation.EXTRACT.getCode();
    String call = UUID.randomUUID().toString();
    budgets.reserveTool(lease, tool, call, ContentDigests.sha256(url), false, false);
    ToolUseBlock toolUse = ToolUseBlock.builder().name(tool).id(call).input(input).build();
    ToolExecutionTrace trace = new ToolExecutionTrace(history, lease, List.of(toolUse));
    try {
      String result = storeCaptureExtract(lease, active, request, source);
      trace.finishDirect(call, result, null);
      return Optional.of(result);
    } catch (TavilyCallException failure) {
      trace.finishDirect(call, "", failure.getReason());
      throw failure;
    } catch (RuntimeException failure) {
      trace.failed(failure);
      throw failure;
    }
  }

  private String storeCaptureExtract(
      RunLease lease, BooleanSupplier active, TavilyRequest request, String source) {
    TavilyResponse response =
        gateway.execute(
            lease.ownerId(),
            gateway.credentialVersion(lease.ownerId(), lease.taskId()),
            request,
            () -> authorize(lease, active),
            active);
    authorize(lease, active);
    Object evidence = JsonUtils.fromJson(response.text(), Object.class);
    if (!(evidence instanceof Map<?, ?> map)
        || !(map.get("sources") instanceof List<?> sources)
        || sources.stream()
            .noneMatch(
                item ->
                    item instanceof Map<?, ?> entry
                        && entry.get(FIELD_CONTENT) instanceof String body
                        && !body.isBlank())) {
      throw new TavilyCallException("empty_content", false);
    }
    MaterialCard card =
        TavilyMaterialFormatter.card(TavilyOperation.EXTRACT, request, response.text());
    MaterialContent material =
        materials.webpage(
            lease,
            UUID.randomUUID().toString(),
            source,
            TavilyMaterialFormatter.defaultTitle(TavilyOperation.EXTRACT),
            response.text(),
            card);
    return materials.content(lease.ownerId(), material);
  }

  private ToolResultBlock invoke(
      RunLease lease, TavilyOperation operation, ToolCallParam call, BooleanSupplier active) {
    try {
      TavilyRequest request = TavilyRequest.parse(operation, call.getInput());
      authorize(lease, active);
      TavilyResponse response =
          gateway.execute(
              lease.ownerId(),
              gateway.credentialVersion(lease.ownerId(), lease.taskId()),
              request,
              () -> authorize(lease, active),
              active);
      authorize(lease, active);
      Map<String, Object> result =
          freezeAndBound(
              lease,
              operation,
              request,
              "tavily:" + operation.getSourceKey() + ":" + ContentDigests.sha256(response.text()),
              response.text());
      return ToolResultBlock.text(JsonUtils.toJson(result))
          .withIdAndName(call.getToolUseBlock().getId(), operation.getCode());
    } catch (TavilyCallException error) {
      return ToolResultBlock.error("tavily_" + error.getReason())
          .withIdAndName(call.getToolUseBlock().getId(), operation.getCode());
    } catch (IllegalArgumentException error) {
      return ToolResultBlock.error("invalid_input")
          .withIdAndName(call.getToolUseBlock().getId(), operation.getCode());
    }
  }

  private Map<String, Object> freezeAndBound(
      RunLease lease,
      TavilyOperation operation,
      TavilyRequest request,
      String source,
      String rawText) {
    String id = UUID.randomUUID().toString();
    String materialTitle = TavilyMaterialFormatter.title(operation, request, rawText);
    String materialBody = TavilyMaterialFormatter.body(operation, rawText);
    MaterialCard card = TavilyMaterialFormatter.card(operation, request, rawText);
    MaterialContent saved =
        operation == TavilyOperation.EXTRACT
            ? materials.webpage(lease, id, source, materialTitle, materialBody, card)
            : materials.external(lease, id, source, materialTitle, materialBody, card);
    List<String> urls = TavilyMaterialFormatter.sourceUrls(rawText);
    String primaryUrl =
        saved.metadata().sourceUrl() != null
            ? saved.metadata().sourceUrl()
            : (urls.isEmpty() ? null : urls.getFirst());

    // 产出时按 32 KiB UTF-8 码点安全截断，全文已持久冻结于任务材料，可凭 handle 直接调用 read_ref 按 offset 续读。
    String responseBody = operation == TavilyOperation.EXTRACT ? materialBody : rawText;
    BoundedToolOutput.TextSlice slice =
        BoundedToolOutput.readText(responseBody, 0, BoundedToolOutput.MAX_MATERIAL_READ_BYTES);
    String handle = resolveMaterialHandle(lease, saved.metadata().id());

    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put(FIELD_HANDLE, handle);
    payload.put("title", saved.metadata().title());
    if (primaryUrl != null) {
      payload.put(FIELD_SOURCE_URL, primaryUrl);
    }
    if (!urls.isEmpty()) {
      payload.put("sourceUrls", urls);
    }
    payload.put("citation", MaterialCitationCanonicalizer.MATERIAL_SCHEME + handle);
    payload.put(FIELD_CONTENT, slice.text());
    if (slice.truncated()) {
      payload.put("truncated", true);
      payload.put("totalChars", slice.totalChars());
      payload.put("nextOffset", slice.nextOffset());
    }
    return payload;
  }

  private String resolveMaterialHandle(RunLease lease, String materialId) {
    ConversationStore store = conversations == null ? null : conversations.getIfAvailable();
    if (store == null) {
      return materialId;
    }
    String objectKey = lease.taskId() + ":" + materialId;
    return store
        .findReferenceHandle(
            lease.ownerId(), lease.conversationId(), WorkRefType.MATERIAL.getCode(), objectKey)
        .orElse(materialId);
  }

  private void authorize(RunLease lease, BooleanSupplier active) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    fence.fenced(lease, () -> true);
  }

  private static String description(TavilyOperation operation) {
    return switch (operation) {
      case SEARCH ->
          "搜索公开互联网，返回标题、原始 sourceUrl、精简摘要，以及可直接用于引用的会话短句柄 handle 与 citation（dontskb-material:<handle>）。";
      case EXTRACT ->
          "批量提取 1～3 个公开 HTTP(S) 网页正文（产出时 32 KiB 有界截断），全文冻结为会话材料并返回短句柄 handle 与 citation；超长时直接传该 handle 给 read_ref 按 nextOffset 续读。";
    };
  }

  private static Map<String, Object> schema(TavilyOperation operation) {
    Map<String, Object> properties = new LinkedHashMap<>();
    List<String> required;
    switch (operation) {
      case SEARCH -> {
        properties.put(QUERY, ToolSchemas.described(ToolSchemas.stringMax(400), "公开搜索关键词"));
        properties.put(
            "maxResults", ToolSchemas.described(ToolSchemas.integerRange(1, 5), "最多返回结果条数（1..5）"));
        properties.put(
            "timeRange",
            ToolSchemas.described(ToolSchemas.stringEnum(TavilyTimeRange.CODES), "可选时间范围过滤"));
        required = List.of(QUERY);
      }
      case EXTRACT -> {
        properties.put(
            URLS,
            ToolSchemas.described(
                ToolSchemas.arrayRange(ToolSchemas.string(), 1, 3), "1～3 个公开 HTTP(S) 网页链接"));
        required = List.of(URLS);
      }
      default -> throw new IllegalArgumentException("Unknown Tavily operation");
    }
    return ToolSchemas.object(properties, required);
  }
}
