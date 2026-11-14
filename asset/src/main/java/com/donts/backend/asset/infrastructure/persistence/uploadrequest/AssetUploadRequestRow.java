package com.donts.backend.asset.infrastructure.persistence.uploadrequest;

import com.donts.backend.asset.domain.model.Asset;
import java.time.Instant;
import lombok.Builder;

/**
 * 上传目的地与待核实状态在同一SQL中预留。
 * @param asset 固定原始字节元数据
 * @param operationId 原操作
 * @param prepared 元数据JSON
 * @param managedKey 受控唯一目的地，普通附件为空
 * @param managedState 受控上传状态
 * @param temporaryArea 临时区域
 * @param temporaryDeadline 原始七天期限
 */
@Builder
public record AssetUploadRequestRow(
    Asset asset,
    String operationId,
    String prepared,
    String managedKey,
    String managedState,
    String temporaryArea,
    Instant temporaryDeadline) {}
