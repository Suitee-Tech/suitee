#!/bin/bash

# Update service SendMessage
cat << 'SERVICE_EOF' > update_service.patch
--- toca-comm/internal/service/message_service.go
+++ toca-comm/internal/service/message_service.go
@@ -87,7 +87,14 @@
 return nil, errors.New("channel not found")
 }
 
-msg := message.NewMessage(channelID, tenantID, senderID, senderID, content)
+// Get sender name if provided in context, else fallback to ID
+senderName := senderID
+if name, ok := ctx.Value("sender_name").(string); ok && name != "" {
+senderName = name
+}
+
+msg := message.NewMessage(channelID, tenantID, senderID, senderName, content)
 s.messages[channelID] = append(s.messages[channelID], msg)
 
 // Update last message on channel
SERVICE_EOF
patch toca-comm/internal/service/message_service.go < update_service.patch

# Update handler SendMessage
cat << 'HANDLER_EOF' > update_handler.patch
--- toca-comm/internal/api/handlers/message_handler.go
+++ toca-comm/internal/api/#!/bin/bash

# Update service SendMessage
cat << 'SERVICon
# Update trccat << 'SERVICE_EOF'ni--- toca-comm/internal/service/message_service.go