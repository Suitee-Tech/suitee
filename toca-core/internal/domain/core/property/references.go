package property

type OwnerRef struct {
	ID   string `json:"id"`
	Type string `json:"type"`
}

type BrokerRef struct {
	ID    string `json:"id"`
	Creci string `json:"creci,omitempty"`
}

type CompanyRef struct {
	ID             string `json:"id"`
	BusinessUnitID string `json:"business_unit_id,omitempty"`
	DivisionID     string `json:"division_id,omitempty"`
}

func (c *CompanyRef) Validate() error {
	return validate.Struct(c)
}
