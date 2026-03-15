package accountrole

type AccountRole string

const (
	AccountRoleOwner   AccountRole = "owner"
	AccountRoleAdmin   AccountRole = "admin"
	AccountRoleManager AccountRole = "manager"
	AccountRoleMember  AccountRole = "member"
	AccountRoleViewer  AccountRole = "viewer"
)
