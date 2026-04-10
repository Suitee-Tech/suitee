import os
import glob

imports = """import React, { useState, useEffect, useRef, useImperativeHandle, forwardRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { 
  Save, User, Building, Key, Bell, CreditCard, 
  Palette, Shield, Webhook, Link2, Upload, Trash2, 
  Plus, ExternalLink, Mail, MessageSquare, AlertCircle, 
  CheckCircle2, Copy, RefreshCw, Eye, EyeOff, X, Code, Check
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../../../app/context/AuthContext";
import { useTheme } from "../../../app/context/ThemeContext";
import { settingsService, NotificationChannel, GeneralSettings, AppearanceSettings, Integration, WebhookEndpoint, CustomRole } from "../../../app/services/settings.service";
import { SectionCard } from "../components/SectionCard";
import { PortalIntegration, PORTAL_DEFINITIONS } from "../../../app/services/portal.service";

export interface TabRef {
  save: () => Promise<void>;
}
"""

def process_file(filepath):
    with open(filepath, 'r') as f:
        content = f.read()
    
    # Add imports at the top
    content = imports + "\n" + content
    
    # Export the component
    content = content.replace("const ", "export const ", 1)
    
    with open(filepath, 'w') as f:
        f.write(content)

pages_dir = 'toka/src/features/settings/pages'
for filename in os.listdir(pages_dir):
    if filename.endswith('.tsx'):
        process_file(os.path.join(pages_dir, filename))
