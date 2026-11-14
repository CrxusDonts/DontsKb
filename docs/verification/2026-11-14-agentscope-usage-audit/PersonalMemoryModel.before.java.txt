package com.donts.backend.agent.infrastructure.engine.memory;

import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.harness.agent.tool.MemoryGetTool;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import reactor.core.publisher.Flux;

/**
 * 每次模型请求重读已确认记忆，只为当前请求临时注入，不保存到 Agent 状态或检查点。
 */
@RequiredArgsConstructor
public class PersonalMemoryModel implements Model {
  /**
   * 模型提供方，接收本次请求临时合成的记忆上下文。
   */
  private final Model delegate;

  /**
   * 读取已确认的个人记忆。
   */
  private final PersonalMemoryStore memories;

  /**
   * 从执行租约传入的可信账号标识。
   */
  private final String owner;

  @Override
  public String getModelName() {
    return delegate.getModelName();
  }

  @Override
  public int getContextWindowSize() {
    return delegate.getContextWindowSize();
  }

  @Override
  public boolean supportsNativeStructuredOutput() {
    return delegate.supportsNativeStructuredOutput();
  }

  @Override
  public boolean supportsNativeStructuredOutputWithTools() {
    return delegate.supportsNativeStructuredOutputWithTools();
  }

  @Override
  public Flux<ChatResponse> stream(
      List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
    return Flux.defer(
        () -> {
          // 每次请求重新读取已确认记忆，撤销立即生效；临时消息从不写回框架检查点。
          try (PersonalMemoryWorkspace workspace = new PersonalMemoryWorkspace(memories, owner)) {
            MemoryGetTool memoryTool = new MemoryGetTool(workspace);
            RuntimeContext runtimeContext = RuntimeContext.builder().userId(owner).build();
            // 记忆大小在保存时校验；这里读取全部内容，避免截断多行记忆。
            String memory = memoryTool.memoryGet(runtimeContext, "MEMORY.md", 1, Integer.MAX_VALUE);
            if (memory.startsWith("Error:") || memory.isBlank()) {
              return delegate.stream(messages, tools, options);
            }
            ArrayList<Msg> ephemeral = new ArrayList<>(messages);
            Msg memoryMessage =
                Msg.builder()
                    .role(MsgRole.SYSTEM)
                    .textContent(AgentPrompt.PERSONAL_MEMORY.render(Map.of("memory", memory)))
                    .build();
            ephemeral.addFirst(memoryMessage);
            return delegate.stream(ephemeral, tools, options);
          }
        });
  }
}
