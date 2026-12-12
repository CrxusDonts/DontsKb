package com.donts.backend.agent.infrastructure.engine.research;

import com.donts.backend.agent.application.conversation.OpenReference;
import com.donts.backend.agent.application.conversation.dto.SearchCandidate;
import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.application.conversation.port.SearchHandleIndex;
import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.capture.api.CaptureSearchApi;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import com.google.common.base.Utf8;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

/** 统一只读检索工具（{@code search}）：按范围检索本人知识文档、收集卡片与会话工作集引用，输出紧凑候选并附来源链接。 */
@Component
@RequiredArgsConstructor
public class UnifiedSearchTool
    implements ToolHandler<UnifiedSearchTool.Input, List<SearchCandidate>> {
  /** 参数名：搜索关键词。 */
  private static final String FIELD_QUERY = "query";

  /** 参数名：检索范围。 */
  private static final String FIELD_SCOPE = "scope";

  /** 参数名：引用类型过滤。 */
  private static final String FIELD_REF_TYPE = "refType";

  /** 参数名：返回条数上限。 */
  private static final String FIELD_LIMIT = "limit";

  /** 范围：全部来源。 */
  private static final String SCOPE_ALL = "all";

  /** 范围：仅知识库文章。 */
  private static final String SCOPE_KNOWLEDGE = "knowledge";

  /** 范围：仅收集卡片。 */
  private static final String SCOPE_CAPTURES = "captures";

  /** 范围：仅会话工作集引用。 */
  private static final String SCOPE_REFERENCES = "references";

  /** 查询词最大码点数。 */
  private static final int MAX_QUERY_CODE_POINTS = 200;

  /** 默认返回条数。 */
  private static final int DEFAULT_LIMIT = 10;

  /** 最大返回条数。 */
  private static final int MAX_LIMIT = 20;

  /** 紧凑摘要最大字符数。 */
  private static final int MAX_SNIPPET_CHARS = 180;

  /** 统一入参模式定义。 */
  private static final ToolInputSchema<Input> SCHEMA =
      ToolInputSchema.object(
          Map.of(
              FIELD_QUERY,
              ToolSchemas.stringRange(1, MAX_QUERY_CODE_POINTS),
              FIELD_SCOPE,
              ToolSchemas.described(
                  ToolSchemas.stringEnum(
                      List.of(SCOPE_ALL, SCOPE_KNOWLEDGE, SCOPE_CAPTURES, SCOPE_REFERENCES)),
                  "默认 all"),
              FIELD_REF_TYPE,
              ToolSchemas.described(
                  ToolSchemas.stringEnum(
                      Arrays.stream(WorkRefType.values()).map(WorkRefType::getCode).toList()),
                  "只过滤会话引用"),
              FIELD_LIMIT,
              ToolSchemas.described(ToolSchemas.integerRange(1, MAX_LIMIT), "默认 10")),
          List.of(FIELD_QUERY),
          UnifiedSearchTool::decodeInput);

  /** 知识库公开搜索入口。 */
  private final KnowledgeSearchApi knowledgeSearch;

  /** 收集卡片公开搜索入口。 */
  private final ObjectProvider<CaptureSearchApi> captureSearch;

  /** 会话工作集与历史引用索引服务。 */
  private final OpenReference openReference;

  /** 为实际返回的文档、卡片命中登记定位信息。 */
  private final SearchHandleIndex handles;

  @Override
  public String name() {
    return AgentToolNames.SEARCH;
  }

  @Override
  public String description() {
    return "本地内容统一检索。默认同时搜索知识库文章、收集卡片和本会话引用。按相关性选择来源，无需逐条打开。用 read_doc(documentId=d1) 读文章，read_ref(handle=c1) 读卡片。";
  }

  @Override
  public ToolInputSchema<Input> inputSchema(boolean readOnly) {
    return SCHEMA;
  }

  @Override
  public ToolAccessMode accessMode() {
    return ToolAccessMode.READ_ONLY;
  }

  @Override
  public boolean concurrencySafe() {
    return true;
  }

  @Override
  public ToolOutcome<List<SearchCandidate>> invoke(Input input, ToolCall call) {
    String query = input.query();
    String scope = input.scope();
    int limit = input.limit();
    List<Hit> collected = new ArrayList<>(limit);

    if (SCOPE_ALL.equals(scope) || SCOPE_KNOWLEDGE.equals(scope)) {
      appendKnowledgeHits(call.lease().ownerId(), query, limit, collected);
    }
    if (SCOPE_ALL.equals(scope) || SCOPE_CAPTURES.equals(scope)) {
      appendCaptureHits(call.lease().ownerId(), query, limit, collected);
    }
    if (SCOPE_ALL.equals(scope) || SCOPE_REFERENCES.equals(scope)) {
      appendReferenceHits(call, query, input.refType(), limit, collected);
    }

    List<Hit> bounded = boundCandidates(collected, limit);
    Map<WorkRef, String> titles = new LinkedHashMap<>();
    List<WorkRef> visible = new ArrayList<>();
    for (Hit hit : bounded) {
      if (hit.candidate().handle() == null) {
        titles.put(hit.ref(), hit.candidate().title());
      } else {
        visible.add(hit.ref());
      }
    }
    Map<WorkRef, String> issued =
        titles.isEmpty() ? Map.of() : handles.register(call.lease(), titles);
    List<SearchCandidate> results =
        bounded.stream()
            .map(
                hit ->
                    hit.candidate().handle() != null
                        ? hit.candidate()
                        : hit.candidate().toBuilder().handle(issued.get(hit.ref())).build())
            .toList();
    return new ToolOutcome.Succeeded<>(
        results,
        "命中 " + results.size() + " 条候选（scope=" + scope + "）",
        List.copyOf(visible),
        Map.of());
  }

  private void appendKnowledgeHits(String ownerId, String query, int limit, List<Hit> target) {
    if (knowledgeSearch == null) {
      return;
    }
    KnowledgeSearchApi.Query apiQuery =
        KnowledgeSearchApi.Query.builder().q(query).limit(limit).build();
    for (KnowledgeSearchApi.SearchHit hit : knowledgeSearch.search(ownerId, apiQuery)) {
      SearchCandidate candidate =
          SearchCandidate.builder()
              .kind("document")
              .title(hit.title())
              .snippet(compactSnippet(hit.snippet()))
              .build();
      target.add(new Hit(candidate, new DocumentRef(hit.documentId(), hit.revision())));
    }
  }

  private void appendCaptureHits(String ownerId, String query, int limit, List<Hit> target) {
    CaptureSearchApi api = captureSearch == null ? null : captureSearch.getIfAvailable();
    if (api == null) {
      return;
    }
    for (CaptureSearchApi.SearchHit hit : api.search(ownerId, query, null, null, limit)) {
      SearchCandidate candidate =
          SearchCandidate.builder()
              .kind("capture")
              .title(hit.title())
              .sourceUrl(StringUtils.stripToNull(hit.sourceUrl()))
              .snippet(compactSnippet(hit.snippet()))
              .build();
      target.add(new Hit(candidate, new CaptureRef(hit.captureId(), hit.revision())));
    }
  }

  private void appendReferenceHits(
      ToolCall call, String query, WorkRefType refType, int limit, List<Hit> target) {
    if (openReference == null) {
      return;
    }
    for (VisibleWorkRef ref : openReference.search(call.lease(), query, refType, limit)) {
      target.add(new Hit(SearchCandidate.fromReference(ref), ref.ref()));
    }
  }

  /** 资源标识仅用于服务端定位，工具输出只公开句柄。
   * @param candidate 模型可见的候选
   * @param ref 服务端定位信息
   */
  private record Hit(SearchCandidate candidate, WorkRef ref) {}

  private static List<Hit> boundCandidates(List<Hit> all, int limit) {
    List<Hit> result = new ArrayList<>(limit);
    int bytes = 2;
    Set<WorkRef> seen = new HashSet<>();
    for (Hit hit : all) {
      if (!seen.add(hit.ref())) {
        continue;
      }
      SearchCandidate candidate = hit.candidate();
      // 分配前按单字母前缀和最大整型序号预留空间，避免为未返回的结果分配句柄。
      if (candidate.handle() == null) {
        candidate = candidate.toBuilder().handle("d" + Integer.MAX_VALUE).build();
      }
      bytes += Utf8.encodedLength(JsonUtils.toJson(candidate)) + 1;
      if (bytes > BoundedToolOutput.MAX_READ_BYTES) {
        break;
      }
      result.add(hit);
      if (result.size() == limit) {
        break;
      }
    }
    return result;
  }

  private static String compactSnippet(String raw) {
    String normalized = StringUtils.normalizeSpace(raw);
    if (StringUtils.isEmpty(normalized)) {
      return null;
    }
    if (normalized.length() <= MAX_SNIPPET_CHARS) {
      return normalized;
    }
    int end = MAX_SNIPPET_CHARS;
    if (Character.isHighSurrogate(normalized.charAt(end - 1))) {
      end--;
    }
    return normalized.substring(0, end);
  }

  private static Input decodeInput(Map<String, Object> args) {
    String query = ToolInputSchema.text(args, FIELD_QUERY);
    if (query.codePointCount(0, query.length()) > MAX_QUERY_CODE_POINTS) {
      throw new IllegalArgumentException("query 长度超过 200 字符上限");
    }
    String rawScope = ToolInputSchema.text(args, FIELD_SCOPE);
    String scope = StringUtils.defaultIfBlank(rawScope, SCOPE_ALL);
    if (!List.of(SCOPE_ALL, SCOPE_KNOWLEDGE, SCOPE_CAPTURES, SCOPE_REFERENCES).contains(scope)) {
      throw new IllegalArgumentException("scope 仅支持 all/knowledge/captures/references");
    }
    String rawRefType = ToolInputSchema.text(args, FIELD_REF_TYPE);
    WorkRefType refType = rawRefType == null ? null : WorkRefType.fromCode(rawRefType);
    int limit = ToolInputSchema.integer(args, FIELD_LIMIT, DEFAULT_LIMIT, 1, MAX_LIMIT);
    return new Input(query, scope, refType, limit);
  }

  /**
   * 统一检索入参。
   *
   * @param query 必填的非空检索关键词
   * @param scope 检索范围（all/knowledge/captures/references）
   * @param refType 可选会话引用类型过滤
   * @param limit 返回上限（1..20）
   */
  public record Input(String query, String scope, WorkRefType refType, int limit) {}
}
