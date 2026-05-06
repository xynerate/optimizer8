import { useEffect, useState } from "react";
import { Loader2, UserRound } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useOwnProfile, useUpdateOwnProfile } from "@/state/settings";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

type UnitSystem = "metric" | "imperial";

export default function ProfileSettings() {
  const { user } = useAuth();
  const { data: profile, isLoading, error } = useOwnProfile(user?.id);
  const updateProfile = useUpdateOwnProfile();

  const [fullName, setFullName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [preferredUnits, setPreferredUnits] = useState<UnitSystem>("metric");

  useEffect(() => {
    if (!profile) return;
    setFullName(profile.full_name ?? "");
    setAvatarUrl(profile.avatar_url ?? "");
    setPreferredUnits(profile.preferred_units as UnitSystem);
  }, [profile]);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user) return;

    await updateProfile.mutateAsync({
      userId: user.id,
      fullName,
      avatarUrl,
      preferredUnits,
    });
  };

  if (!user) {
    return <p className="text-sm text-muted-foreground">You must be signed in to view profile settings.</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Profile Settings</h1>
        <p className="text-muted-foreground">Update your account profile and preferences.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserRound className="h-5 w-5" />
            Profile
          </CardTitle>
          <CardDescription>Changes are saved to your profile record.</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : error ? (
            <p className="text-sm text-destructive">Failed to load profile settings.</p>
          ) : (
            <form className="space-y-4" onSubmit={handleSave}>
              <div className="space-y-2">
                <Label htmlFor="profile-email">Email</Label>
                <Input id="profile-email" value={user.email ?? ""} readOnly />
              </div>

              <div className="space-y-2">
                <Label htmlFor="profile-full-name">Full Name</Label>
                <Input
                  id="profile-full-name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  placeholder="Your name"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="profile-avatar-url">Avatar URL</Label>
                <Input
                  id="profile-avatar-url"
                  type="url"
                  value={avatarUrl}
                  onChange={(event) => setAvatarUrl(event.target.value)}
                  placeholder="https://example.com/avatar.jpg"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-sm">Preferred Units</Label>
                <Select value={preferredUnits} onValueChange={(value) => setPreferredUnits(value as UnitSystem)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="metric">Metric (mm)</SelectItem>
                    <SelectItem value="imperial">Imperial (in)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <Button type="submit" disabled={updateProfile.isPending}>
                {updateProfile.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save Profile
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
