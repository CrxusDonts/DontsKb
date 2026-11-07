package com.donts.backend.knowledge.application.importexport.planning;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.importexport.model.ArchiveManifest;
import com.donts.backend.knowledge.domain.importexport.model.ExchangeLimits;
import com.donts.backend.knowledge.domain.importexport.model.ImportPlan;
import com.donts.backend.knowledge.domain.importexport.model.ImportPlan.PlannedAsset;
import com.donts.backend.knowledge.domain.importexport.model.ImportPlan.PlannedDocument;
import com.donts.backend.knowledge.domain.importexport.model.ImportPlan.Warning;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * 原生归档的完整校验与重新规划，不执行上传或页面写入。
 */
final class NativeImportPlanner {
  ImportPlan plan(String hash, Map<String, byte[]> entries, List<Warning> warnings) {
    ArchiveManifest manifest = parseManifest(entries);
    PageIndex index = indexPages(manifest, entries);
    Map<String, PlannedAsset> resources = indexResources(manifest, entries);
    validateHierarchy(manifest.documents(), index.ids());
    Set<String> used = new LinkedHashSet<>();
    List<PlannedDocument> documents = planPages(manifest, index, resources, used, warnings);
    List<PlannedAsset> selected = new ArrayList<>();
    for (String id : used) {
      selected.add(resources.get(id));
    }
    for (Map.Entry<String, PlannedAsset> item : resources.entrySet()) {
      if (!used.contains(item.getKey())) {
        warnings.add(new Warning(item.getValue().path(), "unused_asset", "未被正文引用的文件不会上传"));
      }
    }
    return new ImportPlan(hash, documents, selected, warnings);
  }

  private static ArchiveManifest parseManifest(Map<String, byte[]> entries) {
    ArchiveManifest manifest;
    try {
      manifest =
          JsonUtils.fromJson(
              ExchangeLimits.decode(entries.get("manifest.json"), ExchangeLimits.INFLATED_BYTES),
              ArchiveManifest.class);
    } catch (RuntimeException failure) {
      throw ExchangeLimits.invalid();
    }
    if (manifest == null
        || manifest.formatVersion() != 2
        || manifest.documents() == null
        || manifest.documents().isEmpty()
        || manifest.documents().size() > 100
        || manifest.assets() == null
        || manifest.assets().size() > 100) {
      throw ExchangeLimits.invalid();
    }
    return manifest;
  }

  private static PageIndex indexPages(ArchiveManifest manifest, Map<String, byte[]> entries) {
    Map<String, String> ids = new LinkedHashMap<>();
    Map<String, Map<String, String>> blocks = new HashMap<>();
    Set<String> paths = new HashSet<>();
    for (ArchiveManifest.Page page : manifest.documents()) {
      if (page == null
          || page.content() == null
          || page.position() < 0
          || page.tags() == null
          || page.tags().size() > 20
          || !entries.containsKey(ExchangeLimits.path(page.path()))
          || !paths.add(page.path())
          || ids.putIfAbsent(ExchangeLimits.uuid(page.id()), UUID.randomUUID().toString())
              != null) {
        throw ExchangeLimits.invalid();
      }
      Map<String, String> mapping = new HashMap<>();
      NativeContentRemapper.collectBlocks(page.content().editor(), mapping);
      blocks.put(page.id(), mapping);
    }
    return new PageIndex(ids, blocks);
  }

