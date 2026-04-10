import re
import os

with open('toka/src/app/pages/Calendar.tsx', 'r') as f:
    content = f.read()

# 1. Extract constants
constants_match = re.search(r'(// ====== CONFIG ======[\s\S]*?)export function Calendar', content)
constants_code = constants_match.group(1)

# Add imports for constants
constants_imports = """import { Home, Video, Phone, FileText, ClipboardCheck, Bell, Calendar as CalendarIcon } from "lucide-react";
import { AppointmentType, AppointmentStatus, AppointmentPriority } from "../../../app/data";

"""

with open('toka/src/features/calendar/utils/constants.ts', 'w') as f:
    f.write(constants_imports + constants_code.replace('const ', 'export const ').replace('type ViewMode', 'export type ViewMode'))

# 2. Extract views
views_match = re.search(r'(// ============================================================\n// MONTH VIEW[\s\S]*)$', content)
views_code = views_match.group(1)

views_imports = """import { useState, useMemo, useRef } from "react";
import { format, addDays, isSameDay, isSameMonth, isToday, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import { ChevronLeft, ChevronRight, Plus, Clock, MapPin, User, Phone, Video, Edit3, Trash2, Calendar as CalendarIcon, FileText, Search, Loader2, UserPlus, Check, X, ChevronsUpDown, CheckCircle2, RotateCcw } from "lucide-react";
import { Appointment, AppointmentStatus } from "../../../app/data";
import { TYPE_CONFIG, DEFAULT_TYPE_CONFIG, STATUS_CONFIG, PRIORITY_CONFIG, HOURS, EMPTY_FORM } from "../utils/constants";
import { Popover, PopoverContent, PopoverTrigger } from "../../../app/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "../../../app/components/ui/command";
import { leadService, ApiLead } from "../../../app/services/lead.service";
import { useCRM } from "../../../app/context/CRMContext";

"""

with open('toka/src/features/calendar/components/CalendarViews.tsx', 'w') as f:
    # Need to export the functions
    views_code = views_code.replace('function MonthView', 'export function MonthView')
    views_code = views_code.replace('function WeekView', 'export function WeekView')
    views_code = views_code.replace('function DayView', 'export function DayView')
    views_code = views_code.replace('function ListView', 'export function ListView')
    views_code = views_code.replace('function DetailContent', 'export function DetailContent')
    views_code = views_code.replace('function EventForm', 'export function EventForm')
    views_code = views_code.replace('function MiniEvent', 'export function MiniEvent')
    f.write(views_imports + views_code)

# 3. Clean up Calendar.tsx
new_calendar_code = content.replace(constants_code, '')
new_calendar_code = new_calendar_code.replace(views_match.group(1), '')

# Add new imports to Calendar.tsx
new_imports = """import { ViewMode, TYPE_CONFIG, DEFAULT_TYPE_CONFIG, STATUS_CONFIG, ALL_TYPES, EMPTY_FORM } from "../../features/calendar/utils/constants";
import { MonthView, WeekView, DayView, ListView, DetailContent, EventForm } from "../../features/calendar/components/CalendarViews";
"""
new_calendar_code = new_calendar_code.replace('import { useCRM', new_imports + 'import { useCRM')

# Replace the type ViewMode in Calendar.tsx
new_calendar_code = re.sub(r'type ViewMode = "mes" \| "semana" \| "dia" \| "lista";\n', '', new_calendar_code)

with open('toka/src/app/pages/Calendar.tsx', 'w') as f:
    f.write(new_calendar_code)

