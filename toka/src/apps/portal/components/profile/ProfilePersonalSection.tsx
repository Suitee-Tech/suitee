import { User, Mail, Phone, Shield } from "lucide-react";
import { formatPhoneBR } from "../../../../shared/utils/masks";

interface ProfileUser {
  name?: string;
  email?: string;
  phone?: string;
  role?: string;
}

interface ProfilePersonalSectionProps {
  user: ProfileUser | null | undefined;
}

export function ProfilePersonalSection({ user }: ProfilePersonalSectionProps) {
  return (
    <>
      <div className="flex items-center gap-4">
        <div className="w-12 h-12 rounded-full bg-status-ok-soft flex items-center justify-center text-status-ok">
          <User className="w-6 h-6" />
        </div>
        <div>
          <p className="text-sm text-muted-foreground font-medium">Nome completo</p>
          <p className="text-base font-bold text-foreground">{user?.name || "Não informado"}</p>
        </div>
      </div>

      <div className="flex items-center gap-4">
        <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
          <Mail className="w-6 h-6" />
        </div>
        <div>
          <p className="text-sm text-muted-foreground font-medium">E-mail</p>
          <p className="text-base font-bold text-foreground">{user?.email || "Não informado"}</p>
        </div>
      </div>

      <div className="flex items-center gap-4">
        <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
          <Phone className="w-6 h-6" />
        </div>
        <div>
          <p className="text-sm text-muted-foreground font-medium">Telefone</p>
          <p className="text-base font-bold text-foreground">
            {user?.phone ? formatPhoneBR(user.phone) : "Não informado"}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-4">
        <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
          <Shield className="w-6 h-6" />
        </div>
        <div>
          <p className="text-sm text-muted-foreground font-medium">Perfil</p>
          <p className="text-base font-bold text-foreground capitalize">{user?.role || "Cliente"}</p>
        </div>
      </div>
    </>
  );
}
