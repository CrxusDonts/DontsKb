package com.donts.backend.agent.infrastructure.engine.workflow;

import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel;
import com.donts.backend.agent.infrastructure.engine.model.StructuredModelOutput;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import io.agentscope.core.message.Msg;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.ToolChoice;
import io.agentscope.core.model.ToolSchema;
import java.util.List;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** Reads a complete shaped model response without dispatching a model-supplied action. */
@Component
@RequiredArgsConstructor
public class WorkflowModel {
  /** 派发时取用户最新确认的模型。 */
  private final TaskModelSelections selections;

  /** 按固定配置构造模型。 */
  private final AgentModelFactory models;

  /** 限制同时进行的模型请求。 */
  private final AgentModelGate gate;

  /** Langfuse OTel 追踪门面。 */
  private final AgentTracer tracer;

  public <T> T generate(
      RunLease lease,
      List<Msg> messages,
      ToolSchema schema,
      Class<T> resultType,
      BooleanSupplier active) {
    SelectedTaskModel model = new SelectedTaskModel(selections, models, lease);
    model.setModelGate(gate);
    model.setTracer(tracer);
    GenerateOptions options =
        GenerateOptions.builder().toolChoice(new ToolChoice.Specific(schema.getName())).build();
    StructuredModelOutput output =
        model.stream(messages, List.of(schema), options)
            .reduce(
                new StructuredModelOutput(
                    schema.getName(),
                    () -> new WorkflowBlocked(TaskBlockerCode.MODEL_OUTPUT_INCOMPLETE.getCode())),
                (result, response) -> {
                  if (!active.getAsBoolean()) {
                    throw new CancellationException();
                  }
                  result.accept(response);
                  return result;
                })
            .block();
    return output.value(resultType);
  }
}
