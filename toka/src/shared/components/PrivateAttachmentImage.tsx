import { useEffect, useState, type ImgHTMLAttributes } from "react";
import { fetchPrivateContent } from "../services/api";

export interface PrivateAttachmentImageProps
  extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> {
  src: string;
  fetchContent?: (url: string) => Promise<{ blob: Blob; contentType: string | null }>;
}

function needsAuthenticatedFetch(url: string): boolean {
  if (!url || url.startsWith("blob:") || url.startsWith("data:")) return false;
  try {
    const base = typeof window !== "undefined" ? window.location.origin : "http://localhost";
    const parsed = new URL(url, base);
    return parsed.pathname.includes("/api/v1/");
  } catch {
    return url.includes("/api/v1/");
  }
}

export function PrivateAttachmentImage({
  src,
  fetchContent = fetchPrivateContent,
  alt,
  ...rest
}: PrivateAttachmentImageProps) {
  const requiresAuthFetch = needsAuthenticatedFetch(src);
  const [resolvedSrc, setResolvedSrc] = useState<string>(() => (requiresAuthFetch ? "" : src));

  useEffect(() => {
    if (!requiresAuthFetch) {
      setResolvedSrc(src);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    setResolvedSrc("");

    fetchContent(src)
      .then(({ blob }) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setResolvedSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setResolvedSrc("");
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src, requiresAuthFetch, fetchContent]);

  return <img src={resolvedSrc || undefined} alt={alt} {...rest} />;
}
