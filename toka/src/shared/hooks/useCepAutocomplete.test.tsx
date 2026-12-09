import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { lookupCep, type CepLookupResult } from "../services/cep.service";
import { CepField } from "../ui/fields";
import { Form } from "../ui/form";
import { useCepLookup, useCepTrigger, useFormCepAutocomplete } from "./useCepAutocomplete";

vi.mock("../services/cep.service", () => ({
  lookupCep: vi.fn(),
}));

const mockedLookupCep = vi.mocked(lookupCep);

describe("useCepTrigger", () => {
  it("dispara ao completar 8 dígitos, deduplica onBlur e reabilita após edição", () => {
    const onCep = vi.fn();
    const { result } = renderHook(() => useCepTrigger(onCep));

    act(() => result.current.handleChange("0333700"));
    expect(onCep).not.toHaveBeenCalled();

    act(() => result.current.handleChange("03337-000"));
    expect(onCep).toHaveBeenCalledTimes(1);
    expect(onCep).toHaveBeenLastCalledWith("03337000");

    // Blur logo após completar os 8 dígitos não pode duplicar requisição
    act(() => result.current.handleBlur("03337-000"));
    expect(onCep).toHaveBeenCalledTimes(1);

    // Apagar um dígito e digitar o 8º novamente reabilita a consulta
    act(() => result.current.handleChange("0333700"));
    act(() => result.current.handleChange("03337001"));
    expect(onCep).toHaveBeenCalledTimes(2);
    expect(onCep).toHaveBeenLastCalledWith("03337001");
  });

  it("dispara no onBlur quando o valor completo não veio por onChange", () => {
    const onCep = vi.fn();
    const { result } = renderHook(() => useCepTrigger(onCep));

    act(() => result.current.handleBlur("01310-100"));
    expect(onCep).toHaveBeenCalledWith("01310100");
  });
});

describe("useCepLookup", () => {
  beforeEach(() => {
    mockedLookupCep.mockReset();
  });

  it("descarta resposta atrasada quando uma nova busca de CEP sobrescreve a anterior", async () => {
    let resolveFirst!: (val: CepLookupResult | null) => void;
    let resolveSecond!: (val: CepLookupResult | null) => void;

    mockedLookupCep
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve; }));

    const { result } = renderHook(() => useCepLookup());

    let firstPromise!: Promise<CepLookupResult | null>;
    let secondPromise!: Promise<CepLookupResult | null>;
    act(() => {
      firstPromise = result.current.fetchCep("01310100");
      secondPromise = result.current.fetchCep("03337000");
    });

    await act(async () => {
      resolveSecond({
        cep: "03337-000",
        street: "Rua Serra de Botucatu",
        neighborhood: "Vila Gomes Cardim",
        city: "São Paulo",
        stateCode: "SP",
        state: "São Paulo",
      });
      resolveFirst({
        cep: "01310-100",
        street: "Avenida Paulista",
        neighborhood: "Bela Vista",
        city: "São Paulo",
        stateCode: "SP",
        state: "São Paulo",
      });
    });

    expect(await secondPromise).toMatchObject({ street: "Rua Serra de Botucatu" });
    expect(await firstPromise).toBeNull();
    expect(result.current.cepLoading).toBe(false);
  });
});

describe("useFormCepAutocomplete + CepField", () => {
  beforeEach(() => {
    mockedLookupCep.mockReset();
  });

  function Harness() {
    const form = useForm({
      defaultValues: {
        zip_code: "",
        street: "",
        district: "",
        city: "",
        state: "",
      },
    });
    const { cepLoading, handleCepLookup } = useFormCepAutocomplete(form, {
      street: "street",
      neighborhood: "district",
      city: "city",
      stateCode: "state",
    });

    return (
      <Form {...form}>
        <CepField
          control={form.control}
          name="zip_code"
          label="CEP"
          onCep={handleCepLookup}
          loading={cepLoading}
        />
        <input aria-label="Rua" {...form.register("street")} />
        <input aria-label="Bairro" {...form.register("district")} />
        <input aria-label="Cidade" {...form.register("city")} />
        <input aria-label="UF" {...form.register("state")} />
      </Form>
    );
  }

  it("preenche logradouro, bairro, cidade e UF automaticamente ao completar 8 dígitos", async () => {
    mockedLookupCep.mockResolvedValue({
      cep: "03337-000",
      street: "Rua Serra de Bragança",
      neighborhood: "Vila Gomes Cardim",
      city: "São Paulo",
      stateCode: "SP",
      state: "São Paulo",
    });

    render(<Harness />);
    const cepInput = screen.getByLabelText("CEP");
    fireEvent.change(cepInput, { target: { value: "03337000" } });

    await waitFor(() => {
      expect((screen.getByLabelText("Rua") as HTMLInputElement).value).toBe("Rua Serra de Bragança");
      expect((screen.getByLabelText("Bairro") as HTMLInputElement).value).toBe("Vila Gomes Cardim");
      expect((screen.getByLabelText("Cidade") as HTMLInputElement).value).toBe("São Paulo");
      expect((screen.getByLabelText("UF") as HTMLInputElement).value).toBe("SP");
    });

    fireEvent.blur(cepInput);
    expect(mockedLookupCep).toHaveBeenCalledTimes(1);
  });
});
