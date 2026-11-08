package com.donts.backend.knowledge.application.importexport.dto;

import com.donts.backend.knowledge.domain.importexport.model.ImportOperation;

/**
 * 导入上传前的事务预留结果，区分首次操作与已有成功收据的重放。
 *
 * @param fresh     只有本次成功预留才允许上传
 * @param operation 原始操作状态或已完成收据
 */
public record ImportReservation(boolean fresh, ImportOperation operation) {}
