import type { Projection } from '../domain/projection.ts';
import type { AnnotationRepository, StoredEvent } from './ports.ts';

export interface PendingVerdict {
  annotation: Projection;
  verdict: StoredEvent['payload'] | null;
  seq: number | null;
}

export async function pendingVerdicts(repo: AnnotationRepository): Promise<PendingVerdict[]> {
  const items: PendingVerdict[] = [];
  for (const id of await repo.pendingVerdictIds()) {
    const ann = await repo.get(id);
    if (!ann) continue;
    const events = await repo.events(ann.annotationId);
    const verdict = [...events].reverse().find((event) => event.payload.verdict);
    items.push({ annotation: ann, verdict: verdict?.payload ?? null, seq: verdict?.seq ?? null });
  }
  return items;
}
