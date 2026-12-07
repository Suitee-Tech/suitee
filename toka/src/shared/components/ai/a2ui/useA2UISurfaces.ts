import { useCallback, useState } from "react";
import {
  getByPointer,
  parseA2UIEnvelope,
  setByPointer,
  type A2UIComponentDef,
  type A2UIEnvelope,
  type A2UISurfaceState,
} from "./protocol";

const CONTAINER_COMPONENTS = new Set(["Column", "Row", "Card", "List", "Tabs"]);

function resolveRootId(compMap: Record<string, A2UIComponentDef>, currentRoot: string, ordered: A2UIComponentDef[]): string {
  if (compMap.root) return "root";
  if (currentRoot && compMap[currentRoot]) return currentRoot;
  const firstContainer = ordered.find((c) => CONTAINER_COMPONENTS.has(c.component));
  if (firstContainer) return firstContainer.id;
  return ordered[0]?.id || currentRoot || "root";
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

export function applyEnvelopeToSurfaces(
  prev: Record<string, A2UISurfaceState>,
  rawEnvelope: unknown,
): Record<string, A2UISurfaceState> {
  const env: A2UIEnvelope | null = parseA2UIEnvelope(rawEnvelope);
  if (!env) return prev;

  const sid = env.surfaceId;
  if (env.deleteSurface) {
    const next = { ...prev };
    delete next[env.deleteSurface.surfaceId || sid];
    return next;
  }

  let surface = prev[sid] ?? {
    surfaceId: sid,
    catalogId: env.catalogId,
    components: {},
    rootId: "root",
    dataModel: {},
  };

  if (env.createSurface) {
    surface = {
      surfaceId: env.createSurface.surfaceId,
      catalogId: env.createSurface.catalogId,
      title: env.createSurface.title,
      components: surface.components,
      rootId: surface.rootId,
      dataModel: surface.dataModel,
    };
  }

  if (env.updateComponents) {
    const compMap = { ...surface.components };
    for (const c of env.updateComponents.components) {
      compMap[c.id] = c;
    }
    const rootId = resolveRootId(compMap, surface.rootId, env.updateComponents.components);
    surface = { ...surface, components: compMap, rootId };
  }

  if (env.updateDataModel) {
    const targetPath = env.updateDataModel.path;
    let nextData: Record<string, unknown>;
    if (targetPath && targetPath !== "/") {
      const existing = getByPointer(surface.dataModel, targetPath);
      const merged = isPlainRecord(existing) ? { ...existing, ...env.updateDataModel.data } : env.updateDataModel.data;
      nextData = setByPointer(surface.dataModel, targetPath, merged);
    } else {
      nextData = { ...surface.dataModel, ...env.updateDataModel.data };
    }
    surface = { ...surface, dataModel: nextData };
  }

  return { ...prev, [sid]: surface };
}

export function useA2UISurfaces() {
  const [surfaces, setSurfaces] = useState<Record<string, A2UISurfaceState>>({});

  const dispatchEnvelope = useCallback((raw: unknown) => {
    setSurfaces((prev) => applyEnvelopeToSurfaces(prev, raw));
  }, []);

  const dispatchEnvelopes = useCallback((list: unknown[]) => {
    setSurfaces((prev) => {
      let cur = prev;
      for (const item of list) {
        cur = applyEnvelopeToSurfaces(cur, item);
      }
      return cur;
    });
  }, []);

  const updateDataValue = useCallback((surfaceId: string, path: string, value: unknown) => {
    setSurfaces((prev) => {
      const surface = prev[surfaceId];
      if (!surface) return prev;
      return {
        ...prev,
        [surfaceId]: {
          ...surface,
          dataModel: setByPointer(surface.dataModel, path, value),
        },
      };
    });
  }, []);

  const clearSurfaces = useCallback(() => setSurfaces({}), []);

  return {
    surfaces,
    dispatchEnvelope,
    dispatchEnvelopes,
    updateDataValue,
    clearSurfaces,
  };
}
