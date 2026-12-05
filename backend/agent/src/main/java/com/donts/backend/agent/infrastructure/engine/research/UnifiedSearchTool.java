package com.donts.backend.agent.infrastructure.engine.research;

import com.donts.backend.agent.application.conversation.OpenReference;
import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolFailureCategory;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.capture.api.CaptureSearchApi;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import com.google.common.base.Utf8;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import lombok.Builder;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

/** 统一只读检索工具（{@code search}）：按范围检索本人知识文档、收集卡片与会话工作集引用，输出紧凑候选并附来源链接。 */
@Component
@RequiredArgsConstructor
public class UnifiedSearchTool
    implements ToolHandler<UnifiedSearchTool.Input, List<UnifiedSearchTool.Candidate>> {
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
              ToolSchemas.described(
                  ToolSchemas.stringRange(1, MAX_QUERY_CODE_POINTS),
                  "检索关键词（scope=references 时可省略以列举最近工作对象）"),
              FIELD_SCOPE,
              ToolSchemas.described(
                  ToolSchemas.stringEnum(
                      List.of(SCOPE_ALL, SCOPE_KNOWLEDGE, SCOPE_CAPTURES, SCOPE_REFERENCES)),
                  "检索范围：all（默认，同时检索知识/收集/引用）、knowledge、captures 或 references"),
              FIELD_REF_TYPE,
              ToolSchemas.described(
                  ToolSchemas.stringEnum(
                      Arrays.stream(WorkRefType.values()).map(WorkRefType::getCode).toList()),
                  "仅在检索会话引用时按类型过滤（material/document/capture/output/proposal/task）"),
              FIELD_LIMIT,
              ToolSchemas.described(
                  ToolSchemas.integerRange(1, MAX_LIMIT), "最多返回候选条数（1..20，默认 10）")),
          List.of(),
          UnifiedSearchTool::decodeInput);

  /** 知识库公开搜索入口。 */
  private final KnowledgeSearchApi knowledgeSearch;

  /** 收集卡片公开搜索入口。 */
  private final ObjectProvider<CaptureSearchApi> captureSearch;

  /** 会话工作集与历史引用索引服务。 */
  private final OpenReference openReference;

  @Override
  public String name() {
    return AgentToolNames.SEARCH;
  }

  @Override
  public String description() {
    return "统一检索本人知识库文章、收集卡片与本会话工作集引用，返回含 id/handle、kind、title、sourceUrl 与 snippet 的紧凑候选列表；读取全文请继续调用 read_doc 或 read_ref。";
  }

  @Override
  public ToolInputSchema<Input> schema(boolean sandboxEnabled) {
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
  public ToolOutcome<List<Candidate>> invoke(Input input, ToolCall call) {
    String query = StringUtils.stripToNull(input.query());
    String scope = input.scope();
    if (!SCOPE_REFERENCES.equals(scope) && query == null) {
      return new ToolOutcome.Failed<>(
          ToolFailureCategory.INVALID_ARGUMENTS,
          "missing_query",
          "scope=" + scope + " 时必须提供非空 query。",
          true,
          "传入关键词 query，或将 scope 设为 references 以列举本会话引用。");
    }
    int limit = input.limit();
    List<Candidate> collected = new ArrayList<>(limit);
    List<WorkRef> refs = new ArrayList<>();

    if (SCOPE_ALL.equals(scope) || SCOPE_KNOWLEDGE.equals(scope)) {
      appendKnowledgeHits(call.lease().ownerId(), query, limit, collected);
    }
    if (SCOPE_ALL.equals(scope) || SCOPE_CAPTURES.equals(scope)) {
      appendCaptureHits(call.lease().ownerId(), query, limit, collected);
    }
    if (SCOPE_ALL.equals(scope) || SCOPE_REFERENCES.equals(scope)) {
      appendReferenceHits(call, query, input.refType(), limit, collected, refs);
    }

    List<Candidate> bounded = boundCandidates(collected, limit);
    return new ToolOutcome.Succeeded<>(
        bounded, "命中 " + bounded.size() + " 条候选（scope=" + scope + "）", List.copyOf(refs), Map.of());
  }

  private void appendKnowledgeHits(
      String ownerId, String query, int limit, List<Candidate> target) {
    if (knowledgeSearch == null || query == null) {
      return;
    }
    KnowledgeSearchApi.Query apiQuery =
        KnowledgeSearchApi.Query.builder().q(query).limit(limit).build();
    for (KnowledgeSearchApi.SearchHit hit : knowledgeSearch.search(ownerId, apiQuery)) {
      Candidate candidate =
          Candidate.builder()
              .id(hit.documentId())
              .kind("document")
              .title(hit.title())
              .snippet(compactSnippet(hit.snippet()))
              .build();
      target.add(candidate);
    }
  }

  private void appendCaptureHits(String ownerId, String query, int limit, List<Candidate> target) {
    CaptureSearchApi api = captureSearch == null ? null : captureSearch.getIfAvailable();
    if (api == null || query == null) {
      return;
    }
    for (CaptureSearchApi.SearchHit hit : api.search(ownerId, query, null, null, limit)) {
      Candidate candidate =
          Candidate.builder()
              .id(hit.captureId())
              .kind("capture")
              .title(hit.title())
              .sourceUrl(StringUtils.stripToNull(hit.sourceUrl()))
              .snippet(compactSnippet(hit.snippet()))
              .build();
      target.add(candidate);
    }
  }

  private void appendReferenceHits(
      ToolCall call,
      String query,
      WorkRefType refType,
      int limit,
      List<Candidate> target,
      List<WorkRef> refs) {
    if (openReference == null) {
      return;
    }
    for (VisibleWorkRef ref : openReference.search(call.lease(), query, refType, limit)) {
      refs.add(ref.ref());
      Candidate candidate =
          Candidate.builder()
              .handle(ref.handle())
              .kind("reference:" + ref.ref().type().getCode())
              .title(ref.title())
              .sourceUrl(ref.sourceUrl())
              .versionLabel(ref.versionLabel())
              .status(ref.status())
              .build();
      target.add(candidate);
    }
  }

  private static List<Candidate> boundCandidates(List<Candidate> all, int limit) {
    List<Candidate> result = new ArrayList<>(Math.min(all.size(), limit));
    for (Candidate item : all) {
      if (result.size() >= limit) {
        break;
      }
      result.add(item);
      if (Utf8.encodedLength(JsonUtils.toJson(result)) > BoundedToolOutput.MAX_READ_BYTES) {
        result.removeLast();
        break;
      }
    }
    return List.copyOf(result);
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
    if (query != null && query.codePointCount(0, query.length()) > MAX_QUERY_CODE_POINTS) {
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
   * @param query 检索关键词，scope=references 时可为空
   * @param scope 检索范围（all/knowledge/captures/references）
   * @param refType 可选会话引用类型过滤
   * @param limit 返回上限（1..20）
   */
  public record Input(String query, String scope, WorkRefType refType, int limit) {}

  /**
   * 紧凑统一搜索候选条目。
   *
   * @param id 文档或收集卡片 ID（纯会话引用可为空）
   * @param handle 会话工作集短句柄（供 read_ref 读取，非引用候选可为空）
   * @param kind 候选类别（document / capture / reference:*）
   * @param title 可读标题
   * @param sourceUrl 来源公开 URL（若有）
   * @param snippet 简短命中摘要（若有）
   * @param versionLabel 可读版本标签（若有）
   * @param status 当前状态（若有）
   */
  @Builder
  public record Candidate(
      String id,
      String handle,
      String kind,
      String title,
      String sourceUrl,
      String snippet,
      String versionLabel,
      String status) {}
}
