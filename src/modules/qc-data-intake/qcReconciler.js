/**
 * Reconciles incoming validated QC events & annulments against already-stored
 * events and annulments in Study 4's isolated repository.
 *
 * Guarantees:
 * - Idempotency on `eventId`: re-importing the same export never duplicates rows.
 * - Authoritative annulments: an `eventId` in either existing or incoming
 *   annulments is permanently removed from active events and NEVER reactivated.
 */
export function reconcileQcImport({
  existingEvents = [],
  existingAnnulments = [],
  incomingEvents = [],
  incomingAnnulments = [],
}) {
  const existingEventMap = new Map(existingEvents.map((e) => [e.eventId, e]));
  const existingAnnulledIds = new Set(existingAnnulments.map((a) => a.eventId));

  const newAnnulments = [];
  const allAnnulledIds = new Set(existingAnnulledIds);

  for (const ann of incomingAnnulments) {
    if (!ann || !ann.eventId) continue;
    allAnnulledIds.add(ann.eventId);
    if (!existingAnnulledIds.has(ann.eventId)) {
      newAnnulments.push(ann);
    }
  }

  // Retroactively remove any previously active events that are now annulled
  const eventIdsToRemove = [];
  for (const eventId of allAnnulledIds) {
    if (existingEventMap.has(eventId)) {
      eventIdsToRemove.push(eventId);
    }
  }

  const eventsToAdd = [];
  let duplicatesSkipped = 0;
  let blockedByPriorAnnulment = 0;

  for (const ev of incomingEvents) {
    if (!ev || !ev.eventId) continue;
    if (allAnnulledIds.has(ev.eventId)) {
      blockedByPriorAnnulment += 1;
      continue;
    }
    if (existingEventMap.has(ev.eventId)) {
      duplicatesSkipped += 1;
      continue;
    }
    eventsToAdd.push(ev);
  }

  return {
    eventsToAdd,
    newAnnulments,
    eventIdsToRemove,
    stats: {
      eventsAdded: eventsToAdd.length,
      duplicatesSkipped,
      newAnnulmentsAdded: newAnnulments.length,
      retroactivelyRemovedActiveEvents: eventIdsToRemove.length,
      blockedByPriorAnnulment,
    },
  };
}
