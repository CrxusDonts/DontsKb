package com.donts.backend.publishing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.common.dto.PageResult;
import com.donts.backend.core.BusinessException;
import com.donts.backend.publishing.application.tag.PublishingTagService;
import com.donts.backend.publishing.domain.model.PostMetadata;
import com.donts.backend.publishing.domain.model.PostMetadata.BlogTag;
import com.donts.backend.publishing.domain.model.PostRecord;
import com.donts.backend.publishing.domain.repository.PublishingRepository;
import com.donts.backend.publishing.domain.repository.PublishingRepository.Page;
import com.donts.backend.publishing.domain.tag.model.ManagementTag;
import com.donts.backend.publishing.domain.tag.model.TagChange;
import com.donts.backend.publishing.domain.tag.model.TagChange.PostRevision;
import com.donts.backend.publishing.domain.tag.repository.TagCatalog;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class PublishingTagFlowTest {
  /**
   * 既有发布归属/CAS存储端口。
   */
  private final PublishingRepository posts = mock(PublishingRepository.class);

  /**
   * 完整目录SQL边界，不能从截断文章页面拼接目录。
   */
  private final TagCatalog catalog = mock(TagCatalog.class);

  /**
   * 真实批量标签规则。
   */
  private final PublishingTagService service = new PublishingTagService(posts, catalog);

  @Test
  void listsFilteredCatalogWithIndependentTotalWithoutReadingPostPage() {
    when(catalog.list("owner", "针", 2, 10))
        .thenReturn(
            new Page<>(
                List.of(new ManagementTag("针", "needle", List.of("针", "旧名"), 7)), 31, 2, 10));
    PageResult<ManagementTag> result = service.list("owner", " 针 ", 2, 10);
    assertThat(result.total()).isEqualTo(31);
    assertThat(result.items().getFirst().names()).containsExactly("针", "旧名");
  }

  @Test
  void renameMergeAndDeleteOnlyDraftMetadataAndKeepPublishedPointer() {
    String id = UUID.randomUUID().toString();
    when(posts.post("owner", id))
        .thenReturn(
            Optional.of(post(id, List.of(new BlogTag("旧", "old"), new BlogTag("新", "new")))));
    PostRecord merged =
        service
            .change(
                "owner",
                new TagChange("old", new BlogTag("统一", "new"), List.of(new PostRevision(id, 4))))
            .getFirst();
    assertThat(merged.metadata().tags()).containsExactly(new BlogTag("统一", "new"));
    assertThat(merged.revision()).isEqualTo(5);
    assertThat(merged.currentVersionId()).isEqualTo("published-version");
    PostRecord deleted =
        service
            .change("owner", new TagChange("old", null, List.of(new PostRevision(id, 4))))
            .getFirst();
    assertThat(deleted.metadata().tags()).containsExactly(new BlogTag("新", "new"));
    PostRecord renamed =
        service
            .change(
                "owner",
                new TagChange("old", new BlogTag("改名", "old"), List.of(new PostRevision(id, 4))))
            .getFirst();
    assertThat(renamed.metadata().tags()).contains(new BlogTag("改名", "old"));
  }

  @Test
  void staleLastPostForeignOwnerAndMissingSourceTagRejectBeforeAnySave() {
    String first = UUID.randomUUID().toString();
    String second = UUID.randomUUID().toString();
    when(posts.post("owner", first))
        .thenReturn(Optional.of(post(first, List.of(new BlogTag("旧", "old")))));
    when(posts.post("owner", second))
        .thenReturn(Optional.of(post(second, List.of(new BlogTag("旧", "old")))));
    assertThatThrownBy(
            () ->
                service.change(
                    "owner",
                    new TagChange(
                        "old",
                        null,
                        List.of(new PostRevision(first, 4), new PostRevision(second, 3)))))
        .isInstanceOf(BusinessException.class);
    verify(posts, never()).savePost(any());
    when(posts.post("owner", second)).thenReturn(Optional.empty());
    assertThatThrownBy(
            () ->
                service.change(
                    "owner",
                    new TagChange(
                        "old",
                        null,
                        List.of(new PostRevision(first, 4), new PostRevision(second, 4)))))
        .isInstanceOf(BusinessException.class);
    verify(posts, never()).savePost(any());
    assertThatThrownBy(
            () ->
                service.change(
                    "owner", new TagChange("missing", null, List.of(new PostRevision(first, 4)))))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void rejectsDuplicateTargetsAndInvalidPaging() {
    String id = UUID.randomUUID().toString();
    assertThatThrownBy(
            () ->
                new TagChange(
                    "old", null, List.of(new PostRevision(id, 4), new PostRevision(id, 4))))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> service.list("owner", "", 0, 50))
        .isInstanceOf(BusinessException.class);
  }

  private static PostRecord post(String id, List<BlogTag> tags) {
    return new PostRecord(
        id,
        "owner",
        "site",
        "source",
        4,
        new PostMetadata("标题", "post", "", tags, false, null, List.of()),
        "published-version",
        "post",
        null);
  }
}
