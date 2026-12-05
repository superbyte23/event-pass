import { db } from "@/api/db";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Image } from "@/components/ui/image";
import { EventStatusBadge, RegStatusBadge } from "@/components/StatusBadge";
import TicketPreviewModal from "@/components/TicketPreviewModal";
import EventAdminsDialog from "@/components/EventAdminsDialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fieldHasOptions, formatDate, formatDateShort, formatDateTime, timeRangeLabel } from "@/lib/event-utils";
import { Pencil, Users, UserPlus, ExternalLink, Trash2, Eye, ArrowLeft, Globe, GlobeLock, Ticket as TicketIcon } from "lucide-react";
import { useConfirm } from "@/components/ui/confirm-dialog";

export default function AdminEventDetail() {
  const { event: eventId } = useParams();
  const navigate = useNavigate();
  const { confirm, ConfirmDialog } = useConfirm();
  const [event, setEvent] = useState(undefined);
  const [regs, setRegs] = useState([]);
  const [ticketReg, setTicketReg] = useState(null);
  const [adminsOpen, setAdminsOpen] = useState(false);
  const [breakdownFieldId, setBreakdownFieldId] = useState("");

  const load = useCallback(() => {
    db.entities.Event.get(eventId).then(setEvent).catch(() => setEvent(null));
    db.entities.Registration.filter({ event_id: eventId }).then((l) => setRegs(l || [])).catch(() => setRegs([]));
  }, [eventId]);
  useEffect(() => { load(); }, [load]);

  // Any form field can be tallied: option fields use their authored order,
  // free-text fields (e.g. school typed in) group answers case-insensitively.
  const breakdownFields = useMemo(() => event?.form_fields || [], [event]);
  const breakdownField = breakdownFields.find((f) => f.id === breakdownFieldId);
  const breakdown = useMemo(() => {
    if (!breakdownField) return { rows: [], unanswered: 0 };
    const labels = new Map();
    const tally = new Map();
    let unanswered = 0;
    for (const reg of regs) {
      if (reg.status === "cancelled") continue;
      const raw = reg.responses?.[breakdownField.id];
      const values = (Array.isArray(raw) ? raw : raw != null && raw !== "" ? [raw] : [])
        .map((v) => String(v).trim())
        .filter(Boolean);
      if (!values.length) unanswered++;
      // A checkbox answer can list several options; count the row once per option.
      for (const value of new Set(values.map((v) => v.toLowerCase()))) {
        labels.set(value, labels.get(value) || values.find((v) => v.toLowerCase() === value));
        tally.set(value, (tally.get(value) || 0) + 1);
      }
    }
    const answered = [...tally].map(([key, count]) => ({ label: labels.get(key), count }));
    let rows;
    if (fieldHasOptions(breakdownField.type)) {
      const options = breakdownField.options || [];
      const known = new Set(options.map((o) => o.toLowerCase()));
      rows = [
        ...options.map((option) => ({ label: option, count: tally.get(option.toLowerCase()) || 0 })),
        ...answered.filter((row) => !known.has(row.label.toLowerCase())),
      ];
    } else {
      rows = answered.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    }
    return { rows, unanswered };
  }, [regs, breakdownField]);

  if (event === undefined) return <div className="flex h-64 items-center justify-center"><div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin" /></div>;
  if (event === null) return <div className="py-20 text-center text-muted-foreground">Event not found. <Link to="/admin/events" className="text-primary hover:underline">Back to events</Link></div>;

  const confirmed = regs.filter((r) => r.status !== "cancelled");
  const checkedIn = regs.filter((r) => r.status === "checked_in").length;
  const capacity = event.max_attendees && event.max_attendees > 0 ? event.max_attendees : null;
  const remaining = capacity !== null ? Math.max(0, capacity - confirmed.length) : null;
  const recent = [...regs].sort((a, b) => new Date(b.created_date).getTime() - new Date(a.created_date).getTime()).slice(0, 5);
  const formFields = event?.form_fields || [];

  const togglePublish = async () => { await db.entities.Event.update(event.id, { published: !event.published }); load(); };
  const handleDelete = async () => {
    const confirmed = await confirm({
      title: "Delete event",
      description: `Delete "${event.name}"? This also removes its registrations.`,
      confirmText: "Delete",
      variant: "destructive",
    });
    if (!confirmed) return;
    try { await db.entities.Registration.deleteMany({ event_id: event.id }); } catch {}
    await db.entities.Event.delete(event.id);
    navigate("/admin/events");
  };

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" onClick={() => navigate("/admin/events")}><ArrowLeft className="w-4 h-4 mr-1.5" /> Events</Button>

      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="relative h-40 bg-muted sm:h-52">
          {event.cover_image ? <Image alt="" src={event.cover_image} fittingType="fill" className="h-full w-full object-cover" /> : <div className="h-full w-full bg-gradient-to-br from-slate-200 to-slate-400" />}
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
          <div className="absolute bottom-0 left-0 right-0 flex items-end gap-3 p-5">
            {event.logo && <div className="h-12 w-12 overflow-hidden rounded-lg border-2 border-white bg-white"><Image alt="" src={event.logo} fittingType="fill" className="h-full w-full object-contain" /></div>}
            <div className="text-white">
              <EventStatusBadge status={event.status} className="bg-white/90" />
              <h1 className="mt-1 text-xl font-bold sm:text-2xl">{event.name}</h1>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 p-4">
          <Button asChild size="sm" variant="outline"><Link to={`/admin/events/${event.id}/edit`}><Pencil className="w-3.5 h-3.5 mr-1" /> Edit</Link></Button>
          <Button asChild size="sm" variant="outline"><Link to={`/admin/events/${event.id}/registrations`}><Users className="w-3.5 h-3.5 mr-1" /> Registrations</Link></Button>
          <Button size="sm" variant="outline" onClick={() => setAdminsOpen(true)}><UserPlus className="w-3.5 h-3.5 mr-1" /> Admins</Button>
          <Button asChild size="sm" variant="outline"><Link to={`/events/${event.slug}`} target="_blank"><ExternalLink className="w-3.5 h-3.5 mr-1" /> Public page</Link></Button>
          <Button size="sm" variant="ghost" onClick={togglePublish}>{event.published ? <><GlobeLock className="w-3.5 h-3.5 mr-1" /> Unpublish</> : <><Globe className="w-3.5 h-3.5 mr-1" /> Publish</>}</Button>
          <Button size="sm" variant="ghost" className="text-rose-600 hover:text-rose-700" onClick={handleDelete}><Trash2 className="w-3.5 h-3.5 mr-1" /> Delete</Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <Stat label="Registrations" value={confirmed.length} />
        <Stat label="Capacity" value={capacity ?? "∞"} />
        <Stat label="Remaining" value={remaining ?? "—"} />
        <Stat label="Checked in" value={checkedIn} />
      </div>

      {breakdownFields.length > 0 && (
        <Card className="p-5">
          <div className={`flex flex-wrap items-center justify-between gap-3 ${breakdownField ? "mb-4" : ""}`}>
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Field breakdown</h2>
              <p className="text-xs text-muted-foreground">
                {breakdownField
                  ? `Confirmed registrations per ${breakdownField.label || "value"}.`
                  : "Choose a field to see its totals."}
              </p>
            </div>
            <Select value={breakdownFieldId || "none"} onValueChange={(v) => setBreakdownFieldId(v === "none" ? "" : v)}>
              <SelectTrigger className="w-full sm:w-56"><SelectValue placeholder="Select a field" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                {breakdownFields.map((f) => (
                  <SelectItem key={f.id} value={f.id}>{f.label || "Untitled field"}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {breakdownField && (
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {breakdown.rows.map(({ label, count }) => (
                <div key={label} className="rounded-xl border border-border bg-muted/30 p-4">
                  <div className="text-2xl font-bold tracking-tight">{count}</div>
                  <div className="truncate text-xs text-muted-foreground" title={label}>{label}</div>
                </div>
              ))}
              {breakdown.unanswered > 0 && (
                <div className="rounded-xl border border-dashed border-border p-4">
                  <div className="text-2xl font-bold tracking-tight text-muted-foreground">{breakdown.unanswered}</div>
                  <div className="text-xs text-muted-foreground">Not answered</div>
                </div>
              )}
              {breakdown.rows.length === 0 && breakdown.unanswered === 0 && (
                <p className="col-span-full rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
                  No answers for this field yet.
                </p>
              )}
            </div>
          )}
        </Card>
      )}

      <Card className="p-5">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Details</h2>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Field label="Date" value={formatDate(event.date)} />
          <Field label="Time" value={timeRangeLabel(event.start_time, event.end_time) || "—"} />
          <Field label="Venue" value={event.venue || "—"} />
          <Field label="Address" value={event.venue_address || "—"} />
          <Field label="Slug" value={`/events/${event.slug}`} />
          <Field label="Max attendees" value={event.max_attendees || "Unlimited"} />
          <Field label="Registration opens" value={event.registration_start ? formatDateTime(event.registration_start) : "—"} />
          <Field label="Registration closes" value={event.registration_end ? formatDateTime(event.registration_end) : "—"} />
        </dl>
        {event.description && <p className="mt-4 whitespace-pre-line text-sm text-foreground/90 border-t border-border pt-4">{event.description}</p>}
      </Card>

      <Card className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Recent registrations</h2>
          <Button asChild size="sm" variant="ghost"><Link to={`/admin/events/${event.id}/registrations`}>View all</Link></Button>
        </div>
        {recent.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No registrations yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Registration</th>
                  <th className="px-4 py-2 font-medium">Email</th>
                  {formFields.filter((f) => f.type !== "email").map((f) => (
                    <th key={f.id} className="px-4 py-2 font-medium">{f.label}</th>
                  ))}
                  <th className="px-4 py-2 font-medium">Registered</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {recent.map((r) => {
                  const displayName = r.user?.full_name || r.guest_name;
                  const displayEmail = r.user?.email || r.guest_email;
                  return (
                    <tr key={r.id} className="hover:bg-muted/30">
                      <td className="px-4 py-2 font-mono text-xs">{r.registration_number}</td>
                      <td className="px-4 py-2">
                        <div className="font-medium">{displayName || displayEmail || "—"}</div>
                        {displayName && displayEmail && (
                          <div className="text-xs text-muted-foreground">{displayEmail}</div>
                        )}
                      </td>
                      {formFields.filter((f) => f.type !== "email").map((f) => (
                        <td key={f.id} className="px-4 py-2">
                          {(() => {
                            const val = r.responses?.[f.id];
                            if (val === undefined || val === null || val === "") return <span className="text-muted-foreground">—</span>;
                            if (Array.isArray(val)) return <span>{val.join(", ")}</span>;
                            return <span>{String(val)}</span>;
                          })()}
                        </td>
                      ))}
                      <td className="px-4 py-2 text-muted-foreground">{r.created_date ? formatDateShort(r.created_date) : "—"}</td>
                      <td className="px-4 py-2"><RegStatusBadge status={r.status} /></td>
                      <td className="px-4 py-2 text-right">
                        <Button size="sm" variant="ghost" onClick={() => setTicketReg(r)} title="Preview ticket" aria-label="Preview ticket"><TicketIcon className="w-3.5 h-3.5" /></Button>
                        <Button asChild size="sm" variant="ghost"><Link to={`/admin/registrations/${r.id}`}><Eye className="w-3.5 h-3.5" /></Link></Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <TicketPreviewModal
        reg={ticketReg}
        event={event}
        guest={ticketReg?.user || { full_name: ticketReg?.guest_name, email: ticketReg?.guest_email }}
        onClose={() => setTicketReg(null)}
      />
      <EventAdminsDialog
        eventId={event.id}
        open={adminsOpen}
        onOpenChange={setAdminsOpen}
        onChanged={load}
      />
      {ConfirmDialog}
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <Card className="p-4">
      <div className="text-2xl font-bold tracking-tight">{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </Card>
  );
}
function Field({ label, value }) {
  return (<div><dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt><dd className="mt-0.5 font-medium">{value}</dd></div>);
}