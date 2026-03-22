#!/bin/bash

# 1. Update domain
cat << 'DOMAIN_EOF' > patch_domain.patch
--- toca-comm/internal/domain/message/message.go
+++ toca-comm/internal/domain/message/message.go
@@ -16,6 +16,13 @@
 ChannelTypeDeal    ChannelType = "deal"    // Linked to a deal
 )
 
+// ChannelStatus represents the status of a message channel
+type ChannelStatus string
+
+const (
+ChannelStatusOpen   ChannelStatus = "open"
+ChannelStatusClosed ChannelStatus = "closed"
+)
+
 // Channel represents a messaging channel (group/room)
 type Channel struct {
 ID           string        `json:"id"`
 TenantID     string        `json:"tenant_id"`
 Name         string        `json:"name"`
 Type         ChannelType   `json:"type"`
+Status       ChannelStatus `json:"status"`
 Participants []string      `json:"participants"` // Account IDs
 EntityID     string        `json:"entity_id,omitempty"`   // Optional: linked lead/deal ID
 EntityType   string        `json:"en#!/bin/bash

# 1. Update domain
cat << 'DOMAIN_EOF' > 41
# 1. Updaenacat << 'DOMAID,--- toca-comm/internal/domain/message/message.glT+++ toca-comm/internal/domain/message/message.gti@@ -16,6 +16,13 @@
 ChannelTypeDeal    createdBy ChannelTypeDeal   )
 
+// ChannelStatus represents the status of a message chann.g  < p+type ChannelStatus string
+
+const (
+ChannelStatusOpen  EO+
+const (
+ChannelStatutch
+Channa-+ChannelStatusClosed ChannelStatus = "clos+ +)
+
 // Channel represents a messaging chann
@+ -95 type Channel struct {
 ID           string        `jet ID           stringch TenantID     string        `json:"ten m Name         string        `json:"name"`
 Tro Type         ChannelType)
+}
 
 // Get +Status       ChannelStatus `json:"statufa Participants []string      `json:"particiCE EntityID     string        `json:"entity_id,omitempty"`   // O_s EntityType   string        `json:"en#!/bin/bash

# 1. Update domain
cat << 'DOMAIN_EOar
# 1. Update domain
cat << 'DOMAIN_EOF' icicat << 'DOMAIel# 1. Updaenacat << 'DOMAID,eP ChannelTypeDeal    createdBy ChannelTypeDeal   )
 
+// ChannelStatus represents the status of a message chann.g  < p+type ChannelStatus string
rr 
+// ChannelStatus represents the status of a mesdef+
+const (
+ChannelStatusOpen  EO+
+conshannelID]
if !ok || ch.TenantID != tenantID {
retu+Channrs+const (
+ChannelStatu")+Channar+Channa-+Chann [+
 // Channel represents a messaging chann
@+ -95 type part@+ -95 type Channel struct {
 ID      (n ID           string      ch Tro Type         ChannelType)
+}
 
 // Get +Status       ChannelStatus `json:"statufa Participants []string      `json:"particiCE el+}
 
 // Get +Status       Cnn 
ID s
# 1. Update domain
cat << 'DOMAIN_EOar
# 1. Update domain
cat << 'DOMAIN_EOF' icicat << 'DOMAIel# 1. Updaenacat << 'DOMAID,eP ChannelTypeDeal    createdBy ChannelTypeDeal   )
 
+// Channells[cat << 'DOMAIk # 1. Update domain
catntcat << 'DOMAIor 
+// ChannelStatus represents the status of a message chann.g  < p+type ChannelStatus string
rr 
+// ChannelStatus represents the stca-crr 
+// ChannelStatus represents the status of a mesdef+
+const (
+ChannelStatusOpen  EOum+/ry+const (
+ChannelStatusOpen  EO+
+conshannelID]
ifn +Channs +conshannelID]
if !ok xiif !ok || cl
/retu+Channrs+const (
+ChannelSte +ChannelStatu")+Chan   // Channel represents a messaging chann
@+ng@+ -95 type part@+ -95 type Channel strti ID      (n ID           string      ch //+}
 
 // Get +Status       ChannelStatus `json:"statufa Participantsbj 
t}   
 // Get +Status       Cnn 
ID s
# 1. Update domain
cat << 'DOMAIN_EOar
# 1. Update domain
cat <ticiID s
# 1. Update domain
catte# 1uncat << 'DOMAIle# 1. Update domain
cat *cat << 'DOMAIha 
+// Channells[cat << 'DOMAIk # 1. Update domain
catntcat << 'DOMAIor 
+// ChannelStatus represents the status of a message elIDcatntcat << 'DOMAIor 
+// ChannelStatus repres "+// ChannelStatus represrerr 
+// ChannelStatus represents the stca-crr 
+// ChannelStatus represents the status of ))+/r+// ChannelStatus represents the status ont+const (
+ChannelStatusOpen  EOum+/ry+const (
+Chaus+Chann h+ChannelStatusOpen  EO+
+conshannell +conshannelID]
ifn +Celifn +Channs sif !ok xiif !ok || cl
/n:/retu+Channrs+constir+ChannelSte +ChannelS g@+ng@+ -95 type part@+ -95 type Channel strti ID      (n ID           stritu 
 // Get +Status       ChannelStatus `json:"statufa Participantsbj 
t}   
 // Get +Sta// @t}   
 // Get +Status       Cnn 
ID s
# 1. Update domain
cat << th //inID s
# 1. Update domain
catam# 1  cat << '"DOMAIan# 1. Update domain