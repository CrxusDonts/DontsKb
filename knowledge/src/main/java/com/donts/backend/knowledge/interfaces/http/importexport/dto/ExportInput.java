package com.donts.backend.knowledge.interfaces.http.importexport.dto;

import java.util.List;

/**
 * @param documentIds        显式非空选择，最多100
 * @param includeDescendants 明确是否包含后代，必须提供
 */
public record ExportInput(List<String> documentIds, Boolean includeDescendants) {}
