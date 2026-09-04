export type DocumentId = string & { readonly __brand: 'DocumentId' };
export type WorkspaceId = string & { readonly __brand: 'WorkspaceId' };
export type UserId = string & { readonly __brand: 'UserId' };

export type ActorContext = {
  userId: UserId;
  workspaceId: WorkspaceId;
};
