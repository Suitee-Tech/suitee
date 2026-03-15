package party

type PartyRole string

const (
	PartyRoleSeller    PartyRole = "seller"
	PartyRoleBuyer     PartyRole = "buyer"
	PartyRoleGuarantor PartyRole = "guarantor"
	PartyRoleTenant    PartyRole = "tenant"
	PartyRoleOwner     PartyRole = "owner"
	PartyRoleOther     PartyRole = "other"
)
