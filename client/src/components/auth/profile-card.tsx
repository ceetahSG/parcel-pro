"use client";

import { useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch, ApiClientError } from "@/lib/api-client";
import { roleLabel, type AuthUser } from "@/lib/auth-types";
import { useAuth } from "./auth-provider";

interface ProfileCardProps {
  initialUser: AuthUser;
}

export function ProfileCard({ initialUser }: ProfileCardProps) {
  const { refresh } = useAuth();

  const [profile, setProfile] = useState<AuthUser>(initialUser);
  const [name, setName] = useState(initialUser.name);
  const [phone, setPhone] = useState(initialUser.phone ?? "");
  const [image, setImage] = useState(initialUser.image ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsSaving(true);

    try {
      const updated = await apiFetch<AuthUser>("/api/v1/me", {
        method: "PATCH",
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim() || null,
          image: image.trim() || null,
        }),
      });

      setProfile(updated);
      setName(updated.name);
      setPhone(updated.phone ?? "");
      setImage(updated.image ?? "");
      setSuccessMessage("Profile updated.");
      await refresh();
    } catch (error) {
      if (error instanceof ApiClientError) {
        const detailMsg = error.details?.[0]?.message;
        setErrorMessage(detailMsg ?? error.message);
      } else {
        setErrorMessage("Failed to update profile.");
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card className="w-full max-w-2xl">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Profile Information</CardTitle>
            <CardDescription>
              Manage your personal contact details. Role, branch and status are administrator-managed.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="secondary">{roleLabel(profile.role)}</Badge>
            <Badge variant="outline">{profile.accountStatus}</Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {errorMessage && (
          <Alert variant="destructive">
            <AlertCircle className="size-4" />
            <AlertTitle>Update failed</AlertTitle>
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        )}

        {successMessage && (
          <Alert>
            <CheckCircle2 className="size-4" />
            <AlertTitle>Saved</AlertTitle>
            <AlertDescription>{successMessage}</AlertDescription>
          </Alert>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="profile-name">Full name</Label>
              <Input
                id="profile-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="profile-email">Email (read-only)</Label>
              <Input id="profile-email" value={profile.email} disabled />
            </div>

            <div className="space-y-2">
              <Label htmlFor="profile-phone">Phone (Bangladeshi mobile)</Label>
              <Input
                id="profile-phone"
                placeholder="+8801712345678"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="profile-image">Profile image URL</Label>
              <Input
                id="profile-image"
                type="url"
                placeholder="https://example.com/avatar.jpg"
                value={image}
                onChange={(e) => setImage(e.target.value)}
              />
            </div>
          </div>

          {(profile.employeeId || profile.branchId) && (
            <div className="grid gap-4 rounded-lg border bg-muted/40 p-3 text-sm sm:grid-cols-2">
              <div>
                <span className="text-muted-foreground">Employee ID: </span>
                <span className="font-mono font-medium">
                  {profile.employeeId ?? "—"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">Assigned Branch ID: </span>
                <span className="font-mono font-medium">
                  {profile.branchId ?? "—"}
                </span>
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <Button type="submit" disabled={isSaving}>
              {isSaving && <Loader2 className="size-4 animate-spin" />}
              <span>{isSaving ? "Saving..." : "Save changes"}</span>
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
