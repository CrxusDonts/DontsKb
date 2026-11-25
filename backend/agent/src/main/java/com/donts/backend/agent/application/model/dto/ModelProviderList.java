package com.donts.backend.agent.application.model.dto;

import java.util.List;

/**
 * 服务商列表。
 * @param revision 目录修订
 * @param items 服务商列表
 */
public record ModelProviderList(long revision, List<ModelProviderView> items) {}
