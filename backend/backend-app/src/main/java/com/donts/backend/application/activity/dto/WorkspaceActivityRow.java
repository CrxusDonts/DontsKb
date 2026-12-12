package com.donts.backend.application.activity.dto;

/** 当天活动分页查询的内部投影。空页仅返回总数，此时 kind、id 和 title 均为空。 */
public record WorkspaceActivityRow(String kind, String id, String title, long total) {}
