package com.donts.backend.agent.application.execution.tool;

import com.donts.backend.agent.application.conversation.OpenReference;
import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.application.execution.dto.*;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 检索当前会话的对象，返回可直接传给 open_reference 的句柄。 */
@Component
@RequiredArgsConstructor
public class SearchReferencesToolHandler
    implements ToolHandler<
        SearchReferencesToolHandler.Input, List<SearchReferencesToolHandler.Match>> {
  /** 当前会话的可访问对象索引。 */
  private final OpenReference openReference;

  /** 检索数量及对象类型由服务定义。 */
  private static final ToolInputSchema<Input> SCHEMA =
      ToolInputSchema.object(
          Map.of(
              "query",
              ToolSchemas.string(),
              "refType",
              ToolSchemas.stringEnum(
                  Arrays.stream(WorkRefType.values()).map(WorkRefType::getCode).toList()),
              "limit",
              ToolSchemas.integerRange(1, OpenReference.MAX_SEARCH_LIMIT)),
          List.of(),
          args -> {
            String type = ToolInputSchema.text(args, "refType");
            return new Input(
                ToolInputSchema.text(args, "query"),
                type == null ? null : WorkRefType.fromCode(type),
                ToolInputSchema.integer(
                    args,
                    "limit",
                    OpenReference.DEFAULT_SEARCH_LIMIT,
                    1,
                    OpenReference.MAX_SEARCH_LIMIT));
          });

  @Override
  public String name() {
    return AgentToolNames.SEARCH_REFERENCES;
  }

  @Override
  public String description() {
    return "在本会话的引用中按标题关键词 query 或 refType 筛选。省略筛选可列举，limit 为条数，默认 10。将匹配项的 handle 传给 open_reference。";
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
  public ToolOutcome<List<Match>> invoke(Input input, ToolCall call) {
    List<VisibleWorkRef> refs =
        openReference.search(call.lease(), input.query(), input.refType(), input.limit());
    List<Match> matches =
        refs.stream()
            .map(
                ref ->
                    new Match(
                        ref.handle(),
                        ref.ref().type().getCode(),
                        ref.title(),
                        ref.versionLabel(),
                        ref.status()))
            .toList();
    return new ToolOutcome.Succeeded<>(
        matches,
        "匹配 " + matches.size() + " 个会话引用",
        refs.stream().map(VisibleWorkRef::ref).toList(),
        Map.of());
  }

  /** @param query 标题关键词
   * @param refType 引用类型
   * @param limit 返回条数 */
  public record Input(String query, WorkRefType refType, int limit) {}

  /** @param handle 可打开的会话句柄
   * @param refType 引用类型
   * @param title 标题
   * @param versionLabel 版本
   * @param status 当前状态 */
  public record Match(
      String handle, String refType, String title, String versionLabel, String status) {}
}
