package com.donts.backend.agent.application.material.dto;

import com.donts.backend.agent.domain.task.model.MaterialRef;

/**
 * 同会话内已有阅读证据的冻结材料定位摘要，用于在按短句柄展开引用时跨任务复用既有材料行而避免重复冻结。
 *
 * @param ref 指向既有冻结材料的强类型材料引用（含来源任务、材料标识与摘要）
 * @param revision 冻结时的来源修订号
 * @param readCharacters 该材料行已记录的连续已读 UTF-16 字符数
 */
public record ConversationReadMaterial(MaterialRef ref, long revision, int readCharacters) {}
