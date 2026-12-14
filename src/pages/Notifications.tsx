import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useApi } from "../lib/useApi";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import type { Notification } from "../lib/types";
import { formatDateTime, notificationTarget } from "../lib/format";
import { EmptyState, PageError, Spinner } from "../components/ui";
import { Icon } from "../components/Icon";
import { useToast } from "../context/ToastContext";

export function NotificationsPage() {
  const { data, error, loading, reload } = useApi<{ notifications: Notification[]; unread_count: number }>(
    "/notifications"
  );
  const { user } = useAuth();
  const navigate = useNavigate();
  const { notify } = useToast();
  const [markingAll, setMarkingAll] = useState(false);

  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unread_count ?? 0;

  // Keep the list fresh while the page is open.
  useEffect(() => {
    const id = setInterval(() => reload(), 30000);
    return () => clearInterval(id);
  }, [reload]);

  const handleMarkRead = async (id: number) => {
    try {
      await api(`/notifications/${id}/read`, { method: "PATCH" });
      reload();
    } catch {
      notify("Failed to mark notification as read.", "error");
    }
  };

  // A staff notification opens the request it talks about.
  const handleOpen = (notif: Notification, target: string) => {
    if (!notif.read_at) handleMarkRead(notif.id);
    navigate(target);
  };

  const handleMarkAllRead = async () => {
    setMarkingAll(true);
    try {
      await api("/notifications/read-all", { method: "PATCH" });
      notify("All notifications marked as read.", "success");
      reload();
    } catch {
      notify("Failed to mark all as read.", "error");
    } finally {
      setMarkingAll(false);
    }
  };

  const getIcon = (type: string) => {
    switch (type) {
      case "success":
        return "check";
      case "warning":
        return "alert";
      case "error":
        return "alert";
      default:
        return "info";
    }
  };

  const getTone = (type: string) => {
    switch (type) {
      case "success":
        return "tone-emerald";
      case "warning":
        return "tone-amber";
      case "error":
        return "tone-rose";
      default:
        return "tone-sky";
    }
  };

  if (loading && !data) return <Spinner label="Loading notifications" />;
  if (error) return <PageError message={error} onRetry={reload} />;

  return (
    <div className="page-stack">
      <section className="card">
        <div className="card-head">
          <div>
            <h2>Notifications</h2>
            <p>
              {unreadCount} unread · {notifications.length} total
            </p>
          </div>
          <div className="row-actions">
            {unreadCount > 0 ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleMarkAllRead}
                disabled={markingAll}
              >
                <Icon name="check" size={15} /> Mark all read
              </button>
            ) : null}
          </div>
        </div>

        {notifications.length === 0 ? (
          <EmptyState
            icon="sparkle"
            title="No notifications yet"
            message="You'll see updates about your requests here."
          />
        ) : (
          <ul className="notification-list">
            {notifications.map((notif) => {
              const target = user ? notificationTarget(notif, user.role) : null;
              return (
                <li
                  key={notif.id}
                  className={`notification-item ${notif.read_at ? "is-read" : "is-unread"}${target ? " is-clickable" : ""}`}
                  onClick={target ? () => handleOpen(notif, target) : undefined}
                  onKeyDown={
                    target
                      ? (event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            handleOpen(notif, target);
                          }
                        }
                      : undefined
                  }
                  role={target ? "button" : undefined}
                  tabIndex={target ? 0 : undefined}
                  title={target ? "Open this request" : undefined}
                >
                  <span className={`notification-icon ${getTone(notif.type)}`}>
                    <Icon name={getIcon(notif.type)} size={16} />
                  </span>
                  <div className="notification-copy">
                    <strong>{notif.title}</strong>
                    <p>{notif.message}</p>
                    <small>{formatDateTime(notif.created_at)}</small>
                  </div>
                  {!notif.read_at ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleMarkRead(notif.id);
                      }}
                    >
                      Mark read
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}