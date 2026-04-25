import { getEnv } from "../../lib/runtime-env";
import { getImgproxyUrl } from "../services/imgproxy";

export const getMediaUrl = (url: string | null | undefined) => {
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://")) {
    if (url.startsWith("http://localhost")) {
      const mediaUrl = getEnv("VITE_MEDIA_URL") || "https://api.suitee.com.br";
      return url.replace(/^http:\/\/localhost(:\d+)?/, mediaUrl);
    }
    return url;
  }
  if (url.startsWith("/uploads")) {
    const mediaUrl = getEnv("VITE_MEDIA_URL") || "https://api.suitee.com.br";
    return `${mediaUrl}${url}`;
  }
  return url;
};

export const getAvatarThumbUrl = (url: string | null | undefined, size = 64) => {
  const raw = getMediaUrl(url);
  if (!raw) return "";
  return getImgproxyUrl(raw, { width: size, height: size });
};

