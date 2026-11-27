import { MapPin } from "lucide-react";
import { formatCep } from "../../../../shared/utils/masks";

interface AddressData {
  street?: string;
  number?: string;
  district?: string;
  city?: string;
  state?: string;
  zip_code?: string;
}

interface ProfileAddressSectionProps {
  address: AddressData | null | undefined;
}

export function ProfileAddressSection({ address }: ProfileAddressSectionProps) {
  if (!address?.street) return null;

  return (
    <div className="flex items-center gap-4">
      <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
        <MapPin className="w-6 h-6" />
      </div>
      <div>
        <p className="text-sm text-muted-foreground font-medium">Endereço</p>
        <p className="text-base font-bold text-foreground">
          {address.street}, {address.number}
        </p>
        <p className="text-sm text-muted-foreground">
          {address.district}, {address.city} - {address.state}
        </p>
        {address.zip_code && (
          <p className="text-sm text-muted-foreground">CEP {formatCep(address.zip_code)}</p>
        )}
      </div>
    </div>
  );
}
