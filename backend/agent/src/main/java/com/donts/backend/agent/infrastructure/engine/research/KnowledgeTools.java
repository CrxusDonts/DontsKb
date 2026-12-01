package com.donts.backend.agent.infrastructure.engine.research;

import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.tool.AgentTool;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

@Component
@RequiredArgsConstructor
public class KnowledgeTools {
  /**
   * 本人知识搜索工具名。
   */
  public static final String SEARCH = AgentToolNames.SEARCH_KNOWLEDGE;

  /**
   * 冻结文章读取工具名。
   */
  public static final String READ = AgentToolNames.READ_DOCUMENT;

  /**
   * 知识搜索查询词字段名。
   */
  private static final String QUERY = "q";

  /**
   * 知识文章标识字段名。
   */
  private static final String DOCUMENT_ID = "documentId";

  /**
   * 材料分页起始偏移字段名，单位为字符。
   */
  private static final String OFFSET = "offset";

  /**
   * 知识模块公开搜索API，仅查询可信owner范围。
   */
  private final KnowledgeSearchApi search;

  /**
   * 任务材料服务，负责冻结读取证据与有界内容。
   */
  private final KnowledgeMaterials materials;

  /**
   * 隔离阻塞模型与工具调用的有界调度器。
   */
  private final Scheduler agentBlockingScheduler;

  private static String text(Map<String, Object> input, String key) {
    if (!(input.get(key) instanceof String value) || value.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ((String) input.get(key)).strip();
  }

  public Toolkit toolkit(RunLease lease) {
    Toolkit toolkit = new Toolkit();
    toolkit.registerTool(
        tool(
            SEARCH,
            "搜索本人活动知识文章，返回候选摘要；需要事实时继续读取原文。",
            Map.of(QUERY, ToolSchemas.stringRange(1, 200)),
            List.of(QUERY),
            input -> {
              String q = text(input, QUERY);
              if (q.codePointCount(0, q.length()) > 200) {
                throw new BusinessException(ErrorCode.INVALID_INPUT);
              }
              KnowledgeSearchApi.Query query =
                  KnowledgeSearchApi.Query.builder()
                      .q(q)
                      .tag(null)
                      .rootDocumentId(null)
                      .updatedAfter(null)
                      .after(null)
                      .limit(10)
                      .build();
              return search.search(lease.ownerId(), query);
            }));
    toolkit.registerTool(
        tool(
            READ,
            "冻结本人文章的当前修订，读取材料分页；再次读取相同文章始终使用同一版本。首次省略 offset，有下一页时传回 nextOffset（UTF-16 单元）。",
            Map.of(
                DOCUMENT_ID,
                ToolSchemas.string(),
                OFFSET,
                ToolSchemas.integerRange(0, Integer.MAX_VALUE)),
            List.of(DOCUMENT_ID),
            input -> {
              String id = text(input, DOCUMENT_ID);
              try {
                UUID.fromString(id);
              } catch (RuntimeException e) {
                throw new BusinessException(ErrorCode.INVALID_INPUT);
              }
              int offset = ToolInputSchema.integer(input, OFFSET, 0, 0, Integer.MAX_VALUE);
              return materials.read(lease, id, offset);
            }));
    return toolkit;
  }

  private AgentTool tool(
      String name,
      String desc,
      Map<String, Object> properties,
      List<String> required,
      Function<Map<String, Object>, Object> action) {
    ToolInputSchema<Map<String, Object>> schema =
        ToolInputSchema.object(properties, required, Function.identity());
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(name)
            .description(desc)
            .readOnly(true)
            .concurrencySafe(SEARCH.equals(name))
            .inputSchema(schema.jsonSchema());
    return new ToolBase(definition) {
      @Override
      public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
        return Mono.fromCallable(
                () -> {
                  try {
                    Object result = action.apply(schema.decode(param.getInput()));
                    String resultJson = JsonUtils.toJson(result);
                    return ToolResultBlock.text(resultJson)
                        .withIdAndName(param.getToolUseBlock().getId(), name);
                  } catch (IllegalArgumentException invalid) {
                    return ToolResultBlock.error("invalid_tool_arguments: " + invalid.getMessage())
                        .withIdAndName(param.getToolUseBlock().getId(), name);
                  } catch (BusinessException error) {
                    return ToolResultBlock.error(error.getCode().getCode())
                        .withIdAndName(param.getToolUseBlock().getId(), name);
                  }
                })
            .subscribeOn(agentBlockingScheduler);
      }
    };
  }
}
