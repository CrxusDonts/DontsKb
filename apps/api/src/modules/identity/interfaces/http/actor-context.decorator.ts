import type { ActorContext } from '@dontskb/shared';
import { Inject } from '@nestjs/common';
import type { Request } from 'express';

import { ACTOR_CONTEXT } from '../../../knowledge/knowledge.tokens';

export type ActorContextRequest = Request & {
  actorContext?: ActorContext;
  authSessionId?: string;
};

export function InjectActorContext(): ParameterDecorator {
  return Inject(ACTOR_CONTEXT);
}
