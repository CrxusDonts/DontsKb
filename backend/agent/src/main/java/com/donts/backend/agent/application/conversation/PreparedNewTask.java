package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.domain.task.model.OutputRef;
import java.util.List;

/**
 * 事务外准备完成的新建任务输入包。
 *
 * @param effectiveGoal 合并来源版本信息后的有效任务目标
 * @param materials 冻结完成的初始材料列表
 * @param workflowSource 显式工作流源
 * @param sourceRef 核验后的来源对象引用摘要
 * @param referencesToIndex 事务内一并登记到会话引用索引的摘要列表
 * @param executionInputs 已验证的工作区输入附件
 * @param inputOutputs 本轮选中的精确产物版本
 */
record PreparedNewTask(
    String effectiveGoal,
    List<MaterialContent> materials,
    DocumentWorkflowSource workflowSource,
    WorkRefSummary sourceRef,
    List<WorkRefSummary> referencesToIndex,
    ExecutionInputs executionInputs,
    List<OutputRef> inputOutputs) {}
