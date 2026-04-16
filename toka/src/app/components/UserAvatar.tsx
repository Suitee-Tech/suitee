import React from "react";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";
import { getInitials } from "../utils/initials";
import { getMediaUrl } from "./Layout";
import { getImgproxyUrl } from "../services/imgproxy";

type Props = {
 name?: string | null;
 avatarUrl?: string | null;
 className?: string;
 fallbackClassName?: string;
};

export function UserAvatar({ name, avatarUrl, className, fallbackClassName }: Props) {
 const initials = getInitials(name);
 const rawSrc = avatarUrl ? getMediaUrl(avatarUrl) : undefined;
 const src = rawSrc ? getImgproxyUrl(rawSrc, { width: 64, height: 64 }) : undefined;

 return (
 <Avatar className={className}>
 {src ? <AvatarImage src={src} alt={name || "Avatar"} /> : null}
 <AvatarFallback className={fallbackClassName}>{initials}</AvatarFallback>
 </Avatar>
 );
}
