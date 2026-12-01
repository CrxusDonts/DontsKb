package com.donts.backend.agent.application.execution.tool;

import com.donts.backend.agent.application.conversation.OpenReference;
import com.donts.backend.agent.application.conversation.dto.OpenReferenceResult;
import com.donts.backend.agent.application.execution.dto.*;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 按会话内句柄读取一页内容及其下一页位置。 */
@Component
@RequiredArgsConstructor
public class OpenReferenceToolHandler
    implements ToolHandler<OpenReferenceToolHandler.Input, OpenReferenceResult> {
  /** 当前会话引用索引与读取权限。 */
  private final OpenReference openReference;

  /** 已签发的会话句柄字段。 */
  private static final String HANDLE = "handle";

  /** 单页 UTF-16 单元上限。 */
  private static final int MAX_CHARS = MaterialContentReader.MAX_PAGE_CHARS;

  /** 对外声明和运行时共用同一参数边界。 */
  private static final ToolInputSchema<Input> SCHEMA =
      ToolInputSchema.object(
          Map.of(
              HANDLE,
              ToolSchemas.string(),
              "offset",
              ToolSchemas.integerRange(0, Integer.MAX_VALUE),
              "limit",
              ToolSchemas.integerRange(OpenReference.MIN_PAGE_CHARS, MAX_CHARS)),
          List.of(HANDLE),
          args ->
              new Input(
                  ToolInputSchema.text(args, HANDLE),
                  ToolInputSchema.integer(args, "offset", 0, 0, Integer.MAX_VALUE),
                  ToolInputSchema.integer(
                      args, "limit", MAX_CHARS, OpenReference.MIN_PAGE_CHARS, MAX_CHARS)));

  @Override
  public String name() {
    return AgentToolNames.OPEN_REFERENCE;
  }

  @Override
  public String description() {
    return "使用工作集或 search_references 返回的 handle 读取对象。offset、limit 以 UTF-16 单元计；hasMore 时用 nextOffset 续读。";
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
  public ToolOutcome<OpenReferenceResult> invoke(Input input, ToolCall call) {
    try {
      OpenReferenceResult result =
          openReference.open(call.lease(), input.handle(), input.offset(), input.limit());
      if ("unavailable".equals(result.status())) {
        return new ToolOutcome.Failed<>(
            ToolFailureCategory.NOT_FOUND,
            "reference_unavailable",
            result.diagnostic() == null ? "引用不可用。" : result.diagnostic(),
            false,
            "用 search_references 查找可用对象。");
      }
      return new ToolOutcome.Succeeded<>(
          result,
          "已打开 " + result.handle(),
          result.ref() == null ? List.of() : List.of(result.ref()),
          Map.of());
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.NOT_FOUND) {
        return new ToolOutcome.Failed<>(
            ToolFailureCategory.NOT_FOUND,
            "reference_not_found",
            "当前会话没有此句柄。",
            true,
            "用 search_references 获取当前会话可用的 handle。");
      }
      if (failure.getCode() == ErrorCode.INVALID_INPUT) {
        return new ToolOutcome.Failed<>(
            ToolFailureCategory.INVALID_ARGUMENTS,
            "invalid_reference_arguments",
            "句柄或分页位置无效。",
            true,
            "使用已返回的 handle 和 nextOffset，首次读取省略 offset。");
      }
      throw failure;
    }
  }

  /** @param handle 会话句柄
   * @param offset UTF-16 起始偏移
   * @param limit 本页字符上限 */
  public record Input(String handle, int offset, int limit) {}
}
