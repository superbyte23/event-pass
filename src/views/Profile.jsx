import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { db } from "@/api/db";

import SiteNav from "@/components/SiteNav";
import Avatar from "@/components/Avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";
import { formatDate } from "@/lib/event-utils";
import { Ticket, LogOut, Mail, ShieldCheck } from "lucide-react";

export default function Profile() {
  const { user, logout, checkUserAuth } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState(user?.full_name || "");
  const [image, setImage] = useState(user?.image || "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setFullName(user?.full_name || "");
    setImage(user?.image || "");
  }, [user?.full_name, user?.image]);

  const handleLogout = () => {
    logout(false);
    navigate("/");
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await db.profile.update({ full_name: fullName, image });
      await checkUserAuth();
      toast({ title: "Profile updated." });
    } catch (e) {
      toast({ title: "Could not update profile.", description: e?.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <SiteNav />
      <div className="mx-auto max-w-2xl px-4 sm:px-6 py-12">
        <h1 className="text-3xl font-bold tracking-tight">Profile</h1>
        <p className="mt-1 text-muted-foreground">Your account details.</p>

        <Card className="mt-8 overflow-hidden">
          <div className="flex flex-col items-center gap-4 bg-gradient-to-br from-slate-50 to-background p-8 sm:flex-row sm:items-center sm:gap-6">
            <Avatar
              src={user?.image}
              name={user?.full_name || user?.email}
              className="h-20 w-20 ring-4 ring-background shadow-sm"
              fallbackClassName="text-2xl"
            />
            <div className="text-center sm:text-left">
              <h2 className="text-xl font-semibold">{user?.full_name || "Guest"}</h2>
              <div className="mt-1 flex items-center justify-center gap-1.5 text-sm text-muted-foreground sm:justify-start">
                <Mail className="w-4 h-4" /> {user?.email}
              </div>
              <div className="mt-2 flex items-center justify-center gap-2 sm:justify-start">
                {user?.role === "admin" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                    <ShieldCheck className="w-3.5 h-3.5" /> Admin
                  </span>
                )}
                <span className="text-xs text-muted-foreground">Joined {formatDate(user?.created_date)}</span>
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-3 border-t border-border p-6 sm:flex-row sm:justify-between">
            <Button variant="outline" onClick={() => navigate("/my-events")}><Ticket className="w-4 h-4 mr-1.5" /> My tickets</Button>
            <Button variant="ghost" onClick={handleLogout}><LogOut className="w-4 h-4 mr-1.5" /> Sign out</Button>
          </div>
        </Card>

        <Card className="mt-6 p-6">
          <h2 className="text-lg font-semibold">Settings</h2>
          <p className="mt-1 text-sm text-muted-foreground">Update how your account appears.</p>
          <form onSubmit={handleSave} className="mt-6 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="full-name">Full name</Label>
              <Input
                id="full-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                maxLength={100}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="photo-url">Photo URL</Label>
              <Input
                id="photo-url"
                type="url"
                value={image}
                onChange={(e) => setImage(e.target.value)}
                placeholder="Leave blank to use your initials"
              />
            </div>
            <Button type="submit" disabled={saving}>{saving ? "Saving..." : "Save changes"}</Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
