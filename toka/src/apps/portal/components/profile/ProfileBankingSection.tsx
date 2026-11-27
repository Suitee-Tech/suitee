import { Landmark } from "lucide-react";

interface BankingData {
  pix_key?: string;
  pix_key_type?: string;
  account?: string;
  bank_name?: string;
  bank_code?: string;
  agency?: string;
}

interface ProfileBankingSectionProps {
  banking: BankingData | null | undefined;
}

export function ProfileBankingSection({ banking }: ProfileBankingSectionProps) {
  const hasBanking = banking && (banking.pix_key || banking.account);

  return (
    <div className="flex items-center gap-4">
      <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
        <Landmark className="w-6 h-6" />
      </div>
      <div>
        <p className="text-sm text-muted-foreground font-medium">Dados bancários</p>
        {hasBanking ? (
          <div className="text-sm text-foreground mt-1">
            {banking.pix_key && (
              <p className="font-medium">
                PIX {banking.pix_key_type?.toUpperCase()}:{" "}
                <span className="font-mono">••••{banking.pix_key.slice(-4)}</span>
              </p>
            )}
            {banking.account && (
              <p className="text-xs text-muted-foreground">
                {banking.bank_name || banking.bank_code} · Ag {banking.agency} · Cc{" "}
                <span className="font-mono">••••{banking.account.slice(-4)}</span>
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground/70 mt-1">Não informados</p>
        )}
      </div>
    </div>
  );
}
