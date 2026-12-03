import { useState, useEffect, useRef } from "react";
import { useApi } from "../lib/useApi";
import { api } from "../lib/api";
import type { Notification } from "../lib/types";
import { formatDateTime } from "../lib/format";
import { EmptyState, PageError, Spinner } from "../components/ui";
import { Icon } from "../components/Icon";
import { useToast } from "../context/ToastContext";

type PollingInterval = ReturnType<typeof setInterval>;

function useNotificationPolling(onUpdate: (newUnreadCount: number) => void) {
  const pollingInterval = useRef<PollingInterval | null>(null);
  const [isFocused, setIsFocused] = useState(true);

  // Start polling when component mounts and window is focused
  useEffect(() => {
    setIsFocused(document.hasFocus());

    // Listen for focus/blur changes
    const handleFocus = () => {
      setIsFocused(true);
      startPolling();
    };
    const handleBlur = () => {
      setIsFocused(false);
      stopPolling();
    };

    window.addEventListener("focus", handleFocus);
    window.addEventListener("blur", handleBlur);

    // Initial start after focus state is set
    startPolling();

    return () => {
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("blur", handleBlur);
      stopPolling();
    };
  }, [onUpdate]);

  function startPolling() {
    if (pollingInterval.current) clearInterval(pollingInterval.current);
    if (!isFocused) return;
    pollingInterval.current = setInterval(async () => {
      try {
        const response = await fetch("/api/notifications", {
          credentials: "include",
        });
        if (!response.ok) throw new Error("Failed to fetch notifications");
        const responseData = await response.json();
        onUpdate(responseData.unread_count ?? 0);
      } catch (err) {
        // Silently handle errors - don't crash
      }
    }, 30000); // 30-second polling interval
  }

  function stopPolling() {
    if (pollingInterval.current) {
      clearInterval(pollingInterval.current);
      pollingInterval.current = null;
    }
  }

  return { isFocused };
}

export function NotificationsPage() {
  const { data, error, loading, reload } = useApi<{ notifications: Notification[]; unread_count: number }>(
    "/notifications"
  );
  const { notify } = useToast();
  const [markingAll, setMarkingAll] = useState(false);

  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unread_count ?? 0;

  // Add polling state - poll for new notifications
  useNotificationPolling(() => {
    reload();
  });

  const handleMarkRead = async (id: number) => {
    try {
      await api(`/notifications/${id}/read`, { method: "PATCH" });
      reload();
    } catch {
      notify("Failed to mark notification as read.", "error");
    }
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
            {notifications.map((notif) => (
              <li
                key={notif.id}
                className={`notification-item ${notif.read_at ? "is-read" : "is-unread"}`}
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
                    onClick={() => handleMarkRead(notif.id)}
                  >
                    Mark read
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}