package portal

type CreateTicketRequest struct {
	Type        string `json:"type"`
	Category    string `json:"category"`
	Subject     string `json:"subject"`
	Description string `json:"description"`
	Priority    string `json:"priority"`
}

type AddTicketCommentRequest struct {
	Content     string   `json:"content"`
	Attachments []string `json:"attachments,omitempty"`
}
