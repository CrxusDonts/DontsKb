package com.donts.backend.application.activity.dto;

/** 当天仍可打开的工作区对象，仅含导航所需的标题和标识。 */
public record WorkspaceActivityItem(String kind, String id, String title) {}