  private static Map<String, PlannedAsset> indexResources(
      ArchiveManifest manifest, Map<String, byte[]> entries) {
    Map<String, PlannedAsset> resources = new LinkedHashMap<>();
    Set<String> resourcePaths = new HashSet<>();
    for (ArchiveManifest.Resource resource : manifest.assets()) {
      if (resource == null
          || resource.size() < 0
          || resource.mimeType() == null
          || resource.filename() == null
          || resource.filename().contains("/")
          || !resourcePaths.add(ExchangeLimits.path(resource.path()))) {
        throw ExchangeLimits.invalid();
      }
      byte[] bytes = entries.get(resource.path());
      if (bytes == null
          || bytes.length != resource.size()
          || !ImportPlanner.sha256(bytes).equals(resource.sha256())
          || bytes.length > ExchangeLimits.INPUT_BYTES) {
        throw ExchangeLimits.invalid();
      }
      ImportPlanner.validateMetadata(resource.filename(), resource.mimeType());
      PlannedAsset asset =
          new PlannedAsset(
              UUID.randomUUID().toString(),
              resource.path(),
              resource.filename(),
              resource.mimeType(),
              bytes);
      if (resources.putIfAbsent(ExchangeLimits.uuid(resource.id()), asset) != null) {
        throw ExchangeLimits.invalid();
      }
    }
    return resources;
  }

  private static List<PlannedDocument> planPages(
      ArchiveManifest manifest,
      PageIndex index,
      Map<String, PlannedAsset> resources,
      Set<String> used,
      List<Warning> warnings) {
    NativeContentRemapper remapper =
        new NativeContentRemapper(index.ids(), index.blocks(), resources, used, warnings);
    List<PlannedDocument> documents = new ArrayList<>();
    for (ArchiveManifest.Page page : manifest.documents()) {
      DocumentContent checked = remapper.remap(page);
      List<String> manual = manualAttachments(page, resources, used);
      documents.add(
          new PlannedDocument(
              index.ids().get(page.id()),
              page.path(),
              ImportPlanner.checkedTitle(page.title()),
              page.parentId() == null ? null : index.ids().get(page.parentId()),
              page.position(),
              ImportPlanner.checkedTags(page.tags()),
              checked,
              manual));
    }
    return documents;
  }

  private static List<String> manualAttachments(
      ArchiveManifest.Page page, Map<String, PlannedAsset> resources, Set<String> used) {
    if (page.attachmentIds().size() > 100
        || new HashSet<>(page.attachmentIds()).size() != page.attachmentIds().size()) {
      throw ExchangeLimits.invalid();
    }
    List<String> manual = new ArrayList<>();
    for (String id : page.attachmentIds()) {
      PlannedAsset resource = resources.get(id);
      if (resource == null) {
        throw ExchangeLimits.invalid();
      }
      used.add(id);
      manual.add(resource.id());
    }
    return manual;
  }

  private static void validateHierarchy(List<ArchiveManifest.Page> pages, Map<String, String> ids) {
    Map<String, Set<Integer>> positions = new HashMap<>();
    Map<String, ArchiveManifest.Page> byId = new HashMap<>();
    for (ArchiveManifest.Page page : pages) {
      byId.put(page.id(), page);
      if (page.parentId() != null && !ids.containsKey(page.parentId())) {
        throw ExchangeLimits.invalid();
      }
      if (!positions
          .computeIfAbsent(page.parentId(), ignored -> new HashSet<>())
          .add(page.position())) {
        throw ExchangeLimits.invalid();
      }
    }
    for (Set<Integer> values : positions.values()) {
      for (int i = 0; i < values.size(); i++) {
        if (!values.contains(i)) {
          throw ExchangeLimits.invalid();
        }
      }
    }
    for (ArchiveManifest.Page page : pages) {
      Set<String> ancestors = new HashSet<>();
      String cursor = page.id();
      while (cursor != null) {
        if (!ancestors.add(cursor)) {
          throw ExchangeLimits.invalid();
        }
        cursor = byId.get(cursor).parentId();
      }
    }
  }

  /**
   * 全部页面先分配新页面与块标识，随后跨页面引用才能一致替换。
   *
   * @param ids 原始页面到新页面的标识索引
   * @param blocks 按原始页面组织的块标识索引
   */
  private record PageIndex(Map<String, String> ids, Map<String, Map<String, String>> blocks) {}
}
