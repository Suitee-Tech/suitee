import { useCallback, useState } from "react";
import {
  parseA2UIEnvelope,
  setByPointer,
  type A2UIEnvelope,
  type A2UISurfaceState,
} from "./protocol";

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
    let rootId = surface.rootId;
    for (const c of env.updateComponents.components) {
      compMap[c.id] = c;
      if (c.id === "root" || !compMap[rootId]) {
        rootId = compMap["root"] ? "root" : c.id;
      }
    }
    surface = { ...surface, components: compMap, rootId };
  }

  if (env.updateDataModel) {
    const targetPath = env.updateDataModel.path;
    const nextData = targetPath
      ? setByPointer(surface.dataModel, targetPath, env.updateDataModel.data)
      : { ...surface.dataModel, ...env.updateDataModel.data };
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
