package com.donts.backend.knowledge.interfaces.http.navigationstate.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * 收藏更新输入。
 *
 * @param favorite 必填布尔值，true 收藏、false 取消；不接受 null
 */
public record FavoriteRequest(
    @JsonProperty(value = "favorite", required = true) boolean favorite) {}
