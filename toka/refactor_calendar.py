import re

with open('toka/src/app/context/CRMContext.tsx', 'r') as f:
    content = f.read()

import_statement = 'import { useAppointments } from "../../features/calendar/api/useAppointments";\n'
if 'useAppointments' not in content:
    content = content.replace('import { useTickets } from "../../features/maintenance/api/useTickets";', 
                              'import { useTickets } from "../../features/maintenance/api/useTickets";\n' + import_statement)

use_appointments_hook = '  const { appointments, addAppointment, updateAppointment, deleteAppointment, refetch: refetchAppointments } = useAppointments();\n'
if 'const { appointments' not in content:
    content = content.replace('const { tickets, addTicket, updateTicket, refetch: refetchTickets } = useTickets();', 
                              'const { tickets, addTicket, updateTicket, refetch: refetchTickets } = useTickets();\n' + use_appointments_hook)

content = re.sub(r'const \[appointments, setAppointments\] = useState<Appointment\[\]>\(\[\]\);\s*', '', content)

fetch_appointments_regex = r'const fetchAppointments = async \(\) => \{[\s\S]*?catch \(error: any\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(fetch_appointments_regex, '', content)

add_appointment_regex = r'const addAppointment = async \(apt: Omit<Appointment, \'id\' \| \'createdAt\'>\) => \{[\s\S]*?catch \(error: any\) \{[\s\S]*?\}[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(add_appointment_regex, '', content)

update_appointment_regex = r'const updateAppointment = async \(id: string, updates: Partial<Appointment>\) => \{[\s\S]*?catch \(error: any\) \{[\s\S]*?\}[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(update_appointment_regex, '', content)

delete_appointment_regex = r'const deleteAppointment = async \(id: string\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\s*'
content = re.sub(delete_appointment_regex, '', content)

calc_end_time_regex = r'const calcEndTime = \(start: string\) => \{[\s\S]*?\}\s*;\s*'
content = re.sub(calc_end_time_regex, '', content)

normalize_appointment_regex = r'const normalizeAppointment = \(apiApt: ApiAppointment, fallback\?: Partial<Appointment>\): Appointment => \{[\s\S]*?\}\s*;\s*'
content = re.sub(normalize_appointment_regex, '', content)

to_update_dto_regex = r'const toUpdateAppointmentDTO = \(updates: Partial<Appointment>\): UpdateAppointmentDTO => \{[\s\S]*?\}\s*;\s*'
content = re.sub(to_update_dto_regex, '', content)

content = content.replace('await fetchAppointments();', 'refetchAppointments();')
content = re.sub(r'setAppointments\(\[\]\);\s*', '', content)

with open('toka/src/app/context/CRMContext.tsx', 'w') as f:
    f.write(content)
