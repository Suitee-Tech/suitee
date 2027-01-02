import { useEffect, useState, type ImgHTMLAttributes } from "react";
import { fetchPrivateContent, isPrivateApiUrl, toGatewayUrl } from "../services/api";

export interface PrivateAttachmentImageProps
  extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> {
  src: string;
  fetchContent?: (url: string) => Promise<{ blob: Blob; contentType: string | null }>;
}

function needsAuthenticatedFetch(url: string): boolean {
  if (!url || url.startsWith("blob:") || url.startsWith("data:")) return false;
  return isPrivateApiUrl(toGatewayUrl(url));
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
