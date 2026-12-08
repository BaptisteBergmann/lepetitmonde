
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { format } from "date-fns";
import { getDateFnsLocale } from "@utils/formatting";
import { toast } from "sonner";
import { Tables, Enums } from "@utils/supabase/database.types";
import { logger } from "@/utils/logger";
import { Button, buttonVariants } from "@/components/ui/button";
import { sendNotification, MemberDevice } from "@/utils/actions/notifications";
import { updateUserAccessLevel } from "@/utils/actions/users";
import { useBabyRealtime } from "@/utils/hooks/use-baby-realtime";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Bell, Loader2, Smartphone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ROLES_BY_RANK } from "@utils/roles";
import { cn } from "@utils/utils";

type User = Tables<'users'> & { nickname: string | null; access_level: Enums<'role'> };

interface RealtimeUsersListProps {
  initialUsers: User[];
  babyId: string;
  isAdmin: boolean;
  devicesByUser: Record<string, MemberDevice[]>;
}

export default function RealtimeUsersList({
  initialUsers,
  babyId,
  isAdmin,
  devicesByUser,
}: RealtimeUsersListProps) {
  const t = useTranslations('admin.users');
  const ACCESS_LEVEL_LABELS: Record<Enums<'role'>, string> = {
    viewer: t('accessViewer'),
    contributor: t('accessContributor'),
    admin: t('accessAdmin'),
  };
  const ACCESS_LEVEL_HINTS: Record<Enums<'role'>, string> = {
    viewer: t('roleHint.viewer'),
    contributor: t('roleHint.contributor'),
    admin: t('roleHint.admin'),
  };
  const dateFnsLocale = getDateFnsLocale(useLocale());
  const [users, setUsers] = useState<User[]>(initialUsers);
  const [announcement, setAnnouncement] = useState("");
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [sendingUserId, setSendingUserId] = useState<string | null>(null);
  const router = useRouter();

  const contextLogger = logger.child({
    module: 'RealtimeUsersList',
  });


  // Permet de synchroniser l'état si les props serveur changent (ex: navigation).
  // Ajusté pendant le rendu plutôt que dans un effect (cf. react.dev "You Might
  // Not Need An Effect" — adjusting state when a prop changes).
  const [prevInitialUsers, setPrevInitialUsers] = useState(initialUsers);
  if (initialUsers !== prevInitialUsers) {
    setPrevInitialUsers(initialUsers);
    setUsers(initialUsers);
  }

  useBabyRealtime(babyId, (event) => {
    if (event.table === "baby_access") {
      // Membership just changed (joined/left/access level updated) — the payload only
      // carries the baby_access row, not the joined user profile, so refetch from the
      // server rather than trying to reconstruct it client-side.
      router.refresh();
    } else if (event.table === "users") {
      // First/last name edit. Not baby-scoped at the DB level, so only apply it
      // if this person is already a member shown in this list.
      const updatedUser = event.new as Tables<'users'>;
      setUsers((prev) =>
        prev.map((u) => (u.id === updatedUser.id ? { ...u, ...updatedUser } : u))
      );
    }
  });

  const handleAccessLevelChange = async (userId: string, accessLevel: Enums<'role'>) => {
    const previousAccessLevel = users.find((u) => u.id === userId)?.access_level;
    setPendingUserId(userId);
    setUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, access_level: accessLevel } : u))
    );
    try {
      await updateUserAccessLevel(babyId, userId, accessLevel);
      setAnnouncement(t('roleChanged', { role: ACCESS_LEVEL_LABELS[accessLevel] }));
    } catch (err) {
      logger.child({ function: 'RealtimeUsersList.handleAccessLevelChange' }).error(err, 'handleAccessLevelChange failed');
      if (previousAccessLevel) {
        setUsers((prev) =>
          prev.map((u) => (u.id === userId ? { ...u, access_level: previousAccessLevel } : u))
        );
      }
      toast.error(err instanceof Error ? err.message : t('updateAccessError'));
    } finally {
      setPendingUserId(null);
    }
  };

  const handleNotify = async (userId: string) => {
    setSendingUserId(userId);
    try {
      await sendNotification("hello", userId);
      toast.success(t('notificationSent'));
    } catch (err) {
      logger.child({ function: 'RealtimeUsersList.handleNotify' }).error(err, 'handleNotify failed');
      toast.error(err instanceof Error ? err.message : t('notificationError'));
    } finally {
      setSendingUserId(null);
    }
  };

  contextLogger.info(users, "Get user")
  if (users.length === 0) {
    return (
      <div className="text-center py-10 text-landing-muted px-4">
        <p className="text-sm font-medium">{t('empty')}</p>
        <p className="text-xs text-landing-muted mt-1">{t('emptyHint')}</p>
      </div>
    );
  }

  const getInitials = (firstName?: string | null, lastName?: string | null) => {
    const f = firstName?.trim().charAt(0) || "";
    const l = lastName?.trim().charAt(0) || "";
    return (f + l).toUpperCase() || "U";
  };

  const adminCount = users.filter((u) => u.access_level === "admin").length;

  return (
    <div className="divide-y divide-landing-border">
      <span role="status" aria-live="polite" className="sr-only">{announcement}</span>
      {users.map((user) => {
        const initials = getInitials(user.first_name, user.last_name);
        const fullName = [user.first_name, user.last_name].filter(Boolean).join(" ");
        const isLastAdmin = user.access_level === "admin" && adminCount <= 1;
        const joinedDate = user.created_at
          ? format(new Date(user.created_at), "d MMM yyyy", { locale: dateFnsLocale })
          : null;
        const devices = devicesByUser[user.id] ?? [];
        const hasPush = devices.length > 0;

        return (
          <div
            key={user.id}
            className="flex flex-col gap-2 py-3.5 px-6 hover:bg-landing-background/60 transition-colors sm:flex-row sm:items-center sm:justify-between sm:gap-4"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-9 w-9 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-xs shrink-0 select-none">
                {initials}
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-sm text-landing-foreground truncate">
                  {fullName || t('memberFallback', { id: user.id.substring(0, 8) })}
                  {user.nickname && (
                    <span className="ml-1.5 font-normal text-landing-muted">
                      &laquo; {user.nickname} &raquo;
                    </span>
                  )}
                </p>
                <p className="text-xs text-landing-muted truncate">
                  {joinedDate ? t('memberSince', { date: joinedDate }) : `ID: ${user.id}`}
                </p>
              </div>
            </div>

            {/* Below sm the controls drop under the name, aligned past the 36px avatar. */}
            <div className="flex flex-wrap items-center gap-2 pl-12 sm:pl-0 sm:shrink-0">
              {isAdmin ? (
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <Select
                      value={user.access_level}
                      items={ACCESS_LEVEL_LABELS}
                      onValueChange={(value: string | null) =>
                        value && handleAccessLevelChange(user.id, value as Enums<'role'>)
                      }
                      disabled={pendingUserId === user.id || isLastAdmin}
                    >
                      <SelectTrigger
                        size="sm"
                        aria-label={t('roleOf', { name: fullName || t('memberFallback', { id: user.id.substring(0, 8) }) })}
                        aria-describedby={isLastAdmin ? `last-admin-${user.id}` : undefined}
                        className="h-11 min-w-[11rem] sm:h-7 sm:w-[170px] sm:min-w-0"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ROLES_BY_RANK.map((level) => (
                          <SelectItem key={level} value={level}>
                            <span className="flex flex-col whitespace-normal">
                              <span className="text-sm font-medium">{ACCESS_LEVEL_LABELS[level]}</span>
                              <span className="text-xs text-muted-foreground">{ACCESS_LEVEL_HINTS[level]}</span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {pendingUserId === user.id && (
                      <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none text-landing-muted" aria-hidden="true" />
                    )}
                  </div>
                  {isLastAdmin && (
                    <p id={`last-admin-${user.id}`} className="text-xs text-landing-muted">
                      {t('lastAdminNotice')}
                    </p>
                  )}
                </div>
              ) : (
                <Badge
                  variant="outline"
                  className={cn(
                    user.access_level === 'admin' && 'border-transparent bg-primary/10 text-primary',
                    user.access_level === 'contributor' && 'border-primary text-primary',
                    user.access_level === 'viewer' && 'text-muted-foreground',
                  )}
                >
                  {ACCESS_LEVEL_LABELS[user.access_level]}
                </Badge>
              )}

              {isAdmin && hasPush && (
                <Popover>
                  <PopoverTrigger
                    className={cn(
                      buttonVariants({ variant: "outline", size: "xs" }),
                      "flex items-center gap-1.5 cursor-pointer shrink-0"
                    )}
                  >
                    <Bell className="h-3.5 w-3.5 text-primary" />
                    <span className="hidden sm:inline">{t('notify')}</span>
                    <span className="text-xs text-landing-muted">({devices.length})</span>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-64">
                    <div className="flex flex-col gap-2">
                      <p className="text-xs font-semibold text-muted-foreground">
                        {t('registeredDevices')}
                      </p>
                      <div className="flex flex-col gap-1.5">
                        {devices.map((device) => (
                          <div key={device.id} className="flex items-center gap-1.5 text-sm min-w-0">
                            <Smartphone className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <span className="truncate">{device.device_label ?? t('unknownDevice')}</span>
                          </div>
                        ))}
                      </div>
                      <Button
                        onClick={() => handleNotify(user.id)}
                        size="sm"
                        className="rounded-xl w-full cursor-pointer gap-1.5 mt-1"
                        disabled={sendingUserId === user.id}
                      >
                        <Bell className="h-3.5 w-3.5" />
                        {sendingUserId === user.id ? t('sending') : t('sendNotification')}
                      </Button>
                    </div>
                  </PopoverContent>
                </Popover>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
