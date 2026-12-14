import { useEffect, useState } from "react";
import { api, jsonBody } from "../lib/api";
import { qrCode } from "../lib/ui-qr";
import { formatDate } from "../lib/format";
import { Modal, Spinner } from "./ui";
import { Icon } from "./Icon";

interface PickupPassModalProps {
  entityType: "document" | "uniform";
  entityId: number;
  label: string;
  office: string;
  pickupUntil?: string | null;
  onClose: () => void;
}

interface Pass {
  token: string;
  expires_at: string;
  entity_type: "document" | "uniform";
  entity_id: number;
}

/**
 * A student shows this at the counter. The code is a single-use pass for one
 * ready item, and it stops working after 24 hours.
 */
export function PickupPassModal({ entityType, entityId, label, office, pickupUntil, onClose }: PickupPassModalProps) {
  const [image, setImage] = useState<string | null>(null);
  const [pass, setPass] = useState<Pass | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<Pass>("/qr/student", jsonBody({ entity_type: entityType, entity_id: entityId }))
      .then(async (payload) => {
        const dataUrl = await qrCode(payload.token);
        if (cancelled) return;
        setPass(payload);
        setImage(dataUrl);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [entityType, entityId]);

  return (
    <Modal title="Pick-up pass" subtitle={`${label} · ${office}`} onClose={onClose}>
      {error ? (
        <div className="scan-empty">
          <Icon name="alert" size={18} />
          <p>{error}</p>
        </div>
      ) : !pass || !image ? (
        <Spinner label="Preparing your pass" />
      ) : (
        <div className="pass-card">
          <img src={image} alt={`Pick-up pass for ${label}`} className="pass-qr" />
          <p className="pass-title">Show this code at the {office}.</p>
          <p className="muted small">
            One use only. It expires {new Date(pass.expires_at).toLocaleString()}. Ask the staff to scan it before they
            hand over the item.
          </p>
          {pickupUntil ? (
            <p className="pass-until">
              <Icon name="clock" size={14} /> Collect by {formatDate(pickupUntil)}. After that day, call the office first.
            </p>
          ) : null}
          <div className="pass-code" aria-label="Pass code">
            {pass.token}
          </div>
          <p className="muted small">If the scanner cannot read the image, staff can type the code above.</p>
        </div>
      )}
    </Modal>
  );
}
