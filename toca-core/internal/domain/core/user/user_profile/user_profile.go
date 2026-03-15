package userprofile

type UserProfile string

const (
	UserProfileCompanyTeam     UserProfile = "company_team"
	UserProfileBroker          UserProfile = "broker"
	UserProfileStaff           UserProfile = "staff"
	UserProfileSeller          UserProfile = "seller"
	UserProfileBuyer           UserProfile = "buyer"
	UserProfileGuarantor       UserProfile = "guarantor"
	UserProfileTenant          UserProfile = "tenant"
	UserProfileOwner           UserProfile = "owner"
	UserProfileSignatory       UserProfile = "signatory"
	UserProfileOther           UserProfile = "other"
	UserProfileExternalPartner UserProfile = "external_partner"
)
