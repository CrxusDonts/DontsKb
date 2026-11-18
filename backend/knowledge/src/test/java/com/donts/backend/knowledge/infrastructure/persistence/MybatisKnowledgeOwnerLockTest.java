package com.donts.backend.knowledge.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.identity.api.OwnerLockApi;
import com.donts.backend.knowledge.infrastructure.exchange.persistence.ImportMapper;
import com.donts.backend.knowledge.infrastructure.exchange.persistence.MybatisImports;
import com.donts.backend.knowledge.infrastructure.persistence.attachment.DocumentAttachmentMapper;
import com.donts.backend.knowledge.infrastructure.persistence.attachment.MybatisDocumentAttachments;
import com.donts.backend.knowledge.infrastructure.persistence.navigation.MybatisNavigation;
import com.donts.backend.knowledge.infrastructure.persistence.navigation.NavigationMapper;
import com.donts.backend.knowledge.infrastructure.persistence.navigationstate.MybatisNavigationStates;
import com.donts.backend.knowledge.infrastructure.persistence.navigationstate.NavigationStateMapper;
import com.donts.backend.knowledge.infrastructure.persistence.tag.MybatisTags;
import com.donts.backend.knowledge.infrastructure.persistence.tag.TagMapper;
import com.donts.backend.knowledge.infrastructure.persistence.trash.MybatisTrash;
import com.donts.backend.knowledge.infrastructure.persistence.trash.TrashMapper;
import org.junit.jupiter.api.Test;

class MybatisKnowledgeOwnerLockTest {
  @Test
  void delegatesEveryKnowledgeRepositoryOwnerLockToOwnerLockApiWithKnowledgeScope() {
    OwnerLockApi ownerLocks = mock(OwnerLockApi.class);
    NavigationMapper navigationMapper = mock(NavigationMapper.class);
    TrashMapper trashMapper = mock(TrashMapper.class);
    TagMapper tagMapper = mock(TagMapper.class);
    DocumentAttachmentMapper attachmentMapper = mock(DocumentAttachmentMapper.class);
    ImportMapper importMapper = mock(ImportMapper.class);
    NavigationStateMapper stateMapper = mock(NavigationStateMapper.class);

    when(ownerLocks.lockOwner("knowledge", "owner-1")).thenReturn(true);
    when(ownerLocks.lockOwner("knowledge", "missing")).thenReturn(false);

    MybatisNavigation navigation = new MybatisNavigation(navigationMapper, ownerLocks);
    MybatisTrash trash = new MybatisTrash(trashMapper, ownerLocks);
    MybatisTags tags = new MybatisTags(tagMapper, ownerLocks);
    MybatisDocumentAttachments attachments =
        new MybatisDocumentAttachments(attachmentMapper, ownerLocks);
    MybatisImports imports = new MybatisImports(importMapper, ownerLocks);
    MybatisNavigationStates states = new MybatisNavigationStates(stateMapper, ownerLocks);

    assertThat(navigation.lockOwner("owner-1")).isTrue();
    assertThat(navigation.lockOwner("missing")).isFalse();
    assertThat(trash.lockOwner("owner-1")).isTrue();
    assertThat(trash.lockOwner("missing")).isFalse();
    assertThat(tags.lockOwner("owner-1")).isTrue();
    assertThat(tags.lockOwner("missing")).isFalse();
    assertThat(attachments.lockOwner("owner-1")).isTrue();
    assertThat(attachments.lockOwner("missing")).isFalse();
    assertThat(imports.lockOwner("owner-1")).isTrue();
    assertThat(imports.lockOwner("missing")).isFalse();
    assertThat(states.lockOwner("owner-1")).isTrue();
    assertThat(states.lockOwner("missing")).isFalse();

    verifyNoInteractions(
        navigationMapper, trashMapper, tagMapper, attachmentMapper, importMapper, stateMapper);
    verify(ownerLocks, org.mockito.Mockito.times(6)).lockOwner("knowledge", "owner-1");
    verify(ownerLocks, org.mockito.Mockito.times(6)).lockOwner("knowledge", "missing");
  }
}
