import { Bell } from "lucide-react";

interface NotificationsData {
  email?: boolean;
  sms?: boolean;
  push?: boolean;
}

interface ProfileNotificationsSectionProps {
  notifications: NotificationsData | null | undefined;
}

export function ProfileNotificationsSection({ notifications }: ProfileNotificationsSectionProps) {
  const hasNone = !notifications?.email && !notifications?.sms && !notifications?.push;

  return (
    <div className="flex items-center gap-4">
      <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
        <Bell className="w-6 h-6" />
      </div>
      <div>
        <p className="text-sm text-muted-foreground font-medium">Notificações ativas</p>
        <p className="text-sm font-medium text-foreground mt-1 flex gap-2">
          {notifications?.email && <span className="bg-muted px-2 py-1 rounded text-xs">E-mail</span>}
          {notifications?.sms && <span className="bg-muted px-2 py-1 rounded text-xs">SMS</span>}
          {notifications?.push && <span className="bg-muted px-2 py-1 rounded text-xs">Push</span>}
          {hasNone && <span className="text-muted-foreground/70">Nenhuma</span>}
        </p>
      </div>
    </div>
  );
}
