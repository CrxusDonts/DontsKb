package com.donts.backend.agent.application.model.dto;

/**
 * 仅服务端解析的账号目录游标。
 * @param revision 固定的目录修订
 * @param afterProfileId 上一页最后一项
 */
public record ModelCatalogCursor(long revision, String afterProfileId) {}
