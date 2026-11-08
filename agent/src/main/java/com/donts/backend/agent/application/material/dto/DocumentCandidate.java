package com.donts.backend.agent.application.material.dto;

/**
 * 供任务选择的知识文档搜索候选。
 *
 * @param id      候选知识文档标识
 * @param title   供用户阅读的标题
 * @param snippet 搜索命中的文本片段，供选择材料时参考
 */
public record DocumentCandidate(String id, String title, String snippet) {}
