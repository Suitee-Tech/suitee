import { useEffect, useRef, useState, useCallback } from "react";
import { SuperDocRef } from "@superdoc-dev/react";
import { CONTRACT_VARIABLES, ContractVariable } from "../data/contractVariables";

export interface VariableDetectionState {
  allFoundKeys: string[];
  identifiedVars: ContractVariable[];
  unidentifiedKeys: string[];
  isScanning: boolean;
}

export function useVariableDetection(editorRef: React.RefObject<SuperDocRef | null>) {
  const [state, setState] = useState<VariableDetectionState>({
    allFoundKeys: [],
    identifiedVars: [],
    unidentifiedKeys: [],
    isScanning: false,
  });

  const lastHashRef = useRef("");

  const scan = useCallback(() => {
    const superdoc = editorRef.current?.getInstance();
    if (!superdoc) return;

    const htmls = superdoc.getHTML();
    const textContent = htmls.join(" ");

    // Simple hash to detect changes
    const hash = textContent.length + ":" + textContent.slice(0, 200);
    if (hash === lastHashRef.current) return;
    lastHashRef.current = hash;

    setState(prev => ({ ...prev, isScanning: true }));

    const varRegex = /\{\{([^}]+)\}\}/g;
    const found = new Set<string>();

    let match;
    while ((match = varRegex.exec(textContent)) !== null) {
      const varName = match[1].trim();
      if (varName === "" || varName.includes("{") || varName.includes("}")) continue;
      found.add(varName);
    }

    const allFoundKeys = Array.from(found);
    const identifiedVars: ContractVariable[] = [];
    const unidentifiedKeys: string[] = [];

    for (const key of allFoundKeys) {
      const systemVar = CONTRACT_VARIABLES.find(v => v.key === key);
      if (systemVar) {
        identifiedVars.push(systemVar);
      } else {
        unidentifiedKeys.push(key);
      }
    }

    setState({
      allFoundKeys,
      identifiedVars,
      unidentifiedKeys,
      isScanning: false,
    });
  }, [editorRef]);

  const triggerScan = useCallback(() => {
    lastHashRef.current = ""; // Force re-scan
    scan();
  }, [scan]);

  useEffect(() => {
    const interval = setInterval(scan, 2000);
    return () => clearInterval(interval);
  }, [scan]);

  return { ...state, triggerScan };
}
