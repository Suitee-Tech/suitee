import { UseFormReturn } from "react-hook-form";
import { ShieldCheck } from "lucide-react";
import { Form } from "../../../../shared/ui/form";
import { Button } from "../../../../shared/ui/button";
import { Input } from "../../../../shared/ui/input";
import {
  CepField,
  CheckboxField,
  DocumentField,
  PhoneField,
  SelectField,
  TextField,
} from "../../../../shared/ui/fields";
import { ProfileFormValues, PIX_KEY_TYPES, ACCOUNT_TYPES } from "../../hooks/usePortalProfile";

interface ProfileEditFormProps {
  form: UseFormReturn<ProfileFormValues>;
  pixKeyType: string | undefined;
  pixPlaceholder: string;
  bankingChanged?: boolean;
  bankingSecurityCode?: string;
  onBankingSecurityCodeChange?: (value: string) => void;
  sendingBankingCode?: boolean;
  bankingCodeCooldown?: number;
  onSendBankingCode?: () => void;
  onSubmit: (data: ProfileFormValues) => Promise<void>;
  onCancel: () => void;
}

export function ProfileEditForm({
  form,
  pixKeyType,
  pixPlaceholder,
  bankingChanged = false,
  bankingSecurityCode = "",
  onBankingSecurityCodeChange,
  sendingBankingCode = false,
  bankingCodeCooldown = 0,
  onSendBankingCode,
  onSubmit,
  onCancel,
}: ProfileEditFormProps) {
  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        className="bg-card border border-border rounded-3xl p-6 shadow-sm mb-6 flex flex-col gap-4"
      >
        <div className="grid grid-cols-2 gap-4">
          <TextField control={form.control} name="firstname" label="Nome" required />
          <TextField control={form.control} name="lastname" label="Sobrenome" required />
        </div>
        <PhoneField control={form.control} name="phone" label="Telefone" />

        <div className="border-t pt-4 mt-2">
          <h3 className="text-sm font-bold text-foreground mb-3">Endereço</h3>
          <div className="grid grid-cols-3 gap-3 mb-3">
            <TextField control={form.control} name="address.street" label="Rua" className="col-span-2" />
            <TextField control={form.control} name="address.number" label="Número" />
          </div>
          <div className="grid grid-cols-2 gap-3 mb-3">
            <TextField control={form.control} name="address.complement" label="Complemento" />
            <TextField control={form.control} name="address.district" label="Bairro" />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <TextField control={form.control} name="address.city" label="Cidade" className="col-span-2" />
            <TextField
              control={form.control}
              name="address.state"
              label="UF"
              inputProps={{ maxLength: 2 }}
            />
          </div>
          <div className="mt-3">
            <CepField control={form.control} name="address.zip_code" label="CEP" />
          </div>
        </div>

        <div className="border-t pt-4 mt-2">
          <h3 className="text-sm font-bold text-foreground mb-3">Notificações</h3>
          <div className="flex flex-col gap-2">
            <CheckboxField control={form.control} name="notifications.email" label="Receber por E-mail" />
            <CheckboxField control={form.control} name="notifications.sms" label="Receber por SMS" />
            <CheckboxField control={form.control} name="notifications.push" label="Receber Notificações Push" />
          </div>
        </div>

        <div className="border-t pt-4 mt-2">
          <h3 className="text-sm font-bold text-foreground mb-1">Dados bancários para repasses</h3>
          <p className="text-xs text-muted-foreground mb-3">
            Preencha PIX (mais rápido) ou conta bancária. Você pode informar os dois — usaremos PIX como preferência
            quando disponível.
          </p>

          <div className="mb-4">
            <h4 className="text-xs font-bold text-foreground/80 mb-2">Chave PIX</h4>
            <div className="grid grid-cols-2 gap-3">
              <SelectField
                control={form.control}
                name="banking.pix_key_type"
                label="Tipo"
                placeholder="Selecione…"
                options={PIX_KEY_TYPES}
              />
              {pixKeyType === "cpf" || pixKeyType === "cnpj" ? (
                <DocumentField control={form.control} name="banking.pix_key" label="Chave" mode={pixKeyType} />
              ) : (
                <TextField
                  control={form.control}
                  name="banking.pix_key"
                  label="Chave"
                  type={pixKeyType === "email" ? "email" : "text"}
                  placeholder={pixPlaceholder}
                />
              )}
            </div>
          </div>

          <div className="mb-4">
            <h4 className="text-xs font-bold text-foreground/80 mb-2">Conta bancária</h4>
            <div className="grid grid-cols-3 gap-3 mb-3">
              <TextField control={form.control} name="banking.bank_code" label="Banco (código)" placeholder="341" />
              <TextField
                control={form.control}
                name="banking.bank_name"
                label="Banco (nome)"
                placeholder="Itaú"
                className="col-span-2"
              />
            </div>
            <div className="grid grid-cols-4 gap-3 mb-3">
              <TextField
                control={form.control}
                name="banking.agency"
                label="Agência"
                className="col-span-2"
                inputProps={{ inputMode: "numeric" }}
              />
              <TextField
                control={form.control}
                name="banking.agency_digit"
                label="Dígito"
                inputProps={{ inputMode: "numeric", maxLength: 2 }}
              />
              <SelectField
                control={form.control}
                name="banking.account_type"
                label="Tipo"
                placeholder="--"
                options={ACCOUNT_TYPES}
              />
            </div>
            <div className="grid grid-cols-4 gap-3">
              <TextField
                control={form.control}
                name="banking.account"
                label="Conta"
                className="col-span-3"
                inputProps={{ inputMode: "numeric" }}
              />
              <TextField
                control={form.control}
                name="banking.account_digit"
                label="Dígito"
                inputProps={{ inputMode: "numeric", maxLength: 2 }}
              />
            </div>
          </div>

          <div className="mb-2">
            <h4 className="text-xs font-bold text-foreground/80 mb-2">Titular da conta</h4>
            <p className="text-caption text-muted-foreground mb-2">
              Deixe em branco para usar seus dados de cadastro. Preencha apenas se a conta for de outra pessoa ou
              empresa.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <TextField control={form.control} name="banking.holder_name" label="Nome do titular" />
              <DocumentField control={form.control} name="banking.holder_document" label="CPF/CNPJ" mode="auto" />
            </div>
          </div>

          {bankingChanged && (
            <div className="mt-4 rounded-2xl border border-status-warning/30 bg-status-warning-soft/50 p-4 space-y-2">
              <label
                htmlFor="banking-security-code"
                className="block text-xs font-bold text-foreground uppercase tracking-wider"
              >
                Código de segurança (obrigatório para alterar dados bancários)
              </label>
              <div className="flex gap-2">
                <Input
                  id="banking-security-code"
                  value={bankingSecurityCode}
                  onChange={(e) => onBankingSecurityCodeChange?.(e.target.value)}
                  placeholder="6 dígitos (e-mail ou TOTP)"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={onSendBankingCode}
                  disabled={sendingBankingCode || bankingCodeCooldown > 0}
                  className="shrink-0"
                >
                  <ShieldCheck className="w-4 h-4 mr-1.5" />
                  {bankingCodeCooldown > 0 ? `${bankingCodeCooldown}s` : "Enviar código"}
                </Button>
              </div>
              <p className="text-caption text-muted-foreground">
                Use o código do seu app autenticador ou solicite o envio para o seu e-mail.
              </p>
            </div>
          )}
        </div>

        <div className="flex gap-2 mt-4">
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
          <Button type="submit" disabled={form.formState.isSubmitting}>
            Salvar
          </Button>
        </div>
      </form>
    </Form>
  );
}
