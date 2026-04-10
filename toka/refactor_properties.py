import re

with open('toka/src/app/context/CRMContext.tsx', 'r') as f:
    content = f.read()

import_statement = 'import { useProperties } from "../../features/properties/api/useProperties";\n'
if 'useProperties' not in content:
    content = content.replace('import { useLeads } from "../../features/leads/api/useLeads";', 
                              'import { useLeads } from "../../features/leads/api/useLeads";\n' + import_statement)

content = re.sub(r'setProperties:\s*React\.Dispatch<React\.SetStateAction<Property\[\]>>;\s*', '', content)
content = re.sub(r'const \[properties, setProperties\] = useState<Property\[\]>\(\[\]\);\s*', '', content)

use_properties_hook = '  const { properties, addProperty, updateProperty, updatePropertyStatus, refetch: refetchProperties } = useProperties();\n'
if 'const { properties' not in content:
    content = content.replace('const { leads, addLead, updateLeadStatus, updateLead, refetch: refetchLeads } = useLeads();', 
                              'const { leads, addLead, updateLeadStatus, updateLead, refetch: refetchLeads } = useLeads();\n' + use_properties_hook)

fetch_properties_regex = r'const fetchProperties = async \(\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\n'
content = re.sub(fetch_properties_regex, '', content)

content = re.sub(r'fetchProperties\(\);\s*', '', content)

add_property_regex = r'const addProperty = async \(property: Omit<Property, \'id\'>\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\}[\s\S]*?\};\n'
content = re.sub(add_property_regex, '', content)

update_property_regex = r'const updateProperty = async \(id: string, property: Partial<Property>\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\n'
content = re.sub(update_property_regex, '', content)

update_property_status_regex = r'const updatePropertyStatus = async \(id: string, status: Property\[\'status\'\]\) => \{[\s\S]*?catch \(error\) \{[\s\S]*?\}[\s\S]*?\};\n'
content = re.sub(update_property_status_regex, '', content)

content = re.sub(r'const propertyStatusMapReverse: Record<string, Property\[\'status\'\]> = \{[\s\S]*?\};\n', '', content)
content = re.sub(r'const mapPropertyDtoToProperty = \(dto: PropertyDTO\): Property => \{[\s\S]*?\};\n', '', content)

content = re.sub(r'setProperties:\s*noop\s*as\s*any,\n?', '', content)
content = re.sub(r'setProperties\(\[\]\);\n?', '', content)
content = re.sub(r'\bproperties,\s*setProperties,\b', 'properties,', content)

# Handle websocket replace manually or more carefully
ws_regex = r'setProperties\(\(prev\) =>[\s\S]*?\}\)\s*\);\s*\} else if \(data\.type === \'property_status_updated\'\) \{[\s\S]*?\}\)\s*\);\s*\}\s*\);\s*\}, \[isAuthenticated, setMessageHandler, refetchLeads, setProperties\]\);'
content = re.sub(ws_regex, 
                 'refetchProperties();\n    } else if (data.type === \'property_status_updated\') {\n      refetchProperties();\n    }\n  });\n  }, [isAuthenticated, setMessageHandler, refetchLeads, refetchProperties]);', content)

with open('toka/src/app/context/CRMContext.tsx', 'w') as f:
    f.write(content)
