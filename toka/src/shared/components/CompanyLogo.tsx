import React, { useEffect, useMemo, useState } from "react";
import suiteeLogo from "../../assets/logo.png";
import suiteeIcon from "../../assets/Icon.png";
import { getMediaUrl } from "../media";
import { getImgproxyUrl } from "../imgproxy";

type Props = {
  logoUrl?: string | null;
  alt?: string;
  className?: string;
  variant?: "logo" | "icon";
};

export function CompanyLogo({ logoUrl, alt = "Logo da empresa", className, variant = "logo" }: Props) {
  const fallback = variant === "icon" ? suiteeIcon : suiteeLogo;
  const initialSrc = useMemo(() => {
    if (!logoUrl) return fallback;
    return getImgproxyUrl(getMediaUrl(logoUrl), { width: 160, height: 80, resizingType: "fit" });
  }, [logoUrl, fallback]);
  const [src, setSrc] = useState<string>(initialSrc);

  useEffect(() => {
    setSrc(initialSrc);
  }, [initialSrc]);

  return <img src={src} alt={alt} className={className} onError={() => setSrc(fallback)} />;
}
