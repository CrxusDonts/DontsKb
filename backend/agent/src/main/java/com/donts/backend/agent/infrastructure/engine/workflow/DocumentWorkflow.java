package com.donts.backend.agent.infrastructure.engine.workflow;

import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.DocumentCreateContent;
import com.donts.backend.agent.application.approval.dto.DocumentEditContent;
import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.approval.dto.ProposalContent;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.RunInput;
import java.util.function.BooleanSupplier;

/** 准备明确业务目标的无状态文档工作流提案载荷。 */
public interface DocumentWorkflow {
  /** 返回当前实现支持的文档工作流类型编码。 */
  String type();

  /**
   * 基于不可变运行输入与冻结工作流源准备待发布或自动应用的文档提案内容。
   *
   * @param input 本次运行不可变输入（含租约、目标与执行策略）
   * @param source 冻结的文档工作流源
   * @param active 取消与租约活跃状态检查回调
   * @return 校验通过的工作流提案草稿
   */
  WorkflowDraft prepare(RunInput input, DocumentWorkflowSource source, BooleanSupplier active);

  /**
   * 可持久化至工作流检查点的强类型提案草稿（新建或定点编辑二选一）。
   *
   * @param proposalId 稳定提案标识
   * @param targetId 目标资源标识（新建时为 operationId，编辑时为 documentId）
   * @param create 新建文档提案内容（新建工作流非空）
   * @param edit 编辑文档提案内容（编辑工作流非空）
   */
  record WorkflowDraft(
      String proposalId, String targetId, CreateProposalContent create, EditProposalContent edit) {
    static WorkflowDraft forCreate(String proposalId, CreateProposalContent create) {
      return new WorkflowDraft(proposalId, create.operationId(), create, null);
    }

    static WorkflowDraft forEdit(String proposalId, String documentId, EditProposalContent edit) {
      return new WorkflowDraft(proposalId, documentId, null, edit);
    }

    ProposalContent toProposalContent() {
      if (create != null) {
        return new DocumentCreateContent(create);
      }
      if (edit != null) {
        return new DocumentEditContent(targetId, edit);
      }
      throw new IllegalStateException("WorkflowDraft has neither create nor edit payload");
    }
  }
}
