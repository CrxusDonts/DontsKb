package com.donts.backend.knowledge.domain.document.model;

/**
 * 同一创建操作的不可变确认，后续编辑和移动不能改变重试结果。
 *
 * @param requestHash 归一化输入的 SHA-256 十六进制摘要
 * @param document    首次提交成功时的完整文档快照
 */
public record CreationReceipt(String requestHash, Document document) {}
