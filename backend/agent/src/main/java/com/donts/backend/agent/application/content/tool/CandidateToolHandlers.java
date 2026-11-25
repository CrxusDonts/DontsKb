package com.donts.backend.agent.application.content.tool;

import com.donts.backend.agent.application.content.tool.CandidateToolOperations.Invocation;
import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import java.util.Map;
import java.util.concurrent.CancellationException;
import java.util.function.Function;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** 注册文档候选工具及其执行权限。 */
@Configuration(proxyBeanMethods = false)
@RequiredArgsConstructor
public class CandidateToolHandlers {
  /** 执行候选操作或建立审批提案。 */
  private final CandidateToolOperations operations;

  @Bean
  public ToolHandler<?, ?> applyDocumentCandidate() {
    return new Handler(
        AgentToolNames.APPLY_DOCUMENT_CANDIDATE,
        "向用户展示审批卡片，请求确认精确候选。用户要求确认后保存时也必须调用；首次调用只暂停请求确认，不提前保存。用户批准恢复后 status=applied 和正式回执才表示已保存；不得重复派发。",
        ToolAccessMode.APPROVAL_REQUIRED,
        ignored -> CandidateToolProtocol.approvalSchema(),
        operations::apply);
  }

  @Bean
  public ToolHandler<?, ?> prepareDocumentCreate() {
    return new Handler(
        AgentToolNames.PREPARE_DOCUMENT_CREATE,
        "准备新文章，不保存；标题与格式必填，正文通过 body 或 markdownSandboxPath（仅 format=markdown 时，直接读取沙箱文件并支持 ![alt](dontskb-artifact:<ref>) 嵌入图表/图片/HTML）恰选其一。dontskb-material引用只用于聊天，不能写入文章正文。",
        ToolAccessMode.DRAFT_MUTATION,
        CandidateToolProtocol::createSchema,
        operations::create);
  }

  @Bean
  public ToolHandler<?, ?> prepareDocumentEdit() {
    return new Handler(
        AgentToolNames.PREPARE_DOCUMENT_EDIT,
        "基于已读修订准备结构化文档修改。",
        ToolAccessMode.DRAFT_MUTATION,
        CandidateToolProtocol::editSchema,
        operations::edit);
  }

  @Bean
  public ToolHandler<?, ?> reviseDocumentCandidate() {
    return new Handler(
        AgentToolNames.REVISE_DOCUMENT_CANDIDATE,
        "用完整替换输入修正精确候选，不更改目标。",
        ToolAccessMode.DRAFT_MUTATION,
        CandidateToolProtocol::reviseSchema,
        operations::revise);
  }

  @Bean
  public ToolHandler<?, ?> inspectDocumentCandidate() {
    return new Handler(
        AgentToolNames.INSPECT_DOCUMENT_CANDIDATE,
        "准备结果已含summary校验回执；回执省略正文或变化范围时直接view=native核对精确候选，不先重复读summary。",
        ToolAccessMode.READ_ONLY,
        ignored -> CandidateToolProtocol.inspectSchema(),
        operations::inspect);
  }

  @Bean
  public ToolHandler<?, ?> discardDocumentCandidate() {
    return new Handler(
        AgentToolNames.DISCARD_DOCUMENT_CANDIDATE,
        "显式放弃未提交的候选，保留历史与原因。",
        ToolAccessMode.DRAFT_MUTATION,
        ignored -> CandidateToolProtocol.discardSchema(),
        operations::discard);
  }

  /**
   * 候选工具的注册信息和应用操作。
   *
   * @param name 模型调用时使用的名称
   * @param description 告诉模型如何调用工具
   * @param accessMode 读写与审批权限
   * @param definition 按任务的沙箱授权生成模型参数定义
   * @param execute 执行应用操作
   */
  private record Handler(
      String name,
      String description,
      ToolAccessMode accessMode,
      Function<Boolean, Map<String, Object>> definition,
      Function<Invocation, ToolOutcome<Object>> execute)
      implements ToolHandler<Map<String, Object>, Object> {
    @Override
    public boolean concurrencySafe() {
      return false;
    }

    @Override
    public boolean unwrappedResult() {
      return true;
    }

    @Override
    public ToolInputSchema<Map<String, Object>> schema(boolean sandboxEnabled) {
      Map<String, Object> schema = definition.apply(sandboxEnabled);
      return new ToolInputSchema<>() {
        public Map<String, Object> jsonSchema() {
          return schema;
        }

        public Map<String, Object> decode(Map<String, Object> input) {
          return input;
        }
      };
    }

    @Override
    public ToolOutcome<Object> invoke(Map<String, Object> input, ToolCall call) {
      if (!call.isActive()) {
        throw new CancellationException();
      }
      return execute.apply(new Invocation(call, input));
    }
  }
}
