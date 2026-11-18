package com.donts.backend.agent.application.task.dto;

import com.donts.backend.agent.application.material.dto.MaterialContent;

/**
 * 同一次读取得到的目标元数据和材料。
 *
 * @param source 已核对归属和版本的目标和来源
 * @param material 同一版本的冻结材料
 */
public record DocumentWorkflowAdmission(DocumentWorkflowSource source, MaterialContent material) {}
