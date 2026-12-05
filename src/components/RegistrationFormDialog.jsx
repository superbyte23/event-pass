import { useEffect, useState } from "react";

import { db } from "@/api/db";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import FormRenderer from "@/components/FormRenderer";
import { Loader2 } from "lucide-react";

function randomToken() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function newRegistrationNumber(event) {
  const year = event?.date ? new Date(event.date).getFullYear() : new Date().getFullYear();
  return `REG-${year}-${randomToken().replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

// Guest name is derived from the event's answers, same rule as CSV import.
function deriveName(fields, responses) {
  const field =
    fields.find((f) => f.label?.toLowerCase().includes("name")) ||
    fields.find((f) => f.type === "text");
  const value = field ? responses[field.id] : null;
  if (Array.isArray(value)) return value.join(" ") || null;
  return value ? String(value) : null;
}

export default function RegistrationFormDialog({ event, open, onOpenChange, registration, onSaved }) {
  const editing = Boolean(registration);
  const fields = event?.form_fields || [];
  const accountLinked = Boolean(registration?.user_id);
  const [email, setEmail] = useState("");
  const [responses, setResponses] = useState({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEmail(registration?.guest_email || "");
    setResponses({ ...(registration?.responses || {}) });
    setError("");
    setSaving(false);
  }, [open, registration]);

  const setField = (id, value) => setResponses((prev) => ({ ...prev, [id]: value }));

  const save = async () => {
    const guestEmail = email.trim().toLowerCase();
    if (!accountLinked && guestEmail && !guestEmail.includes("@")) {
      setError("Enter a valid email address.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const guestName = deriveName(fields, responses);
      if (editing) {
        const data = { guest_name: guestName, responses };
        if (!accountLinked) data.guest_email = guestEmail || null;
        await db.entities.Registration.update(registration.id, data);
      } else {
        const [result] = await db.entities.Registration.bulkCreate([
          {
            event_id: event.id,
            event_name: event.name,
            guest_name: guestName,
            guest_email: guestEmail || null,
            registration_number: newRegistrationNumber(event),
            qr_token: randomToken(),
            status: "confirmed",
            responses,
            // Admin manual entry behaves like import: allowed on closed/full
            // events, and it does not auto-send a ticket email.
            _importMode: true,
          },
        ]);
        if (!result?.ok) throw new Error(result?.error || "Could not add registration.");
      }
      onSaved?.();
      onOpenChange(false);
    } catch (e) {
      setError(e?.message || "Could not save registration.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit registration" : "Add registration"}</DialogTitle>
          <DialogDescription>
            {editing
              ? `Update this attendee's details for ${event?.name || "the event"}.`
              : `Manually register a guest for ${event?.name || "the event"}.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="registration-email">
              Email {!accountLinked && <span className="font-normal text-muted-foreground">(optional)</span>}
            </Label>
            <Input
              id="registration-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={accountLinked}
              placeholder="guest@example.com"
            />
            {accountLinked && (
              <p className="text-xs text-muted-foreground">
                This registration belongs to a user account; the email comes from the account.
              </p>
            )}
          </div>

          <FormRenderer fields={fields} responses={responses} onFieldChange={setField} errors={undefined} />

          {editing && registration?.registration_number && (
            <p className="text-xs text-muted-foreground">
              Registration number <span className="font-mono">{registration.registration_number}</span>
            </p>
          )}
          {error && <p className="text-sm text-rose-600">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {editing ? "Save changes" : "Add registration"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
