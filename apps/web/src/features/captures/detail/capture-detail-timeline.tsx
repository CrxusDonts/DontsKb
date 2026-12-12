import type { CaptureDetail } from '../capture-api';
import {
  CaptureAiSummaryCard,
  CaptureEntryComposer,
  CaptureEntryTimeline,
  CaptureInlineTitleField,
  CaptureTagEditor,
} from './capture-detail-sections';
import type { TitleSaveStatus } from './use-capture-detail-mutations';

export function CaptureDetailTimeline({
  detail,
  copyTitle,
  trashed,
  existingTags,
  titleDraft,
  titleStatus,
  onTitleChange,
  onTitleBlur,
  onTitleFocusChange,
  newTagInput,
  onNewTagInputChange,
  tagBusy,
  onAddTag,
  onRemoveTag,
  enrichmentExpanded,
  onToggleEnrichment,
  actionBusy,
  promoting,
  onReEnrich,
  entryInput,
  onEntryInputChange,
  entryBusy,
  onAddEntry,
  editingEntryId,
  editingEntryText,
  onStartEditEntry,
  onCancelEditEntry,
  onEditingEntryTextChange,
  onSaveEntryEdit,
  onDeleteEntry,
  className = '',
}: {
  detail: CaptureDetail;
  copyTitle: string;
  trashed: boolean;
  existingTags: readonly string[];
  titleDraft: string;
  titleStatus: TitleSaveStatus;
  onTitleChange: (value: string) => void;
  onTitleBlur: () => void;
  onTitleFocusChange?: (focused: boolean) => void;
  newTagInput: string;
  onNewTagInputChange: (value: string) => void;
  tagBusy: boolean;
  onAddTag: (raw: string) => void;
  onRemoveTag: (name: string) => void;
  enrichmentExpanded: boolean;
  onToggleEnrichment: () => void;
  actionBusy: boolean;
  promoting: boolean;
  onReEnrich: () => void;
  entryInput: string;
  onEntryInputChange: (value: string) => void;
  entryBusy: boolean;
  onAddEntry: () => void;
  editingEntryId: string | null;
  editingEntryText: string;
  onStartEditEntry: (entryId: string, body: string) => void;
  onCancelEditEntry: () => void;
  onEditingEntryTextChange: (value: string) => void;
  onSaveEntryEdit: (entryId: string) => void;
  onDeleteEntry: (entryId: string) => void;
  className?: string | undefined;
}) {
  return (
    <aside
      aria-label="元数据与追记"
      className={`flex flex-col bg-transparent md:min-h-0 md:overflow-hidden ${className}`}
    >
      <div className="flex flex-col gap-5 p-5 md:flex-1 md:overflow-y-auto">
        {detail.kind !== 'link' && (
          <CaptureInlineTitleField
            readOnly={promoting}
            trashed={trashed}
            copyTitle={copyTitle}
            createdAt={detail.createdAt}
            titleDraft={titleDraft}
            titleStatus={titleStatus}
            onTitleChange={onTitleChange}
            onTitleBlur={onTitleBlur}
            onTitleFocusChange={onTitleFocusChange}
          />
        )}

        <CaptureTagEditor
          detail={detail}
          trashed={trashed}
          existingTags={existingTags}
          newTagInput={newTagInput}
          onNewTagInputChange={onNewTagInputChange}
          tagBusy={tagBusy}
          onAddTag={onAddTag}
          onRemoveTag={onRemoveTag}
        />

        <CaptureAiSummaryCard
          detail={detail}
          trashed={trashed}
          expanded={enrichmentExpanded}
          actionBusy={actionBusy}
          onToggle={onToggleEnrichment}
          onReEnrich={onReEnrich}
        />

        <CaptureEntryTimeline
          detail={detail}
          trashed={trashed}
          entryBusy={entryBusy}
          editingEntryId={editingEntryId}
          editingEntryText={editingEntryText}
          onStartEditEntry={onStartEditEntry}
          onCancelEditEntry={onCancelEditEntry}
          onEditingEntryTextChange={onEditingEntryTextChange}
          onSaveEntryEdit={onSaveEntryEdit}
          onDeleteEntry={onDeleteEntry}
        />
      </div>

      {!trashed && (
        <div className="shrink-0 border-t-[0.5px] border-kb-hairline bg-transparent p-3.5">
          <CaptureEntryComposer
            entryInput={entryInput}
            entryBusy={entryBusy}
            onEntryInputChange={onEntryInputChange}
            onAddEntry={onAddEntry}
          />
        </div>
      )}
    </aside>
  );
}
