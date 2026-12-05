import { db } from "@/api/db";

import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { useAuth } from "@/lib/AuthContext";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EventStatusBadge } from "@/components/StatusBadge";
import { Image } from "@/components/ui/image";
import EventAdminsDialog from "@/components/EventAdminsDialog";
import { formatDateShort, slugify } from "@/lib/event-utils";
import { Plus, Pencil, Eye, Users, UserPlus, Trash2, Search, RefreshCw, Download, Upload, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/use-toast";

// Editable event fields copied by export/import. Ids, owner, linked admins and
// created_date are intentionally left out so an import is a clean new copy.
const EVENT_EXPORT_FIELDS = [
  "name", "slug", "description", "cover_image", "logo",
  "date", "start_time", "end_time", "venue", "venue_address",
  "registration_start", "registration_end", "max_attendees",
  "status", "published", "accent_color", "form_fields",
];

export default function AdminEvents() {
  const { user } = useAuth();
  const { confirm, ConfirmDialog } = useConfirm();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [events, setEvents] = useState(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [adminEvent, setAdminEvent] = useState(null);
  const [importing, setImporting] = useState(false);
  const [allSlugs, setAllSlugs] = useState(new Set());
  const fileInputRef = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const l = await db.entities.Event.list("-created_date", 1000);
      setAllSlugs(new Set((l || []).map((e) => e.slug).filter(Boolean)));
      const mine = (l || []).filter(
        (e) => e.created_by === user?.id || (Array.isArray(e.linked_admin_ids) && e.linked_admin_ids.includes(user?.id)),
      );
      setEvents(mine);
    } catch {
      setEvents([]);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);
  useEffect(() => { load(); }, [load]);

  const filtered = events ? events.filter((e) => {
    const q = query.trim().toLowerCase();
    return !q || e.name?.toLowerCase().includes(q) || e.slug?.toLowerCase().includes(q);
  }) : null;

  const handleDelete = async (e) => {
    const confirmed = await confirm({
      title: "Delete event",
      description: `Delete "${e.name}"? This also removes its registrations.`,
      confirmText: "Delete",
      variant: "destructive",
    });
    if (!confirmed) return;
    try {
      await db.entities.Registration.deleteMany({ event_id: e.id });
    } catch {}
    await db.entities.Event.delete(e.id);
    load();
  };

  const togglePublish = async (e) => {
    await db.entities.Event.update(e.id, { published: !e.published });
    load();
  };

  const exportEvent = (e) => {
    const data = {};
    for (const key of EVENT_EXPORT_FIELDS) data[key] = e[key] ?? null;
    data.form_fields = Array.isArray(e.form_fields) ? e.form_fields : [];
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${e.slug || "event"}.event.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setImporting(true);
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("That file is not an event export.");
      }
      if (!parsed.name || !parsed.date || !parsed.venue) {
        throw new Error("The file is missing a name, date, or venue.");
      }
      const base = slugify(parsed.slug || parsed.name) || "event";
      let slug = base;
      for (let n = 2; allSlugs.has(slug); n++) slug = `${base}-${n}`;
      const data = {};
      for (const key of EVENT_EXPORT_FIELDS) if (key in parsed) data[key] = parsed[key];
      const created = await db.entities.Event.create({
        ...data,
        name: parsed.name,
        slug,
        status: "draft",
        published: false,
        form_fields: Array.isArray(parsed.form_fields) ? parsed.form_fields : [],
      });
      toast({ title: "Event imported", description: `${created.name} was created as a draft copy.` });
      navigate(`/admin/events/${created.id}`);
    } catch (err) {
      toast({ variant: "destructive", title: "Import failed", description: err?.message || "Could not read that file." });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Events</h1>
          <p className="text-sm text-muted-foreground">Create, edit and manage your events.</p>
        </div>
        <div className="flex items-center gap-2">
          <input ref={fileInputRef} type="file" accept=".json,application/json" className="hidden" onChange={handleImportFile} />
          <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={importing}>
            {importing ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Upload className="w-4 h-4 mr-1.5" />} Import
          </Button>
          <Button variant="outline" size="sm" onClick={load} disabled={loading}><RefreshCw className={`w-4 h-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} /> Refresh</Button>
          <Button asChild><Link to="/admin/events/create"><Plus className="w-4 h-4 mr-1.5" /> New event</Link></Button>
        </div>
      </div>

      <div className="relative w-full sm:w-72">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search events…" className="pl-9" />
      </div>

      {filtered === null ? (
        <div className="flex h-40 items-center justify-center"><div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin" /></div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-10 text-center text-muted-foreground">
          {query ? "No events match your search." : <>No events yet. <Link to="/admin/events/create" className="text-primary hover:underline">Create one</Link>.</>}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((e) => (
            <Card key={e.id} className="overflow-hidden">
              <div className="relative aspect-[16/9] bg-muted">
                {e.cover_image ? <Image alt="" src={e.cover_image} fittingType="fill" className="h-full w-full object-cover" /> : <div className="h-full w-full bg-gradient-to-br from-slate-100 to-slate-200" />}
                <div className="absolute left-2 top-2"><EventStatusBadge status={e.status} className="bg-white/90" /></div>
                {!e.published && <div className="absolute right-2 top-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">Unpublished</div>}
              </div>
              <div className="p-4">
                <h3 className="font-semibold line-clamp-1">{e.name}</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">{formatDateShort(e.date)} · {e.venue || "No venue"}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Button asChild size="sm" variant="outline"><Link to={`/admin/events/${e.id}`}><Eye className="w-3.5 h-3.5 mr-1" /> View</Link></Button>
                  <Button asChild size="sm" variant="outline"><Link to={`/admin/events/${e.id}/edit`}><Pencil className="w-3.5 h-3.5 mr-1" /> Edit</Link></Button>
                  <Button asChild size="sm" variant="outline"><Link to={`/admin/events/${e.id}/registrations`}><Users className="w-3.5 h-3.5 mr-1" /> Guests</Link></Button>
                  <Button size="sm" variant="outline" onClick={() => setAdminEvent(e)}><UserPlus className="w-3.5 h-3.5 mr-1" /> Admins</Button>
                  <Button size="sm" variant="ghost" onClick={() => togglePublish(e)}>{e.published ? "Unpublish" : "Publish"}</Button>
                  <Button size="sm" variant="ghost" onClick={() => exportEvent(e)} aria-label={`Export ${e.name}`} title="Export event"><Download className="w-3.5 h-3.5" /></Button>
                  <Button size="sm" variant="ghost" className="text-rose-600 hover:text-rose-700" onClick={() => handleDelete(e)}><Trash2 className="w-3.5 h-3.5" /></Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      <EventAdminsDialog
        eventId={adminEvent?.id}
        open={Boolean(adminEvent)}
        onOpenChange={(open) => { if (!open) setAdminEvent(null); }}
        onChanged={load}
      />
      {ConfirmDialog}
    </div>
  );
}