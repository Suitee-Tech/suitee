import os

filepath = 'toka/src/features/settings/pages/SettingsLayout.tsx'
with open(filepath, 'r') as f:
    content = f.read()

imports = """import React, { useState, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Save, User, Building, Key, Bell, CreditCard, Palette, Shield, Webhook, Link2 } from "lucide-react";
import { useAuth } from "../../../app/context/AuthContext";
import { toast } from "sonner";
import { ProfileTab } from "./ProfileTab";
import { CompanyTab } from "./CompanyTab";
import { AppearanceTab } from "./AppearanceTab";
import { PermissionsTab } from "./PermissionsTab";
import { NotificationsTab } from "./NotificationsTab";
import { IntegrationsTab } from "./IntegrationsTab";
import { GeneralTab } from "./GeneralTab";
import { TabRef } from "./ProfileTab"; // interface is same across all

type SettingsTab = "profile" | "company" | "appearance" | "permissions" | "notifications" | "integrations" | "general";

"""

with open(filepath, 'w') as f:
    f.write(imports + content)
