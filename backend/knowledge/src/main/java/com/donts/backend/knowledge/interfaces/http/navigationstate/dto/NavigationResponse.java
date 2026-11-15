package com.donts.backend.knowledge.interfaces.http.navigationstate.dto;

import java.util.List;

/**
 * 个人导航读取结果。
 *
 * @param favorites 全部活动收藏
 * @param recent    最近二十篇活动页面
 */
public record NavigationResponse(
    List<NavigationItemResponse> favorites, List<NavigationItemResponse> recent) {}
