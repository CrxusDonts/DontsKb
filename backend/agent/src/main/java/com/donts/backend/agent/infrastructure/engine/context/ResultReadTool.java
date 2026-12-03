package com.donts.backend.agent.infrastructure.engine.context;

import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.material.ExecutionResults;
import com.donts.backend.agent.application.material.dto.ExecutionResultPage;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.tool.*;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/** 只读恢复已经持久化的原始工具结果。 */
@Component
@RequiredArgsConstructor
public class ResultReadTool {
  /** 结果引用字段。 */
  private static final String RESULT_REF = "resultRef";

  /** 读取状态字段。 */
  private static final String STATUS = "status";

  /** 工具契约名，必须在任务受理快照中显式存在。 */
  public static final String NAME = AgentToolNames.READ_EXECUTION_RESULT;

  /** 不可变执行结果服务。 */
  private final ExecutionResults results;

  /** 阻塞存储读写的有界调度器。 */
  private final Scheduler agentBlockingScheduler;

  /** 为当前租约构造只读分页工具。 */
  public Toolkit toolkit(RunLease lease) {
    Toolkit toolkit = new Toolkit();
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(NAME)
            .description(
                "需要执行结果原文时，用 resultRef 读取。按返回的 nextOffset（UTF-8 字节）续页，每页最多 16384 字节。过期或不可用时不能作为已读证据；只在仍有授权且确有需要时重查原只读操作。")
            .readOnly(true)
            .concurrencySafe(false)
            .inputSchema(
                ToolSchemas.object(
                    Map.of(
                        RESULT_REF,
                        ToolSchemas.string(),
                        "offset",
                        ToolSchemas.integerMin(0),
                        "limitBytes",
                        ToolSchemas.integerRange(1, 16384)),
                    List.of(RESULT_REF)));
    toolkit.registerTool(
        new ToolBase(definition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            return Mono.fromCallable(
                    () -> {
                      Object body;
                      try {
                        Map<String, Object> input = param.getInput();
                        if (!(input.get(RESULT_REF) instanceof String ref)) {
                          throw new IllegalArgumentException();
                        }
                        UUID.fromString(ref);
                        int offset = integer(input.getOrDefault("offset", 0), 0, Integer.MAX_VALUE);
                        int limit = integer(input.getOrDefault("limitBytes", 16384), 1, 16384);
                        ExecutionResultPage page = results.read(lease, ref, offset, limit);
                        body =
                            Map.of(
                                STATUS,
                                "ok",
                                RESULT_REF,
                                ref,
                                "content",
                                page.content(),
                                "nextOffset",
                                page.nextOffset(),
                                "complete",
                                page.complete(),
                                "totalBytes",
                                page.totalBytes());
                      } catch (IllegalArgumentException invalid) {
                        body = Map.of(STATUS, "invalid_argument");
                      } catch (BusinessException failure) {
                        if (failure.getCode() == ErrorCode.AGENT_RESULT_EXPIRED) {
                          body = Map.of(STATUS, "expired");
                        } else if (failure.getCode() == ErrorCode.NOT_FOUND) {
                          body = Map.of(STATUS, "unavailable");
                        } else {
                          throw failure;
                        }
                      }
                      return ToolResultBlock.text(JsonUtils.toJson(body))
                          .withIdAndName(param.getToolUseBlock().getId(), NAME);
                    })
                .subscribeOn(agentBlockingScheduler);
          }
        });
    return toolkit;
  }

  private int integer(Object value, int minimum, int maximum) {
    if (!(value instanceof Number number)
        || number.doubleValue() != number.intValue()
        || number.intValue() < minimum
        || number.intValue() > maximum) {
      throw new IllegalArgumentException();
    }
    return number.intValue();
  }
}
