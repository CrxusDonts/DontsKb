package com.donts.backend.agent.infrastructure.engine.completion.model;

/**
 * 当前任务真实原生结构读取的有界证据；不把读取动作升级为全文语义核验。
 *
 * @param documentId 已读取文章身份
 * @param revision 该次实际返回的修订
 * @param snapshotExcerpt 工具快照的JSON摘录，截断时不是完整JSON
 * @param truncated 摘录是否因复核预算截断
 * @param limitations 读取与本次语义复核的边界
 */
public record DocumentReadEvidence(
    String documentId,
    long revision,
    String snapshotExcerpt,
    boolean truncated,
    String limitations) {}
