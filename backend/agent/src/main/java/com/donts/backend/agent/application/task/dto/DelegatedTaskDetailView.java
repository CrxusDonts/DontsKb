package com.donts.backend.agent.application.task.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import java.util.List;
import lombok.Builder;

/**
 * 按需拉取的派生子任务完整详情，与公开 OpenAPI {@code AgentDelegatedTaskDetail} 对齐。
 *
 * @param task 子任务轻量摘要视图
 * @param context 父任务传入的原始背景材料，未提供时为空
 * @param fullOutput 子任务完整产出正文（超过 4000 字时优先回读完整结果，上限 64KiB），未产出时为空
 * @param outputTruncated 完整产出是否超过 64KiB 或受限于回读边界而发生截断
 * @param fullResultRef 超长结果在 ExecutionResults 中的只读引用 ID，未溢出时为空
 * @param errorDiagnostic 脱敏后的技术诊断行，供失败态折叠区域查看，正常时为空
 * @param steps 大于 afterStep 的增量轨迹步骤列表，按 stepNo 升序排列
 * @param materials 子任务各步骤关联的冻结材料列表，按首次读取顺序去重排列
 */
@Builder
@JsonInclude(Include.ALWAYS)
public record DelegatedTaskDetailView(
    DelegatedTaskView task,
    String context,
    String fullOutput,
    boolean outputTruncated,
    String fullResultRef,
    String errorDiagnostic,
    List<DelegatedTaskStepView> steps,
    List<DelegatedTaskMaterialView> materials) {
  public DelegatedTaskDetailView {
    steps = steps == null ? List.of() : List.copyOf(steps);
    materials = materials == null ? List.of() : List.copyOf(materials);
  }
}
