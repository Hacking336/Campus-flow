import { useApi } from "../lib/useApi";
import type { TimelineEvent } from "../lib/types";
import { formatDateTime } from "../lib/format";
import { Icon } from "./Icon";

const EVENT_ICONS: Record<string, string> = {
  submitted: "file",
  received: "inbox",
  processing_started: "clock",
  requirements_verified: "check",
  ready: "check",
  claimed: "check",
  cancelled: "close",
  date_changed: "calendar",
  requirements_incomplete: "alert",
};

const EVENT_TONES: Record<string, string> = {
  submitted: "tone-sky",
  received: "tone-sky",
  processing_started: "tone-amber",
  requirements_verified: "tone-emerald",
  ready: "tone-emerald",
  claimed: "tone-emerald",
  cancelled: "tone-rose",
  date_changed: "tone-violet",
  requirements_incomplete: "tone-amber",
};

export function Timeline({
  entity,
  entityId,
}: {
  entity: "document" | "uniform";
  entityId: number;
}) {
  const { data, error, loading } = useApi<{ events: TimelineEvent[] }>(
    `/timeline/${entity}/${entityId}`
  );

  const events = data?.events ?? [];

  if (loading) {
    return <p className="muted small">Loading timeline…</p>;
  }
  if (error) {
    return <p className="muted small">Unable to load timeline.</p>;
  }
  if (events.length === 0) {
    return <p className="muted small">No timeline events yet.</p>;
  }

  return (
    <ol className="timeline-list">
      {events.map((event) => (
        <li key={event.id} className="timeline-item">
          <span className={`timeline-icon ${EVENT_TONES[event.event_type] ?? "tone-sky"}`}>
            <Icon name={EVENT_ICONS[event.event_type] ?? "info"} size={14} />
          </span>
          <div className="timeline-copy">
            <strong>{event.title}</strong>
            {event.description ? <p>{event.description}</p> : null}
            <small>
              {formatDateTime(event.created_at)}
              {event.actor ? ` · by ${event.actor}` : ""}
            </small>
          </div>
        </li>
      ))}
    </ol>
  );
}