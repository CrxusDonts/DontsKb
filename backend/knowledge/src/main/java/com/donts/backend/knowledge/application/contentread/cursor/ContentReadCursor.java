package com.donts.backend.knowledge.application.contentread.cursor;

import com.donts.backend.knowledge.application.contentread.model.ContentReadView;

/**
 * 不承载凭据的版本化定位信息；仅在本应用内编码，不作为外部可编辑协议。
 *
 * @param version    游标编码版本，当前为1
 * @param documentId 绑定的活动文档标识
 * @param revision   绑定的正文修订
 * @param view       绑定的稳定视图编码
 * @param blockId    绑定的子树标识，null表示整篇
 * @param limit      绑定的每页UTF-16预算
 * @param offset     本页起点的UTF-16偏移，首次读取为0，续读必须为正数
 */
public record ContentReadCursor(
    int version,
    String documentId,
    long revision,
    ContentReadView view,
    String blockId,
    int limit,
    int offset) {}
